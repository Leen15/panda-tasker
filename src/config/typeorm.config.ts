import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DataSourceOptions } from 'typeorm';
import { ENTITIES } from '../models/index.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

const root = dirname(fileURLToPath(import.meta.url));

export function buildDataSourceOptions(
  database = process.env.POSTGRES_DB ?? 'panda_tasker'
): DataSourceOptions {
  return {
    type: 'postgres',
    host: process.env.POSTGRES_HOST ?? 'localhost',
    port: Number(process.env.POSTGRES_PORT ?? 5432),
    username: process.env.POSTGRES_USER ?? 'postgres',
    password: process.env.POSTGRES_PASSWORD ?? 'postgres',
    database,
    entities: ENTITIES,
    migrations: [join(root, '..', 'migrations', '*.{ts,js}')],
    namingStrategy: new SnakeNamingStrategy(),
    synchronize: false,
    migrationsRun: false,
    logging: process.env.DATABASE_LOGGING === 'true',
    ssl: process.env.POSTGRES_SKIP_SSL === 'true' ? false : { rejectUnauthorized: true },
  };
}
