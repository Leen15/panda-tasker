import { t } from '@/lib/i18n';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
export function Loading() {
  return (
    <div role="status" className="text-muted-foreground flex items-center gap-2 p-8">
      <Loader2 className="size-4 animate-spin" />
      {t('m171')}{' '}
    </div>
  );
}
export function QueryError({ retry }: { retry: () => unknown }) {
  return (
    <div role="alert" className="space-y-3 p-8">
      <p>{t('m172')}</p>
      <Button variant="outline" onClick={() => void retry()}>
        {t('m052')}{' '}
      </Button>
    </div>
  );
}
