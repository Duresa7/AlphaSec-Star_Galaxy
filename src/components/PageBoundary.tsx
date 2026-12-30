import { Component, type ReactNode } from 'react';
import { logger } from '@/utils/logger';

/**
 * A page that cannot be opened, most often because the site was updated and its old files are gone.
 * The rest of this tab lives on, so going back to the map finds unsaved work where it was.
 */
export class PageBoundary extends Component<
  { path: string; children: ReactNode },
  { failed: boolean; path: string }
> {
  state = { failed: false, path: this.props.path };
  static getDerivedStateFromProps({ path }: { path: string }, state: { path: string }) {
    return path === state.path ? null : { failed: false, path };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    logger.error('A page could not be opened:', error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="galaxy-access-denied" role="alert">
        <div className="galaxy-access-denied__card">
          <p className="galaxy-access-denied__eyebrow">AlphaSec United</p>
          <h2 className="galaxy-access-denied__title">This page could not be opened</h2>
          <p className="galaxy-access-denied__copy">
            The site may have been updated since you opened it. If you have unsaved work on the map,
            go back and save it first. Otherwise, load the page again.
          </p>
          <button
            type="button"
            className="galaxy-access-denied__retry"
            onClick={() => window.location.reload()}
          >
            Load again
          </button>
        </div>
      </div>
    );
  }
}
