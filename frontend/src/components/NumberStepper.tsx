import { Minus, Plus } from 'lucide-react';
import { cn, IconButton } from '../ui';

type Props = {
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  forbidden?: number | null;
};

export function NumberStepper({ value, min, max, onChange, forbidden }: Props) {
  const invalid = value === forbidden;
  const lower = value - 1 === forbidden ? value - 2 : value - 1;
  const higher = value + 1 === forbidden ? value + 2 : value + 1;
  return (
    <div className="flex items-center justify-between gap-1">
      <IconButton icon={Minus} label="Decrease" disabled={lower < min} onClick={() => onChange(lower)} />
      <output
        className={cn('text-xl font-bold tabular-nums', invalid && 'text-danger')}
        aria-label={invalid ? 'Invalid bid' : undefined}
      >
        {value}
      </output>
      <IconButton icon={Plus} label="Increase" disabled={higher > max} onClick={() => onChange(higher)} />
    </div>
  );
}
