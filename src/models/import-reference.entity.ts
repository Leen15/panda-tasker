import { Column, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

// Polymorphic import journal: target IDs are checked by the owning domain service.
@Entity('import_references')
@Index(['sourceSystem', 'kind', 'sourceId'], { unique: true })
export class ImportReference {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar', length: 32 }) sourceSystem!: string;
  @Column({ type: 'varchar', length: 32 }) kind!: string;
  @Column({ type: 'varchar', length: 255 }) sourceId!: string;
  @Column({ type: 'uuid', nullable: true }) targetId!: string | null;
  @Column({ type: 'jsonb', default: () => "'{}'" }) metadata!: Record<string, unknown>;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt!: Date;
}
