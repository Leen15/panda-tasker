import { describe, expect, it } from 'vitest';
import { testDatabaseName } from '../setup/test-database.js';
import { useApp } from './helpers/app.js';

describe('Migrations', () => {
  const { dataSource } = useApp();

  it('has applied all migrations to the dedicated database during global setup', async () => {
    expect(dataSource().options.database).toBe(testDatabaseName());
    expect(await dataSource().showMigrations()).toBe(false);
    const applied: { name: string }[] = await dataSource().query('SELECT name FROM migrations');
    expect(applied.map((m) => m.name).sort()).toEqual(
      dataSource()
        .migrations.map((m) => m.name)
        .sort()
    );
    expect(applied.length).toBeGreaterThan(0);
  });
});
