import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const SETTINGS_BTN_PRIMARY =
  "inline-flex h-[34px] items-center justify-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#232732] disabled:pointer-events-none disabled:opacity-50";

export const SETTINGS_BTN_SECONDARY =
  "inline-flex h-[34px] items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB] disabled:pointer-events-none disabled:opacity-50";

export const SETTINGS_BTN_DANGER =
  "inline-flex h-[34px] items-center justify-center gap-1.5 rounded-lg border border-[#FECDCA] bg-white px-3 text-[13px] font-medium text-[#B42318] transition-colors hover:bg-[#FEF3F2] disabled:pointer-events-none disabled:opacity-50";

export const SETTINGS_INPUT =
  "h-9 w-full rounded-lg border border-[#E4E7EC] bg-white px-3 text-[13px] text-[#111318] placeholder:text-[#868C98] outline-none transition-colors focus:border-[#111318] focus:ring-2 focus:ring-[#111318]/10 disabled:bg-[#F9FAFB] disabled:text-[#868C98]";

export function SettingsPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="font-heading text-[21px] font-semibold tracking-[-0.02em] text-[#111318]">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-[13px] text-[#525866]">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}

export function SettingsPanel({
  title,
  description,
  actions,
  children,
  className,
  contentClassName,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-xl border border-[#E4E7EC] bg-white",
        className,
      )}
    >
      {(title || description || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F3] bg-[#FAFBFB] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            {title && (
              <h2 className="font-heading text-[14px] font-semibold tracking-[-0.015em] text-[#111318]">
                {title}
              </h2>
            )}
            {description && (
              <p className="mt-0.5 text-[12px] text-[#525866]">{description}</p>
            )}
          </div>
          {actions && (
            <div className="flex shrink-0 items-center gap-2">{actions}</div>
          )}
        </div>
      )}
      <div className={cn("p-5", contentClassName)}>{children}</div>
    </section>
  );
}

export function SettingsStatusDot({
  tone,
  label,
}: {
  tone: "active" | "risk" | "neutral";
  label: string;
}) {
  const dotClass =
    tone === "active"
      ? "bg-[#0F766E]"
      : tone === "risk"
        ? "bg-[#B42318]"
        : "bg-[#98A2B3]";
  const textClass =
    tone === "active"
      ? "text-[#0F766E]"
      : tone === "risk"
        ? "text-[#B42318]"
        : "text-[#525866]";
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[12px] font-medium", textClass)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} />
      {label}
    </span>
  );
}
