import { useEffect, useId, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { Check, ChevronRight, Copy, Download, type LucideIcon } from 'lucide-react';
import { withTimeout } from '../withTimeout';
import { TextField } from './fields';
import {
  btnClass,
  cn,
  gameTabClass,
  gameTabs,
  iconBtn,
  listItem,
  listItemMeta,
  listItemTitle,
  panel,
  type ButtonStyle,
} from './styles';

type NativeButton = ComponentPropsWithoutRef<'button'>;

export function Button({
  kind, size, block, className, type = 'button', ...props
}: NativeButton & ButtonStyle) {
  return <button type={type} className={btnClass({ kind, size, block, className })} {...props} />;
}

export function ButtonLink({
  kind, size, block, className, ...props
}: LinkProps & ButtonStyle) {
  return <Link className={btnClass({ kind, size, block, className })} {...props} />;
}

type Action = Pick<LinkProps, 'to' | 'state'> | { onClick: () => void; disabled?: boolean };

export function PageAction({ icon: Icon, children, ...action }: Action & {
  icon: LucideIcon;
  children: string;
  'aria-label'?: string;
}) {
  const content = <><Icon size={17} aria-hidden className="@max-sm/header:hidden" />{children}</>;
  const style = { kind: 'primary', size: 'sm', className: '@max-xs/header:px-2.5' } as const;
  return 'to' in action
    ? <ButtonLink {...style} {...action}>{content}</ButtonLink>
    : <Button {...style} {...action}>{content}</Button>;
}

export function CopyLinkButton({
  href, label = 'Copy link', ...props
}: ButtonStyle & Pick<NativeButton, 'aria-describedby'> & { href: string; label?: string }) {
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = window.setTimeout(() => setStatus('idle'), 1800);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    setStatus('copying');
    try {
      await withTimeout(navigator.clipboard.writeText(href), 10_000, 'Copy timed out.');
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  }

  function selectLink({ currentTarget }: { currentTarget: HTMLInputElement }) {
    // WebKit can collapse the selection after a click on already selected text.
    requestAnimationFrame(() => {
      if (document.activeElement !== currentTarget) return;
      currentTarget.select();
      currentTarget.scrollIntoView({ block: 'nearest' });
    });
  }

  return (
    <>
      <Button {...props} onClick={copy} disabled={status === 'copying'} aria-live="polite">
        {status === 'copied' ? <Check size={17} aria-hidden /> : <Copy size={17} aria-hidden />}
        {status === 'copied' ? 'Copied' : label}
      </Button>
      {status === 'failed' && (
        <div role="alert" className="col-span-full w-full min-w-0 basis-full rounded-btn bg-surface p-1">
          <TextField
            label="Couldn’t copy. Copy the link manually:"
            value={href}
            readOnly
            autoFocus
            onFocus={selectLink}
            onClick={selectLink}
          />
        </div>
      )}
    </>
  );
}

export function IconButton({
  icon: Icon, label, plain, className, type = 'button', ...props
}: Omit<NativeButton, 'children'> & { icon: LucideIcon; label: string; plain?: boolean }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        plain
          ? 'inline-flex size-tap shrink-0 cursor-pointer items-center justify-center rounded-btn text-muted transition-colors hover:bg-sand-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
          : iconBtn,
        className,
      )}
      {...props}
    >
      <Icon size={20} aria-hidden />
    </button>
  );
}

type ListActionProps = {
  children: ReactNode;
} & (Pick<LinkProps, 'to' | 'state' | 'onClick'> | { onClick: () => void });

export function ListAction(props: ListActionProps) {
  const className = cn(listItem, 'w-full cursor-pointer text-left transition-colors hover:bg-surface-2 desktop:py-4');
  const content = (
    <>
      {props.children}
      <ChevronRight size={18} aria-hidden className="shrink-0 text-muted" />
    </>
  );
  return 'to' in props
    ? <Link to={props.to} state={props.state} onClick={props.onClick} className={className}>{content}</Link>
    : <button type="button" onClick={props.onClick} className={className}>{content}</button>;
}

export function ListSummary({ title, detail, children }: {
  title: string;
  detail: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="@container flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
      <div className="min-w-0 flex-1 @max-sm:contents">
        <p className={cn(listItemTitle, 'min-w-0 truncate @max-sm:flex-1')} title={title}>{title}</p>
        <p className={cn(listItemMeta, 'min-w-0 @max-sm:order-last @max-sm:w-full')}>{detail}</p>
      </div>
      {children}
    </div>
  );
}

