import { Column, Entity, PrimaryColumn } from 'typeorm';
@Entity('system_settings')
export class SystemSetting {
  @PrimaryColumn({ type: 'varchar', length: 80 }) key!: string;
  @Column({ type: 'jsonb' }) value!: { time?: string; daysBefore?: number[] };
}
