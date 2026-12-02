import { t } from '@/lib/i18n';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import type { TaskList } from '@/lib/types';
import { getDescriptionDraft } from './description-draft';
import { RichTextEditor } from '../tasks/rich-text-editor';

export function DescriptionEditor({
  listId,
  description,
  onSave,
  initiallyEditing = false,
}: {
  listId: string;
  description: string;
  onSave: (html: string) => Promise<TaskList>;
  initiallyEditing?: boolean;
}) {
  const [draft] = useState(() => getDescriptionDraft(listId, description));
  const snapshot = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  const [isEditing, setEditing] = useState(initiallyEditing || snapshot.state !== 'saved');
  const [isExpanded, setExpanded] = useState(false);
  const [isLong, setLong] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const saveHandler = useRef(onSave);
  useEffect(() => {
    saveHandler.current = onSave;
  }, [onSave]);
  useEffect(
    () => () => {
      void draft.flush((html) => saveHandler.current(html));
    },
    [draft]
  );
  useEffect(() => {
    const element = preview.current;
    if (!element) return;
    const measure = () => setLong(element.scrollHeight > 76);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [isEditing, snapshot.html]);
  const finish = async () => {
    await draft.flush((html) => saveHandler.current(html));
    if (draft.getSnapshot().state === 'saved') setEditing(false);
  };
  const isEmpty = !snapshot.html.replace(/<[^>]*>/g, '').trim();
  if (isEmpty && !isEditing && snapshot.state === 'saved') return null;
  return (
    <div className="description-editor group/description mb-3 max-w-3xl">
      {isEditing ? (
        <div
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) void finish();
          }}
          onKeyDownCapture={(event) => {
            if (
              event.key === 'Escape' &&
              (!(event.target instanceof Element) || !event.target.closest('[data-link-form]'))
            ) {
              event.preventDefault();
              event.stopPropagation();
              void finish();
            }
          }}
        >
          <RichTextEditor
            autoFocus
            value={snapshot.html}
            label={t('m043')}
            onChange={(html) => draft.update(html, (value) => saveHandler.current(value))}
          />
        </div>
      ) : (
        <>
          <div
            role="button"
            tabIndex={0}
            aria-label={isEmpty ? t('m044') : t('m045')}
            className="rounded px-2 py-1 outline-none hover:bg-accent/30 focus-visible:ring-1 focus-visible:ring-ring"
            onClick={(event) => {
              if (!(event.target instanceof Element) || !event.target.closest('a'))
                setEditing(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setEditing(true);
              }
            }}
          >
            {isEmpty ? (
              <span className="text-xs text-muted-foreground opacity-0 group-hover/description:opacity-100 group-focus-within/description:opacity-100">
                {t('m044')}{' '}
              </span>
            ) : (
              <div
                ref={preview}
                className={`rich-text text-muted-foreground text-xs [&_input]:pointer-events-none ${isExpanded ? '' : 'max-h-[76px] overflow-hidden'}`}
                dangerouslySetInnerHTML={{ __html: snapshot.html }}
              />
            )}
          </div>
          {!isEmpty && isLong && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs text-muted-foreground"
              onClick={() => setExpanded(!isExpanded)}
            >
              {isExpanded ? t('m046') : t('m047')}
            </Button>
          )}
        </>
      )}
      {(isEditing || snapshot.state !== 'saved') && (
        <div className="mt-1 flex items-center gap-2 px-2 text-[11px] text-muted-foreground">
          <span role="status">
            {snapshot.state === 'saved'
              ? t('m048')
              : snapshot.state === 'dirty'
                ? t('m049')
                : snapshot.state === 'saving'
                  ? t('m050')
                  : t('m051')}
          </span>
          {snapshot.state === 'error' && (
            <Button size="sm" variant="outline" onClick={() => void finish()}>
              {t('m052')}{' '}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
