import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Task } from './task.entity.js';

export enum ActivityOrigin {
  USER = 'user',
  MCP = 'mcp',
  IMPORT = 'import',
  SYSTEM = 'system',
}

export enum ActivityType {
  TASK_CREATED = 'task_created',
  TASK_DUPLICATED = 'task_duplicated',
  TITLE_CHANGED = 'title_changed',
  DESCRIPTION_CHANGED = 'description_changed',
  STATUS_CHANGED = 'status_changed',
  DATES_CHANGED = 'dates_changed',
  FIELD_CHANGED = 'field_changed',
  TAGS_CHANGED = 'tags_changed',
  ASSIGNEES_CHANGED = 'assignees_changed',
  MOVED = 'moved',
  ARCHIVED = 'archived',
  UNARCHIVED = 'unarchived',
  ATTACHMENT_ADDED = 'attachment_added',
  ATTACHMENT_REMOVED = 'attachment_removed',
}

@Entity('task_activities')
@Index(['taskId', 'createdAt'])
export class TaskActivity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => Task, { onDelete: 'CASCADE' }) @JoinColumn() task!: Task;
  @Column('uuid') taskId!: string;
  @Column({ type: 'enum', enum: ActivityType, enumName: 'activity_type' }) type!: ActivityType;
  @Column({ type: 'varchar', length: 160 }) actor!: string;
  @Column({ type: 'enum', enum: ActivityOrigin, enumName: 'activity_origin' })
  origin!: ActivityOrigin;
  @Column({ type: 'jsonb', default: () => "'{}'" }) payload!: Record<string, unknown>;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
}
