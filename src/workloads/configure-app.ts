import morgan from 'morgan';
import { LoggingExceptionFilter } from '../utils/logging-exception.filter.js';
import { RequestMethod, ValidationPipe, type ValidationError } from '@nestjs/common';
import { json } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppBadRequestException } from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { attachmentMaxBytes } from '../services/storage/storage-provider.js';

function flatten(errors: ValidationError[], parent = ''): string[] {
  return errors.flatMap((error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {}).map((message) => `${path}: ${message}`);
    return [...own, ...flatten(error.children ?? [], path)];
  });
}

// Shared by the HTTP bootstrap and the integration tests.
export function configureApp(app: NestExpressApplication): void {
  app.set('trust proxy', true);
  app.use(
    morgan('combined', {
      skip: (req) => process.env.NODE_ENV === 'development' && req.url === '/api/health',
    })
  );
  app.useGlobalFilters(new LoggingExceptionFilter());
  app.setGlobalPrefix('api', { exclude: [{ path: 'mcp', method: RequestMethod.ALL }] });
  // MCP attachments are encoded as base64, so allow their transport overhead only on /mcp.
  const mcpJsonLimit = Math.ceil(attachmentMaxBytes() / 3) * 4 + 64 * 1024;
  app.use('/mcp', json({ limit: mcpJsonLimit }));
  app.useBodyParser('json', { limit: '2mb' });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) =>
        new AppBadRequestException(ErrorCode.VALIDATION_FAILED, 'Invalid request', {
          errors: flatten(errors),
        }),
    })
  );
}
