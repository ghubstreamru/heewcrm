import { motion } from "motion/react";
import { ArrowRight, CheckCircle2, Clock, Edit3, Plus } from "lucide-react";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { getPetTheme } from "../portal-theme";
import { buttonGestures, cardGestures } from "../portal-motion";
import type { DiaryEntry, DiaryPetItem } from "./diary-types";
import { SYMPTOM_LABELS } from "./diary-types";

interface PetDiaryHeroCardProps {
  pet: DiaryPetItem;
  currentWeight?: number | null;
  todayEntry: DiaryEntry | null;
  onOpenCheckin: () => void;
}

export function PetDiaryHeroCard({
  pet,
  currentWeight,
  todayEntry,
  onOpenCheckin,
}: PetDiaryHeroCardProps) {
  const theme = getPetTheme(pet.preferences?.accent || null, pet.themeIndex || 0);

  const conditionTitle = todayEntry
    ? todayEntry.overallCondition === "normal"
      ? "Всё отлично и спокойно"
      : todayEntry.overallCondition === "sluggish"
        ? "Обычный день без жалоб"
        : "Зафиксированы жалобы или симптомы"
    : "Отметка на сегодня ещё не внесена";

  const conditionSubtitle = todayEntry
    ? todayEntry.overallCondition === "normal"
      ? "Бодрый, ласковый, хороший аппетит. Клиника видит стабильное состояние."
      : todayEntry.overallCondition === "sluggish"
        ? "Спокойный день, аппетит и поведение в пределах привычной нормы."
        : "Информация передана дежурным специалистам клиники для контроля."
    : "Всего 30 секунд в день помогают врачу вовремя заметить скрытые изменения здоровья.";

  const effectiveWeight = todayEntry?.weight ?? currentWeight;

  return (
    <motion.div
      whileHover={cardGestures.whileHover}
      style={{
        backgroundColor: theme.hex,
        borderColor: theme.strokeHex,
      }}
      className="relative rounded-[32px] p-7 md:p-8 border shadow-sm flex flex-col justify-between overflow-hidden transition-all duration-300"
    >
      {/* Верхний фото-баннер в стиле карточек Главного экрана */}
      <div className="relative w-full h-56 sm:h-64 rounded-[24px] overflow-hidden bg-white/60 border border-black/5 shadow-inner flex items-center justify-center">
        {pet.photoDataUrl ? (
          <img
            src={pet.photoDataUrl}
            alt={pet.alias}
            className="size-full object-cover"
          />
        ) : (
          <div className="flex flex-col items-center justify-center p-6 text-center">
            <div className="size-20 rounded-full bg-white/80 shadow-xs flex items-center justify-center mb-3">
              <AnimalTypeIcon type={pet.type} className="size-10 text-stone-600" />
            </div>
            <p className="text-xs font-semibold text-stone-600">
              {pet.typeLabel || animalTypeLabel(pet.type)} · {pet.alias}
            </p>
          </div>
        )}

        {/* Плавающий бейдж статуса дня поверх фото */}
        <div className="absolute top-4 left-4">
          {todayEntry ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 backdrop-blur-md px-3 py-1 text-xs font-bold text-stone-900 shadow-sm border border-black/5">
              <CheckCircle2 className="size-3.5 text-emerald-600" />
              <span>Отмечено</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-900/85 backdrop-blur-md px-3 py-1 text-xs font-bold text-white shadow-sm">
              <Clock className="size-3.5 text-stone-300" />
              <span>Нет отметки</span>
            </span>
          )}
        </div>
      </div>

      {/* Описание состояния и метрики дня */}
      <div className="mt-6 flex-1 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-600">
              САМОЧУВСТВИЕ СЕГОДНЯ
            </span>
            {effectiveWeight != null && (
              <span className="text-xs font-bold text-stone-700 bg-white/70 px-2.5 py-1 rounded-full border border-black/5">
                Вес: {effectiveWeight} кг
              </span>
            )}
          </div>

          <h3 className="mt-2 text-2xl font-black text-stone-900 tracking-tight">
            {conditionTitle}
          </h3>
          <p className="mt-2 text-sm text-stone-700 leading-relaxed max-w-lg">
            {conditionSubtitle}
          </p>

          {/* Плашки с зафиксированными симптомами если есть */}
          {todayEntry && todayEntry.symptoms && todayEntry.symptoms.length > 0 && (
            <div className="mt-3.5 flex flex-wrap gap-1.5">
              {todayEntry.symptoms.map((s, idx) => (
                <span
                  key={idx}
                  className="rounded-xl bg-amber-500/15 border border-amber-500/25 px-2.5 py-1 text-xs font-bold text-amber-950"
                >
                  {SYMPTOM_LABELS[s] || s}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Кнопка главного действия (строго одна строка) */}
        <div className="mt-7 pt-2">
          <motion.button
            type="button"
            whileTap={buttonGestures.whileTap}
            onClick={onOpenCheckin}
            className="w-full sm:w-auto inline-flex items-center justify-between gap-4 rounded-full bg-white text-stone-900 px-6 py-3.5 font-extrabold text-sm shadow-sm hover:shadow-md border border-stone-200/80 transition-all duration-200 group"
          >
            <div className="flex items-center gap-2.5 whitespace-nowrap">
              {todayEntry ? (
                <Edit3 className="size-4 text-stone-700" />
              ) : (
                <Plus className="size-4 text-stone-900" />
              )}
              <span>
                {todayEntry ? "Изменить отметку" : "Отметить день"}
              </span>
            </div>
            <div className="size-7 shrink-0 rounded-full bg-stone-100 flex items-center justify-center text-stone-700 group-hover:bg-stone-900 group-hover:text-white transition-colors">
              <ArrowRight className="size-3.5" />
            </div>
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}
