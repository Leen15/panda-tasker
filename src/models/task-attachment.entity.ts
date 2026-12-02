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

@Entity('task_attachments')
export class TaskAttachment {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => Task, { onDelete: 'CASCADE' }) @JoinColumn() task!: Task;
  @Index() @Column('uuid') taskId!: string;
  @Column({ type: 'varchar', length: 255 }) originalName!: string;
  @Column({ type: 'varchar', length: 160 }) mimeType!: string;
  @Column({ type: 'bigint' }) sizeBytes!: string;
  @Column({ type: 'varchar', length: 500, unique: true }) storageKey!: string;
  @Column({ type: 'varchar', length: 160 }) uploadedBy!: string;
  @Column({ type: 'jsonb', nullable: true }) sourceAuthor!: {
    name?: string;
    email?: string;
  } | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) sourceId!: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
}
