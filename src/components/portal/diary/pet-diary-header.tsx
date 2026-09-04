import { motion } from "motion/react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { getPetTheme } from "../portal-theme";
import { cardGestures } from "../portal-motion";
import type { DiaryPetItem } from "./diary-types";

interface PetDiaryHeaderProps {
  pets: DiaryPetItem[];
  selectedPetId: number;
  onSelectPet: (id: number) => void;
  todayPetIdsWithEntry?: number[];
}

export function PetDiaryHeader({
  pets,
  selectedPetId,
  onSelectPet,
  todayPetIdsWithEntry = [],
}: PetDiaryHeaderProps) {
  const selectedPet = pets.find((p) => p.id === selectedPetId) || pets[0];

  return (
    <div className="space-y-6">
      {/* Заголовок страницы в едином стиле Heew Care */}
      <div>
        <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
          ДОМАШНИЙ МОНИТОРИНГ
        </span>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
          Как поживает {selectedPet?.alias || "ваш питомец"}?
        </h1>
        <p className="mt-2 text-sm text-stone-600 max-w-2xl leading-relaxed">
          Отмечайте самочувствие в пару кликов. Клиника видит динамику и вовремя поможет при тревожных симптомах.
        </p>
      </div>

      {/* Селектор питомцев в стиле карточек Главного экрана */}
      {pets.length > 1 && (
        <div>
          <div className="flex items-center justify-between pb-4">
            <span className="text-xs font-bold uppercase tracking-wider text-stone-500">
              Выберите питомца
            </span>
            <span className="text-xs font-semibold text-stone-600">
              Активен: <strong className="text-stone-900">{selectedPet?.alias}</strong>
            </span>
          </div>

          <div className="flex flex-wrap gap-4">
            {pets.map((p, idx) => {
              const isActive = p.id === selectedPetId;
              const hasToday = todayPetIdsWithEntry.includes(p.id);
              const theme = getPetTheme(p.preferences?.accent || null, idx);

              return (
                <motion.button
                  key={p.id}
                  type="button"
                  whileHover={cardGestures.whileHover}
                  whileTap={cardGestures.whileTap}
                  onClick={() => onSelectPet(p.id)}
                  style={{
                    backgroundColor: isActive ? theme.hex : "#ffffff",
                    borderColor: isActive ? theme.strokeHex : "rgba(0,0,0,0.06)",
                  }}
                  className={cn(
                    "min-w-[260px] flex-1 max-w-md text-left rounded-[28px] p-4 border transition-all duration-200 flex items-center justify-between group shadow-xs",
                    isActive
                      ? "ring-2 ring-stone-900/10 shadow-sm"
                      : "hover:border-stone-300 hover:bg-stone-50/60",
                  )}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative size-13 shrink-0 rounded-2xl overflow-hidden bg-white/80 border border-black/5 shadow-2xs flex items-center justify-center">
                      {p.photoDataUrl ? (
                        <img
                          src={p.photoDataUrl}
                          alt={p.alias}
                          className="size-full object-cover"
                        />
                      ) : (
                        <AnimalTypeIcon
                          type={p.type}
                          className="size-6 text-stone-600"
                        />
                      )}
                    </div>

                    <div className="min-w-0">
                      <h4 className="font-extrabold text-stone-900 text-base whitespace-nowrap">
                        {p.alias}
                      </h4>
                      <p className="text-xs text-stone-600 truncate mt-0.5">
                        {p.typeLabel || p.type}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 pl-2">
                    {hasToday ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-900 border border-emerald-500/25">
                        <Check className="size-3.5 text-emerald-700" />
                        <span>Отмечено</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-600 border border-stone-200/60">
                        <span>Нужна отметка</span>
                      </span>
                    )}
                  </div>
                </motion.button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
