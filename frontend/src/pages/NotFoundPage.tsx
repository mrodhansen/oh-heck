import { BlockedScreen } from '../components/BlockedScreen';

export function NotFoundPage() {
  return (
    <BlockedScreen
      title="Page not found"
      backTo="/"
      message="That page does not exist."
    />
  );
}
