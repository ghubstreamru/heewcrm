import { Check, Calendar } from "lucide-react";
import type { PetPreferences } from "../portal-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PetPersonalizationCard({
  draft,
  onUpdateDraft,
}: {
  draft: PetPreferences;
  onUpdateDraft: (patch: Partial<PetPreferences>) => void;
}) {
  return (
    <section className="rounded-[32px] bg-white p-6 shadow-xs border border-black/[0.04]">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
          Персонализация
        </p>
        <h2 className="mt-1 text-lg font-bold tracking-tight text-[#202326]">
          Оформление карточки
        </h2>
      </div>

      {/* Выбор цвета: элегантный ряд круглых жетонов в стиле Apple с живой подписью */}
      <div className="mt-5 flex items-center justify-between rounded-2xl bg-[#f8f7f4] p-3.5 border border-black/[0.04]">
        <div>
          <p className="text-xs font-semibold text-[#202326]">Цветовой оттенок</p>
          <p className="text-[11px] text-muted-foreground">
            {draft.accent === "lilac"
              ? "Лавандовый"
              : draft.accent === "mint"
              ? "Мятный"
              : draft.accent === "peach"
              ? "Персиковый"
              : "Медовый"}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {(
            [
              { key: "yellow", label: "Медовый", bg: "bg-[#ffe6a8]" },
              { key: "lilac", label: "Лавандовый", bg: "bg-[#ddd0f1]" },
              { key: "mint", label: "Мятный", bg: "bg-[#d9ecea]" },
              { key: "peach", label: "Персиковый", bg: "bg-[#fed7aa]" },
            ] as const
          ).map((item) => {
            const isSelected = draft.accent === item.key;
            return (
              <button
                key={item.key}
                type="button"
                title={item.label}
                onClick={() => onUpdateDraft({ accent: item.key })}
                className={cn(
                  "flex size-9 items-center justify-center rounded-full border border-black/10 transition-transform duration-150 active:scale-90",
                  item.bg,
                  isSelected
                    ? "ring-2 ring-[#202326] ring-offset-2 scale-110 shadow-xs"
                    : "hover:scale-105 opacity-80 hover:opacity-100",
                )}
              />
            );
          })}
        </div>
      </div>

      {/* Главный фокус */}
      <div className="mt-5">
        <label className="block text-xs font-semibold text-muted-foreground">
          Главный фокус на карточке
        </label>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {(
            [
              { key: "balanced", label: "Сбалансированный" },
              { key: "health", label: "Вакцинация" },
              { key: "appointments", label: "Записи к врачу" },
              { key: "passport", label: "Паспорт и чип" },
            ] as const
          ).map((f) => {
            const isSelected = draft.primaryFocus === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => onUpdateDraft({ primaryFocus: f.key })}
                className={cn(
                  "rounded-xl py-2.5 px-3 text-left text-xs font-medium border transition-all",
                  isSelected
                    ? "border-[#202326] bg-[#202326] text-white shadow-xs"
                    : "border-black/[0.06] bg-[#f8f7f4] text-[#202326] hover:bg-neutral-100",
                )}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Показ веса */}
      <div className="mt-5 flex items-center justify-between border-t border-black/[0.04] pt-4">
        <div>
          <p className="text-xs font-semibold text-[#202326]">Показывать вес на карточке</p>
          <p className="text-[11px] text-muted-foreground">Отображать текущий вес рядом с возрастом</p>
        </div>
        <button
          type="button"
          onClick={() => onUpdateDraft({ showWeight: !draft.showWeight })}
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out",
            draft.showWeight ? "bg-[#202326]" : "bg-neutral-200",
          )}
        >
          <span
            className={cn(
              "pointer-events-none inline-block size-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out",
              draft.showWeight ? "translate-x-5" : "translate-x-0",
            )}
          />
        </button>
      </div>
    </section>
  );
}

export function StandaloneSaveButton({
  saving,
  isDirty,
  savedRecently,
  onSave,
}: {
  saving: boolean;
  isDirty: boolean;
  savedRecently: boolean;
  onSave: () => void;
}) {
  return (
    <div className="space-y-2 pt-1">
      <Button
        type="button"
        onClick={onSave}
        disabled={saving || (!isDirty && !savedRecently)}
        className={cn(
          "flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl text-base font-semibold shadow-md transition-all duration-200",
          savedRecently
            ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/25"
            : isDirty
            ? "bg-[#202326] text-white hover:bg-[#202326]/90 active:scale-[0.99] cursor-pointer shadow-black/15"
            : "bg-neutral-200/80 text-neutral-400 cursor-not-allowed border border-black/[0.04]",
        )}
      >
        {saving ? (
          "Сохранение изменений…"
        ) : savedRecently ? (
          <>
            <Check className="size-5" />
            <span>Настройки успешно сохранены</span>
          </>
        ) : isDirty ? (
          "Сохранить изменения"
        ) : (
          "Настройки сохранены"
        )}
      </Button>

      {isDirty && (
        <p className="text-center text-xs font-medium text-amber-700">
          Есть несохранённые параметры карточки
        </p>
      )}
    </div>
  );
}

export function InfoTile({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Calendar;
  label: string;
  value: string;
  tone: "amber" | "lilac" | "mint" | "neutral";
}) {
  const styles = {
    amber: "bg-[#fff3cf] text-[#422e06]",
    lilac: "bg-[#eee7fa] text-[#341857]",
    mint: "bg-[#e6f3f1] text-[#0f3b37]",
    neutral: "bg-white text-[#202326] shadow-xs",
  };

  const iconStyles = {
    amber: "bg-white/80 text-[#855c0a]",
    lilac: "bg-white/80 text-[#693cb0]",
    mint: "bg-white/80 text-[#1b6b63]",
    neutral: "bg-[#f8f7f4] text-muted-foreground",
  };

  return (
    <div className={cn("flex items-start gap-3.5 rounded-2xl p-4 transition-transform", styles[tone])}>
      <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl shadow-xs", iconStyles[tone])}>
        <Icon className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium opacity-70">{label}</p>
        <p className="mt-1 text-sm font-semibold tabular-nums tracking-tight">{value}</p>
      </div>
    </div>
  );
}
