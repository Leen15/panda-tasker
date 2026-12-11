import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ListStatus } from './list-status.entity.js';
import { TaskList } from './task-list.entity.js';

@Entity('tasks')
@Index(['listId', 'position'])
@Index(['sourceSystem', 'sourceId'], { unique: true, where: 'source_id IS NOT NULL' })
export class Task {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => TaskList, { onDelete: 'CASCADE' }) @JoinColumn() list!: TaskList;
  @Column('uuid') listId!: string;
  @ManyToOne(() => Task, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'parent_task_id' })
  parent!: Task | null;
  @Index() @Column({ type: 'uuid', nullable: true }) parentTaskId!: string | null;
  @ManyToOne(() => ListStatus, { onDelete: 'RESTRICT' }) @JoinColumn() status!: ListStatus;
  @Index() @Column('uuid') statusId!: string;
  @Column({ type: 'varchar', length: 500 }) title!: string;
  @Column({ type: 'text', default: '' }) description!: string;
  @Column({ type: 'text', default: '', select: false }) descriptionSearchText!: string;
  @Column({ type: 'varchar', length: 128, collation: 'C' }) position!: string;
  @Column({ type: 'date', nullable: true }) startDate!: string | null;
  @Index() @Column({ type: 'date', nullable: true }) dueDate!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) completedAt!: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'varchar', length: 160 }) createdBy!: string;
  @Column({ type: 'jsonb', nullable: true }) sourceAuthor!: {
    name?: string;
    email?: string;
  } | null;
  @Column({ type: 'date', nullable: true }) importPastDueDate!: string | null;
  @Column({ type: 'varchar', length: 32, nullable: true }) sourceSystem!: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) sourceId!: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt!: Date;
}
