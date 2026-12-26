import { Notice, Page, PageLoading, RetryNotice } from '../ui';

export function BlockedScreen({
  title,
  backTo,
  message,
  loading = false,
  onRetry,
}: {
  title: string;
  backTo: string | (() => void);
  message?: string | null;
  loading?: boolean;
  onRetry?: () => void;
}) {
  return (
    <Page title={title} back={backTo}>
      {loading ? <PageLoading onRetry={onRetry} /> : onRetry ? (
        <RetryNotice onRetry={onRetry}>{message}</RetryNotice>
      ) : <Notice>{message ?? 'Something went wrong'}</Notice>}
    </Page>
  );
}
