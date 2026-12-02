import type { Request } from 'express';

export function requestPath(request: Request): string {
  // Prefer the route template; never include query strings or headers.
  const route = request.route as { path?: unknown } | undefined;
  return (typeof route?.path === 'string' ? route.path : request.path).replace(/[\r\n]/g, '');
}
