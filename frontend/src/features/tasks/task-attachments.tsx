import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { intlLocale, t } from '@/lib/i18n';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Paperclip, Trash2, Upload, FileText, FileArchive, File } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import type { TaskDetail, TaskAttachment } from '@/lib/types';
import { Loading, QueryError } from '../shared/feedback';
import { timestamp, useRefreshTask } from './detail-cache';

function sizeLabel(bytes: string) {
  const size = Number(bytes);
  if (size < 1024)
    return new Intl.NumberFormat(intlLocale(), {
      style: 'unit',
      unit: 'byte',
      unitDisplay: 'short',
    }).format(size);
  if (size < 1024 * 1024)
    return new Intl.NumberFormat(intlLocale(), {
      maximumFractionDigits: 1,
      style: 'unit',
      unit: 'kilobyte',
      unitDisplay: 'short',
    }).format(size / 1024);
  return new Intl.NumberFormat(intlLocale(), {
    maximumFractionDigits: 1,
    style: 'unit',
    unit: 'megabyte',
    unitDisplay: 'short',
  }).format(size / (1024 * 1024));
}
export function TaskAttachments({ task }: { task: TaskDetail }) {
  const client = useQueryClient();
  const attachments = useQuery({
    queryKey: keys.attachments(task.id),
    queryFn: () => api.attachments(task.id),
  });
  const refresh = useRefreshTask(task);
  const input = useRef<HTMLInputElement>(null);
  const [isOver, setOver] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<TaskAttachment | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async (action: { files: File[] } | { id: string }) => {
      try {
        if ('files' in action) {
          for (const file of action.files) await api.uploadAttachment(task.id, file);
        } else {
          await api.deleteAttachment(action.id);
          setDeletingId(null);
        }
      } finally {
        await client.invalidateQueries({ queryKey: keys.attachments(task.id) });
        await refresh();
      }
    },
  });
  const upload = (files: File[]) => {
    if (!files.length || mutation.isPending) return;
    setError('');
    void mutation
      .mutateAsync({ files })
      .catch((error: unknown) => setError(error instanceof Error ? error.message : t('m276')));
  };
  return (
    <section aria-label={t('m277')} className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Paperclip className="size-4" />
          {t('m277')} <span className="text-muted-foreground">{attachments.data?.length ?? 0}</span>
        </h2>
        <Button
          size="sm"
          variant="outline"
          disabled={mutation.isPending}
          onClick={() => input.current?.click()}
        >
          <Upload />
          {t('m278')}{' '}
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        className="sr-only"
        aria-label={t('m279')}
        disabled={mutation.isPending}
        onChange={(event) => {
          upload(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <div
        data-testid="attachment-dropzone"
        className={`rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground ${isOver ? 'border-primary bg-accent' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          upload(Array.from(event.dataTransfer.files));
        }}
      >
        {mutation.isPending ? <span role="status">{t('m280')}</span> : t('m281')}
      </div>
      {attachments.isPending && <Loading />}
      {attachments.isError && <QueryError retry={attachments.refetch} />}
      <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {attachments.data?.map((file) => {
          const isImage = [
            'image/png',
            'image/jpeg',
            'image/gif',
            'image/webp',
            'image/avif',
            'image/bmp',
          ].includes(file.mimeType);
          const isPdf = file.mimeType === 'application/pdf';
          const Icon =
            isPdf || file.mimeType.startsWith('text/')
              ? FileText
              : /zip|compressed|tar/.test(file.mimeType)
                ? FileArchive
                : File;
          return (
            <li key={file.id} className="rounded-lg border bg-muted/20 p-3">
              <div className="flex items-center gap-2">
                {isImage ? (
                  <button
                    className="shrink-0 overflow-hidden rounded focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={t('previewAttachment', { name: file.originalName })}
                    onClick={() => setPreview(file)}
                  >
                    <img
                      loading="lazy"
                      src={`/api/attachments/${file.id}/download?inline=true`}
                      alt={file.originalName}
                      className="size-14 object-cover"
                    />
                  </button>
                ) : isPdf ? (
                  <a
                    href={`/api/attachments/${file.id}/download?inline=true`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('previewAttachment', { name: file.originalName })}
                  >
                    <Icon className="size-5 text-muted-foreground" />
                  </a>
                ) : (
                  <Icon className="size-5 shrink-0 text-muted-foreground" />
                )}
                <div className="min-w-0 flex-1">
                  {isPdf ? (
                    <a
                      className="block truncate text-sm hover:underline"
                      href={`/api/attachments/${file.id}/download?inline=true`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {file.originalName}
                    </a>
                  ) : (
                    <p className="truncate text-sm">{file.originalName}</p>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    {sizeLabel(file.sizeBytes)} {t('m075')} {timestamp(file.createdAt)}
                  </p>
                </div>
                <Button asChild variant="ghost" size="icon-sm">
                  <a
                    href={`/api/attachments/${file.id}/download`}
                    download
                    aria-label={t('m282', { v0: file.originalName })}
                  >
                    <Download className="size-4" />
                  </a>
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('m283', { v0: file.originalName })}
                  disabled={mutation.isPending}
                  onClick={() => setDeletingId(file.id)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
              {deletingId === file.id && (
                <div className="mt-2 flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={mutation.isPending}
                    onClick={() => setDeletingId(null)}
                  >
                    {t('m086')}{' '}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={mutation.isPending}
                    onClick={() => {
                      setError('');
                      void mutation.mutateAsync({ id: file.id }).catch(() => setError(t('m284')));
                    }}
                  >
                    {t('m285')}{' '}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Dialog
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="max-w-[min(1100px,95vw)] sm:max-w-[min(1100px,95vw)]">
          <DialogTitle className="pr-6 text-sm">{preview?.originalName}</DialogTitle>
          <DialogDescription className="sr-only">
            {preview ? t('previewAttachment', { name: preview.originalName }) : ''}
          </DialogDescription>
          {preview && (
            <img
              src={`/api/attachments/${preview.id}/download?inline=true`}
              alt={preview.originalName}
              className="mx-auto max-h-[75dvh] max-w-full object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
