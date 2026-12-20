import { Component, type ErrorInfo, type ReactNode } from "react";

/** Catches a crash in any page so the user sees a way out instead of a blank screen. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Class names and stack only: never log page content (it can hold transcripts).
    console.error("Page crashed:", error.name, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto max-w-md p-10 text-center">
        <h1 className="page-title text-3xl">Something went wrong</h1>
        <p className="mt-3 text-sm text-muted">The page hit an unexpected problem. Your account and calls are safe.</p>
        <button type="button" className="btn-primary mt-6" onClick={() => window.location.assign("/start")}>
          Back to start
        </button>
      </div>
    );
  }
}
