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
import { Project } from './project.entity.js';

export type ListViewConfig = {
  groupByStatus?: boolean;
  sort?: { column: string; direction: 'asc' | 'desc' }[];
  filters?: Record<string, unknown>;
  collapsedStatusIds?: string[];
};

@Entity('task_lists')
@Index(['projectId', 'position'])
export class TaskList {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => Project, { onDelete: 'CASCADE' }) @JoinColumn() project!: Project;
  @Column('uuid') projectId!: string;
  @Column({ type: 'varchar', length: 160 }) name!: string;
  @Column({ type: 'text', default: '' }) description!: string;
  @Column({ type: 'varchar', length: 128, collation: 'C' }) position!: string;
  @Column({ type: 'jsonb', default: () => "'{}'" }) viewConfig!: ListViewConfig;
  @Column({ type: 'timestamptz', nullable: true }) archivedAt!: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt!: Date;
}
