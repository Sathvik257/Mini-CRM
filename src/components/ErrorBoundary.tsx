import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<React.PropsWithChildren, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    error: null,
  };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6faf8] px-4 py-10 text-stone-950">
        <section className="w-full max-w-2xl rounded-lg border border-red-200 bg-white p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-red-50 text-red-700">
              <AlertTriangle className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-red-700">Mini CRM could not load</p>
              <h1 className="mt-2 text-2xl font-bold text-stone-950">Refresh the app after restarting the dev server</h1>
              <p className="mt-3 text-sm leading-6 text-stone-600">
                A browser module crashed before the interface could finish loading. Restart the Vite dev server, then
                hard refresh this tab.
              </p>
            </div>
          </div>

          <pre className="mt-5 max-h-48 overflow-auto rounded-md bg-stone-950 p-4 text-xs leading-5 text-stone-100">
            {this.state.error.message}
          </pre>

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex h-11 items-center gap-2 rounded-md bg-teal-700 px-4 text-sm font-bold text-white transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-2"
          >
            <RotateCcw className="h-4 w-4" />
            Reload Mini CRM
          </button>
        </section>
      </main>
    );
  }
}
