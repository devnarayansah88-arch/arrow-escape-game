import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

/**
 * Top-level safety net so unexpected render errors show a friendly recovery
 * screen instead of a blank viewport on mobile or web portals.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Arrow Escape render error:', error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false });
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="flex min-h-full w-full items-center justify-center p-6 text-center"
        style={{ backgroundColor: '#EEF2F7', color: '#132033' }}
        role="alert"
      >
        <div
          className="w-full max-w-sm rounded-3xl p-6 shadow-xl"
          style={{ backgroundColor: '#FFFFFF', border: '1px solid #DCE3EC' }}
        >
          <div
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl text-xl font-extrabold"
            style={{ backgroundColor: '#E8F0FE', color: '#1D4ED8' }}
            aria-hidden="true"
          >
            !
          </div>
          <h1 className="font-display mt-4 text-xl font-extrabold">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm leading-relaxed" style={{ color: '#5B6B82' }}>
            Your progress is saved safely on this device. Tap below to continue playing.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={this.handleRetry}
              className="h-12 w-full rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
              style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="h-11 w-full rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
              style={{
                backgroundColor: '#F4F7FA',
                color: '#132033',
                border: '1px solid #DCE3EC',
              }}
            >
              Reload Game
            </button>
          </div>
        </div>
      </div>
    );
  }
}
