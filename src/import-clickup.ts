import 'reflect-metadata';
import { actorContext, localActor } from './utils/actor.js';
import { User } from './models/user.entity.js';
import { DataSource } from 'typeorm';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { ClickupClient, parseClickupJson } from './services/clickup/client.js';
import { parseImportConfig } from './services/clickup/config.js';
import { fixtureFetch } from './services/clickup/fixtures.js';
import { createReport } from './services/clickup/mapping.js';
import type { JsonObject } from './services/clickup/types.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      config: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      fixtures: { type: 'string' },
      report: { type: 'string' },
    },
    strict: true,
  });
  if (!values.config)
    throw new Error(
      'Usage: npm run import:clickup -- --config <file> [--dry-run] [--report <file>] [--fixtures <file>]'
    );
  if (values.fixtures && !values['dry-run'])
    throw new Error('--fixtures is allowed only with --dry-run');
  const config = parseImportConfig(JSON.parse(await readFile(values.config, 'utf8')));
  const client = values.fixtures
    ? new ClickupClient(
        'offline-fixture',
        fixtureFetch(parseClickupJson(await readFile(values.fixtures, 'utf8')) as JsonObject)
      )
    : new ClickupClient(process.env.CLICKUP_API_TOKEN ?? '');
  const snapshot = await client.snapshot(config);
  let report = createReport(config, snapshot, true);
  if (!values['dry-run']) {
    // CLI imports never run email delivery, even if SMTP is enabled for the API.
    process.env.NOTIFICATIONS_ENABLED = 'false';
    // Do not initialize PostgreSQL or storage at all during a dry run.
    const [{ NestFactory }, { AppModule }, { ClickupImportService }, { AuthService }] =
      await Promise.all([
        import('@nestjs/core'),
        import('./modules/app.module.js'),
        import('./services/clickup/import.service.js'),
        import('./services/auth.service.js'),
      ]);
    const app = await NestFactory.createApplicationContext(AppModule, {
      logger: ['error', 'warn'],
    });
    try {
      if (app.get(AuthService).mode === 'oauth') {
        const user = await app.get(DataSource).manager.findOneBy(User, {
          email: (process.env.IMPORT_USER_EMAIL ?? '').trim().toLowerCase(),
          isActive: true,
          isAdmin: true,
        });
        if (!user)
          throw new Error('IMPORT_USER_EMAIL must identify an existing active administrator');
        report = await actorContext.run(
          { ...localActor(), name: user.email, userId: user.id },
          () => app.get(ClickupImportService).apply(config, snapshot, client)
        );
      } else report = await app.get(ClickupImportService).apply(config, snapshot, client);
    } finally {
      await app.close();
    }
  }
  const encoded = JSON.stringify(report, null, 2) + '\n';
  if (values.report) await writeFile(values.report, encoded, { mode: 0o600 });
  process.stdout.write(encoded);
}
main().catch((error: unknown) => {
  process.stderr.write(
    `ClickUp import failed: ${error instanceof Error ? error.message : 'Unknown error'}\nResume with the same config after correcting the cause.\n`
  );
  process.exitCode = 1;
});
