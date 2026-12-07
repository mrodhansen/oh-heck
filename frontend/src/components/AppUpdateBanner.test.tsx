import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppUpdateBannerView } from './AppUpdateBanner';

describe('AppUpdateBannerView', () => {
  it('renders nothing when idle or dismissed', () => {
    expect(
      renderToStaticMarkup(
        <AppUpdateBannerView
          state={{ status: 'idle', dismissed: false, error: null }}
          onUpdate={() => {}}
          onDismiss={() => {}}
        />,
      ),
    ).toBe('');

    expect(
      renderToStaticMarkup(
        <AppUpdateBannerView
          state={{ status: 'available', dismissed: true, error: null }}
          onUpdate={() => {}}
          onDismiss={() => {}}
        />,
      ),
    ).toBe('');
  });

  it('renders the update prompt with Update and Dismiss buttons when available', () => {
    const html = renderToStaticMarkup(
      <AppUpdateBannerView
        state={{ status: 'available', dismissed: false, error: null }}
        onUpdate={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(html).toContain('New version available');
    expect(html).toContain('>Update<');
    expect(html).toContain('aria-label="Dismiss update notification"');
    expect(html).not.toContain('disabled=""');
  });

  it('disables the button and hides dismiss while updating', () => {
    const html = renderToStaticMarkup(
      <AppUpdateBannerView
        state={{ status: 'updating', dismissed: false, error: null }}
        onUpdate={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(html).toContain('Updating app…');
    expect(html).toContain('disabled=""');
    expect(html).not.toContain('aria-label="Dismiss update notification"');
  });

  it('shows an explicit error banner if applying the update failed', () => {
    const html = renderToStaticMarkup(
      <AppUpdateBannerView
        state={{
          status: 'available',
          dismissed: false,
          error: 'Could not reload automatically.',
        }}
        onUpdate={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(html).toContain('Could not reload automatically.');
    expect(html).toContain('bg-banner');
  });
});