export function Switch({
  checked, onChange, label, description, disabled, 'aria-describedby': describedBy,
}: Pick<NativeButton, 'aria-describedby'> & {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  const descriptionId = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-describedby={description ? descriptionId : describedBy}
      aria-checked={checked}
      disabled={disabled}
      className={cn(
        'min-h-tap min-w-0 cursor-pointer items-center justify-between text-left disabled:opacity-50',
        description ? '@container grid w-full grid-cols-control gap-x-2 gap-y-1' : 'inline-flex gap-2 text-label',
      )}
      onClick={() => onChange(!checked)}
    >
      <span className="min-w-0 font-semibold">{label}</span>
      {description && (
        <span id={descriptionId} className="row-start-2 text-hint text-balance text-muted @max-tile-icon:col-span-2">{description}</span>
      )}
      <span
        aria-hidden
        className={cn(
          'flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors forced-colors:outline-1 forced-colors:-outline-offset-1',
          description && 'col-start-2 row-start-1 justify-self-end @tile-icon:row-span-2',
          checked ? 'bg-accent' : 'bg-grey-500',
        )}
      >
        <span className={cn('size-5 rounded-full bg-white shadow-sm motion-safe:transition-transform forced-colors:border-8', checked && 'translate-x-4')} />
      </span>
    </button>
  );
}

type Choice<T> = { value: T; label: string; icon?: LucideIcon; indicator?: string };

export function SegmentedControl<T extends string>({
  label, options, value, onChange, className, disabled,
}: {
  label: string;
  options: readonly Choice<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className={cn(gameTabs, className)}>
      {options.map(({ value: id, label: text, icon: Icon, indicator }) => (
        <button
          type="button"
          key={id}
          disabled={disabled}
          className={gameTabClass(id === value)}
          aria-pressed={id === value}
          aria-label={indicator ? `${text}, ${indicator}` : undefined}
          onClick={() => onChange(id)}
        >
          {Icon && <Icon size={17} className="hidden @xs:block" aria-hidden />}
          {text}
          {indicator && <span className="size-1.5 shrink-0 rounded-full bg-accent forced-colors:border-2" aria-hidden />}
        </button>
      ))}
    </div>
  );
}

const iconTone = {
  green: 'bg-mint text-accent',
  red: 'bg-rose text-danger',
  gold: 'bg-parchment text-warn',
};

function IconTile({ icon: Icon, tone = 'green' }: {
  icon: LucideIcon;
  tone?: keyof typeof iconTone;
}) {
  return (
    <span aria-hidden className={cn('grid size-10 shrink-0 place-items-center rounded-xl @max-tile:size-9 desktop:size-11 phone-land:size-9 phone-land:@max-tile-icon:hidden', iconTone[tone])}>
      <Icon size={22} strokeWidth={1.8} />
    </span>
  );
}

type TileAction = Action | { href: string; download: string };

export function ActionTile(props: TileAction & {
  title: string;
  description?: string;
  icon: LucideIcon;
  tone?: keyof typeof iconTone;
}) {
  const className = cn(
    panel,
    '@container group flex min-h-tap w-full shrink-0 cursor-pointer items-center text-left transition hover:border-mint-line hover:shadow-lift focus-visible:border-accent disabled:opacity-60',
  );
  const EndIcon = 'download' in props ? Download : ChevronRight;
  const content = (
    <span className={cn(
      'flex w-full min-w-0 items-center gap-3 px-4 py-3 desktop:gap-4 desktop:px-5 phone-land:gap-2 phone-land:py-2',
      '@max-tile:px-3 @max-tile-icon:flex-col @max-tile-icon:gap-1.5 @max-tile-icon:px-1 @max-tile-icon:text-center',
      props.description && 'desktop:py-5',
    )}>
      <IconTile icon={props.icon} tone={props.tone} />
      <span className="min-w-0 flex-1">
        <span className="block font-650 leading-snug wrap-anywhere text-ink @max-tile:text-sm @max-tile-label:text-kicker desktop:text-lg">{props.title}</span>
        {props.description && <span className="mt-0.5 block text-meta text-muted">{props.description}</span>}
      </span>
      <EndIcon size={18} className="shrink-0 text-muted group-hover:text-accent @max-tile:hidden" aria-hidden />
    </span>
  );
  if ('to' in props) return <Link className={className} to={props.to} state={props.state}>{content}</Link>;
  if ('href' in props) return <a className={className} href={props.href} download={props.download}>{content}</a>;
  return <button type="button" className={className} onClick={props.onClick} disabled={props.disabled}>{content}</button>;
}
