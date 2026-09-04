import { motion } from "motion/react";
import {
  PawPrint,
  Calendar,
  ShieldCheck,
  ChevronRight,
  FileText,
} from "lucide-react";
import { age, shortDate, shortDateTime, type Bootstrap } from "../portal-types";
import { getPetTheme } from "../portal-theme";
import { containerVariants, itemVariants, cardGestures } from "../portal-motion";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { cn } from "@/lib/utils";
import { PetVisual } from "../ui/pet-visual";

export function PetsOverview({
  data,
  onOpenPet,
}: {
  data: Bootstrap | null;
  onOpenPet: (id: number) => void;
}) {
  const pets = data?.pets || [];

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="show"
      className="mx-auto max-w-[1240px] space-y-8"
    >
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
          {data?.clinic?.name || "Ваша клиника"}
        </p>
        <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-[#202326] sm:text-4xl">
          Как поживают ваши питомцы?
        </h1>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          Важные события и история здоровья в одном спокойном пространстве.
        </p>
      </div>

      {!pets.length ? (
        <motion.div variants={itemVariants} className="rounded-[32px] border border-dashed border-black/10 bg-white p-12 text-center shadow-xs">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[#f8f7f4] text-muted-foreground">
            <PawPrint className="size-7" />
          </div>
          <h2 className="mt-4 text-xl font-semibold tracking-tight">Питомцы пока не привязаны</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Попросите регистратуру клиники пригласить вас в кабинет владельца. После подтверждения питомцы появятся здесь.
          </p>
        </motion.div>
      ) : (
        <>
          {/* Сетка чистых, уютных пастельных карточек питомцев */}
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,.65fr)]">
            {pets.map((pet, index) => {
              const theme = getPetTheme(pet, index);
              const showWeight = pet.preferences?.showWeight !== false;
              const focus = pet.preferences?.primaryFocus || "balanced";

              return (
                <motion.button
                  key={pet.id}
                  variants={itemVariants}
                  whileTap={cardGestures.whileTap}
                  whileHover={cardGestures.whileHover}
                  onClick={() => onOpenPet(pet.id)}
                  className={cn(
                    "group flex flex-col justify-between rounded-[32px] p-5 text-left shadow-xs transition-all hover:shadow-md sm:p-6 transform-gpu",
                    theme.card,
                  )}
                >
                  <div className="w-full">
                    <PetVisual pet={pet} large themeIndex={index} />
                    <div className="pt-5">
                      <div className="flex items-baseline justify-between gap-3">
                        <h2 className="text-2xl font-bold tracking-tight">{pet.alias}</h2>
                        <div className="text-xs font-medium opacity-75 tabular-nums">
                          <span>{age(pet.birthday)}</span>
                          {showWeight && pet.weight ? <span> · {pet.weight} кг</span> : null}
                        </div>
                      </div>
                      <p className="mt-1 truncate text-sm opacity-80">
                        {animalTypeLabel(pet.type)}{pet.breed ? ` · ${pet.breed}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 flex items-center justify-between gap-3 pt-2">
                    <div className="min-w-0">
                      {/* Отображение бейджа с учётом приоритета владельца */}
                      {focus === "appointments" && pet.summary.nextAppointment ? (
                        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-xs", theme.pill)}>
                          <Calendar className="size-3.5 shrink-0" />
                          <span className="truncate tabular-nums">Приём {shortDateTime(pet.summary.nextAppointment.appointmentAt)}</span>
                        </span>
                      ) : focus === "health" && pet.summary.nextVaccine ? (
                        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-xs", theme.pill)}>
                          <Calendar className="size-3.5 shrink-0" />
                          <span className="truncate tabular-nums">Вакцинация {shortDate(pet.summary.nextVaccine.nextDueAt)}</span>
                        </span>
                      ) : focus === "passport" && pet.chipNumber ? (
                        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-xs font-mono", theme.pill)}>
                          <ShieldCheck className="size-3.5 shrink-0" />
                          <span className="truncate">Чип {pet.chipNumber}</span>
                        </span>
                      ) : pet.summary.nextAppointment ? (
                        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-xs", theme.pill)}>
                          <Calendar className="size-3.5 shrink-0" />
                          <span className="truncate tabular-nums">Приём {shortDateTime(pet.summary.nextAppointment.appointmentAt)}</span>
                        </span>
                      ) : pet.summary.nextVaccine ? (
                        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-xs", theme.pill)}>
                          <Calendar className="size-3.5 shrink-0" />
                          <span className="truncate tabular-nums">Вакцинация {shortDate(pet.summary.nextVaccine.nextDueAt)}</span>
                        </span>
                      ) : (
                        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium shadow-xs", theme.pill)}>
                          {pet.status === "active" ? "Профиль питомца" : "История питомца"}
                        </span>
                      )}
                    </div>
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/90 text-[#202326] shadow-xs transition-transform group-hover:translate-x-1">
                      <ChevronRight className="size-5" />
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </div>

          {/* Сводка и показатели */}
          <div className="grid gap-6 lg:grid-cols-[1.15fr_.85fr]">
            <motion.section
              variants={itemVariants}
              className="rounded-[32px] bg-white p-6 shadow-xs sm:p-7"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-muted-foreground/80">Сводка</p>
                  <h2 className="mt-1.5 text-xl font-bold tracking-tight text-[#202326]">Что важно сегодня</h2>
                </div>
                <div className="flex size-10 items-center justify-center rounded-2xl bg-[#f8f7f4] text-muted-foreground">
                  <FileText className="size-5" />
                </div>
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {pets.slice(0, 4).map((pet) => (
                  <motion.button
                    key={pet.id}
                    onClick={() => onOpenPet(pet.id)}
                    whileTap={cardGestures.whileTap}
                    whileHover={cardGestures.whileHover}
                    className="flex flex-col justify-between rounded-2xl bg-[#f4f0fb] p-4 text-left transition-colors hover:bg-[#eee7fa]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-semibold text-sm text-[#202326]">{pet.alias}</span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {pet.summary.nextAppointment
                        ? `${shortDateTime(pet.summary.nextAppointment.appointmentAt)} · ${pet.summary.nextAppointment.reason || "Приём"}`
                        : pet.summary.nextVaccine
                        ? `${pet.summary.nextVaccine.vaccineName || "Вакцинация"} · ${shortDate(pet.summary.nextVaccine.nextDueAt)}`
                        : "Новых событий нет"}
                    </p>
                  </motion.button>
                ))}
              </div>
            </motion.section>

            <motion.section
              variants={itemVariants}
              className="rounded-[32px] bg-[#202326] p-6 text-white shadow-xs sm:p-7"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-white/50">Ваши данные</p>
              <div className="mt-6 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white/10 p-4">
                  <p className="text-3xl font-bold tabular-nums tracking-tight">
                    {pets.reduce((sum, pet) => sum + pet.summary.completedVisits, 0)}
                  </p>
                  <p className="mt-1 text-xs text-white/60">завершённых визитов</p>
                </div>
                <div className="rounded-2xl bg-white/10 p-4">
                  <p className="text-3xl font-bold tabular-nums tracking-tight">
                    {pets.filter((pet) => pet.summary.nextVaccine).length}
                  </p>
                  <p className="mt-1 text-xs text-white/60">ближайших вакцинаций</p>
                </div>
              </div>
              <p className="mt-6 text-sm text-white/65">
                Откройте карточку питомца, чтобы посмотреть его паспорт и доступные медицинские данные.
              </p>
            </motion.section>
          </div>
        </>
      )}
    </motion.div>
  );
}
