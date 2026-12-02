import { Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from './user.entity.js';
import { Project } from './project.entity.js';
@Entity('project_members')
export class ProjectMember {
  @PrimaryColumn('uuid') projectId!: string;
  @Index() @PrimaryColumn('uuid') userId!: string;
  @ManyToOne(() => Project, { onDelete: 'CASCADE' }) @JoinColumn() project!: Project;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn() user!: User;
}
