import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderEmail } from '../src/services/notifications/email.js';
if (process.env.NODE_ENV === 'production') throw new Error('Email preview is development-only');
const directory = '/tmp/panda-tasker-email-preview';
await mkdir(directory, { recursive: true });
for (const language of ['en', 'it'] as const) {
  for (const kind of ['task_created', 'assigned', 'reminder'] as const) {
    const email = renderEmail({
      kind,
      language,
      title: 'E2E Release plan <review> & approval',
      taskId: 'preview-task',
      taskCode: 'PTS-123',
      dueDate: '2026-11-01',
      publicUrl: 'http://127.0.0.1:4300',
    });
    const path = join(directory, `${kind}-${language}.html`);
    await writeFile(path, email.html, { mode: 0o600 });
    process.stdout.write(`${path}\n`);
  }
}
