import 'dotenv/config';
import 'reflect-metadata';
import { Logger, type LogLevel } from '@nestjs/common';

const logger = new Logger('Bootstrap');
const levels: Record<string, LogLevel[]> = {
  silent: [],
  error: ['error'],
  warn: ['error', 'warn'],
  info: ['error', 'warn', 'log'],
  debug: ['error', 'warn', 'log', 'debug'],
  verbose: ['error', 'warn', 'log', 'debug', 'verbose'],
};
Logger.overrideLogger(levels[process.env.LOG_LEVEL ?? 'info'] ?? levels.info);

async function startApplication(): Promise<void> {
  const workload = process.env.WORKLOAD;
  switch (workload) {
    case 'api-gateway': {
      const { default: bootstrap } = await import('./workloads/apiGateway.js');
      await bootstrap();
      break;
    }
    default:
      throw new Error(`Unknown or missing WORKLOAD: ${workload ?? 'undefined'}`);
  }
}

startApplication().catch((error: unknown) => {
  // ESM loaders (including ts-node/esm) may throw diagnostic objects with a
  // null prototype. String(error) can throw and hide the original failure.
  if (error instanceof Error) {
    logger.error('Unable to bootstrap Panda Tasker', error.stack ?? error.message);
  } else {
    console.error('Unable to bootstrap Panda Tasker (non-Error thrown):');
    console.dir(error, { depth: 6, showHidden: true });
  }
  process.exitCode = 1;
});
