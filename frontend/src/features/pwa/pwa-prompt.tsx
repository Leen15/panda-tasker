import { t } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};
export function PwaPrompt() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [install, setInstall] = useState<InstallEvent | null>(null);
  const [isDismissed, setDismissed] = useState(
    () => localStorage.getItem('panda-install-dismissed') === 'true'
  );
  const [isUpdateDismissed, setUpdateDismissed] = useState(false);
  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault();
      setInstall(event as InstallEvent);
    };
    window.addEventListener('beforeinstallprompt', capture);
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((registration) => {
          if (registration.waiting) setWaiting(registration.waiting);
          registration.addEventListener('updatefound', () => {
            const worker = registration.installing;
            worker?.addEventListener('statechange', () => {
              if (worker.state === 'installed' && navigator.serviceWorker.controller)
                setWaiting(worker);
            });
          });
        })
        .catch(() => {});
    }
    return () => window.removeEventListener('beforeinstallprompt', capture);
  }, []);
  if ((waiting ? isUpdateDismissed : isDismissed) || (!waiting && !install)) return null;
  return (
    <div
      role="status"
      className="order-first flex shrink-0 flex-wrap items-center justify-center gap-2 border-b bg-background px-3 py-1"
    >
      <span className="text-xs">{waiting ? t('m166') : t('m167')}</span>
      <Button
        size="sm"
        onClick={() => {
          if (waiting) {
            navigator.serviceWorker.addEventListener(
              'controllerchange',
              () => window.location.reload(),
              { once: true }
            );
            waiting.postMessage({ type: 'SKIP_WAITING' });
          } else if (install)
            void install
              .prompt()
              .then(() => install.userChoice)
              .then(() => setInstall(null));
        }}
      >
        {waiting ? t('m168') : t('m169')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          if (waiting) {
            setUpdateDismissed(true);
            return;
          }
          localStorage.setItem('panda-install-dismissed', 'true');
          setDismissed(true);
        }}
      >
        {t('m170')}{' '}
      </Button>
    </div>
  );
}
