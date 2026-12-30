import { Component, type ReactNode } from 'react';

interface LoadBoundaryProps {
  children: ReactNode;
  onError?: () => void;
}

/** Keeps the page working when one download fails, such as the app's night sky map. */
export class LoadBoundary extends Component<LoadBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
