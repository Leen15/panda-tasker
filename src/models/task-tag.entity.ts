import { CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { ProjectTag } from './project-tag.entity.js';
import { Task } from './task.entity.js';

@Entity('task_tags')
export class TaskTag {
  @PrimaryColumn('uuid') taskId!: string;
  @Index() @PrimaryColumn('uuid') tagId!: string;
  @ManyToOne(() => Task, { onDelete: 'CASCADE' }) @JoinColumn() task!: Task;
  @ManyToOne(() => ProjectTag, { onDelete: 'CASCADE' }) @JoinColumn() tag!: ProjectTag;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
}
