import { HttpException, HttpStatus } from '@nestjs/common';
import type { ErrorCode } from './error-codes.js';

export type AppErrorBody = {
  statusCode: number;
  errorCode: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
};

export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    readonly errorCode: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>
  ) {
    super({ statusCode: status, errorCode, message, details } satisfies AppErrorBody, status);
  }
}

export class AppBadRequestException extends AppException {
  constructor(errorCode: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(HttpStatus.BAD_REQUEST, errorCode, message, details);
  }
}

export class AppNotFoundException extends AppException {
  constructor(errorCode: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(HttpStatus.NOT_FOUND, errorCode, message, details);
  }
}

export class AppConflictException extends AppException {
  constructor(errorCode: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(HttpStatus.CONFLICT, errorCode, message, details);
  }
}

export class AppForbiddenException extends AppException {
  constructor(errorCode: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(HttpStatus.FORBIDDEN, errorCode, message, details);
  }
}

export class AppUnauthorizedException extends AppException {
  constructor(errorCode: ErrorCode, message: string) {
    super(HttpStatus.UNAUTHORIZED, errorCode, message);
  }
}
