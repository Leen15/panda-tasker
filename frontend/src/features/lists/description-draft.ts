type Save = (html: string) => Promise<{ description: string }>;
type Snapshot = { html: string; state: 'saved' | 'dirty' | 'saving' | 'error' };
const DESCRIPTION_DRAFTS = new Map<string, ReturnType<typeof createDraft>>();

function createDraft(id: string, description: string) {
  let snapshot: Snapshot = { html: description, state: 'saved' };
  let savedHtml = description;
  let pendingHtml: string | null = null;
  let inFlightHtml: string | null = null;
  let inFlight: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const beforeUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = '';
  };
  const publish = (html: string, state: Snapshot['state']) => {
    snapshot = { html, state };
    // A draft can outlive its editor while saving or awaiting a retry on another route.
    if (state === 'saved') window.removeEventListener('beforeunload', beforeUnload);
    else window.addEventListener('beforeunload', beforeUnload);
    listeners.forEach((listener) => listener());
  };
  const dispose = () => {
    if (!listeners.size && !inFlight && snapshot.state === 'saved') DESCRIPTION_DRAFTS.delete(id);
  };
  const flush = (save: Save): Promise<void> => {
    clearTimeout(timer);
    if (inFlight) return inFlight;
    inFlight = (async () => {
      while (pendingHtml !== null) {
        const html = pendingHtml;
        pendingHtml = null;
        if (html === savedHtml) {
          publish(savedHtml, 'saved');
          continue;
        }
        inFlightHtml = html;
        publish(snapshot.html, 'saving');
        try {
          const response = await save(html);
          savedHtml = response.description;
          if (pendingHtml === null) publish(savedHtml, 'saved');
        } catch {
          // Retain the latest draft across navigation, including a failed final flush.
          pendingHtml ??= html;
          publish(snapshot.html, 'error');
          break;
        } finally {
          inFlightHtml = null;
        }
      }
    })().finally(() => {
      inFlight = undefined;
      dispose();
    });
    return inFlight;
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update: (html: string, save: Save) => {
      pendingHtml = html;
      publish(html, 'dirty');
      clearTimeout(timer);
      timer = setTimeout(() => void flush(save), 650);
    },
    cancel: () => {
      clearTimeout(timer);
      pendingHtml = null;
      const html = inFlightHtml ?? savedHtml;
      publish(html, inFlightHtml === null ? 'saved' : 'saving');
      return html;
    },
    flush,
  };
}

export function getDescriptionDraft(id: string, description: string) {
  let draft = DESCRIPTION_DRAFTS.get(id);
  if (!draft) {
    draft = createDraft(id, description);
    DESCRIPTION_DRAFTS.set(id, draft);
  }
  return draft;
}
