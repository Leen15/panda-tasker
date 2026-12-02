import { setTimeout as delay } from 'node:timers/promises';
import type {
  ClickupComment,
  ClickupField,
  ClickupList,
  ClickupTask,
  ClickupViewsResponse,
  ImportConfig,
  ImportSnapshot,
  JsonObject,
} from './types.js';

// Node 22 exposes the original numeric token to the reviver, before IEEE-754 rounding.
export function parseClickupJson(text: string): unknown {
  return JSON.parse(text, (key: string, value: unknown, context?: { source?: string }): unknown => {
    if (
      typeof value === 'number' &&
      (key === 'value' || key === 'orderindex' || (key === 'id' && !Number.isSafeInteger(value)))
    ) {
      if (!context?.source) throw new Error('Lossless ClickUp JSON parsing requires Node 22');
      return context.source;
    }
    return value;
  });
}

export class ClickupClient {
  private resumeAt = 0;
  constructor(
    private readonly token: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly wait: (ms: number) => Promise<unknown> = delay,
    private readonly baseUrl = 'https://api.clickup.com/api/v2'
  ) {
    if (!token) throw new Error('CLICKUP_API_TOKEN is required');
  }
  async get<T>(path: string): Promise<T> {
    for (let attempt = 0; attempt < 6; attempt++) {
      await this.wait(Math.max(0, this.resumeAt - Date.now()));
      const response = await this.fetcher(`${this.baseUrl}${path}`, {
        headers: { Authorization: this.token, Accept: 'application/json' },
        signal: AbortSignal.timeout(30000),
      });
      const reset = Number(response.headers.get('X-RateLimit-Reset')) * 1000;
      if (response.status === 429 || response.headers.get('X-RateLimit-Remaining') === '0') {
        const retry = response.headers.get('Retry-After');
        const retryMs = retry
          ? /^\d+(\.\d+)?$/.test(retry)
            ? Number(retry) * 1000
            : Date.parse(retry) - Date.now()
          : 0;
        this.resumeAt =
          Date.now() +
          Math.max(
            1000 * 2 ** attempt,
            Number.isFinite(reset) ? reset - Date.now() : 0,
            Number.isFinite(retryMs) ? retryMs : 0
          );
      }
      if (response.status === 429 || response.status >= 500) {
        await response.body?.cancel();
        if (response.status >= 500) this.resumeAt = Date.now() + 1000 * 2 ** attempt;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`ClickUp GET ${path.split('?')[0]} failed (${response.status})`);
      }
      return parseClickupJson(await response.text()) as T;
    }
    throw new Error(`ClickUp retry limit reached for ${path.split('?')[0]}`);
  }

  async comments(taskId: string): Promise<ClickupComment[]> {
    const result: ClickupComment[] = [];
    const seen = new Set<string>();
    let cursor = '';
    for (;;) {
      const page = await this.get<{ comments: ClickupComment[] }>(
        `/task/${encodeURIComponent(taskId)}/comment${cursor}`
      );
      if (!Array.isArray(page.comments)) throw new Error('Invalid ClickUp comments response');
      const fresh = page.comments.filter((comment) => !seen.has(comment.id));
      if (page.comments.length && !fresh.length)
        throw new Error('ClickUp comments pagination did not advance');
      for (const comment of fresh) {
        seen.add(comment.id);
        result.push(comment);
      }
      if (page.comments.length < 25) return result;
      const last = page.comments.at(-1)!;
      cursor = `?start=${encodeURIComponent(last.date)}&start_id=${encodeURIComponent(last.id)}`;
    }
  }

  async snapshot(config: ImportConfig): Promise<ImportSnapshot> {
    const snapshot: ImportSnapshot = {
      hierarchy: { spaces: [], folders: [], lists: [] },
      lists: [],
    };
    const discovered = new Map<string, ClickupList>();
    for (const archived of [false, true]) {
      const { spaces } = await this.get<{ spaces: JsonObject[] }>(
        `/team/${config.workspaceId}/space?archived=${archived}`
      );
      for (const space of spaces)
        if (!snapshot.hierarchy.spaces.some((entry) => entry.id === space.id))
          snapshot.hierarchy.spaces.push(space);
    }
    for (const space of snapshot.hierarchy.spaces) {
      for (const archived of [false, true]) {
        const { folders } = await this.get<{ folders: JsonObject[] }>(
          `/space/${space.id}/folder?archived=${archived}`
        );
        for (const folder of folders) {
          if (!snapshot.hierarchy.folders.some((entry) => entry.id === folder.id))
            snapshot.hierarchy.folders.push(folder);
        }
        const { lists } = await this.get<{ lists: ClickupList[] }>(
          `/space/${space.id}/list?archived=${archived}`
        );
        for (const list of lists) discovered.set(list.id, list);
      }
    }
    for (const folder of snapshot.hierarchy.folders) {
      for (const archived of [false, true]) {
        const { lists } = await this.get<{ lists: ClickupList[] }>(
          `/folder/${folder.id}/list?archived=${archived}`
        );
        for (const list of lists) discovered.set(list.id, list);
      }
    }
    snapshot.hierarchy.lists = [...discovered.values()];
    for (const mapping of config.lists) {
      if (!discovered.has(mapping.sourceListId))
        throw new Error(
          `List ${mapping.sourceListId} does not belong to workspace ${config.workspaceId}`
        );
      const source = await this.get<ClickupList>(`/list/${mapping.sourceListId}`);
      const { fields } = await this.get<{ fields: ClickupField[] }>(
        `/list/${mapping.sourceListId}/field`
      );
      const response = await this.get<ClickupViewsResponse>(`/list/${mapping.sourceListId}/view`);
      const chosen =
        response.required_views?.list ?? response.views?.find((view) => view.type === 'list');
      const view = chosen
        ? {
            columns: {
              fields: chosen.columns?.fields?.map((column) => ({
                field: column.field,
                idx: column.idx,
                width: column.width,
                hidden: column.hidden,
                calculation: column.calculation ? { func: column.calculation.func } : undefined,
              })),
            },
            grouping: { field: chosen.grouping?.field },
          }
        : null;
      const selected: ImportSnapshot['lists'][number] = {
        mapping,
        source,
        fields,
        view,
        tasks: [],
      };
      const seen = new Set<string>();
      for (const archived of [false, true]) {
        for (let page = 0; ; page++) {
          const response = await this.get<{ tasks: ClickupTask[]; last_page?: boolean }>(
            `/list/${source.id}/task?archived=${archived}&include_closed=true&subtasks=true&include_markdown_description=true&page=${page}`
          );
          if (!Array.isArray(response.tasks)) throw new Error('Invalid ClickUp tasks response');
          const fresh = response.tasks.filter((task) => !seen.has(task.id));
          if (page > 0 && response.tasks.length && !fresh.length)
            throw new Error('ClickUp tasks pagination did not advance');
          for (const item of fresh) {
            seen.add(item.id);
            const task = await this.get<ClickupTask>(
              `/task/${encodeURIComponent(item.id)}?include_markdown_description=true`
            );
            if (!task.id || task.id !== item.id || !task.name || !task.status)
              throw new Error('Invalid ClickUp task detail');
            selected.tasks.push({ task, comments: await this.comments(task.id) });
          }
          if (
            response.last_page === true ||
            response.tasks.length === 0 ||
            (response.last_page === undefined && response.tasks.length < 100)
          )
            break;
        }
      }
      snapshot.lists.push(selected);
    }
    return snapshot;
  }

  // Never forward the ClickUp API token to an attachment host or a redirect.
  async download(url: string): Promise<AsyncIterable<Uint8Array>> {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
      throw new Error('Attachment URL must use HTTPS');
    const allowed = (host: string) =>
      host === 'clickup.com' ||
      host.endsWith('.clickup.com') ||
      host === 'clickup-attachments.com' ||
      host.endsWith('.clickup-attachments.com') ||
      host.endsWith('.amazonaws.com');
    if (!allowed(parsed.hostname))
      throw new Error(`Unsupported attachment host: ${parsed.hostname}`);
    const response = await this.fetcher(parsed, {
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`Attachment download failed (${response.status})`);
    }
    return response.body as unknown as AsyncIterable<Uint8Array>;
  }
}
