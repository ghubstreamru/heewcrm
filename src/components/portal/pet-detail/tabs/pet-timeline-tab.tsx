import { useState } from "react";
import { Stethoscope, Syringe, FileText, ChevronDown, ExternalLink, Calendar } from "lucide-react";
import { shortDateTime, type TimelineEvent } from "../../portal-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PetTimelineView({
  timeline,
  loading,
  error,
  onBookAgain,
}: {
  timeline: TimelineEvent[];
  loading: boolean;
  error: string;
  onBookAgain?: () => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="space-y-3 py-2">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-black/[0.04]" />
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

  if (!timeline || timeline.length === 0) {
    return (
      <div className="rounded-[28px] bg-white p-8 text-center shadow-xs">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#f8f7f4] text-muted-foreground">
          <Stethoscope className="size-6" />
        </div>
        <h3 className="mt-3.5 text-base font-semibold text-[#202326]">Медицинская история пуста</h3>
        <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed max-w-sm mx-auto">
          После завершения приёма у врача здесь автоматически появятся диагнозы, протоколы осмотров и назначения.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {timeline.map((event) => {
        const isExpanded = expandedId === event.id;
        const hasDetails = Boolean(
          event.details?.complaint ||
          event.details?.recommendation ||
          event.details?.description ||
          (event.details?.items && event.details.items.length > 0) ||
          event.details?.weight ||
          event.details?.temperature ||
          event.type === "document"
        );

        return (
          <div
            key={event.id}
            className="group rounded-2xl bg-white p-4 shadow-xs transition-shadow hover:shadow-sm"
          >
            <div
              className={cn(
                "flex items-start justify-between gap-3",
                hasDetails && "cursor-pointer select-none"
              )}
              onClick={() => hasDetails && setExpandedId(isExpanded ? null : event.id)}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-semibold",
                    event.type === "medical_record" && "bg-amber-50 text-amber-700",
                    event.type === "vaccination" && "bg-purple-50 text-purple-700",
                    event.type === "document" && "bg-emerald-50 text-emerald-700"
                  )}
                >
                  {event.type === "medical_record" && <Stethoscope className="size-5" />}
                  {event.type === "vaccination" && <Syringe className="size-5" />}
                  {event.type === "document" && <FileText className="size-5" />}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                      {shortDateTime(event.date)}
                    </span>
                    {event.type === "medical_record" && (
                      <span className="rounded-md bg-amber-100/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        Приём
                      </span>
                    )}
                    {event.type === "vaccination" && (
                      <span className="rounded-md bg-purple-100/70 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800">
                        Вакцинация
                      </span>
                    )}
                    {event.type === "document" && (
                      <span className="rounded-md bg-emerald-100/70 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                        Документ
                      </span>
                    )}
                  </div>

                  <h4 className="mt-1 text-sm font-semibold text-[#202326] leading-snug">
                    {event.title}
                  </h4>

                  {event.doctorName && (
                    <p className="mt-0.5 text-xs text-muted-foreground">Врач: {event.doctorName}</p>
                  )}
                </div>
              </div>

              {hasDetails && (
                <button
                  type="button"
                  className="shrink-0 p-1 text-muted-foreground hover:text-[#202326]"
                  aria-label="Подробнее"
                >
                  <ChevronDown
                    className={cn("size-4 transition-transform duration-200", isExpanded && "rotate-180")}
                  />
                </button>
              )}
            </div>

            {isExpanded && (
              <div className="mt-3.5 border-t border-black/[0.05] pt-3 text-xs space-y-2.5">
                {(event.details.weight || event.details.temperature) && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {event.details.weight ? (
                      <span className="rounded-lg bg-black/[0.04] px-2.5 py-1 font-medium text-[#202326]">
                        Вес: {event.details.weight} кг
                      </span>
                    ) : null}
                    {event.details.temperature ? (
                      <span className="rounded-lg bg-black/[0.04] px-2.5 py-1 font-medium text-[#202326]">
                        Температура: {event.details.temperature} °C
                      </span>
                    ) : null}
                  </div>
                )}

                {event.details.complaint && (
                  <div>
                    <span className="font-semibold text-muted-foreground">Жалобы: </span>
                    <span className="text-[#202326]">{event.details.complaint}</span>
                  </div>
                )}

                {event.details.description && (
                  <div>
                    <span className="font-semibold text-muted-foreground">Анамнез и осмотр: </span>
                    <span className="text-[#202326]">{event.details.description}</span>
                  </div>
                )}

                {event.details.recommendation && (
                  <div className="rounded-xl bg-amber-50/70 p-3 text-amber-900 border border-amber-200/50">
                    <span className="font-semibold">Рекомендации врача: </span>
                    <span>{event.details.recommendation}</span>
                  </div>
                )}

                {event.details.items && event.details.items.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    <p className="font-semibold text-muted-foreground">Назначения и процедуры:</p>
                    <ul className="space-y-1">
                      {event.details.items.map((item) => (
                        <li key={item.id} className="flex items-start gap-2 text-xs text-[#202326]">
                          <span className="text-muted-foreground">•</span>
                          <span>
                            <strong className="font-medium">{item.name}</strong>
                            {item.dosage ? ` — ${item.dosage}` : ""}
                            {item.frequency ? `, ${item.frequency}` : ""}
                            {item.duration ? ` (${item.duration})` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {event.type === "document" && event.details.documentId && (
                  <div className="pt-1">
                    <a
                      href={`/api/portal/documents/${event.details.documentId}?view=html`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-800"
                    >
                      <ExternalLink className="size-3.5" />
                      <span>Открыть для просмотра и печати</span>
                    </a>
                  </div>
                )}

                {event.type === "medical_record" && onBookAgain && (
                  <div className="pt-2 border-t border-black/[0.04] flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={onBookAgain}
                      className="gap-1.5 rounded-xl text-xs font-semibold"
                    >
                      <Calendar className="size-3.5" />
                      <span>Записаться снова</span>
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
