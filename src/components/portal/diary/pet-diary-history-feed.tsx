import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  MessageSquare,
  Play,
  RefreshCw,
  Stethoscope,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { cardGestures } from "../portal-motion";
import type { DiaryEntry } from "./diary-types";
import {
  ACTIVITY_LABELS,
  APPETITE_LABELS,
  SYMPTOM_LABELS,
} from "./diary-types";

function formatEntryDateTime(dateStr?: string): { date: string; time: string } {
  if (!dateStr) return { date: "—", time: "" };
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) {
    const parts = dateStr.split(" ");
    return { date: parts[0] || dateStr, time: parts[1]?.slice(0, 5) || "" };
  }
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();

  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

  if (isToday) {
    return { date: "Сегодня", time };
  }
  if (isYesterday) {
    return { date: "Вчера", time };
  }
  const months = [
    "янв.", "февр.", "марта", "апр.", "мая", "июня",
    "июля", "авг.", "сент.", "окт.", "нояб.", "дек."
  ];
  return { date: `${d.getDate()} ${months[d.getMonth()]}`, time };
}

interface PetDiaryHistoryFeedProps {
  entries: DiaryEntry[];
  onRefresh: () => void;
  loading: boolean;
}

export function PetDiaryHistoryFeed({
  entries,
  onRefresh,
  loading,
}: PetDiaryHistoryFeedProps) {
  const [lightboxItem, setLightboxItem] = useState<{
    url: string;
    mediaType: "image" | "video";
    caption?: string;
    fileName?: string;
  } | null>(null);

  // Последние 14 дней для визуальной ленты (гарантированная сетка без скроллбара)
  const now = new Date();
  const last14Days = Array.from({ length: 14 }).map((_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (13 - i));
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const iso = `${year}-${month}-${day}`;
    const dayEntry = entries.find((e) => {
      if (!e.entryDate) return false;
      return e.entryDate.startsWith(iso) || e.entryDate.split(" ")[0].split("T")[0] === iso;
    });
    return {
      dayNum: d.getDate(),
      iso,
      entry: dayEntry,
    };
  });

  return (
    <div className="space-y-6">
      {/* Шапка раздела истории */}
      <div className="flex items-center justify-between">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-500">
            ИСТОРИЯ НАБЛЮДЕНИЙ
          </span>
          <h3 className="mt-1 text-2xl font-black text-stone-900 tracking-tight">
            Динамика самочувствия
          </h3>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-2xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-bold text-stone-700 shadow-xs hover:bg-stone-50 active:scale-95 transition-all"
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          <span>Обновить</span>
        </button>
      </div>

      {/* 14-дневная лента регулярности чекинов (чистая сетка, без скролла) */}
      <div className="rounded-[28px] bg-white border border-stone-100 p-5 shadow-xs overflow-hidden">
        <div className="flex items-center justify-between text-xs pb-3 border-b border-stone-100">
          <span className="font-extrabold text-stone-700">Последние 14 дней</span>
          <span className="text-stone-400 text-[11px]">история самочувствия</span>
        </div>

        <div className="mt-3.5 grid grid-cols-7 sm:grid-cols-14 gap-1.5 w-full">
          {last14Days.map((d) => {
            const hasEntry = Boolean(d.entry);
            const isGood = d.entry?.overallCondition === "normal";
            const isSluggish = d.entry?.overallCondition === "sluggish";
            const isBad = d.entry?.overallCondition === "bad";

            return (
              <div
                key={d.iso}
                className="flex flex-col items-center gap-1.5 py-1"
              >
                <span className="text-[10px] font-bold text-stone-500">
                  {d.dayNum}
                </span>
                <div
                  className={cn(
                    "size-6 rounded-full flex items-center justify-center text-[10px] transition-all",
                    !hasEntry && "bg-stone-100 border border-stone-200/70 text-transparent",
                    isGood && "bg-emerald-500 text-white font-bold shadow-2xs",
                    isSluggish && "bg-[#9b82c6] text-white font-bold shadow-2xs",
                    isBad && "bg-amber-500 text-white font-bold shadow-2xs",
                  )}
                  title={
                    hasEntry
                      ? `${d.iso}: ${
                          isGood ? "Отлично" : isSluggish ? "Обычный" : "Жалобы"
                        }`
                      : `${d.iso}: Нет отметки`
                  }
                >
                  {hasEntry ? "•" : ""}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Список карточек истории наблюдений */}
      {entries.length === 0 ? (
        <div className="rounded-[28px] bg-white border border-stone-100 p-8 text-center shadow-xs">
          <div className="size-12 rounded-full bg-stone-100 mx-auto flex items-center justify-center text-stone-400 mb-3">
            <Calendar className="size-6" />
          </div>
          <h4 className="font-bold text-stone-900 text-base">История пока пуста</h4>
          <p className="text-xs text-stone-500 mt-1 max-w-sm mx-auto">
            Здесь появятся ваши ежедневные отметки о самочувствии, весе и комментариях лечащего врача.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <AnimatePresence initial={false}>
            {entries.map((entry) => {
              const complaints: string[] = [];

              if (Array.isArray(entry.symptoms)) {
                entry.symptoms.forEach((s) => {
                  const label = SYMPTOM_LABELS[s] || s;
                  if (label && !complaints.includes(label)) {
                    complaints.push(label);
                  }
                });
              }

              if (entry.appetite && entry.appetite !== "normal") {
                const appLabel = APPETITE_LABELS[entry.appetite];
                if (appLabel && !complaints.includes(appLabel)) {
                  complaints.push(appLabel);
                }
              }

              if (entry.activity && entry.activity !== "normal") {
                const actLabel = ACTIVITY_LABELS[entry.activity];
                if (actLabel && !complaints.includes(actLabel)) {
                  complaints.push(actLabel);
                }
              }

              let cleanNotes = (entry.notes || "").trim();
              const thirstMatch = cleanNotes.match(/(?:Жажда|Вода):\s*([^\n\r.]+)/i);
              if (thirstMatch) {
                const thirstVal = thirstMatch[1].trim();
                if (
                  thirstVal &&
                  !thirstVal.toLowerCase().includes("обычно") &&
                  !thirstVal.toLowerCase().includes("норм")
                ) {
                  const thirstComplaint = `Жажда: ${thirstVal}`;
                  if (!complaints.includes(thirstComplaint)) {
                    complaints.push(thirstComplaint);
                  }
                }
                cleanNotes = cleanNotes.replace(/(?:Жажда|Вода):\s*[^\n\r.]+[.]?\s*/i, "").trim();
              }

              if (
                complaints.length === 0 &&
                (entry.overallCondition === "bad" || entry.overallCondition === "critical")
              ) {
                complaints.push("Общее недомогание / ухудшение самочувствия");
              }

              const hasComplaints = complaints.length > 0;

              return (
                <motion.div
                  key={entry.id}
                  layout
                  initial={{ opacity: 0, y: -12, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  whileHover={cardGestures.whileHover}
                  className="rounded-[28px] bg-white border border-stone-100 p-6 shadow-xs hover:shadow-md transition-all duration-200"
                >
                  {/* Верхняя строка карточки: Дата, время и статус */}
                  {(() => {
                    const dt = formatEntryDateTime(entry.entryDate);
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-100">
                        <div className="flex items-center gap-2">
                          <Clock className="size-4 text-stone-400" />
                          <span className="font-extrabold text-stone-900 text-sm">
                            {dt.date}
                          </span>
                          {dt.time && (
                            <span className="text-xs font-semibold text-stone-500">
                              в {dt.time}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {hasComplaints ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-950 border border-amber-500/30">
                              <AlertCircle className="size-3.5 text-amber-600" />
                              <span>Есть жалобы</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-800 border border-emerald-500/20">
                              <CheckCircle2 className="size-3.5 text-emerald-600" />
                              <span>Всё в порядке</span>
                            </span>
                          )}

                          {entry.triageStatus === "reviewed" && (
                            <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-bold text-blue-800 border border-blue-500/20">
                              Врач ознакомлен
                            </span>
                          )}
                          {entry.triageStatus === "contacted" && (
                            <span className="rounded-full bg-purple-500/10 px-2.5 py-0.5 text-[11px] font-bold text-purple-800 border border-purple-500/20">
                              Клиника связалась
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Тело карточки: аккуратный список жалоб или позитивная плашка */}
                  <div className="mt-3.5 space-y-3.5">
                    {hasComplaints ? (
                      <div>
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-900/90 block mb-2">
                          Зафиксированные жалобы:
                        </span>
                        <ul className="space-y-2.5 pl-0.5">
                          {complaints.map((item, i) => (
                            <li
                              key={i}
                              className="flex items-start gap-3 text-sm font-medium text-stone-800 leading-relaxed"
                            >
                              <span className="size-2 rounded-full bg-rose-500 mt-2 shrink-0 shadow-2xs" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-emerald-50/60 border border-emerald-200/50 p-4 flex items-center gap-3.5 text-emerald-950">
                        <div className="size-8 rounded-full bg-emerald-100 flex items-center justify-center shrink-0 text-emerald-700">
                          <CheckCircle2 className="size-4" />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-emerald-950">
                            Отличный день, жалоб нет!
                          </h4>
                          <p className="text-xs text-emerald-800/80 mt-0.5">
                            Питомец чувствует себя хорошо, чекин выполнен вовремя.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Комментарий владельца */}
                    {Boolean(cleanNotes) && (
                      <div className="rounded-2xl bg-stone-50/80 border border-stone-200/60 p-3.5 text-xs text-stone-800">
                        <div className="flex items-center gap-1.5 font-bold text-stone-500 uppercase tracking-wider text-[10px] pb-1">
                          <MessageSquare className="size-3 text-stone-400" />
                          <span>Комментарий владельца</span>
                        </div>
                        <p className="leading-relaxed text-stone-700">{cleanNotes}</p>
                      </div>
                    )}

                    {/* Физические замеры */}
                    {(entry.weight != null ||
                      entry.temperature != null ||
                      entry.respiratoryRate != null) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-stone-100 text-xs text-stone-500 font-medium tabular-nums">
                        {entry.weight != null && (
                          <span>
                            Вес: <strong className="text-stone-800">{entry.weight} кг</strong>
                          </span>
                        )}
                        {entry.temperature != null && (
                          <span>
                            Температура: <strong className="text-stone-800">{entry.temperature} °C</strong>
                          </span>
                        )}
                        {entry.respiratoryRate != null && (
                          <span>
                            Дыхание: <strong className="text-stone-800">{entry.respiratoryRate}/мин</strong>
                          </span>
                        )}
                      </div>
                    )}

                    {/* Вложения фото и видео */}
                    {entry.attachments && entry.attachments.length > 0 && (
                      <div className="pt-2">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-500 block mb-2">
                          Фото и видео ({entry.attachments.length}):
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {entry.attachments.map((att, idx) => {
                            const mediaSrc = att.url || att.dataUrl || "";
                            const isVideo =
                              att.mediaType === "video" ||
                              att.mimeType?.startsWith("video");
                            return (
                              <button
                                key={idx}
                                type="button"
                                onClick={() =>
                                  setLightboxItem({
                                    url: mediaSrc,
                                    mediaType: isVideo ? "video" : "image",
                                    caption: att.caption,
                                    fileName: att.fileName,
                                  })
                                }
                                className="group relative aspect-video w-full rounded-2xl overflow-hidden bg-stone-900 border border-stone-200 text-left focus:outline-hidden hover:opacity-95 transition-all shadow-2xs"
                              >
                                {isVideo ? (
                                  <>
                                    <video
                                      src={mediaSrc}
                                      className="w-full h-full object-cover"
                                      preload="metadata"
                                    />
                                    <div className="absolute inset-0 bg-stone-950/30 group-hover:bg-stone-950/20 flex items-center justify-center transition-colors">
                                      <div className="size-9 rounded-full bg-stone-900/80 text-white flex items-center justify-center backdrop-blur-xs group-hover:scale-110 transition-transform">
                                        <Play className="size-4 fill-white ml-0.5" />
                                      </div>
                                    </div>
                                  </>
                                ) : (
                                  <img
                                    src={mediaSrc}
                                    alt={att.caption || att.fileName}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  />
                                )}

                                {Boolean(att.caption) && (
                                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-stone-950/80 via-stone-950/40 to-transparent p-2 pt-4">
                                    <p className="text-[11px] font-medium text-white line-clamp-1">
                                      {att.caption}
                                    </p>
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Ответ врача клиники */}
                    {entry.clinicalReply && (
                      <div className="mt-3 rounded-2xl bg-emerald-50/80 border border-emerald-200/70 p-4 text-xs text-emerald-950">
                        <div className="flex items-center gap-2 font-extrabold text-emerald-900 pb-1">
                          <Stethoscope className="size-4 text-emerald-700" />
                          <span>
                            Комментарий врача {entry.reviewerName ? `(${entry.reviewerName})` : ""}
                          </span>
                        </div>
                        <p className="mt-1 leading-relaxed">{entry.clinicalReply}</p>
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Полноэкранный просмотр медиа (Lightbox) */}
      <AnimatePresence>
        {lightboxItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setLightboxItem(null)}
            className="fixed inset-0 z-50 bg-stone-950/90 backdrop-blur-md flex flex-col items-center justify-center p-4 sm:p-6"
          >
            {/* Кнопка закрытия */}
            <button
              type="button"
              onClick={() => setLightboxItem(null)}
              className="absolute top-4 right-4 sm:top-6 sm:right-6 size-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors focus:outline-hidden"
              title="Закрыть"
            >
              <X className="size-6" />
            </button>

            {/* Медиа-контейнер */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-4xl max-h-[80vh] flex flex-col items-center justify-center"
            >
              {lightboxItem.mediaType === "video" ? (
                <video
                  src={lightboxItem.url}
                  controls
                  autoPlay
                  className="max-h-[75vh] max-w-full rounded-2xl shadow-2xl bg-black"
                />
              ) : (
                <img
                  src={lightboxItem.url}
                  alt={lightboxItem.fileName || "Медиа"}
                  className="max-h-[75vh] max-w-full rounded-2xl object-contain shadow-2xl"
                />
              )}

              {/* Подпись к медиа */}
              {(lightboxItem.caption || lightboxItem.fileName) && (
                <div className="mt-4 text-center max-w-xl px-4 py-2 rounded-xl bg-stone-900/80 backdrop-blur-xs text-white">
                  {lightboxItem.caption && (
                    <p className="text-sm font-semibold">{lightboxItem.caption}</p>
                  )}
                  {lightboxItem.fileName && (
                    <p className="text-xs text-stone-400 mt-0.5">{lightboxItem.fileName}</p>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
