import { Component } from 'react';
import { ErrorState } from './ui/States';
import { reportError } from '../services/errorReporting';

/**
 * Catches a render error anywhere below it, reports it (services/errorReporting.js, kind 'react', with the component
 * stack) and shows "Something went wrong" with Retry, which reloads the page. Without it, React 19 unmounts the whole
 * app and the manager sees a blank page.
 *
 * A failed lazy screen load after a deploy (old file names gone) lands here too; the reload fixes it.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    reportError(error, { kind: 'react', source: this.props.name || 'ErrorBoundary', componentStack: info?.componentStack || '' });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="min-h-[60dvh] flex items-center justify-center bg-[var(--bg-app)]">
        <ErrorState title="Something went wrong" onRetry={() => window.location.reload()} />
      </div>
    );
  }
}
