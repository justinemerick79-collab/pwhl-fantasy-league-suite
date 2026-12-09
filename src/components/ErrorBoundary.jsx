import { Component } from 'react';
import { ErrorState } from './ui/States';
import { reportError } from '../services/errorReporting';

/**
 * Catches a render error below it, reports it (services/errorReporting.js) and shows "Something went wrong" with
 * Retry instead of a blank page (issue #19). `resetKey`: when it changes (another screen), the boundary tries again.
 *
 * Retry reloads the page: the usual cause after a deploy is a screen's code that no longer exists on the server,
 * and only a reload fetches the new build.
 */
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  static getDerivedStateFromProps(props, state) {
    if (props.resetKey !== state.resetKey) return { error: null, resetKey: props.resetKey };
    return null;
  }

  componentDidCatch(error, info) {
    reportError(error, { source: this.props.source || 'render', componentStack: info?.componentStack || '' });
  }

  render() {
    if (this.state.error) {
      return (
        <ErrorState
          title="Something went wrong"
          onRetry={() => window.location.reload()}
          className={this.props.fullScreen ? 'min-h-[100dvh]' : ''}
        />
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
