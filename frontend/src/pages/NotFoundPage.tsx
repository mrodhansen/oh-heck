import { ButtonLink, Page } from '../ui';

export function NotFoundPage() {
  return (
    <Page title="Page not found" width="narrow">
      <ButtonLink kind="primary" to="/">Back to play</ButtonLink>
    </Page>
  );
}
