import { userAvatarStyle } from '@/lib/user-avatar';
import { cn } from '@/lib/utils';

export function UserAvatar({
  userId,
  name,
  className,
}: {
  userId: string;
  name: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-avatar-user-id={userId}
      title={name}
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-medium',
        className
      )}
      style={userAvatarStyle(userId)}
    >
      {name
        .trim()
        .split(/\s+/)
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()}
    </span>
  );
}
