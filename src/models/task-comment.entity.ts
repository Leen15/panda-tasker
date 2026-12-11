import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Task } from './task.entity.js';

@Entity('task_comments')
@Index(['taskId', 'createdAt'])
export class TaskComment {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => Task, { onDelete: 'CASCADE' }) @JoinColumn() task!: Task;
  @Column('uuid') taskId!: string;
  @Column({ type: 'varchar', length: 160 }) author!: string;
  @Column({ type: 'text' }) body!: string;
  @Column({ type: 'text', default: '', select: false }) bodySearchText!: string;
  @Column({ type: 'timestamptz', nullable: true }) editedAt!: Date | null;
  @Column({ type: 'jsonb', nullable: true }) sourceAuthor!: {
    name?: string;
    email?: string;
  } | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) sourceId!: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt!: Date;
  @DeleteDateColumn({ type: 'timestamptz' }) deletedAt!: Date | null;
}
