import { Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from './user.entity.js';
import { Task } from './task.entity.js';
@Entity('task_assignees')
export class TaskAssignee {
  @PrimaryColumn('uuid') taskId!: string;
  @Index() @PrimaryColumn('uuid') userId!: string;
  @ManyToOne(() => Task, { onDelete: 'CASCADE' }) @JoinColumn() task!: Task;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn() user!: User;
}
