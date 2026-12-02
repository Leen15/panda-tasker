import { AsyncLocalStorage } from 'node:async_hooks';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { ActivityOrigin } from '../models/task-activity.entity.js';

export const actorContext = new AsyncLocalStorage<Actor>();

export type Actor = {
  userId?: string;
  isAdmin?: boolean;
  name: string;
  email?: string;
  displayName?: string;
  origin: ActivityOrigin;
};

export type RequestWithActor = { actor?: Actor };

// Local development identity for AUTH_MODE=none.
export function localActor(): Actor {
  return { name: process.env.LOCAL_USER_NAME ?? 'Local user', origin: ActivityOrigin.USER };
}

export const CurrentActor = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Actor => {
    const request = context.switchToHttp().getRequest<RequestWithActor>();
    return request.actor ?? localActor();
  }
);
