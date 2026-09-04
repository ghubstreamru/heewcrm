import { motion } from "motion/react";
import { Check, Pill, ShieldCheck } from "lucide-react";
import { buttonGestures, cardGestures } from "../portal-motion";
import type { ActivePrescription, DiaryData } from "./diary-types";

interface PetDiaryMedicationCardProps {
  prescriptions: ActivePrescription[];
  adherence?: DiaryData["adherence"];
  onQuickLogMedication: (prescriptionName: string, dosage?: string) => Promise<void>;
  loggedMedicationsToday?: string[];
  submittingMedication?: string | null;
}

export function PetDiaryMedicationCard({
  prescriptions,
  adherence,
  onQuickLogMedication,
  loggedMedicationsToday = [],
  submittingMedication = null,
}: PetDiaryMedicationCardProps) {
  const totalPrescriptions = prescriptions.length;
  const takenCount = adherence?.takenCount ?? 0;
  const adherenceRate = adherence?.adherenceRate ?? 100;

  return (
    <motion.div
      whileHover={cardGestures.whileHover}
      className="rounded-[32px] p-7 md:p-8 bg-stone-900 text-white shadow-xl flex flex-col justify-between border border-stone-800 transition-all duration-300"
    >
      <div>
        {/* Шапка карточки */}
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-400">
            КУРС НАЗНАЧЕНИЙ
          </span>
        </div>

        <h3 className="mt-2 text-2xl font-black text-white tracking-tight">
          Лекарства на сегодня
        </h3>
        <p className="mt-1.5 text-xs text-stone-300 leading-relaxed">
          Фиксируйте приём препаратов, назначенных ветеринарным врачом.
        </p>

        {/* Две крупные плашки метрик (как в карточке 'ВАШИ ДАННЫЕ' на главной) */}
        <div className="grid grid-cols-2 gap-3.5 mt-5">
          <div className="rounded-2xl bg-white/[0.08] border border-white/10 p-4">
            <div className="text-3xl font-black text-white tracking-tight">
              {totalPrescriptions > 0 ? `${takenCount} из ${totalPrescriptions}` : "0"}
            </div>
            <div className="text-xs font-semibold text-stone-300 mt-1">
              приёмов выполнено
            </div>
          </div>

          <div className="rounded-2xl bg-white/[0.08] border border-white/10 p-4">
            <div className="text-3xl font-black text-white tracking-tight">
              {adherenceRate}%
            </div>
            <div className="text-xs font-semibold text-stone-300 mt-1">
              комплаенс курса
            </div>
          </div>
        </div>

        {/* Список препаратов либо спокойная плашка об их отсутствии */}
        <div className="mt-6 space-y-3">
          {prescriptions.length > 0 ? (
            prescriptions.map((p) => {
              const isLogged = loggedMedicationsToday.includes(p.name);
              const isSubmitting = submittingMedication === p.name;

              return (
                <div
                  key={p.id}
                  className="rounded-2xl bg-white/[0.06] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Pill className="size-4 text-emerald-400 shrink-0" />
                      <h4 className="font-bold text-white text-sm truncate">{p.name}</h4>
                    </div>
                    <p className="text-xs text-stone-300 mt-1">
                      {p.dosage} · {p.frequency}
                    </p>
                    {p.doctorName && (
                      <p className="text-[11px] text-stone-400 mt-0.5">
                        Врач: {p.doctorName}
                      </p>
                    )}
                  </div>

                  <div className="shrink-0">
                    {isLogged ? (
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/25 px-3.5 py-2 text-xs font-bold text-emerald-200 border border-emerald-500/40">
                        <Check className="size-4 text-emerald-300" />
                        [ПРИНЯТО СЕГОДНЯ]
                      </span>
                    ) : (
                      <motion.button
                        type="button"
                        whileTap={buttonGestures.whileTap}
                        disabled={isSubmitting}
                        onClick={() => onQuickLogMedication(p.name, p.dosage)}
                        className="rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-stone-900 shadow-sm hover:bg-stone-100 disabled:opacity-50 transition-all flex items-center gap-1.5"
                      >
                        {isSubmitting ? "Фиксация..." : "Отметить приём"}
                      </motion.button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 flex items-start gap-3.5">
              <div className="size-10 rounded-xl bg-white/10 flex items-center justify-center text-stone-300 shrink-0">
                <Pill className="size-5" />
              </div>
              <div>
                <h5 className="font-bold text-white text-sm">
                  Активных курсов лечения нет
                </h5>
                <p className="text-xs text-stone-300 mt-1 leading-relaxed">
                  Если ветеринарный врач назначит препарат на приёме, он появится здесь автоматически с дозировками и расписанием.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Нижний информационный футтер о триаже */}
      <div className="mt-6 pt-4 border-t border-white/10 flex items-center justify-between text-xs text-stone-400">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-stone-300" />
          <span>Контроль приёма препаратов</span>
        </div>
        <span className="text-[11px] text-stone-400">Данные доступны врачу</span>
      </div>
    </motion.div>
  );
}
