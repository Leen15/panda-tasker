import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CustomFieldDefinition } from './custom-field-definition.entity.js';
import { Task } from './task.entity.js';

// Exactly one value column is populated, according to the field type.
@Entity('custom_field_values')
export class CustomFieldValue {
  @PrimaryColumn('uuid') taskId!: string;
  @Index() @PrimaryColumn('uuid') fieldId!: string;
  @ManyToOne(() => Task, { onDelete: 'CASCADE' }) @JoinColumn() task!: Task;
  @ManyToOne(() => CustomFieldDefinition, { onDelete: 'CASCADE' })
  @JoinColumn()
  field!: CustomFieldDefinition;
  @Column({ type: 'text', nullable: true }) valueText!: string | null;
  @Column({ type: 'numeric', nullable: true }) valueNumber!: string | null;
  @Column({ type: 'date', nullable: true }) valueDate!: string | null;
  @Column({ type: 'boolean', nullable: true }) valueBool!: boolean | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) valueOption!: string | null;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt!: Date;
}
