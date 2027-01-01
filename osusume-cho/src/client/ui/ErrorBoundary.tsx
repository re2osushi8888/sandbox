import { Component, type ErrorInfo, type ReactNode } from "react";

/** 画面の途中で例外が出ても、真っ白にしない。入力中の下書きは localStorage に残っている */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("画面でエラーが起きました", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="gate" role="alert">
        <div className="gate-card">
          <div className="gate-emoji" aria-hidden="true">
            🙇
          </div>
          <h1>うまく表示できませんでした</h1>
          <p>読み込み直すと、たいてい直ります。入力していた文字は残っています。</p>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => location.reload()}>
            読み込み直す
          </button>
        </div>
      </div>
    );
  }
}
