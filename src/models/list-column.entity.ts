import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CustomFieldDefinition } from './custom-field-definition.entity.js';
import { TaskList } from './task-list.entity.js';

export enum BuiltinColumn {
  TITLE = 'title',
  STATUS = 'status',
  TAGS = 'tags',
  START_DATE = 'start_date',
  DUE_DATE = 'due_date',
  CREATED_AT = 'created_at',
  UPDATED_AT = 'updated_at',
}

export enum AggregationType {
  NONE = 'none',
  SUM = 'sum',
  AVG = 'avg',
  MIN = 'min',
  MAX = 'max',
  COUNT = 'count',
}

@Entity('list_columns')
@Index(['listId', 'builtin'], { unique: true, where: 'builtin IS NOT NULL' })
@Index(['listId', 'fieldId'], { unique: true, where: 'field_id IS NOT NULL' })
@Check(
  '"builtin" IS NOT NULL AND "field_id" IS NULL OR "builtin" IS NULL AND "field_id" IS NOT NULL'
)
export class ListColumn {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => TaskList, { onDelete: 'CASCADE' }) @JoinColumn() list!: TaskList;
  @Column('uuid') listId!: string;
  @Column({ type: 'enum', enum: BuiltinColumn, enumName: 'builtin_column', nullable: true })
  builtin!: BuiltinColumn | null;
  @ManyToOne(() => CustomFieldDefinition, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn()
  field!: CustomFieldDefinition | null;
  @Column({ type: 'uuid', nullable: true }) fieldId!: string | null;
  @Column({ type: 'boolean', default: true }) isVisible!: boolean;
  @Column({ type: 'varchar', length: 128, collation: 'C' }) position!: string;
  @Column({ type: 'int', nullable: true }) width!: number | null;
  @Column({
    type: 'enum',
    enum: AggregationType,
    enumName: 'aggregation_type',
    default: AggregationType.NONE,
  })
  aggregation!: AggregationType;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt!: Date;
}
