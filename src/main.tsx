import React from "react";
import ReactDOM from "react-dom/client";
import "./global.css";
import { TooltipProvider } from "./components/ui/primitives";
import App from "./App";

interface ErrorBoundaryState {
  error: Error | null;
}

/** 顶层错误边界：防止 WebView 运行期异常时仅显示空白窗口 */
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("应用渲染异常：", error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-[var(--bg-canvas)] p-6">
          <div className="w-full max-w-[640px] rounded-[14px] border border-[#F2CBC8] bg-white p-6 shadow-[var(--shadow-float)]">
            <h1 className="text-[16px] font-bold text-[var(--semantic-overdue)]">
              界面渲染出错
            </h1>
            <p className="mt-2 text-[13px] text-[var(--text-secondary)]">
              请把下面的错误信息发给我定位：
            </p>
            <pre className="mt-3 max-h-[300px] overflow-auto rounded-[8px] bg-[var(--bg-subtle)] p-3 text-[12px] font-mono text-[var(--text-primary)] whitespace-pre-wrap break-all">
              {this.state.error.stack || this.state.error.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-[8px] bg-[var(--accent)] px-3.5 py-1.5 text-[13px] font-medium text-white cursor-pointer"
            >
              重新加载
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
