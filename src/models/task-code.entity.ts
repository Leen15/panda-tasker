import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Project } from './project.entity.js';
import { Task } from './task.entity.js';

@Entity('task_codes')
@Check('CHK_task_codes_positive_number', 'number > 0')
@Index('IDX_task_codes_task', ['taskId'])
@Index('IDX_task_codes_current', ['taskId'], { unique: true, where: 'is_current' })
export class TaskCode {
  @PrimaryColumn('uuid') projectId!: string;
  @ManyToOne(() => Project, { onDelete: 'RESTRICT' }) @JoinColumn() project!: Project;
  @PrimaryColumn('bigint') number!: string;
  @Column('uuid') taskId!: string;
  @ManyToOne(() => Task, { onDelete: 'CASCADE' }) @JoinColumn() task!: Task;
  @Column({ type: 'boolean', default: false }) isCurrent!: boolean;
}
