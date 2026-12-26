import { cn, selectedChoice } from '../ui';

type Props = {
  label: string;
  value: number;
  max: number;
  forbidden?: number | null;
  disabled: boolean;
  onChange: (value: number) => void;
};

const columns = ['grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4', 'grid-cols-5', 'grid-cols-3'];

export function TrickPicker({ label, value, max, forbidden, disabled, onChange }: Props) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'grid gap-2 phone-land:gap-1.5 portrait:short-play:grid-flow-col portrait:short-play:auto-cols-fr portrait:short-play:grid-cols-none portrait:short-play:gap-1',
        columns[max] ?? 'grid-cols-4',
      )}
    >
      {Array.from({ length: max + 1 }, (_, n) => (
        <button
          type="button"
          key={n}
          aria-pressed={value === n && forbidden !== n}
          disabled={disabled || forbidden === n}
          onClick={() => onChange(n)}
          className={cn(
            'min-h-tap cursor-pointer rounded-btn border text-xl font-semibold tabular-nums transition-colors disabled:cursor-not-allowed desktop:min-h-14',
            forbidden === n
              ? 'border-line bg-surface-2 text-muted line-through'
              : value === n
                ? cn(selectedChoice, 'text-accent-hover')
                : 'border-line bg-surface text-ink hover:border-mint-line hover:bg-surface-2',
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}
