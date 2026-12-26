import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from './styles';

type FieldLabel =
  | { label: string; 'aria-label'?: never }
  | { label?: never; 'aria-label': string };

const fieldControl =
  'w-full min-w-0 rounded-btn border border-line-strong bg-surface px-3.5 text-base font-normal text-ink placeholder:text-muted hover:border-grey-500 focus:border-accent disabled:opacity-55';

function Field({ label, children }: { label?: string; children: ReactNode }) {
  if (label === undefined) return children;
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-label font-650 text-grey-800">
      {label}
      {children}
    </label>
  );
}

export const TextField = forwardRef<HTMLInputElement, ComponentPropsWithoutRef<'input'> & FieldLabel>(
  function TextField({ label, className, ...props }, ref) {
    return (
      <Field label={label}>
        <input ref={ref} className={cn(fieldControl, 'h-12 phone-land:h-tap', className)} {...props} />
      </Field>
    );
  },
);

export const TextArea = forwardRef<HTMLTextAreaElement, ComponentPropsWithoutRef<'textarea'> & FieldLabel>(
  function TextArea({ label, className, ...props }, ref) {
    return (
      <Field label={label}>
        <textarea ref={ref} className={cn(fieldControl, 'resize-none py-2.5 leading-snug', className)} {...props} />
      </Field>
    );
  },
);

export function Select<T extends string | number>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="grid min-h-tap min-w-0 flex-1 items-center">
      <select
        aria-label={label}
        className={cn(fieldControl, 'col-start-1 row-start-1 h-tap cursor-pointer appearance-none pr-7 pl-2.5 forced-colors:appearance-auto forced-colors:pr-2')}
        value={value}
        onChange={(event) => {
          const next = options.find((option) => String(option.value) === event.target.value);
          if (!next) throw new Error(`Invalid choice for ${label}`);
          onChange(next.value);
        }}
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <ChevronDown size={16} aria-hidden className="pointer-events-none col-start-1 row-start-1 mr-2 justify-self-end text-grey-600 forced-colors:hidden" />
    </div>
  );
}
