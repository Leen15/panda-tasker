import { Link } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

export function SettingsHeader({ title, isSystem = false }: { title: string; isSystem?: boolean }) {
  const parent = isSystem ? t('m357') : t('m322');
  const to = isSystem ? '/admin/users' : '/';
  return (
    <header className="space-y-4">
      <nav
        aria-label={t('m404')}
        className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
      >
        <Button
          asChild
          variant="ghost"
          size="icon-sm"
          className="shrink-0 md:hidden"
          aria-label={t('backTo', { page: parent })}
        >
          <Link to={to}>
            <ArrowLeft />
          </Link>
        </Button>
        <Link to={to} className="shrink-0 hover:text-foreground">
          {parent}
        </Link>
        <span aria-hidden>/</span>
        <span aria-current="page" className="truncate text-foreground">
          {title}
        </span>
      </nav>
      <h1 className="text-2xl font-semibold">{title}</h1>
    </header>
  );
}
