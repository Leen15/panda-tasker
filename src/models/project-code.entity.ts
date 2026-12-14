import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Project } from './project.entity.js';

@Entity('project_codes')
@Check('CHK_project_codes_format', "code ~ '^[A-Z][A-Z0-9]{0,5}$'")
@Index('IDX_project_codes_current', ['projectId'], { unique: true, where: 'is_current' })
export class ProjectCode {
  @PrimaryColumn({ type: 'varchar', length: 6 }) code!: string;
  @Column('uuid') projectId!: string;
  @ManyToOne(() => Project, { onDelete: 'RESTRICT' }) @JoinColumn() project!: Project;
  @Column({ type: 'boolean', default: false }) isCurrent!: boolean;
}
