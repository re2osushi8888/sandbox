import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "../i18n";

/** 画面の途中で例外が出ても、真っ白にしない。入力中の下書きは localStorage に残っている */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("render failed", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="gate" role="alert">
        <div className="gate-card">
          <div className="gate-emoji" aria-hidden="true">
            🙇
          </div>
          <h1>{t.errors.crashTitle}</h1>
          <p>{t.errors.crashBody}</p>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => location.reload()}>
            {t.errors.reload}
          </button>
        </div>
      </div>
    );
  }
}
