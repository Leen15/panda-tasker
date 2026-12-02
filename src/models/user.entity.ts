import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar', length: 160, unique: true }) email!: string;
  @Column({ type: 'varchar', length: 160 }) name!: string;
  @Column({ type: 'varchar', length: 16, default: 'assigned' }) taskEmailMode!:
    'off' | 'assigned' | 'all';
  @Column({ type: 'boolean', default: true }) dueReminders!: boolean;
  @Column({ type: 'varchar', length: 2, default: 'en' }) language!: 'en' | 'it';
  @Column({ type: 'boolean', default: false }) isAdmin!: boolean;
  @Column({ type: 'boolean', default: true }) isActive!: boolean;
  @Column({ type: 'timestamptz', nullable: true }) lastLoginAt!: Date | null;
}
