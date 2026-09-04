import { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ArrowLeft, ShieldCheck, Calendar, FileText, CreditCard } from "lucide-react";
import {
  PET_TABS,
  getInitialTab,
  api,
  age,
  money,
  shortDate,
  shortDateTime,
  type Pet,
  type PetPreferences,
  type PetTab,
  type PetHealthData,
} from "../portal-types";
import { getPetTheme } from "../portal-theme";
import { buttonGestures, motionSpring } from "../portal-motion";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { cn } from "@/lib/utils";
import { PetHeroVisual } from "./pet-hero-visual";
import { PetPersonalizationCard, StandaloneSaveButton, InfoTile } from "./pet-personalization-card";
import { PetTimelineView } from "./tabs/pet-timeline-tab";
import { PetPrescriptionsView } from "./tabs/pet-prescriptions-tab";
import { PetVaccinationsView } from "./tabs/pet-vaccinations-tab";
import { PetDocumentsView } from "./tabs/pet-documents-tab";
import { PetFinancesView } from "../finances/pet-finances-view";

export function DesktopPetDetail({
  pet,
  themeIndex,
  onBack,
  onSavePreferences,
  onUploadPhoto,
  onBookAgain,
}: {
  pet: Pet;
  themeIndex: number;
  onBack: () => void;
  onSavePreferences: (pref: PetPreferences) => Promise<void>;
  onUploadPhoto: (url: string) => void;
  onBookAgain?: (petId: number) => void;
}) {
  const initialBaseline = useMemo<PetPreferences>(() => {
    return {
      accent: pet.preferences?.accent || "auto",
      primaryFocus: pet.preferences?.primaryFocus || "balanced",
      showWeight: pet.preferences?.showWeight !== false,
    };
  }, [pet.preferences?.accent, pet.preferences?.primaryFocus, pet.preferences?.showWeight]);

  const [draft, setDraft] = useState<PetPreferences>(initialBaseline);
  const [saving, setSaving] = useState(false);
  const [savedRecently, setSavedRecently] = useState(false);

  useEffect(() => {
    setDraft(initialBaseline);
  }, [initialBaseline]);

  const isDirty =
    draft.accent !== initialBaseline.accent ||
    draft.primaryFocus !== initialBaseline.primaryFocus ||
    draft.showWeight !== initialBaseline.showWeight;

  const handleUpdateDraft = (patch: Partial<PetPreferences>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setSavedRecently(false);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSavePreferences(draft);
      setSavedRecently(true);
      setTimeout(() => setSavedRecently(false), 2500);
    } catch (err) {
      console.error("Save error:", err);
    } finally {
      setSaving(false);
    }
  };

  const displayPet = useMemo(() => ({
    ...pet,
    preferences: draft,
  }), [pet, draft]);

  const theme = getPetTheme(displayPet, themeIndex);
  const showWeight = draft.showWeight !== false;

  const [activeTab, setActiveTab] = useState<PetTab>(() => getInitialTab(pet.preferences?.primaryFocus));
  const [healthData, setHealthData] = useState<PetHealthData | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState("");

  useEffect(() => {
    if (!pet.access?.viewMedical) return;
    let cancelled = false;
    setHealthLoading(true);
    setHealthError("");
    api<PetHealthData>(`/api/portal/pets/${pet.id}/health`)
      .then((res) => {
        if (!cancelled) setHealthData(res);
      })
      .catch((err) => {
        if (!cancelled) setHealthError(err instanceof Error ? err.message : "Не удалось загрузить медицинские данные");
      })
      .finally(() => {
        if (!cancelled) setHealthLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pet.id, pet.access?.viewMedical]);

  return (
    <div className="mx-auto max-w-[1240px] space-y-6">
      <div className="flex items-center justify-between">
        <motion.button
          onClick={onBack}
          whileTap={buttonGestures.whileTap}
          whileHover={{ x: -3 }}
          className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-[#202326]"
        >
          <ArrowLeft className="size-4" />
          <span>Все питомцы</span>
        </motion.button>
      </div>

      <div className="grid gap-6 xl:grid-cols-[390px_minmax(0,1fr)]">
        {/* Левая колонка: Уютная карточка питомца */}
        <div className="space-y-4">
          <section className={cn("relative rounded-[32px] p-6 shadow-xs sm:p-7 transition-colors duration-200", theme.card)}>
            <PetHeroVisual
              pet={displayPet}
              themeIndex={themeIndex}
              onUploadPhoto={onUploadPhoto}
              onRemovePhoto={() => onUploadPhoto("")}
            />

            <div className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-[.14em] opacity-75">
                {animalTypeLabel(pet.type)}{pet.breed ? ` · ${pet.breed}` : ""}
              </p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight">{pet.alias}</h1>
              <p className="mt-1.5 text-sm opacity-80 tabular-nums">
                {pet.sex === "male" ? "Самец" : pet.sex === "female" ? "Самка" : "Пол не указан"} · {age(pet.birthday)}
                {showWeight && pet.weight ? ` · ${pet.weight} кг` : ""}
              </p>
            </div>

            {/* Внутренний паспорт в карточке */}
            <div className="mt-6 rounded-2xl bg-white/80 p-4 shadow-xs">
              <p className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">Паспортные данные</p>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div className="flex justify-between gap-3 border-b border-black/[0.04] pb-2">
                  <dt className="text-muted-foreground">Окрас</dt>
                  <dd className="font-medium text-[#202326]">{pet.color || "Не указан"}</dd>
                </div>
                <div className="flex justify-between gap-3 border-b border-black/[0.04] pb-2">
                  <dt className="text-muted-foreground">Чип</dt>
                  <dd className="font-medium font-mono text-[#202326]">{pet.chipNumber || "Не указан"}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Вес</dt>
                  <dd className="font-medium tabular-nums text-[#202326]">{pet.weight ? `${pet.weight} кг` : "Не указан"}</dd>
                </div>
              </dl>
            </div>
          </section>

          {/* Плашка прав доступа */}
          <section className="rounded-[28px] bg-[#202326] p-5 text-white shadow-xs">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-xl bg-white/10 text-amber-300">
                <ShieldCheck className="size-5" />
              </div>
              <h2 className="text-sm font-semibold tracking-tight">Доступ владельца</h2>
            </div>
            <p className="mt-3 text-xs text-white/65 leading-relaxed">
              {pet.access.viewMedical
                ? "Вам доступна полная медицинская история и назначения питомца."
                : "Медицинская история доступна только с отдельным согласием."}
            </p>
          </section>

          {/* Отдельная кнопка сохранения ПОД «Доступ владельца» */}
          <StandaloneSaveButton
            saving={saving}
            isDirty={isDirty}
            savedRecently={savedRecently}
            onSave={() => void handleSave()}
          />
        </div>

        {/* Правая колонка: Вкладки (Обзор, История, Назначения, Прививки, Документы) */}
        <div className="space-y-6">
          <div className="flex items-center gap-1 overflow-x-auto rounded-2xl bg-black/[0.04] p-1 scrollbar-none">
            {PET_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              let badgeCount = 0;
              if (tab.id === "prescriptions") badgeCount = healthData?.prescriptions?.length || 0;
              if (tab.id === "vaccinations") badgeCount = healthData?.vaccinations?.length || 0;
              if (tab.id === "documents") badgeCount = healthData?.documents?.length || 0;

              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "relative flex items-center gap-1.5 rounded-xl px-2.5 py-2 sm:px-3 text-xs font-semibold whitespace-nowrap transition-colors",
                    isActive ? "text-[#202326]" : "text-muted-foreground hover:text-[#202326]"
                  )}
                >
                  {isActive && (
                    <motion.div
                      layoutId="desktop-pet-tab-indicator"
                      className="absolute inset-0 rounded-xl bg-white shadow-xs"
                      transition={{ type: "spring", stiffness: 450, damping: 35 }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    <Icon className="size-3.5" />
                    <span>{tab.label}</span>
                    {badgeCount > 0 && (
                      <span className={cn(
                        "flex size-4 items-center justify-center rounded-full text-[9px] font-bold",
                        isActive ? "bg-[#202326] text-white" : "bg-black/10 text-black/70"
                      )}>
                        {badgeCount}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={motionSpring.desktopTransition}
              className="transform-gpu"
            >
              {activeTab === "overview" && (
                <div className="space-y-6">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <InfoTile
                      icon={Calendar}
                      label="Ближайший приём"
                      value={pet.summary.nextAppointment ? shortDateTime(pet.summary.nextAppointment.appointmentAt) : "Нет запланированных событий"}
                      tone="amber"
                    />
                    <InfoTile
                      icon={Calendar}
                      label="Следующая вакцинация"
                      value={pet.summary.nextVaccine ? `${pet.summary.nextVaccine.vaccineName || "Вакцинация"} · ${shortDate(pet.summary.nextVaccine.nextDueAt)}` : "Нет ближайшей даты"}
                      tone="lilac"
                    />
                    <InfoTile
                      icon={FileText}
                      label="Завершённые визиты"
                      value={String(pet.summary.completedVisits)}
                      tone="mint"
                    />
                    <InfoTile
                      icon={CreditCard}
                      label="К оплате"
                      value={pet.summary.outstandingAmount ? money(pet.summary.outstandingAmount) : "Нет задолженности"}
                      tone="neutral"
                    />
                  </div>

                  <PetPersonalizationCard
                    draft={draft}
                    onUpdateDraft={handleUpdateDraft}
                  />
                </div>
              )}

              {activeTab === "timeline" && (
                <PetTimelineView
                  timeline={healthData?.timeline || []}
                  loading={healthLoading}
                  error={healthError}
                  onBookAgain={onBookAgain ? () => onBookAgain(pet.id) : undefined}
                />
              )}

              {activeTab === "prescriptions" && (
                <PetPrescriptionsView
                  prescriptions={healthData?.prescriptions || []}
                  loading={healthLoading}
                  error={healthError}
                />
              )}

              {activeTab === "vaccinations" && (
                <PetVaccinationsView
                  vaccinations={healthData?.vaccinations || []}
                  loading={healthLoading}
                  error={healthError}
                />
              )}

              {activeTab === "documents" && (
                <PetDocumentsView
                  documents={healthData?.documents || []}
                  loading={healthLoading}
                  error={healthError}
                />
              )}

              {activeTab === "finances" && (
                <PetFinancesView petId={pet.id} petName={pet.alias} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
