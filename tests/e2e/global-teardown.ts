import { rm } from 'node:fs/promises';
import { request } from '@playwright/test';
import { authHeaders } from './auth-fixture';
export default async function teardown() {
  const api = await request.newContext({
    baseURL: `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}`,
    extraHTTPHeaders: await authHeaders(),
  });
  try {
    const response = await api.get('/api/projects');
    if (!response.ok()) throw new Error(`E2E cleanup failed: ${response.status()}`);
    const projects = (await response.json()) as { id: string; name: string }[];
    for (const p of projects.filter((p) => p.name.startsWith('E2E '))) {
      if (!(await api.post(`/api/projects/${p.id}/archive`)).ok())
        throw new Error(`Cannot archive E2E project ${p.id}`);
    }
    const remaining = (
      (await (await api.get('/api/projects')).json()) as { name: string }[]
    ).filter((p) => p.name.startsWith('E2E '));
    console.log(`active_e2e_projects = ${remaining.length}`);
    if (remaining.length) throw new Error('Active E2E projects remain');
  } finally {
    await api.dispose();
    if (process.env.PT_E2E_KEYS_FILE) await rm(process.env.PT_E2E_KEYS_FILE, { force: true });
  }
}
