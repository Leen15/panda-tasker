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

@Entity('project_tags')
@Index(['projectId', 'normalizedName'], { unique: true })
export class ProjectTag {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => Project, { onDelete: 'CASCADE' }) @JoinColumn() project!: Project;
  @Column('uuid') projectId!: string;
  @Column({ type: 'varchar', length: 100 }) name!: string;
  // Lowercased, trimmed name used to prevent duplicates that differ only by case.
  @Column({ type: 'varchar', length: 100 }) normalizedName!: string;
  @Column({ type: 'varchar', length: 32, default: 'slate' }) color!: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt!: Date;
}
