import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../../src/config/typeorm.config.js';
import { assertTestDatabase, testDatabaseName, testDataSource } from './test-database.js';

export default async function setup(): Promise<void> {
  const database = testDatabaseName();
  process.env.POSTGRES_DB = database;
  const admin = new DataSource({
    ...buildDataSourceOptions('postgres'),
    entities: [],
    migrations: [],
  });
  await admin.initialize();
  try {
    const existing: { datname: string }[] = await admin.query(
      'SELECT datname FROM pg_database WHERE datname = $1',
      [database]
    );
    if (!existing.length) await admin.query(`CREATE DATABASE "${database}"`);
  } finally {
    await admin.destroy();
  }
  const dataSource = testDataSource();
  assertTestDatabase(dataSource);
  await dataSource.initialize();
  try {
    await dataSource.runMigrations({ transaction: 'all' });
  } finally {
    await dataSource.destroy();
  }
}
