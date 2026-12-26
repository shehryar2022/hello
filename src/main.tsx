import React from 'react';
import { createRoot } from 'react-dom/client';
import EmpireApp from './empire/EmpireApp.tsx';
import { recordAppError } from './firebase/errorLog.ts';
import './index.css';

interface BoundaryState {
  hasError: boolean;
  message: string;
  details: string;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', details: '' };
  }

  static getDerivedStateFromError(err: unknown): BoundaryState {
    return {
      hasError: true,
      message: err instanceof Error ? err.message : 'Unexpected application error',
      details: err instanceof Error && err.stack ? err.stack : String(err || ''),
    };
  }

  componentDidCatch(err: unknown, info: React.ErrorInfo) {
    console.error('App ErrorBoundary caught:', err);
    recordAppError({
      source: 'runtime',
      message: err instanceof Error ? err.message : 'Unexpected application error',
      details: info?.componentStack || (err instanceof Error ? err.stack : undefined),
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen w-full bg-[#090b10] text-[#f3f5f8] flex items-center justify-center p-6"
        >
          <div className="w-full max-w-lg p-6 rounded-2xl bg-[#11151d] border border-white/[0.1] space-y-4">
            <h2 className="font-[Outfit,sans-serif] text-xl font-semibold text-white">
              Something went wrong
            </h2>
            <p className="text-sm text-[#9aa5b5]">{this.state.message}</p>
            {this.state.details && (
              <pre className="p-3 rounded-xl bg-black/40 border border-white/[0.06] text-[11px] font-mono text-[#cbd3df] overflow-auto max-h-48 text-left">
                {this.state.details}
              </pre>
            )}
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                className="min-h-[42px] px-4 rounded-xl bg-white/[0.08] text-white text-sm font-medium hover:bg-white/[0.14]"
                onClick={() => {
                  const text = `${this.state.message}\n\n${this.state.details}`;
                  void navigator.clipboard?.writeText(text).catch(() => {});
                }}
              >
                Copy Error
              </button>
              <button
                type="button"
                className="min-h-[42px] px-4 rounded-xl bg-[#d4a84f] text-[#090b10] text-sm font-semibold hover:bg-[#e1b762]"
                onClick={() => window.location.reload()}
              >
                Reload Game
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <EmpireApp />
  </ErrorBoundary>,
);
