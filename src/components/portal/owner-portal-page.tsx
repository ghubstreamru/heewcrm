import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion, useDragControls } from "motion/react";
import {
  Calendar,
  CreditCard,
  HeartPulse,
  Home,
  LogOut,
  PawPrint,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PetBookingView } from "./pet-booking-view";
import { PetDiaryView } from "./pet-diary-view";
import {
  cardGestures,
  motionSpring,
  shouldDismissSheet,
} from "./portal-motion";
import { api, type Bootstrap, type FinancesData, type PetPreferences } from "./portal-types";
import { PetVisual } from "./ui/pet-visual";
import { PetsOverview } from "./overview/pets-overview";
import { DesktopPetDetail } from "./pet-detail/desktop-pet-detail";
import { MobilePetDetail } from "./pet-detail/mobile-pet-detail";
import { GlobalFinancesHub } from "./finances/global-finances-hub";

export function OwnerPortalPage() {
  const { logout } = useAuth();
  const [data, setData] = useState<Bootstrap | null>(null);
  const [overlayPetId, setOverlayPetId] = useState<number | null>(() => {
    const match = window.location.pathname.match(/^\/client-portal\/pets\/(\d+)/);
    return match ? Number(match[1]) : null;
  });
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeNav, setActiveNav] = useState<"pets" | "diary" | "finances" | "booking">("pets");
  const [bookingPreselectedPetId, setBookingPreselectedPetId] = useState<number | null>(null);
  const [financesData, setFinancesData] = useState<FinancesData | null>(null);
  const [financesLoading, setFinancesLoading] = useState(false);
  const [financesError, setFinancesError] = useState("");
  const pushedByApp = useRef(false);
  const dragControls = useDragControls();

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<Bootstrap>("/api/portal/bootstrap"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить кабинет");
    } finally {
      setLoading(false);
    }
  };

  const loadFinances = useCallback(async () => {
    setFinancesLoading(true);
    setFinancesError("");
    try {
      setFinancesData(await api<FinancesData>("/api/portal/finances"));
    } catch (err) {
      setFinancesError(err instanceof Error ? err.message : "Не удалось загрузить данные о финансах");
    } finally {
      setFinancesLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (activeNav === "finances") {
      void loadFinances();
    }
  }, [activeNav, loadFinances]);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setIsDesktop(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const openPet = useCallback((id: number) => {
    window.history.pushState({}, "", `/client-portal/pets/${id}`);
    pushedByApp.current = true;
    setOverlayPetId(id);
  }, []);

  const closePet = useCallback(() => {
    if (pushedByApp.current) {
      pushedByApp.current = false;
      window.history.back();
      return;
    }
    window.history.replaceState({}, "", "/client-portal");
    setOverlayPetId(null);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const match = window.location.pathname.match(/^\/client-portal\/pets\/(\d+)/);
      pushedByApp.current = false;
      setOverlayPetId(match ? Number(match[1]) : null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Блокировка скролла страницы при открытой шторке на мобильных
  useEffect(() => {
    if (overlayPetId == null || isDesktop) return;
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, [overlayPetId, isDesktop]);

  const overlayPetIndex = useMemo(
    () => (overlayPetId != null ? data?.pets.findIndex((p) => p.id === overlayPetId) ?? 0 : 0),
    [data, overlayPetId],
  );

  const overlayPet = useMemo(
    () => (overlayPetId != null ? data?.pets.find((pet) => pet.id === overlayPetId) || null : null),
    [data, overlayPetId],
  );

  // Явное сохранение настроек на сервере
  const handleSavePreferences = useCallback(
    async (petId: number, nextPreferences: PetPreferences) => {
      const res = await api<{ ok: boolean; preferences: PetPreferences }>(`/api/portal/pets/${petId}/preferences`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: nextPreferences }),
      });
      const saved = res?.preferences || nextPreferences;
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          pets: prev.pets.map((p) => (p.id === petId ? { ...p, preferences: saved } : p)),
        };
      });
      return saved;
    },
    [],
  );

  // Загрузка или удаление фото питомца владельцем
  const handleUploadPhoto = useCallback(
    async (petId: number, photoDataUrl: string) => {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          pets: prev.pets.map((p) => (p.id === petId ? { ...p, photoDataUrl } : p)),
        };
      });

      try {
        await api(`/api/portal/pets/${petId}/photo`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ photoDataUrl }),
        });
      } catch (err) {
        console.error("Ошибка загрузки фото питомца:", err);
      }
    },
    [],
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f8f7f4] text-[#202326]">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 sm:px-6 lg:px-8">
          <div className="owner-skeleton size-9 rounded-xl" />
          <div className="owner-skeleton h-4 w-32 rounded" />
        </div>
        <div className="mx-auto max-w-[1240px] space-y-5 px-4 py-6 sm:px-6 lg:px-10">
          <div className="owner-skeleton h-9 w-2/3 rounded-2xl" />
          <div className="owner-skeleton h-4 w-1/3 rounded-xl" />
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="owner-skeleton h-72 rounded-[32px]" />
            <div className="owner-skeleton hidden h-72 rounded-[32px] sm:block" />
          </div>
          <div className="owner-skeleton h-40 rounded-[32px]" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f8f7f4] p-4">
        <div className="w-full max-w-md rounded-[32px] border border-black/5 bg-white p-8 text-center shadow-sm">
          <ShieldCheck className="mx-auto mb-4 size-10 text-destructive" />
          <h1 className="text-xl font-semibold">Не удалось открыть кабинет</h1>
          <p className="mt-2 text-sm text-muted-foreground">{error}</p>
          <Button className="mt-6 rounded-xl" onClick={() => void load()}>Повторить</Button>
        </div>
      </div>
    );
  }

  const pets = data?.pets || [];

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#f8f7f4] text-[#202326]">
        {/* Шапка кабинета */}
        <header className="sticky top-0 z-30 border-b border-black/[0.04] bg-[#f8f7f4]/95 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-xl bg-[#202326] text-white shadow-xs">
                <PawPrint className="size-5" />
              </div>
              <div>
                <p className="text-sm font-semibold tracking-tight">Heew Care</p>
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Кабинет владельца</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" className="gap-2 rounded-xl text-sm" onClick={() => void logout()}>
                <UserRound className="size-4 text-muted-foreground" />
                <span className="hidden sm:inline">{data?.account.name}</span>
                <LogOut className="hidden size-4 text-muted-foreground sm:block" />
              </Button>
            </div>
          </div>
        </header>

        {/* Dual-shell сетка */}
        <div className="mx-auto grid max-w-[1440px] lg:grid-cols-[260px_minmax(0,1fr)]">
          {/* Десктопный сайдбар с питомцами */}
          <aside className="hidden min-h-[calc(100vh-4rem)] border-r border-black/[0.04] px-4 py-6 lg:block">
            <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
              Мои питомцы
            </p>
            <div className="space-y-2">
              {pets.map((pet, idx) => {
                const isSelected = overlayPetId === pet.id;
                return (
                  <motion.button
                    key={pet.id}
                    onClick={() => openPet(pet.id)}
                    whileTap={cardGestures.whileTap}
                    className={cn(
                      "group relative flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition-colors",
                      isSelected ? "bg-white shadow-sm" : "hover:bg-white/60",
                    )}
                  >
                    <PetVisual pet={pet} themeIndex={idx} />
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-sm font-semibold text-[#202326]">{pet.alias}</b>
                      <span className="block text-xs text-muted-foreground">{animalTypeLabel(pet.type)}</span>
                    </span>
                  </motion.button>
                );
              })}
            </div>

            <nav className="mt-8 border-t border-black/[0.04] pt-5 space-y-1.5">
              <button
                onClick={() => {
                  setActiveNav("pets");
                  if (overlayPetId != null) closePet();
                }}
                className="w-full text-left"
              >
                <PortalNav icon={Home} label="Питомцы" active={activeNav === "pets" && overlayPetId == null} />
              </button>
              <button
                onClick={() => {
                  setActiveNav("diary");
                  if (overlayPetId != null) closePet();
                }}
                className="w-full text-left"
              >
                <PortalNav icon={HeartPulse} label="Дневник" active={activeNav === "diary" && overlayPetId == null} />
              </button>
              <button
                onClick={() => {
                  setActiveNav("booking");
                  if (overlayPetId != null) closePet();
                }}
                className="w-full text-left"
              >
                <PortalNav icon={Calendar} label="Запись на приём" active={activeNav === "booking" && overlayPetId == null} />
              </button>
              <button
                onClick={() => {
                  setActiveNav("finances");
                  if (overlayPetId != null) closePet();
                }}
                className="w-full text-left"
              >
                <PortalNav icon={CreditCard} label="Финансы и счета" active={activeNav === "finances" && overlayPetId == null} />
              </button>
            </nav>
          </aside>

          {/* Рабочая область */}
          <main className="relative min-w-0 px-4 py-6 pb-20 sm:pb-24 lg:pb-12 sm:px-6 lg:px-10 lg:py-10">
            {isDesktop ? (
              /* Десктопный Master-Detail со сквозным плавным переходом */
              <AnimatePresence mode="wait">
                {overlayPetId != null && overlayPet ? (
                  <motion.div
                    key={`desktop-pet-${overlayPet.id}`}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={motionSpring.desktopTransition}
                    className="transform-gpu"
                  >
                    <DesktopPetDetail
                      pet={overlayPet}
                      themeIndex={overlayPetIndex}
                      onBack={closePet}
                      onSavePreferences={async (pref) => { await handleSavePreferences(overlayPet.id, pref); }}
                      onUploadPhoto={(url) => void handleUploadPhoto(overlayPet.id, url)}
                      onBookAgain={(petId) => {
                        closePet();
                        setBookingPreselectedPetId(petId);
                        setActiveNav("booking");
                      }}
                    />
                  </motion.div>
                ) : activeNav === "diary" ? (
                  <motion.div
                    key="desktop-diary-hub"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={motionSpring.desktopTransition}
                    className="transform-gpu mx-auto max-w-[1240px]"
                  >
                    <PetDiaryView
                      pets={pets.map((p, idx) => ({
                        id: p.id,
                        alias: p.alias,
                        type: p.type,
                        typeLabel: animalTypeLabel(p.type),
                        photoDataUrl: p.photoDataUrl,
                        themeIndex: idx,
                        preferences: p.preferences,
                        accent: p.preferences?.accent,
                      }))}
                    />
                  </motion.div>
                ) : activeNav === "booking" ? (
                  <motion.div
                    key="desktop-booking-hub"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={motionSpring.desktopTransition}
                    className="transform-gpu mx-auto max-w-[1240px]"
                  >
                    <PetBookingView
                      petId={bookingPreselectedPetId || undefined}
                      pets={pets.map((p, idx) => ({
                        id: p.id,
                        alias: p.alias,
                        type: p.type,
                        typeLabel: animalTypeLabel(p.type),
                        photoDataUrl: p.photoDataUrl,
                        themeIndex: idx,
                        preferences: p.preferences,
                        accent: p.preferences?.accent,
                      }))}
                    />
                  </motion.div>
                ) : activeNav === "finances" ? (
                  <motion.div
                    key="desktop-finances-hub"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={motionSpring.desktopTransition}
                    className="transform-gpu"
                  >
                    <GlobalFinancesHub
                      finances={financesData}
                      loading={financesLoading}
                      error={financesError}
                      onRefresh={() => void loadFinances()}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="desktop-pets-overview"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={motionSpring.desktopTransition}
                    className="transform-gpu"
                  >
                    <PetsOverview data={data} onOpenPet={openPet} />
                  </motion.div>
                )}
              </AnimatePresence>
            ) : (
              /* Мобильный вид: Сквозные анимированные переходы вкладок + шторка питомца */
              <>
                <div aria-hidden={overlayPetId != null}>
                  <AnimatePresence mode="wait">
                    {activeNav === "diary" ? (
                      <motion.div
                        key="mobile-diary-hub"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={motionSpring.desktopTransition}
                        className="mx-auto max-w-[1240px] transform-gpu"
                      >
                        <PetDiaryView
                          pets={pets.map((p, idx) => ({
                            id: p.id,
                            alias: p.alias,
                            type: p.type,
                            typeLabel: animalTypeLabel(p.type),
                            photoDataUrl: p.photoDataUrl,
                            themeIndex: idx,
                            preferences: p.preferences,
                            accent: p.preferences?.accent,
                          }))}
                        />
                      </motion.div>
                    ) : activeNav === "booking" ? (
                      <motion.div
                        key="mobile-booking-hub"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={motionSpring.desktopTransition}
                        className="mx-auto max-w-[1240px] transform-gpu"
                      >
                        <PetBookingView
                          petId={bookingPreselectedPetId || undefined}
                          pets={pets.map((p, idx) => ({
                            id: p.id,
                            alias: p.alias,
                            type: p.type,
                            typeLabel: animalTypeLabel(p.type),
                            photoDataUrl: p.photoDataUrl,
                            themeIndex: idx,
                            preferences: p.preferences,
                            accent: p.preferences?.accent,
                          }))}
                        />
                      </motion.div>
                    ) : activeNav === "finances" ? (
                      <motion.div
                        key="mobile-finances-hub"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={motionSpring.desktopTransition}
                        className="transform-gpu"
                      >
                        <GlobalFinancesHub
                          finances={financesData}
                          loading={financesLoading}
                          error={financesError}
                          onRefresh={() => void loadFinances()}
                        />
                      </motion.div>
                    ) : (
                      <motion.div
                        key="mobile-pets-overview"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={motionSpring.desktopTransition}
                        className="transform-gpu"
                      >
                        <PetsOverview data={data} onOpenPet={openPet} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <AnimatePresence>
                  {overlayPetId != null && (
                    <>
                      {/* Оптимизированный полупрозрачный фон с мягким фокусом */}
                      <motion.div
                        key="mobile-sheet-backdrop"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2, ease: "easeOut" }}
                        onClick={closePet}
                        className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px]"
                      />

                      {/* Шелковистая аппаратно-ускоренная шторка (iOS/Android Sheet Ease) */}
                      <motion.div
                        key="mobile-pet-sheet"
                        role="dialog"
                        aria-modal="true"
                        aria-label={overlayPet ? `Питомец ${overlayPet.alias}` : "Питомец"}
                        drag="y"
                        dragControls={dragControls}
                        dragListener={false}
                        dragConstraints={{ top: 0 }}
                        dragElastic={{ top: 0, bottom: 0.4 }}
                        onDragEnd={(_, info) => {
                          if (shouldDismissSheet(info.offset.y, info.velocity.y)) {
                            closePet();
                          }
                        }}
                        initial={{ y: "100%" }}
                        animate={{ y: 0 }}
                        exit={{ y: "100%" }}
                        transition={motionSpring.sheet}
                        className="fixed inset-x-0 bottom-0 top-12 z-50 flex flex-col rounded-t-[36px] bg-[#f8f7f4] shadow-[0_-12px_40px_rgba(0,0,0,0.14)] overscroll-contain transform-gpu will-change-transform contain-paint"
                      >
                        {/* Drag Handle: выделенная зона перетаскивания без конфликта с внутренним скроллом */}
                        <div
                          className="flex h-10 shrink-0 cursor-grab items-center justify-center pt-2.5 pb-1 active:cursor-grabbing touch-none select-none"
                          onPointerDown={(e) => dragControls.start(e)}
                        >
                          <div className="h-1.5 w-12 rounded-full bg-black/25 transition-colors hover:bg-black/40" />
                        </div>

                        {/* Внутреннее содержимое шторки со своим независимым плавным скроллом */}
                        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-12 pt-2 sm:px-6">
                          {overlayPet ? (
                            <MobilePetDetail
                              pet={overlayPet}
                              themeIndex={overlayPetIndex}
                              onBack={closePet}
                              onSavePreferences={async (pref) => { await handleSavePreferences(overlayPet.id, pref); }}
                              onUploadPhoto={(url) => void handleUploadPhoto(overlayPet.id, url)}
                              onBookAgain={(petId) => {
                                closePet();
                                setBookingPreselectedPetId(petId);
                                setActiveNav("booking");
                              }}
                            />
                          ) : (
                            !loading && (
                              <div className="mx-auto max-w-[1120px] rounded-[32px] bg-white p-8 text-center shadow-sm">
                                <h1 className="text-xl font-semibold">Питомец не найден</h1>
                                <p className="mt-2 text-sm text-muted-foreground">Возможно, доступ был отозван.</p>
                                <Button className="mt-6 rounded-xl" onClick={closePet}>К питомцам</Button>
                              </div>
                            )
                          )}
                        </div>
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>
              </>
            )}
          </main>
        </div>

        {/* Мобильная нижняя навигация со скользящим индикатором */}
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-black/[0.04] bg-white/95 backdrop-blur-sm px-4 py-2 lg:hidden">
          <div className="flex items-center justify-around">
            <button
              onClick={() => {
                setActiveNav("pets");
                if (overlayPetId != null) closePet();
              }}
              className="relative"
            >
              <MobileNav icon={Home} label="Питомцы" active={activeNav === "pets" && overlayPetId == null} />
            </button>
            <button
              onClick={() => {
                setActiveNav("diary");
                if (overlayPetId != null) closePet();
              }}
              className="relative"
            >
              <MobileNav icon={HeartPulse} label="Дневник" active={activeNav === "diary" && overlayPetId == null} />
            </button>
            <button
              onClick={() => {
                setActiveNav("booking");
                if (overlayPetId != null) closePet();
              }}
              className="relative"
            >
              <MobileNav icon={Calendar} label="Запись" active={activeNav === "booking" && overlayPetId == null} />
            </button>
            <button
              onClick={() => {
                setActiveNav("finances");
                if (overlayPetId != null) closePet();
              }}
              className="relative"
            >
              <MobileNav icon={CreditCard} label="Расходы" active={activeNav === "finances" && overlayPetId == null} />
            </button>
          </div>
        </nav>
      </div>
    </MotionConfig>
  );
}

function PortalNav({ icon: Icon, label, active = false }: { icon: typeof Home; label: string; active?: boolean }) {
  return (
    <div
      className={cn(
        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors",
        active ? "bg-[#202326] text-white" : "text-muted-foreground hover:bg-white/60 hover:text-[#202326]",
      )}
    >
      <Icon className="size-4" />
      <span>{label}</span>
    </div>
  );
}

function MobileNav({ icon: Icon, label, active = false }: { icon: typeof Home; label: string; active?: boolean }) {
  return (
    <div
      className={cn(
        "flex min-h-11 min-w-20 flex-col items-center justify-center gap-1 rounded-xl px-3 py-1 text-[10px] font-medium transition-colors",
        active ? "text-[#202326]" : "text-muted-foreground",
      )}
    >
      <Icon className="size-5" />
      <span>{label}</span>
    </div>
  );
}
