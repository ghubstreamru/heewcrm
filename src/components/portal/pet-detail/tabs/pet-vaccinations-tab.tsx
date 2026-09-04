import { Syringe } from "lucide-react";
import { shortDate, type VaccinationItem } from "../../portal-types";

export function PetVaccinationsView({
  vaccinations,
  loading,
  error,
}: {
  vaccinations: VaccinationItem[];
  loading: boolean;
  error: string;
}) {
  if (loading) {
    return (
      <div className="space-y-3 py-2">
        {[1, 2].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-black/[0.04]" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-red-200/70 bg-red-50/60 p-5 text-sm text-red-700">
        {error}
      </div>
    );
  }

  if (!vaccinations || vaccinations.length === 0) {
    return (
      <div className="rounded-[28px] bg-white p-8 text-center shadow-xs">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#f8f7f4] text-muted-foreground">
          <Syringe className="size-6" />
        </div>
        <h3 className="mt-3.5 text-base font-semibold text-[#202326]">Вакцинации не найдены</h3>
        <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed max-w-sm mx-auto">
          Здесь хранится официальный паспорт прививок с номерами партий и датами следующих ревакцинаций.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {vaccinations.map((v) => (
        <div key={v.id} className="rounded-2xl bg-white p-4.5 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
              <Syringe className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[#202326]">{v.vaccineName || "Вакцина"}</h4>
                <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {shortDate(v.administeredAt)}
                </span>
              </div>

              {v.disease && (
                <p className="mt-0.5 text-xs text-muted-foreground">Защита от: {v.disease}</p>
              )}

              <div className="mt-2.5 flex flex-wrap gap-2 text-xs">
                {v.batchNumber && (
                  <span className="rounded-lg bg-black/[0.04] px-2.5 py-1 font-mono text-[11px] text-[#202326]">
                    Серия: {v.batchNumber}
                  </span>
                )}
                {v.manufacturer && (
                  <span className="rounded-lg bg-black/[0.04] px-2.5 py-1 text-muted-foreground">
                    {v.manufacturer}
                  </span>
                )}
              </div>

              {v.nextDueAt && (
                <div className="mt-3 flex items-center justify-between rounded-xl bg-purple-50/70 p-2.5 text-xs text-purple-900 border border-purple-100">
                  <span className="font-semibold">Следующая ревакцинация:</span>
                  <span className="font-bold tabular-nums">{shortDate(v.nextDueAt)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
