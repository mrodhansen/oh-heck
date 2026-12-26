import { Switch } from '../ui';

export function SuperScorerToggle({
  on,
  onToggle,
  disabled,
}: {
  on: boolean;
  onToggle: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Switch
      label="Super scorer"
      description="Enter cards to count tricks."
      checked={on}
      onChange={onToggle}
      disabled={disabled}
    />
  );
}
