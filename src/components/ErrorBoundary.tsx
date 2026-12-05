import React from 'react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#08070D] text-[#F4F3F8] flex items-center justify-center p-6">
          <div className="max-w-md w-full cm-card-accent rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-xl font-bold text-white">Something went wrong</h2>
            <p className="text-sm text-zinc-400 break-words">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="cm-glow-btn px-4 py-2.5 rounded-xl text-sm font-semibold text-white"
            >
              Reload ConnectMe
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
