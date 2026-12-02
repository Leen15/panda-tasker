import { AccessService } from './access.service.js';
import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, type Repository } from 'typeorm';
import { ProjectMember } from '../models/project-member.entity.js';
import { Project } from '../models/project.entity.js';
import { AppNotFoundException } from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { positionAtEnd, positionForMove, type MoveAnchor } from './ordering.js';

export type ProjectResponse = {
  id: string;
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
  name?: string;
  description?: string;
  icon?: string | null;
  color?: string;
};

export function toProjectResponse(project: Project): ProjectResponse {
  return {
    id: project.id,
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
    return rows
      .filter((row) => user.isAdmin || memberships.some((m) => m.projectId === row.id))
      .map(toProjectResponse);
  }

  async findOrFail(id: string): Promise<Project> {
    const project = await this.projects.findOneBy({ id });
    if (!project) throw new AppNotFoundException(ErrorCode.PROJECT_NOT_FOUND, 'Project not found');
    await this.access.project(id);
    return project;
  }

  async get(id: string): Promise<ProjectResponse> {
    return toProjectResponse(await this.findOrFail(id));
  }

  async create(
    input: ProjectChanges & { name: string },
    identity?: { id: string }
  ): Promise<ProjectResponse> {
    await this.access.admin();
    const position = await positionAtEnd(this.dataSource.manager, Project, {});
    const project = await this.projects.save(
      this.projects.create({
        id: identity?.id,
        name: input.name.trim(),
        description: input.description?.trim() ?? '',
        icon: input.icon ?? null,
        color: input.color ?? 'slate',
        position,
      })
    );
    return toProjectResponse(project);
  }

  async update(id: string, changes: ProjectChanges): Promise<ProjectResponse> {
    const project = await this.findOrFail(id);
    if (changes.name !== undefined) project.name = changes.name.trim();
    if (changes.description !== undefined) project.description = changes.description.trim();
    if (changes.icon !== undefined) project.icon = changes.icon;
    if (changes.color !== undefined) project.color = changes.color;
    return toProjectResponse(await this.projects.save(project));
  }

  async setArchived(id: string, isArchived: boolean): Promise<ProjectResponse> {
    const project = await this.findOrFail(id);
    await this.access.admin();
    project.archivedAt = isArchived ? (project.archivedAt ?? new Date()) : null;
    return toProjectResponse(await this.projects.save(project));
  }

  async move(id: string, anchor: MoveAnchor): Promise<ProjectResponse> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query("SELECT pg_advisory_xact_lock(hashtext('panda-tasker:project-order'))");
      await this.access.project(id, manager);
      for (const anchorId of [anchor.previousId, anchor.nextId])
        if (anchorId) await this.access.project(anchorId, manager);
      const project = await manager.findOneByOrFail(Project, { id });
      project.position = await positionForMove(manager, Project, {}, anchor, id);
      return toProjectResponse(await manager.save(project));
    });
  }
}
