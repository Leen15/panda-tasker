import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from './user.entity.js';
import { Task } from './task.entity.js';
export type NotificationKind = 'task_created' | 'assigned' | 'reminder';
@Entity('notification_deliveries')
@Index(['userId', 'taskId', 'kind', 'eventKey'], { unique: true })
export class NotificationDelivery {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') userId!: string;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn() user!: User;
  @Column('uuid') taskId!: string;
  @ManyToOne(() => Task, { onDelete: 'CASCADE' }) @JoinColumn() task!: Task;
  @Column({ type: 'varchar', length: 32 }) kind!: NotificationKind;
  @Column({ type: 'varchar', length: 100 }) eventKey!: string;
  @Column({ type: 'date', nullable: true }) dueDate!: string | null;
  @Column({ type: 'integer', nullable: true }) offset!: number | null;
  @Index() @Column({ type: 'varchar', length: 20, default: 'pending' }) state!:
    'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | 'uncertain';
  @Column({ type: 'integer', default: 0 }) attempts!: number;
  @Column({ type: 'timestamptz', nullable: true }) sentAt!: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
}
