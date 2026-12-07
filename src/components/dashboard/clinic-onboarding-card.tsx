import { useState } from "react";
import {
  ArrowRight,
  Check,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export interface OnboardingStep {
  id: string;
  title: string;
  description: string;
  done: boolean;
  href: string;
  actionLabel: string;
  quickAction: { code: "owner_schedule" | "starter_services"; label: string } | null;
}

export interface OnboardingStatus {
  clinicName: string;
  staffSize: string;
  completedCount: number;
  totalCount: number;
  allDone: boolean;
  counts: {
    schedules: number;
    services: number;
    clients: number;
    pets: number;
    appointments: number;
    medicalRecords: number;
    invoices: number;
  };
  steps: OnboardingStep[];
}

interface ClinicOnboardingCardProps {
  status: OnboardingStatus;
  navigate: (path: string) => void;
  onUpdated: (next: OnboardingStatus) => void;
  onDismiss: () => void;
  onOpenAi?: () => void;
}

export function ClinicOnboardingCard({
  status,
  navigate,
  onUpdated,
  onDismiss,
  onOpenAi,
}: ClinicOnboardingCardProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);

  if (status.allDone) return null;

  const progressPct = Math.round(
    (status.completedCount / Math.max(1, status.totalCount)) * 100,
  );
  const nextStep = status.steps.find((step) => !step.done) || status.steps[0];

  const runQuickSetup = async (code: "owner_schedule" | "starter_services") => {
    setBusyAction(code);
    try {
      const res = await fetch("/api/onboarding/quick-setup", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: code }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || "Не удалось выполнить быструю настройку");
        return;
      }
      if (payload.onboarding) {
        onUpdated(payload.onboarding);
      }
      toast.success(
        code === "starter_services"
          ? `Загружено базовых услуг: ${payload.created ?? 0}`
          : `Создано смен в графике: ${payload.created ?? 0}`,
      );
    } catch {
      toast.error("Не удалось связаться с сервером");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      aria-label="Запуск клиники"
      className="mb-4 rounded-[10px] border border-[#E4E7EC] bg-white p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              className="text-[15px] font-semibold tracking-[-0.015em] text-[#111318]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Запуск клиники
            </h2>
            <span className="rounded-full bg-[#E6F4F2] px-2.5 py-0.5 text-[11.5px] font-medium text-[#0F766E] tabular-nums">
              {status.completedCount} из {status.totalCount}
            </span>
          </div>
          <p className="mt-1 text-[13px] text-[#525866]">
            Основной филиал, склад и причины приёма уже готовы. Пройдите шаги по
            порядку — каждый следующий опирается на предыдущий.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onOpenAi && (
            <button
              type="button"
              onClick={onOpenAi}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 text-[12px] font-medium text-[#111318] transition-colors hover:border-[#CFD5DF] hover:bg-white"
            >
              <Sparkles className="size-3.5 text-[#0F766E]" />
              Заполнить через Heew AI
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Скрыть чеклист запуска"
            title="Скрыть чеклист"
            className="inline-flex size-8 items-center justify-center rounded-lg text-[#868C98] transition-colors hover:bg-[#F3F4F6] hover:text-[#111318]"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF0F3]">
        <div
          className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
          style={{ width: `${Math.max(4, progressPct)}%` }}
        />
      </div>

      {/* Steps List */}
      <div className="mt-4 grid gap-2.5 lg:grid-cols-5">
        {status.steps.map((step, index) => {
          const isNext = nextStep?.id === step.id && !step.done;
          return (
            <div
              key={step.id}
              className={cn(
                "flex flex-col justify-between gap-3 rounded-lg border p-3.5 transition-colors",
                step.done
                  ? "border-[#EEF0F3] bg-[#FAFBFB]"
                  : isNext
                    ? "border-[#111318]/25 bg-white shadow-[0_2px_8px_rgba(17,19,24,0.04)]"
                    : "border-[#EEF0F3] bg-[#FAFBFB]/60",
              )}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                      step.done
                        ? "bg-[#E6F4F2] text-[#0F766E]"
                        : isNext
                          ? "bg-[#111318] text-white"
                          : "bg-[#ECEEF2] text-[#525866]",
                    )}
                  >
                    {step.done ? <Check className="size-3" /> : index + 1}
                  </span>
                  {isNext && (
                    <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#0F766E]">
                      Следующий шаг
                    </span>
                  )}
                </div>

                <p
                  className={cn(
                    "mt-2.5 text-[13px] font-medium leading-snug",
                    step.done ? "text-[#525866] line-through" : "text-[#111318]",
                  )}
                >
                  {step.title}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-[#868C98]">
                  {step.description}
                </p>
              </div>

              {!step.done && (
                <div className="flex flex-col gap-1.5">
                  {step.quickAction && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void runQuickSetup(step.quickAction!.code)}
                      className={cn(
                        "inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors disabled:opacity-60",
                        isNext
                          ? "bg-[#111318] text-white hover:bg-[#232732]"
                          : "border border-[#E4E7EC] bg-white text-[#111318] hover:border-[#CFD5DF]",
                      )}
                    >
                      {busyAction === step.quickAction.code ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : null}
                      <span className="truncate">{step.quickAction.label}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigate(step.href)}
                    className={cn(
                      "inline-flex h-8 w-full items-center justify-center gap-1 rounded-md px-2.5 text-[12px] font-medium transition-colors",
                      !step.quickAction && isNext
                        ? "bg-[#111318] text-white hover:bg-[#232732]"
                        : "border border-[#E4E7EC] bg-white text-[#525866] hover:border-[#CFD5DF] hover:text-[#111318]",
                    )}
                  >
                    <span className="truncate">{step.actionLabel}</span>
                    <ArrowRight className="size-3 shrink-0" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
