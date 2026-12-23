import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import clsx from "clsx";
import { Check, WarningCircle, X } from "@phosphor-icons/react";
import { useToastStore } from "./toast-store";

/* ── 按钮 ── */

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "soft";
export type ButtonSize = "xs" | "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] shadow-[0_1px_2px_rgba(31,94,91,0.2)] disabled:opacity-50",
  secondary:
    "bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] shadow-[var(--shadow-card)] disabled:opacity-50",
  soft:
    "bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[#D8EAE8] disabled:opacity-50",
  ghost:
    "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40",
  danger:
    "bg-[var(--semantic-overdue-soft)] text-[var(--semantic-overdue)] hover:bg-[#F9DDD9] disabled:opacity-50",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  xs: "h-7 px-2.5 text-[12px] rounded-[7px] gap-1",
  sm: "h-8 px-3 text-[13px] rounded-[8px] gap-1.5",
  md: "h-9 px-3.5 text-[13.5px] rounded-[8px] gap-1.5",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "sm", loading = false, disabled, className, children, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex items-center justify-center font-medium whitespace-nowrap transition-all duration-150 select-none cursor-pointer active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100",
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...props}
    >
      {loading && (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {children}
    </button>
  );
});

/* ── 卡片 ── */

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={clsx(
        "bg-[var(--bg-elevated)] rounded-[12px] border border-[var(--border-hairline)] shadow-[var(--shadow-card)]",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/* ── 胶囊徽标 ── */

export type BadgeTone = "neutral" | "accent" | "warm" | "overdue" | "due" | "blocked" | "done";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
  accent: "bg-[var(--accent-soft)] text-[var(--accent)]",
  warm: "bg-[var(--warm-soft)] text-[#9A4E24]",
  overdue: "bg-[var(--semantic-overdue-soft)] text-[var(--semantic-overdue)]",
  due: "bg-[var(--semantic-due-soft)] text-[var(--semantic-due)]",
  blocked: "bg-[var(--semantic-blocked-soft)] text-[var(--semantic-blocked)]",
  done: "bg-[var(--semantic-done-soft)] text-[var(--semantic-done)]",
};

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 px-1.5 py-0.5 text-[11.5px] font-medium leading-[1.3] rounded-[6px] whitespace-nowrap",
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* ── 表单控件 ── */

export function FieldLabel({
  label,
  hint,
  error,
  children,
  className,
}: {
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("flex flex-col gap-1", className)}>
      {label && (
        <label className="text-[12px] font-medium text-[var(--text-secondary)]">
          {label}
        </label>
      )}
      {children}
      {error && (
        <span className="text-[11.5px] text-[var(--semantic-overdue)]">{error}</span>
      )}
      {!error && hint && (
        <span className="text-[11.5px] text-[var(--text-muted)]">{hint}</span>
      )}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { hasError?: boolean }>(
  function Input({ className, hasError, ...props }, ref) {
    return (
      <input
        ref={ref}
        className={clsx(
          "h-8.5 w-full rounded-[8px] border bg-[var(--bg-elevated)] px-2.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]",
          hasError
            ? "border-[var(--semantic-overdue)] focus:ring-[rgba(200,62,59,0.18)]"
            : "border-[var(--border-hairline)] hover:border-[var(--border-strong)] focus:border-[var(--accent)]",
          className,
        )}
        {...props}
      />
    );
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={clsx(
        "w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-[13.5px] leading-[1.6] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] resize-y",
        className,
      )}
      {...props}
    />
  );
});

export function NativeSelect({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={clsx(
        "h-8.5 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[13px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] cursor-pointer",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

/* ── 自动联想输入框（项目/阶段词表） ── */

export function ComboboxInput({
  value,
  onChange,
  options,
  placeholder,
  hasError,
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  options: string[];
  placeholder?: string;
  hasError?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const filtered = options.filter((o) =>
    value.trim() ? o.toLowerCase().includes(value.trim().toLowerCase()) : true,
  );

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  return (
    <div ref={wrapRef} className={clsx("relative", className)}>
      <Input
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        hasError={hasError}
        aria-label={ariaLabel}
      />
      {open && filtered.length > 0 && (
        <div
          className="absolute left-0 right-0 top-full mt-1 max-h-44 overflow-y-auto rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] py-1 shadow-[var(--shadow-float)] animate-popover-in"
          style={{ zIndex: "var(--z-popover)" }}
        >
          {filtered.map((opt) => (
            <button
              key={opt}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(opt);
                setOpen(false);
              }}
              className={clsx(
                "w-full px-3 py-1.5 text-left text-[13px] transition-colors cursor-pointer flex items-center justify-between",
                opt === value
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                  : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
              )}
            >
              <span className="truncate">{opt}</span>
              {opt === value && <Check size={13} weight="bold" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── 分段切换器 ── */

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={clsx(
        "inline-flex items-center gap-0.5 rounded-[8px] bg-[var(--bg-subtle)] p-0.5 border border-[var(--border-hairline)]",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={clsx(
              "px-2.5 py-1 text-[12px] font-medium rounded-[6px] whitespace-nowrap transition-all duration-150 cursor-pointer",
              active
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(28,27,24,0.08)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ── 开关（Radix Switch） ── */

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  id,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <SwitchPrimitive.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className={clsx(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]",
      )}
    >
      <SwitchPrimitive.Thumb
        className={clsx(
          "pointer-events-none block h-4 w-4 rounded-full bg-white shadow-[0_1px_2px_rgba(28,27,24,0.2)] transition-transform duration-200 translate-y-[1px]",
          checked ? "translate-x-[18px]" : "translate-x-[2px]",
        )}
      />
    </SwitchPrimitive.Root>
  );
}

/* ── 轻量提示气泡（Radix Tooltip） ── */

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={240}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

export function Tooltip({
  content,
  children,
  side = "top",
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
}) {
  if (!content) return <>{children}</>;
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className="max-w-[300px] rounded-[7px] bg-[#1C1B18] px-2.5 py-1.5 text-[12px] leading-[1.45] text-[#FBF9F5] shadow-[var(--shadow-float)] animate-popover-in whitespace-pre-wrap"
          style={{ zIndex: "var(--z-tooltip)" }}
        >
          {content}
          <TooltipPrimitive.Arrow className="fill-[#1C1B18]" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/* ── 内联二次确认气泡（全面替代 window.confirm） ── */

export function ConfirmPopover({
  title,
  description,
  confirmLabel = "确认",
  tone = "danger",
  onConfirm,
  children,
  align = "end",
}: {
  title: string;
  description?: string;
  confirmLabel?: string;
  tone?: "danger" | "primary";
  onConfirm: () => void | Promise<void>;
  children: ReactNode;
  align?: "start" | "center" | "end";
}) {
  const [open, setOpen] = useState(false);
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>{children}</PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align={align}
          sideOffset={6}
          onClick={(e) => e.stopPropagation()}
          className="w-60 rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-float)] animate-popover-in"
          style={{ zIndex: "var(--z-popover)" }}
        >
          <p className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</p>
          {description && (
            <p className="mt-1 text-[12px] leading-[1.45] text-[var(--text-secondary)]">
              {description}
            </p>
          )}
          <div className="mt-3 flex items-center justify-end gap-1.5">
            <Button size="xs" variant="ghost" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              size="xs"
              variant={tone === "danger" ? "danger" : "primary"}
              onClick={() => {
                setOpen(false);
                void onConfirm();
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/* ── 居中模态框（Radix Dialog） ── */

export function Modal({
  open,
  onClose,
  title,
  size = "md",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  children: ReactNode;
}) {
  const widths = {
    sm: "max-w-[380px]",
    md: "max-w-[480px]",
    lg: "max-w-[640px]",
    xl: "max-w-[820px]",
  };
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 bg-[#1C1B18]/25 backdrop-blur-[2px] animate-overlay-in"
          style={{ zIndex: "var(--z-overlay)" }}
        />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={clsx(
            "fixed left-1/2 top-1/2 w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-float)] animate-modal-in flex flex-col max-h-[86vh]",
            widths[size],
          )}
          style={{ zIndex: "var(--z-modal)" }}
        >
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-divider)] shrink-0">
            <DialogPrimitive.Title className="text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.01em]">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                aria-label="关闭"
                className="h-7 w-7 inline-flex items-center justify-center rounded-[7px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <X size={15} />
              </button>
            </DialogPrimitive.Close>
          </div>
          <div className="p-5 overflow-y-auto">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/* ── 右侧滑出抽屉（Radix Dialog） ── */

export function Drawer({
  open,
  onClose,
  title,
  widthClass = "w-[440px]",
  headerExtra,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  widthClass?: string;
  headerExtra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 bg-[#1C1B18]/18 backdrop-blur-[1px] animate-overlay-in"
          style={{ zIndex: "var(--z-overlay)" }}
        />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={clsx(
            "fixed right-2 top-2 bottom-2 max-w-[calc(100vw-16px)] rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-float)] animate-drawer-in flex flex-col overflow-hidden",
            widthClass,
          )}
          style={{ zIndex: "var(--z-modal)" }}
        >
          <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-[var(--border-divider)] shrink-0 bg-[var(--bg-surface)]">
            <DialogPrimitive.Title className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
              {title}
            </DialogPrimitive.Title>
            <div className="flex items-center gap-1 shrink-0">
              {headerExtra}
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  aria-label="关闭抽屉"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-[7px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <X size={15} />
                </button>
              </DialogPrimitive.Close>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/* ── 全局 Toast 容器 ── */

export function ToastHost() {
  const items = useToastStore((s) => s.items);
  const dismiss = useToastStore((s) => s.dismiss);
  if (items.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 flex flex-col gap-2 pointer-events-none"
      style={{ zIndex: "var(--z-toast)" }}
    >
      {items.map((item) => (
        <div
          key={item.id}
          onClick={() => dismiss(item.id)}
          className={clsx(
            "pointer-events-auto flex items-center gap-2 rounded-[10px] px-3.5 py-2 text-[13px] font-medium shadow-[var(--shadow-float)] cursor-pointer animate-popover-in border",
            item.tone === "success" && "bg-[#1C1B18] text-[#FBF9F5] border-transparent",
            item.tone === "error" && "bg-[var(--semantic-overdue-soft)] text-[var(--semantic-overdue)] border-[#F2CBC8]",
            item.tone === "warn" && "bg-[var(--semantic-due-soft)] text-[var(--semantic-due)] border-[#F2DFBA]",
            item.tone === "default" && "bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-hairline)]",
          )}
        >
          {item.tone === "success" && <Check size={14} weight="bold" className="text-[#6FD196]" />}
          {item.tone === "error" && <WarningCircle size={15} weight="fill" />}
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}

/* ── 通用空状态 ── */

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-14 px-6 text-center">
      {icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-[12px] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
          {icon}
        </div>
      )}
      <p className="text-[14px] font-medium text-[var(--text-secondary)]">{title}</p>
      {description && (
        <p className="mt-1 max-w-[320px] text-[12.5px] text-[var(--text-muted)]">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ── 错误提示条 ── */

export function ErrorBanner({
  message,
  onClose,
  className,
}: {
  message: string;
  onClose?: () => void;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        "flex items-start gap-2 rounded-[10px] border border-[#F2CBC8] bg-[var(--semantic-overdue-soft)] px-3 py-2 text-[12.5px] text-[var(--semantic-overdue)]",
        className,
      )}
    >
      <WarningCircle size={15} weight="fill" className="mt-0.5 shrink-0" />
      <span className="flex-1 leading-[1.45]">{message}</span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="text-[var(--semantic-overdue)]/70 hover:text-[var(--semantic-overdue)] cursor-pointer"
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
}
