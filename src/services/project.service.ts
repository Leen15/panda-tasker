import { AccessService } from './access.service.js';
import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { DataSource, In, IsNull, type EntityManager, type Repository } from 'typeorm';
import { ProjectCode } from '../models/project-code.entity.js';
import { ProjectMember } from '../models/project-member.entity.js';
import { Project } from '../models/project.entity.js';
import { AppConflictException, AppNotFoundException } from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { PROJECT_CODE_FORMAT, projectCodeCandidate } from '../utils/record-code.js';
import { positionAtEnd, positionForMove, type MoveAnchor } from './ordering.js';

export type ProjectResponse = {
  id: string;
  code: string;
  name: string;
  description: string;
  icon: string | null;
  color: string;
  position: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProjectChanges = {
  code?: string;
  name?: string;
  description?: string;
  icon?: string | null;
  color?: string;
};

function toProjectResponse(project: Project, code: string): ProjectResponse {
  return {
    id: project.id,
    code,
    name: project.name,
    description: project.description,
    icon: project.icon,
    color: project.color,
    position: project.position,
    archivedAt: project.archivedAt?.toISOString() ?? null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

@Injectable()
export class ProjectService {
  constructor(
    private readonly access: AccessService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Project) private readonly projects: Repository<Project>
  ) {}

  async list(includeArchived = false): Promise<ProjectResponse[]> {
    const user = await this.access.user();
    const memberships = user.isAdmin
      ? []
      : await this.dataSource.manager.findBy(ProjectMember, { userId: user.id });
    const rows = await this.projects.find({
      where: includeArchived ? {} : { archivedAt: IsNull() },
      order: { position: 'ASC', id: 'ASC' },
    });
    const visible = rows.filter(
      (row) => user.isAdmin || memberships.some((m) => m.projectId === row.id)
    );
    const codes = await this.dataSource.manager.findBy(ProjectCode, {
      projectId: In(visible.map(({ id }) => id)),
      isCurrent: true,
    });
    const codeById = new Map(codes.map(({ projectId, code }) => [projectId, code]));
    return visible.map((project) => toProjectResponse(project, codeById.get(project.id)!));
  }

  async findOrFail(id: string): Promise<Project> {
    const project = await this.projects.findOneBy({ id });
    if (!project) throw new AppNotFoundException(ErrorCode.PROJECT_NOT_FOUND, 'Project not found');
    await this.access.project(id);
    return project;
  }

  async resolveReference(reference: string): Promise<string> {
    if (isUUID(reference)) return reference;
    const code = reference.trim().toUpperCase();
    const row = PROJECT_CODE_FORMAT.test(code)
      ? await this.dataSource.manager.findOneBy(ProjectCode, { code })
      : null;
    if (!row) throw new AppNotFoundException(ErrorCode.PROJECT_NOT_FOUND, 'Project not found');
    await this.access.project(row.projectId);
    return row.projectId;
  }

  async get(reference: string): Promise<ProjectResponse> {
    const project = await this.findOrFail(await this.resolveReference(reference));
    return this.response(project, this.dataSource.manager);
  }

  private async response(project: Project, manager: EntityManager): Promise<ProjectResponse> {
    const { code } = await manager.findOneByOrFail(ProjectCode, {
      projectId: project.id,
      isCurrent: true,
    });
    return toProjectResponse(project, code);
  }

  private async setCode(
    manager: EntityManager,
    project: Project,
    requested?: string
  ): Promise<string> {
    for (let attempt = 1; attempt <= 99999; attempt++) {
      const code = requested?.trim().toUpperCase() ?? projectCodeCandidate(project.name, attempt);
      await manager.query(
        'INSERT INTO project_codes (code, project_id) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING',
        [code, project.id]
      );
      const mapping = await manager.findOneByOrFail(ProjectCode, { code });
      if (mapping.projectId === project.id) {
        if (!mapping.isCurrent) {
          await manager.update(
            ProjectCode,
            { projectId: project.id, isCurrent: true },
            { isCurrent: false }
          );
          await manager.update(ProjectCode, { code }, { isCurrent: true });
        }
        return code;
      }
      if (requested !== undefined) break;
    }
    throw new AppConflictException(
      ErrorCode.PROJECT_CODE_TAKEN,
      'Project code is already reserved'
    );
  }

  async create(
    input: ProjectChanges & { name: string },
    identity?: { id: string }
  ): Promise<ProjectResponse> {
    await this.access.admin();
    return this.dataSource.transaction(async (manager) => {
      const position = await positionAtEnd(manager, Project, {});
      const project = await manager.save(
        manager.create(Project, {
          id: identity?.id,
          name: input.name.trim(),
          description: input.description?.trim() ?? '',
          icon: input.icon ?? null,
          color: input.color ?? 'slate',
          position,
        })
      );
      return toProjectResponse(project, await this.setCode(manager, project, input.code));
    });
  }

  async update(id: string, changes: ProjectChanges): Promise<ProjectResponse> {
    return this.dataSource.transaction(async (manager) => {
      await this.access.project(id, manager);
      if (changes.code !== undefined) await this.access.admin(manager);
      const project = await manager.findOneOrFail(Project, {
        where: { id },
        lock: { mode: 'for_no_key_update' },
      });
      if (changes.name !== undefined) project.name = changes.name.trim();
      if (changes.description !== undefined) project.description = changes.description.trim();
      if (changes.icon !== undefined) project.icon = changes.icon;
      if (changes.color !== undefined) project.color = changes.color;
      await manager.save(project);
      if (changes.code !== undefined)
        return toProjectResponse(project, await this.setCode(manager, project, changes.code));
      return this.response(project, manager);
    });
  }

  async setArchived(id: string, isArchived: boolean): Promise<ProjectResponse> {
    const project = await this.findOrFail(id);
    await this.access.admin();
    project.archivedAt = isArchived ? (project.archivedAt ?? new Date()) : null;
    return this.response(await this.projects.save(project), this.dataSource.manager);
  }

  async move(id: string, anchor: MoveAnchor): Promise<ProjectResponse> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query("SELECT pg_advisory_xact_lock(hashtext('panda-tasker:project-order'))");
      await this.access.project(id, manager);
      for (const anchorId of [anchor.previousId, anchor.nextId])
        if (anchorId) await this.access.project(anchorId, manager);
      const project = await manager.findOneByOrFail(Project, { id });
      project.position = await positionForMove(manager, Project, {}, anchor, id);
      return this.response(await manager.save(project), manager);
    });
  }
}
