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
import { TaskList } from './task-list.entity.js';

export enum StatusCategory {
  ACTIVE = 'active',
  COMPLETED = 'completed',
}

@Entity('list_statuses')
@Index(['listId', 'position'])
export class ListStatus {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ManyToOne(() => TaskList, { onDelete: 'CASCADE' }) @JoinColumn() list!: TaskList;
  @Column('uuid') listId!: string;
  @Column({ type: 'varchar', length: 100 }) name!: string;
  @Column({ type: 'varchar', length: 32, default: 'slate' }) color!: string;
  @Column({
    type: 'enum',
    enum: StatusCategory,
    enumName: 'status_category',
    default: StatusCategory.ACTIVE,
  })
  category!: StatusCategory;
  @Column({ type: 'varchar', length: 128, collation: 'C' }) position!: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt!: Date;
}
