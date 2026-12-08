// iOS Safari ignores `user-scalable=no` / `maximum-scale=1` in the viewport
// meta tag, so pinches still zoom the page. Safari does fire its own
// `gesture*` events for pinch gestures, and cancelling those stops the zoom.
const PINCH_EVENTS = ['gesturestart', 'gesturechange', 'gestureend'] as const;

function blockZoom(event: Event): void {
  event.preventDefault();
}

/**
 * Stops pinch-to-zoom on every browser. Double-tap zoom and the focus zoom
 * iOS applies to small inputs are handled by `touch-action: manipulation`
 * and the 16px input font size in `styles.css`.
 */
export function disablePageZoom(): void {
  for (const type of PINCH_EVENTS) {
    document.addEventListener(type, blockZoom, { passive: false });
  }
}
