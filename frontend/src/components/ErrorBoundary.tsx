import { Component, type ReactNode } from "react";

import { api } from "../api";

/** Catches a crash in any page so the user sees a way out instead of a blank screen. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    void api.reportCrash().catch(() => {});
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
