import { Children, isValidElement, type ReactNode, type ComponentProps } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

type Option = { value?: string | number; children?: ReactNode; disabled?: boolean };
type Props = Omit<ComponentProps<'button'>, 'value' | 'onChange' | 'defaultValue' | 'ref'> & {
  value: string | number;
  onChange: (event: { target: { value: string } }) => void;
};
const EMPTY = '__empty__';
// Keeps form choices on the same accessible shadcn Select used throughout the app.
export function CompactSelect({ value, onChange, children, className, ...props }: Props) {
  const options = Children.toArray(children).flatMap((child) =>
    isValidElement<Option>(child)
      ? [
          {
            ...child.props,
            value: String(
              child.props.value ??
                (typeof child.props.children === 'string' ||
                typeof child.props.children === 'number'
                  ? child.props.children
                  : '')
            ),
          },
        ]
      : []
  );
  return (
    <Select
      value={String(value) || EMPTY}
      onValueChange={(next) => onChange({ target: { value: next === EMPTY ? '' : next } })}
      disabled={props.disabled}
    >
      <SelectTrigger
        data-value={String(value)}
        {...props}
        className={cn('h-9 max-w-full text-xs', className)}
      >
        <SelectValue>
          {options.find((option) => option.value === String(value))?.children}
        </SelectValue>
      </SelectTrigger>
      <SelectContent position="popper">
        {options.map((option) => (
          <SelectItem
            key={option.value}
            data-value={option.value}
            value={option.value || EMPTY}
            disabled={option.disabled}
          >
            {option.children}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
