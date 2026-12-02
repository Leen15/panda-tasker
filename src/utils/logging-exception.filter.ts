import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppException } from './app-exception.js';
import { requestPath } from './request-path.js';

@Catch()
export class LoggingExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(LoggingExceptionFilter.name);
  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const code = error instanceof AppException ? error.errorCode : `HTTP_${status}`;
    const message = `${request.method} ${requestPath(request)} ${status} ${code}`;
    // Error messages, causes and SQL/SMTP exceptions can contain credentials or bodies.
    if (status >= 500) this.logger.error(message);
    else this.logger.warn(message);
    if (response.headersSent) {
      response.end();
      return;
    }
    if (!(error instanceof HttpException)) {
      response.status(500).json({ statusCode: 500, message: 'Internal server error' });
      return;
    }
    const body = error.getResponse();
    response
      .status(status)
      .json(typeof body === 'string' ? { statusCode: status, message: body } : body);
  }
}
