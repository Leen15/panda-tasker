import {
  CanActivate,
  CallHandler,
  ExecutionContext,
  Injectable,
  Module,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { UserService } from '../../services/user.service.js';
import { actorContext } from '../../utils/actor.js';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService } from '../../services/auth.service.js';
import type { RequestWithActor } from '../../utils/actor.js';
import { HealthController } from '../../controllers/health.controller.js';

@Injectable()
class AuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UserService
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getClass() === HealthController) return true;
    const request = context.switchToHttp().getRequest<Request & RequestWithActor>();
    const assertions: string[] = [];
    if (this.auth.mode === 'oauth') {
      // Check the original header lines before Node merges or discards repeated values.
      for (let index = 0; index < request.rawHeaders.length; index += 2) {
        if (request.rawHeaders[index].toLowerCase() === this.auth.headerName) {
          assertions.push(request.rawHeaders[index + 1]);
        }
      }
    }
    request.actor = await this.users.login(await this.auth.authenticate(assertions));
    return true;
  }
}

@Injectable()
class ActorInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const actor = context.switchToHttp().getRequest<RequestWithActor>().actor;
    if (!actor) return next.handle();
    return new Observable((subscriber) =>
      actorContext.run(actor, () => {
        const subscription = next.handle().subscribe(subscriber);
        return () => subscription.unsubscribe();
      })
    );
  }
}
@Module({
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ActorInterceptor },
    AuthService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
