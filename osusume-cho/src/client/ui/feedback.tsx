import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { Sheet, useSheetClose } from "./Sheet";

// 画面の下に出す一言（トースト）と、選択肢つきの確認。どこからでも関数で呼べるようにしてある

/** 一言の横に出すボタン。押さなくてもよいこと（そのうち消える） */
export interface ToastAction {
  label: string;
  run: () => void;
}
type ToastItem = { id: number; text: string; tone: "ok" | "error"; action?: ToastAction };
type Listener = (toast: ToastItem) => void;
let toastListener: Listener | null = null;
let toastId = 0;

export function toast(text: string, tone: "ok" | "error" = "ok", action?: ToastAction) {
  toastListener?.({ id: ++toastId, text, tone, action });
}

export interface Choice<T extends string> {
  label: string;
  value: T;
  tone?: "primary" | "danger" | "plain";
  /** ボタンの下に出す1行の説明 */
  hint?: string;
}
interface ChooseRequest {
  id: number;
  title: string;
  message?: string;
  options: Choice<string>[];
  resolve: (value: string | null) => void;
}
let chooseListener: ((req: ChooseRequest) => void) | null = null;

/** 下から出る選択肢。閉じたら null */
export function choose<T extends string>(title: string, message: string | undefined, options: Choice<T>[]): Promise<T | null> {
  return new Promise((resolve) => {
    if (!chooseListener) return resolve(null);
    chooseListener({ id: ++toastId, title, message, options, resolve: resolve as (v: string | null) => void });
  });
}

export async function confirmAction(title: string, message: string | undefined, confirmLabel: string, danger = false): Promise<boolean> {
  const answer = await choose(title, message, [
    { label: confirmLabel, value: "yes", tone: danger ? "danger" : "primary" },
    { label: t.cancel, value: "no", tone: "plain" },
  ]);
  return answer === "yes";
}

function ChoiceBody({ req, done }: { req: ChooseRequest; done: (value: string | null) => void }) {
  const close = useSheetClose();
  return (
    <div className="action-body">
      <h2 className="action-title">{req.title}</h2>
      {req.message && <p className="action-message">{req.message}</p>}
      <div className="action-buttons">
        {req.options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={`btn btn-${o.tone ?? "plain"} btn-block`}
            onClick={() => {
              done(o.value);
              close();
            }}
          >
            {o.label}
            {o.hint && <span className="btn-hint">{o.hint}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FeedbackHost() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  // 確認が続けて出るときは、前の画面が閉じてから次を出す（順番待ち）
  const [queue, setQueue] = useState<ChooseRequest[]>([]);
  const request = queue[0];

  useEffect(() => {
    toastListener = (t) => {
      setToasts((list) => [...list.slice(-1), t]);
      window.setTimeout(() => setToasts((list) => list.filter((x) => x.id !== t.id)), t.action ? 7000 : t.tone === "error" ? 5000 : 2600);
    };
    chooseListener = (req) => setQueue((q) => [...q, req]);
    return () => {
      toastListener = null;
      chooseListener = null;
    };
  }, []);

  return (
    <>
      {createPortal(
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast toast-${t.tone}`}>
              {t.text}
              {t.action && (
                <button
                  type="button"
                  className="toast-action"
                  onClick={() => {
                    setToasts((list) => list.filter((x) => x.id !== t.id));
                    t.action?.run();
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
          ))}
        </div>,
        document.body,
      )}
      {request && (
        <Sheet
          key={request.id}
          variant="action"
          label={request.title}
          onClose={() => {
            request.resolve(null);
            setQueue((q) => q.filter((r) => r.id !== request.id));
          }}
        >
          <ChoiceBody
            req={request}
            done={(v) => {
              // resolve は1回だけ（閉じる処理の null は無視される）
              request.resolve(v);
            }}
          />
        </Sheet>
      )}
    </>
  );
}
