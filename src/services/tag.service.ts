import { AccessService } from './access.service.js';
import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, type EntityManager, type Repository } from 'typeorm';
import { ProjectTag } from '../models/project-tag.entity.js';
import { TaskTag } from '../models/task-tag.entity.js';
import {
  AppBadRequestException,
  AppConflictException,
  AppNotFoundException,
} from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { ProjectService } from './project.service.js';

export type TagResponse = {
  id: string;
  projectId: string;
  name: string;
  color: string;
  taskCount?: number;
};

const TAG_COLORS = [
  'slate',
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'violet',
  'pink',
];

function normalize(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function toTagResponse(tag: ProjectTag): TagResponse {
  return { id: tag.id, projectId: tag.projectId, name: tag.name, color: tag.color };
}

@Injectable()
export class TagService {
  constructor(
    private readonly access: AccessService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(ProjectTag) private readonly tags: Repository<ProjectTag>,
    private readonly projectService: ProjectService
  ) {}

  async list(projectId: string): Promise<TagResponse[]> {
    await this.projectService.findOrFail(projectId);
    const rows = await this.tags
      .createQueryBuilder('tag')
      .leftJoin(TaskTag, 'tt', 'tt.tag_id = tag.id')
      .where('tag.projectId = :projectId', { projectId })
      .groupBy('tag.id')
      .select(['tag.id', 'tag.projectId', 'tag.name', 'tag.color'])
      .addSelect('COUNT(tt.task_id)::int', 'task_count')
      .orderBy('tag.normalizedName', 'ASC')
      .getRawAndEntities();
    return rows.entities.map((tag, index) => ({
      ...toTagResponse(tag),
      taskCount: Number((rows.raw[index] as { task_count: number }).task_count),
    }));
  }

  // Returns the existing tag when the name matches case-insensitively, so typing a name never duplicates it.
  async findOrCreate(
    projectId: string,
    input: { name: string; color?: string }
  ): Promise<TagResponse> {
    await this.projectService.findOrFail(projectId);
    const name = input.name.trim().replace(/\s+/g, ' ');
    const normalizedName = normalize(name);
    const existing = await this.tags.findOneBy({ projectId, normalizedName });
    if (existing) return toTagResponse(existing);
    const count = await this.tags.countBy({ projectId });
    await this.tags
      .createQueryBuilder()
      .insert()
      .values({
        projectId,
        name,
        normalizedName,
        color: input.color ?? TAG_COLORS[count % TAG_COLORS.length],
      })
      .orIgnore()
      .execute();
    const tag = await this.tags.findOneByOrFail({ projectId, normalizedName });
    return toTagResponse(tag);
  }

  async findOrFail(id: string): Promise<ProjectTag> {
    const tag = await this.tags.findOneBy({ id });
    if (!tag) throw new AppNotFoundException(ErrorCode.TAG_NOT_FOUND, 'Tag not found');
    await this.access.conceal(ErrorCode.TAG_NOT_FOUND, 'Tag not found', () =>
      this.access.project(tag.projectId)
    );
    return tag;
  }

  async update(id: string, changes: { name?: string; color?: string }): Promise<TagResponse> {
    const tag = await this.findOrFail(id);
    if (changes.name !== undefined) {
      const name = changes.name.trim().replace(/\s+/g, ' ');
      const normalizedName = normalize(name);
      const clash = await this.tags.findOneBy({ projectId: tag.projectId, normalizedName });
      if (clash && clash.id !== id) {
        throw new AppConflictException(
          ErrorCode.TAG_NAME_TAKEN,
          'A tag with this name already exists',
          {
            tagId: clash.id,
          }
        );
      }
      tag.name = name;
      tag.normalizedName = normalizedName;
    }
    if (changes.color !== undefined) tag.color = changes.color;
    return toTagResponse(await this.tags.save(tag));
  }

  async delete(id: string): Promise<void> {
    await this.findOrFail(id);
    await this.tags.delete({ id });
  }

  // Moves every task from source to target, then deletes source.
  async merge(sourceId: string, targetId: string): Promise<TagResponse> {
    if (sourceId === targetId)
      throw new AppBadRequestException(ErrorCode.TAG_MERGE_SAME, 'Cannot merge a tag into itself');
    const [source, target] = await Promise.all([
      this.findOrFail(sourceId),
      this.findOrFail(targetId),
    ]);
    if (source.projectId !== target.projectId) {
      throw new AppBadRequestException(
        ErrorCode.TAG_NOT_IN_PROJECT,
        'Tags belong to different projects'
      );
    }
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO task_tags (task_id, tag_id)
         SELECT task_id, $2 FROM task_tags WHERE tag_id = $1
         ON CONFLICT DO NOTHING`,
        [sourceId, targetId]
      );
      await manager.delete(ProjectTag, { id: sourceId });
    });
    return toTagResponse(target);
  }

  async assertInProject(
    projectId: string,
    tagIds: string[],
    manager: EntityManager
  ): Promise<ProjectTag[]> {
    await this.access.project(projectId, manager);
    const unique = [...new Set(tagIds)];
    if (!unique.length) return [];
    const tags = await manager.findBy(ProjectTag, { id: In(unique), projectId });
    if (tags.length !== unique.length) {
      throw new AppBadRequestException(
        ErrorCode.TAG_NOT_IN_PROJECT,
        'One or more tags do not belong to the project'
      );
    }
    return tags;
  }
}
