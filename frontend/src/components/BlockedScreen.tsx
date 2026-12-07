import { Link } from 'react-router-dom';
import { cn } from '../cn';
import {
  banner,
  btnClass,
  empty,
  fillCenter,
  pageFit,
  pageFitBody,
  pageFitHeader,
  pageHeader,
  pageTitle,
} from '../ui';

/**
 * Full-page loading or error state that always has a way back.
 * Used on routes that hide the app's top bar, where a bare message
 * would leave the person stuck.
 */
export function BlockedScreen({
  title,
  backTo,
  message,
  loading = false,
}: {
  title: string;
  backTo: string;
  message?: string | null;
  loading?: boolean;
}) {
  return (
    <div className={pageFit}>
      <div className={pageFitHeader}>
        <div className={pageHeader}>
          <h2 className={pageTitle}>{title}</h2>
          <Link to={backTo} className={btnClass({ kind: 'ghost', size: 'sm' })}>
            Back
          </Link>
        </div>
      </div>
      <div className={pageFitBody}>
        {loading ? (
          <div className={cn(empty, fillCenter)} role="status">
            Loading…
          </div>
        ) : (
          <div className={banner} role="alert">
            {message ?? 'Something went wrong'}
          </div>
        )}
      </div>
    </div>
  );
}
