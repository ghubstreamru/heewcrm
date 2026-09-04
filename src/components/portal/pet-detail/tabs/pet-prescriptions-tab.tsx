import { Pill } from "lucide-react";
import { shortDate, type PrescriptionItem } from "../../portal-types";

export function PetPrescriptionsView({
  prescriptions,
  loading,
  error,
}: {
  prescriptions: PrescriptionItem[];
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

  if (!prescriptions || prescriptions.length === 0) {
    return (
      <div className="rounded-[28px] bg-white p-8 text-center shadow-xs">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#f8f7f4] text-muted-foreground">
          <Pill className="size-6" />
        </div>
        <h3 className="mt-3.5 text-base font-semibold text-[#202326]">Нет активных назначений</h3>
        <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed max-w-sm mx-auto">
          Все выписанные ветеринарным врачом препараты, дозировки и схемы приёма будут отображаться здесь.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {prescriptions.map((item) => (
        <div key={item.id} className="rounded-2xl bg-white p-4.5 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
              <Pill className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[#202326]">{item.name}</h4>
                <span className="rounded-full bg-emerald-100/70 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                  Активно
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {item.dosage && (
                  <span className="rounded-lg bg-black/[0.04] px-2.5 py-1 font-medium text-[#202326]">
                    Доза: {item.dosage}
                  </span>
                )}
                {item.frequency && (
                  <span className="rounded-lg bg-black/[0.04] px-2.5 py-1 font-medium text-[#202326]">
                    Частота: {item.frequency}
                  </span>
                )}
                {item.duration && (
                  <span className="rounded-lg bg-black/[0.04] px-2.5 py-1 font-medium text-[#202326]">
                    Курс: {item.duration}
                  </span>
                )}
              </div>

              {item.details && (
                <p className="mt-2.5 text-xs text-muted-foreground leading-relaxed bg-[#f8f7f4] p-2.5 rounded-xl">
                  {item.details}
                </p>
              )}

              <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground border-t border-black/[0.04] pt-2">
                <span>Назначил: {item.doctorName}</span>
                <span>{shortDate(item.prescribedAt)}</span>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
