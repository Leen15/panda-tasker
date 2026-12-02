import type { JsonObject } from './types.js';

// Offline fixture transport for reproducible dry runs. Unknown routes fail closed.
export function fixtureFetch(routes: JsonObject): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const key = url.pathname.replace(/^\/api\/v2/, '') + url.search;
    if (!Object.hasOwn(routes, key)) throw new Error(`Missing ClickUp fixture: ${key}`);
    return new Response(JSON.stringify(routes[key]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
}
