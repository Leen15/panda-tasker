import { intlLocale, t } from '@/lib/i18n';
import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { keys, refreshTaskSearch } from '@/lib/query-client';
import type { TaskComment, TaskDetail } from '@/lib/types';
import { QueryError, Loading } from '../shared/feedback';
import { timestamp, useRefreshTask } from './detail-cache';
import { RichTextEditor } from './rich-text-editor';

const ACTIVITY_LABELS: Record<string, string> = {
  get task_created() {
    return t('activity.task_created');
  },
  get task_duplicated() {
    return t('activity.task_duplicated');
  },
  get title_changed() {
    return t('activity.title_changed');
  },
  get description_changed() {
    return t('activity.description_changed');
  },
  get status_changed() {
    return t('activity.status_changed');
  },
  get dates_changed() {
    return t('activity.dates_changed');
  },
  get field_changed() {
    return t('activity.field_changed');
  },
  get tags_changed() {
    return t('activity.tags_changed');
  },
  get assignees_changed() {
    return t('activity.assignees_changed');
  },
  get moved() {
    return t('activity.moved');
  },
  get archived() {
    return t('activity.archived');
  },
  get unarchived() {
    return t('activity.unarchived');
  },
  get attachment_added() {
    return t('activity.attachment_added');
  },
  get attachment_removed() {
    return t('activity.attachment_removed');
  },
};
function CommentEntry({
  comment,
  actor,
  onUpdate,
  onDelete,
  disabled,
}: {
  comment: TaskComment;
  actor?: string;
  onUpdate: (id: string, body: string) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
  disabled: boolean;
}) {
  const [isEditing, setEditing] = useState(false);
  const [body, setBody] = useState(comment.body);
  const [isDeleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  return (
    <article data-comment-id={comment.id} className="rounded-lg border bg-background p-3">
      <div className="mb-2 flex items-center gap-2 text-xs">
        <MessageSquare className="size-3.5 text-primary" />
        <strong>{comment.authorName ?? comment.author}</strong>
        <time className="text-muted-foreground" dateTime={comment.createdAt}>
          {timestamp(comment.createdAt)}
          {comment.editedAt && t('edited')}
        </time>
        {actor === comment.author && (
          <div className="ml-auto flex">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('m334')}
              disabled={disabled}
              onClick={() => {
                setBody(comment.body);
                setEditing(true);
              }}
            >
              <Pencil className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('m335')}
              disabled={disabled}
              onClick={() => setDeleting(true)}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        )}
      </div>
      {isEditing ? (
        <>
          <RichTextEditor label={t('m334')} value={body} onChange={setBody} disabled={disabled} />
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => {
                setError('');
                void onUpdate(comment.id, body)
                  .then(() => setEditing(false))
                  .catch(() => setError(t('m336')));
              }}
            >
              {t('m337')}{' '}
            </Button>
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setEditing(false)}>
              {t('m086')}{' '}
            </Button>
          </div>
        </>
      ) : (
        <div className="rich-text text-sm" dangerouslySetInnerHTML={{ __html: comment.body }} />
      )}
      {isDeleting && (
        <div className="mt-2 flex items-center gap-2 text-xs">
          <span>{t('m338')}</span>
          <Button
            size="sm"
            variant="destructive"
            disabled={disabled}
            onClick={() => {
              setError('');
              void onDelete(comment.id).catch(() => setError(t('m284')));
            }}
          >
            {t('m339')}{' '}
          </Button>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => setDeleting(false)}>
            {t('m086')}{' '}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </article>
  );
}
export function TaskTimeline({ task }: { task: TaskDetail }) {
  const client = useQueryClient();
  const comments = useQuery({
    queryKey: keys.comments(task.id),
    queryFn: () => api.comments(task.id),
  });
  const activity = useQuery({
    queryKey: keys.activity(task.id),
    queryFn: () => api.activity(task.id),
  });
  const context = useQuery({ queryKey: ['context'], queryFn: api.context });
  const [body, setBody] = useState('');
  const [isComposing, setComposing] = useState(false);
  const hasBody = !!body
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();
  const refresh = useRefreshTask(task);
  const mutation = useMutation({
    mutationFn: async (
      action:
        { type: 'create' | 'update'; body: string; id?: string } | { type: 'delete'; id: string }
    ) => {
      if (action.type === 'delete') await api.deleteComment(action.id);
      else if (action.type === 'update') await api.updateComment(action.id!, action.body);
      else await api.createComment(task.id, action.body);
      void refreshTaskSearch(client);
      await client.invalidateQueries({ queryKey: keys.comments(task.id) });
      await refresh();
    },
  });
  const entries = [
    ...(comments.data ?? []).map((entry) => ({ kind: 'comment' as const, entry })),
    ...(activity.data ?? []).map((entry) => ({ kind: 'activity' as const, entry })),
  ].sort(
    (a, b) =>
      a.entry.createdAt.localeCompare(b.entry.createdAt) || a.entry.id.localeCompare(b.entry.id)
  );
  return (
    <section aria-label={t('m340')} className="task-timeline flex h-full min-h-0 flex-col">
      <h2 className="flex shrink-0 items-center gap-2 border-b px-4 py-4 text-sm font-semibold">
        <Activity className="size-4" />
        {t('m340')}{' '}
      </h2>
      {(comments.isPending || activity.isPending) && <Loading />}
      {(comments.isError || activity.isError) && (
        <QueryError
          retry={() => {
            void comments.refetch();
            void activity.refetch();
          }}
        />
      )}
      <div className="timeline-entries min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {entries.map(({ kind, entry }, index) => (
          <Fragment key={entry.id}>
            {(index === 0 ||
              new Date(entries[index - 1].entry.createdAt).toDateString() !==
                new Date(entry.createdAt).toDateString()) && (
              <div
                data-testid="timeline-day"
                className="flex items-center gap-2 py-2 text-[10px] text-muted-foreground"
              >
                <span className="h-px flex-1 bg-border" />
                <time dateTime={entry.createdAt.slice(0, 10)}>
                  {new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'long' }).format(
                    new Date(entry.createdAt)
                  )}
                </time>
                <span className="h-px flex-1 bg-border" />
              </div>
            )}
            {kind === 'comment' && 'body' in entry ? (
              <CommentEntry
                key={entry.id}
                comment={entry}
                actor={context.data?.actor}
                disabled={mutation.isPending}
                onUpdate={(id, body) => mutation.mutateAsync({ type: 'update', id, body })}
                onDelete={(id) => mutation.mutateAsync({ type: 'delete', id })}
              />
            ) : 'payload' in entry ? (
              <div key={entry.id} className="flex gap-3 py-1 text-xs text-muted-foreground">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/40" />
                <p>
                  <span className="font-medium text-foreground">{entry.actor}</span>{' '}
                  {entry.origin === 'import' && entry.payload.message === 'Imported from ClickUp'
                    ? t('activity.imported')
                    : entry.payload.parent
                      ? t('parentChanged')
                      : (ACTIVITY_LABELS[entry.type] ?? entry.type)}
                  {typeof entry.payload.name === 'string' && (
                    <span>
                      {' '}
                      {t('m075')} {entry.payload.name}
                    </span>
                  )}
                  {entry.origin !== 'user' && (
                    <span>
                      {' '}
                      {t('m075')} {entry.origin}
                    </span>
                  )}
                  <time dateTime={entry.createdAt} className="mt-1 block text-[11px]">
                    {timestamp(entry.createdAt)}
                  </time>
                </p>
              </div>
            ) : null}
          </Fragment>
        ))}
      </div>
      <div
        className="comment-composer max-h-[50%] shrink-0 space-y-2 overflow-y-auto border-t bg-background p-3"
        onBlur={(event) => {
          if (
            !event.currentTarget.contains(event.relatedTarget) &&
            !(
              event.relatedTarget instanceof Element &&
              event.relatedTarget.closest('[data-slot="select-content"]')
            ) &&
            !hasBody
          )
            setComposing(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (!hasBody) setComposing(false);
          }
        }}
      >
        {isComposing ? (
          <>
            <RichTextEditor
              autoFocus
              value={body}
              onChange={setBody}
              label={t('m341')}
              disabled={mutation.isPending}
            />
            <div className="flex justify-end">
              <Button
                size="sm"
                disabled={mutation.isPending || !body.replace(/<[^>]*>/g, '').trim()}
                onClick={() => {
                  void mutation
                    .mutateAsync({ type: 'create', body })
                    .then(() => {
                      setBody('');
                      setComposing(false);
                    })
                    .catch(() => {});
                }}
              >
                <MessageSquare />
                {t('m342')}{' '}
              </Button>
            </div>
          </>
        ) : (
          <Input
            aria-label={t('writeComment')}
            placeholder={t('writeComment')}
            className="h-9 text-xs"
            onFocus={() => setComposing(true)}
          />
        )}
      </div>
    </section>
  );
}
