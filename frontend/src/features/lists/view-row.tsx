import type { ComponentProps, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function ViewRow({
  icon,
  label,
  value,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, 'children'> & {
  icon: ReactNode;
  label: string;
  value?: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      aria-label={label}
      className={cn('h-11 w-full justify-start gap-3 px-3 text-sm font-normal', className)}
      {...props}
    >
      {icon}
      <span>{label}</span>
      <span className="ml-auto truncate text-xs text-muted-foreground">{value}</span>
      <ChevronRight className="size-3.5 text-muted-foreground" />
    </Button>
  );
}
