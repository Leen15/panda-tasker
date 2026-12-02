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

export enum CustomFieldType {
  TEXT = 'text',
  NUMBER = 'number',
  CURRENCY = 'currency',
  DATE = 'date',
  CHECKBOX = 'checkbox',
  SELECT = 'select',
  FORMULA = 'formula',
}

export const NUMERIC_FIELD_TYPES: readonly CustomFieldType[] = [
  CustomFieldType.NUMBER,
  CustomFieldType.CURRENCY,
  CustomFieldType.FORMULA,
];

export type SelectOption = { id: string; name: string; color: string };

export type CustomFieldConfig = {
  // Display precision for number, currency and formula fields.
  precision?: number;
  // ISO 4217 code for currency fields and currency-formatted formulas.
  currency?: string;
  options?: SelectOption[];
};

@Entity('custom_field_definitions')
@Index(['projectId', 'key'], { unique: true })
export class CustomFieldDefinition {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => Project, { onDelete: 'CASCADE' }) @JoinColumn() project!: Project;
  @Column('uuid') projectId!: string;
  // Stable identifier used by formulas; never changes after creation.
  @Column({ type: 'varchar', length: 64 }) key!: string;
  @Column({ type: 'varchar', length: 120 }) name!: string;
  @Column({ type: 'enum', enum: CustomFieldType, enumName: 'custom_field_type' })
  type!: CustomFieldType;
  @Column({ type: 'jsonb', default: () => "'{}'" }) config!: CustomFieldConfig;
  @Column({ type: 'text', nullable: true }) formula!: string | null;
  @Column({ type: 'varchar', length: 128, collation: 'C' }) position!: string;
  @Column({ type: 'timestamptz', nullable: true }) archivedAt!: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt!: Date;
}
