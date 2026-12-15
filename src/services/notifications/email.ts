import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NotificationKind } from '../../models/notification-delivery.entity.js';
export const LOGO_CID = 'panda-tasker-logo';
const LOGO_FILE = 'icon-192.png';
const CATALOG = {
  en: {
    task_created: 'New task in your project',
    assigned: 'A task was assigned to you',
    reminder: 'Task due date reminder',
    open: 'Open task',
    due: 'Due date',
    status: 'Status',
    today: 'Due today',
    tomorrow: 'Due tomorrow',
    inDays: (days: number) => `Due in ${days} days`,
    created: 'New task',
    assignedLabel: 'Assigned to you',
    reminderLabel: 'Reminder',
    footer: 'You receive this email because of your Panda Tasker notification settings.',
  },
  it: {
    task_created: 'Nuova attività nel tuo progetto',
    assigned: 'Ti è stata assegnata un’attività',
    reminder: 'Promemoria scadenza attività',
    open: 'Apri attività',
    due: 'Scadenza',
    status: 'Stato',
    today: 'Scade oggi',
    tomorrow: 'Scade domani',
    inDays: (days: number) => `Scade tra ${days} giorni`,
    created: 'Nuova attività',
    assignedLabel: 'Assegnata a te',
    reminderLabel: 'Promemoria',
    footer: 'Ricevi questa email in base alle tue impostazioni di notifica di Panda Tasker.',
  },
};
// Accent colour per kind, shown as the badge and the left border of the task card.
const ACCENT: Record<NotificationKind, string> = {
  task_created: '#4f46e5',
  assigned: '#4f46e5',
  reminder: '#d97706',
};
export const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
let logo: Buffer | null | undefined;
// The logo is read once from the built frontend (or its source in development). The public URL sits
// behind the identity proxy and most mail clients refuse SVG, so the PNG is attached inline instead.
export function loadLogo(): Buffer | null {
  if (logo !== undefined) return logo;
  for (const path of [
    join(process.cwd(), 'dist', 'frontend', LOGO_FILE),
    join(process.cwd(), 'frontend', 'public', LOGO_FILE),
  ]) {
    try {
      logo = readFileSync(path);
      return logo;
    } catch {
      /* Try the next location. */
    }
  }
  logo = null;
  return logo;
}
function subjectFor(
  input: { kind: NotificationKind; title: string; taskCode?: string; offset?: number | null },
  copy: (typeof CATALOG)['en']
) {
  if (input.kind === 'reminder' && input.offset != null) {
    const when =
      input.offset === 0
        ? copy.today
        : input.offset === 1
          ? copy.tomorrow
          : copy.inDays(input.offset);
    return `${when}: ${input.title}`;
  }
  if (input.kind === 'reminder')
    return input.taskCode ? `${copy.reminder}: ${input.title}` : copy.reminder;
  return `${input.kind === 'assigned' ? copy.assignedLabel : copy.created}: ${input.title}`;
}
export function renderEmail(input: {
  kind: NotificationKind;
  language: 'en' | 'it';
  title: string;
  taskId: string;
  taskCode?: string;
  dueDate?: string | null;
  // Days between the reminder and the due date; only set for reminders.
  offset?: number | null;
  projectName?: string | null;
  listName?: string | null;
  statusName?: string | null;
  publicUrl: string;
}) {
  const copy = CATALOG[input.language];
  const link = `${input.publicUrl.replace(/\/$/, '')}/tasks/${encodeURIComponent(input.taskCode ?? input.taskId)}`;
  const taskTitle = input.taskCode ? `[${input.taskCode}] ${input.title}` : input.title;
  const htmlTaskTitle = escapeHtml(taskTitle);
  const date = input.dueDate
    ? new Intl.DateTimeFormat(input.language === 'it' ? 'it-IT' : 'en-GB', {
        timeZone: 'UTC',
        dateStyle: 'long',
      }).format(new Date(`${input.dueDate}T12:00:00Z`))
    : '';
  const heading = copy[input.kind];
  const subject = subjectFor({ ...input, title: taskTitle }, copy);
  const accent = ACCENT[input.kind];
  const badge =
    input.kind === 'reminder'
      ? copy.reminderLabel
      : input.kind === 'assigned'
        ? copy.assignedLabel
        : copy.created;
  const breadcrumb = [input.projectName, input.listName].filter(Boolean).join(' › ');
  const hasLogo = loadLogo() !== null;
  // A due date that is today is highlighted in red, tomorrow in amber.
  const dueColor = input.offset === 0 ? '#dc2626' : input.offset === 1 ? '#d97706' : '#172033';
  const details = [
    date
      ? `<tr><td style="padding:4px 12px 4px 0;color:#64748b;font-size:14px">${escapeHtml(copy.due)}</td><td style="padding:4px 0;font-size:14px;font-weight:600;color:${dueColor}">${escapeHtml(date)}</td></tr>`
      : '',
    input.statusName
      ? `<tr><td style="padding:4px 12px 4px 0;color:#64748b;font-size:14px">${escapeHtml(copy.status)}</td><td style="padding:4px 0;font-size:14px;color:#172033">${escapeHtml(input.statusName)}</td></tr>`
      : '',
  ].join('');
  const header = `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:20px"><tr>${
    hasLogo
      ? `<td style="padding-right:10px"><img src="cid:${LOGO_CID}" width="32" height="32" alt="" style="display:block;border-radius:8px"></td>`
      : ''
  }<td style="font-size:16px;font-weight:700;color:#172033">Panda Tasker</td></tr></table>`;
  const html = `<!doctype html><html lang="${input.language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#172033"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${htmlTaskTitle}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px"><tr><td>${header}</td></tr><tr><td style="background:#ffffff;border:1px solid #e2e8f0;border-left:4px solid ${accent};border-radius:8px;padding:24px"><p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:${accent}">${escapeHtml(badge)}</p>${breadcrumb ? `<p style="margin:0 0 6px;font-size:13px;color:#64748b">${escapeHtml(breadcrumb)}</p>` : ''}<h1 style="margin:0 0 16px;font-size:20px;line-height:1.35;color:#172033">${htmlTaskTitle}</h1>${details ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:20px">${details}</table>` : ''}<a href="${escapeHtml(link)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 20px;border-radius:6px">${escapeHtml(copy.open)}</a></td></tr><tr><td style="padding:16px 4px 0;font-size:12px;line-height:1.5;color:#94a3b8">${escapeHtml(copy.footer)}</td></tr></table></td></tr></table></body></html>`;
  const text = [
    heading,
    breadcrumb,
    taskTitle,
    date ? `${copy.due}: ${date}` : '',
    input.statusName ? `${copy.status}: ${input.statusName}` : '',
    `${copy.open}: ${link}`,
  ]
    .filter(Boolean)
    .join('\n');
  const logoFile = loadLogo();
  return {
    subject,
    text,
    html,
    attachments: logoFile
      ? [
          {
            filename: LOGO_FILE,
            content: logoFile,
            contentType: 'image/png',
            cid: LOGO_CID,
            contentDisposition: 'inline' as const,
          },
        ]
      : [],
  };
}
