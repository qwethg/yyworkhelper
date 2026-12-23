import { create } from "zustand";

export type ToastTone = "default" | "success" | "warn" | "error";

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastState {
  items: ToastItem[];
  push: (message: string, tone?: ToastTone, durationMs?: number) => void;
  dismiss: (id: number) => void;
}

let seq = 0;

/** 全局轻量 Toast 队列（替代行内一闪而逝的状态字与原生弹窗） */
export const useToastStore = create<ToastState>((set) => ({
  items: [],
  push: (message, tone = "default", durationMs = 2600) => {
    seq += 1;
    const id = seq;
    set((s) => ({ items: [...s.items, { id, message, tone }] }));
    window.setTimeout(() => {
      set((s) => ({ items: s.items.filter((x) => x.id !== id) }));
    }, durationMs);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
}));

/** 快捷触发 Toast */
export function showToast(message: string, tone: ToastTone = "default", durationMs = 2600) {
  useToastStore.getState().push(message, tone, durationMs);
}
