import 'reflect-metadata';
import 'dotenv/config';
import { DataSource } from 'typeorm';
import { register } from 'node:module';
import { buildDataSourceOptions } from '../../src/config/typeorm.config.js';

// Match the app's dev loader for migrations loaded natively by TypeORM.
register('ts-node/esm', import.meta.url);

export function testDatabaseName(): string {
  const database = process.env.POSTGRES_TEST_DB ?? 'panda_tasker_test';
  // Refuse development/system databases even if an environment variable is misconfigured.
  if (!/^panda_tasker_test(?:_[a-z0-9_]+)?$/.test(database)) {
    throw new Error('POSTGRES_TEST_DB must be panda_tasker_test or panda_tasker_test_<suffix>');
  }
  return database;
}

export function testDataSource(): DataSource {
  return new DataSource(buildDataSourceOptions(testDatabaseName()));
}

export function assertTestDatabase(dataSource: DataSource): void {
  if (dataSource.options.database !== testDatabaseName()) {
    throw new Error('Refusing to mutate a database other than the dedicated test database');
  }
}
