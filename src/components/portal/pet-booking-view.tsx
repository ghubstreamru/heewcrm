import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  FileText,
  HelpCircle,
  MapPin,
  PawPrint,
  Phone,
  Send,
  Sparkles,
  Sun,
  Sunset,
} from "lucide-react";
import { toast } from "sonner";
import { addDays, format, isSameDay, startOfDay } from "date-fns";
import { ru } from "date-fns/locale";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { cn } from "@/lib/utils";
import { getPetTheme } from "./portal-theme";

interface Branch {
  id: number;
  name: string;
  address?: string;
  phone?: string;
}

interface Service {
  id: number;
  name: string;
  serviceGroup?: string;
  basePrice?: number | null;
  durationMinutes: number;
}

interface BookingInfo {
  enabled: boolean;
  phone?: string;
  allowNewBooking?: boolean;
  allowReschedule?: boolean;
  allowCancellation?: boolean;
  bookingHorizonDays?: number;
  minAdvanceHours?: number;
  cancelNoticeHours?: number;
  rescheduleNoticeHours?: number;
  autoConfirm?: boolean;
  confirmationMessage?: string;
  showServicePrice?: boolean;
  branches?: Branch[];
  services?: Service[];
}

interface Slot {
  time: string;
  datetime: string;
  available: boolean;
}

interface BookingRequest {
  id: number;
  requestType: "new" | "reschedule" | "cancel";
  status: "pending" | "confirmed" | "declined" | "cancelled_by_client";
  requestedAt: string | null;
  branchName?: string;
  serviceName?: string;
  petId?: number;
  petAlias?: string;
  clientComment?: string;
  declineReason?: string;
  createdAt: string;
}

export interface BookingPetOption {
  id: number;
  alias: string;
  type: string;
  typeLabel?: string;
  photoDataUrl?: string;
  themeIndex?: number;
  preferences?: {
    accent?: string;
  };
}

export function PetBookingView({
  petId: initialPetId,
  petName: initialPetName,
  pets = [],
  clinicTimezone = "Europe/Moscow",
  preselectedServiceId = null,
  onRequestCreated,
}: {
  petId?: number;
  petName?: string;
  pets?: BookingPetOption[];
  clinicTimezone?: string;
  preselectedServiceId?: number | null;
  onRequestCreated?: () => void;
}) {
  // Режим экрана: Новая запись или История моих заявок
  const [activeTab, setActiveTab] = useState<"book" | "requests">("book");

  // Активный питомец для записи
  const [selectedPetId, setSelectedPetId] = useState<number | null>(() => {
    if (initialPetId) return initialPetId;
    if (pets.length > 0) return pets[0].id;
    return null;
  });

  // Синхронизация при смене initialPetId извне
  useEffect(() => {
    if (initialPetId) setSelectedPetId(initialPetId);
  }, [initialPetId]);

  const activePet = pets.find((p) => p.id === selectedPetId);
  const currentPetId = selectedPetId || initialPetId;
  const currentPetName = activePet?.alias || initialPetName || "питомца";

  const [info, setInfo] = useState<BookingInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [myRequests, setMyRequests] = useState<BookingRequest[]>([]);

  // Форма записи
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(preselectedServiceId);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [selectedDateObj, setSelectedDateObj] = useState<Date | undefined>(undefined);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [clientComment, setClientComment] = useState("");

  // Слоты
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadInfo = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const res = await fetch("/api/portal/booking/info", { credentials: "same-origin" });
      if (!res.ok) throw new Error("Не удалось загрузить параметры записи");
      const json: BookingInfo = await res.json();
      setInfo(json);
      if (json.branches && json.branches.length > 0) {
        setSelectedBranchId((prev) => prev || json.branches![0].id);
      }
      if (json.services && json.services.length > 0 && !selectedServiceId) {
        setSelectedServiceId(json.services[0].id);
      }
    } catch (err: any) {
      setError(err.message || "Ошибка загрузки данных онлайн-записи");
    } finally {
      setLoading(false);
    }
  }, [selectedServiceId]);

  const loadMyRequests = useCallback(async () => {
    try {
      const res = await fetch("/api/portal/booking/requests", { credentials: "same-origin" });
      if (res.ok) {
        const json = await res.json();
        const reqs = json.requests || [];
        if (pets.length > 0) {
          setMyRequests(reqs);
        } else if (currentPetId) {
          setMyRequests(reqs.filter((r: any) => r.petId === currentPetId));
        } else {
          setMyRequests(reqs);
        }
      }
    } catch {
      /* silent */
    }
  }, [pets.length, currentPetId]);

  useEffect(() => {
    loadInfo();
    loadMyRequests();
  }, [loadInfo, loadMyRequests]);

  // Расчёт минимальной и максимальной даты
  const { minDate, maxDate } = useMemo(() => {
    const now = new Date();
    const minAdvH = info?.minAdvanceHours || 2;
    const minD = new Date(now.getTime() + minAdvH * 3600_000);
    minD.setHours(0, 0, 0, 0);
    const horizon = info?.bookingHorizonDays || 30;
    const maxD = new Date(now.getTime() + horizon * 86400_000);
    maxD.setHours(23, 59, 59, 999);

    return { minDate: minD, maxDate: maxD };
  }, [info?.minAdvanceHours, info?.bookingHorizonDays]);

  // Дни для быстрой горизонтальной ленты (на горизонт клиники, до 30 дней)
  const ribbonDays = useMemo(() => {
    const list: Date[] = [];
    let current = startOfDay(minDate);
    const end = startOfDay(maxDate);
    while (current <= end && list.length < 30) {
      list.push(current);
      current = addDays(current, 1);
    }
    return list;
  }, [minDate, maxDate]);

  const ribbonRef = useRef<HTMLDivElement>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);

  // Автоматический выбор первого доступного дня при загрузке параметров
  useEffect(() => {
    if (!selectedDate && ribbonDays.length > 0) {
      const first = ribbonDays[0];
      setSelectedDateObj(first);
      setSelectedDate(format(first, "yyyy-MM-dd"));
    }
  }, [ribbonDays, selectedDate]);

  const handleSelectDate = (d?: Date) => {
    setSelectedDateObj(d);
    setSelectedDate(d ? format(d, "yyyy-MM-dd") : "");
    setSelectedSlot(null);
    setPopoverOpen(false);
  };

  const scrollRibbon = (direction: "left" | "right") => {
    if (!ribbonRef.current) return;
    const offset = direction === "left" ? -280 : 280;
    ribbonRef.current.scrollBy({ left: offset, behavior: "smooth" });
  };

  // Загрузка слотов при выборе даты
  useEffect(() => {
    if (!selectedDate || !info?.enabled) {
      setSlots([]);
      return;
    }

    let active = true;
    async function fetchSlots() {
      try {
        setLoadingSlots(true);
        setSelectedSlot(null);
        const params = new URLSearchParams({
          date: selectedDate,
          ...(selectedBranchId ? { branchId: String(selectedBranchId) } : {}),
          ...(selectedServiceId ? { serviceId: String(selectedServiceId) } : {}),
        });
        const res = await fetch(`/api/portal/booking/slots?${params.toString()}`, {
          credentials: "same-origin",
        });
        if (!res.ok) throw new Error("Не удалось получить свободные слоты");
        const json = await res.json();
        if (active) {
          setSlots(json.slots || []);
        }
      } catch (err: any) {
        if (active) {
          toast.error(err.message || "Ошибка загрузки слотов");
          setSlots([]);
        }
      } finally {
        if (active) setLoadingSlots(false);
      }
    }

    fetchSlots();
    return () => {
      active = false;
    };
  }, [selectedDate, selectedBranchId, selectedServiceId, info?.enabled]);

  // Группировка доступных слотов по времени суток для комфортного восприятия
  const slotGroups = useMemo(() => {
    const morning: Slot[] = [];
    const day: Slot[] = [];
    const evening: Slot[] = [];

    slots.forEach((s) => {
      const hour = parseInt(s.time.split(":")[0], 10);
      if (hour < 12) {
        morning.push(s);
      } else if (hour < 17) {
        day.push(s);
      } else {
        evening.push(s);
      }
    });

    return { morning, day, evening };
  }, [slots]);

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPetId) {
      toast.error("Пожалуйста, выберите питомца для записи");
      return;
    }
    if (!selectedSlot) {
      toast.error("Пожалуйста, выберите удобное время приёма");
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch("/api/portal/booking/requests", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestType: "new",
          petId: currentPetId,
          branchId: selectedBranchId,
          serviceId: selectedServiceId,
          requestedAt: selectedSlot,
          clientComment,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || "Не удалось отправить заявку");
      }

      if (data.request?.status === "confirmed") {
        toast.success(info?.confirmationMessage || "Запись подтверждена клиникой!");
      } else {
        toast.success("Заявка успешно отправлена! Регистратура подтвердит её в ближайшее время.");
      }

      setSelectedSlot(null);
      setClientComment("");
      await loadMyRequests();
      setActiveTab("requests");
      onRequestCreated?.();
    } catch (err: any) {
      toast.error(err.message || "Ошибка отправки заявки");
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdrawRequest = async (id: number) => {
    try {
      const res = await fetch(`/api/portal/booking/requests/${id}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.message || d.error || "Не удалось отозвать заявку");
      }
      toast.success("Заявка отозвана");
      loadMyRequests();
    } catch (err: any) {
      toast.error(err.message || "Ошибка отзыва заявки");
    }
  };

  const pendingCount = myRequests.filter((r) => r.status === "pending").length;

  if (loading) {
    return (
      <div className="space-y-4 py-6 max-w-4xl mx-auto">
        <div className="h-16 animate-pulse rounded-3xl bg-black/[0.03]" />
        <div className="h-96 animate-pulse rounded-[32px] bg-black/[0.03]" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-2xl mx-auto my-8 rounded-[24px] border border-red-200/80 bg-red-50/70 p-6 text-sm text-red-800 shadow-xs flex items-start gap-3.5">
        <AlertCircle className="size-5 shrink-0 text-red-600 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-red-900">Не удалось загрузить онлайн-запись</p>
          <p className="text-xs text-red-700 leading-relaxed">{error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={loadInfo}
            className="mt-3 rounded-xl border-red-200 text-xs text-red-800 hover:bg-red-100/60"
          >
            Попробовать снова
          </Button>
        </div>
      </div>
    );
  }

  // Режим А: Онлайн-запись выключена клиникой
  if (!info || !info.enabled) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-[32px] bg-white p-8 sm:p-12 text-center shadow-xs border border-black/[0.04]">
        <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 ring-8 ring-amber-50/50">
          <CalendarIcon className="size-8 stroke-[1.75]" />
        </div>
        <h2 className="mt-6 text-xl font-bold tracking-tight text-[#202326]">Онлайн-запись приостановлена</h2>
        <p className="mt-2.5 text-sm text-muted-foreground leading-relaxed">
          В данный момент приём заявок через личный кабинет закрыт. Вы можете записаться на приём, связавшись с регистратурой по телефону.
        </p>

        {info?.phone && (
          <div className="mt-8 pt-6 border-t border-black/[0.05] inline-flex flex-col items-center">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2.5">
              Телефон регистратуры
            </span>
            <a
              href={`tel:${info.phone}`}
              className="inline-flex items-center gap-2.5 rounded-2xl bg-[#202326] px-6 py-3.5 text-sm font-semibold text-white shadow-xs hover:bg-black transition-all active:scale-[0.98]"
            >
              <Phone className="size-4" />
              <span>{info.phone}</span>
            </a>
          </div>
        )}
      </div>
    );
  }

  // Режим B: Онлайн-запись включена
  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-4 sm:pb-6">
      {/* Шапка экрана в едином стиле Heew Care */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
            Онлайн-запись
          </p>
          <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-[#202326] sm:text-4xl">
            Запись на приём
          </h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Выберите питомца, направление приёма и удобный интервал времени для визита.
          </p>
        </div>

        {/* Переключатель режимов: Записаться / Мои заявки */}
        <div className="inline-flex p-1.5 rounded-2xl bg-black/[0.04] self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("book")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2",
              activeTab === "book"
                ? "bg-white text-[#202326] shadow-xs"
                : "text-muted-foreground hover:text-[#202326]",
            )}
          >
            <CalendarIcon className="size-3.5" />
            <span>Записаться</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("requests")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2",
              activeTab === "requests"
                ? "bg-white text-[#202326] shadow-xs"
                : "text-muted-foreground hover:text-[#202326]",
            )}
          >
            <Clock className="size-3.5" />
            <span>Мои заявки</span>
            {pendingCount > 0 && (
              <span className="flex size-5 items-center justify-center rounded-full bg-[#fed7aa] text-[10px] font-bold text-[#4a2408]">
                {pendingCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Вкладка 1: Форма оформления новой записи */}
      {activeTab === "book" && (
        <form onSubmit={handleSubmitBooking} className="space-y-6">
          {/* 1. Селектор питомца (если их несколько) */}
          {pets.length > 1 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80 flex items-center gap-1.5">
                  <PawPrint className="size-3.5" />
                  <span>1. Выберите питомца</span>
                </span>
                <span className="text-xs text-muted-foreground">
                  Запись для: <b className="text-[#202326]">{currentPetName}</b>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {pets.map((p, idx) => {
                  const isSelected = p.id === currentPetId;
                  const theme = getPetTheme(p, p.themeIndex ?? idx);
                  const label = p.typeLabel || animalTypeLabel(p.type);

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPetId(p.id)}
                      className={cn(
                        "group relative flex items-center justify-between gap-3.5 p-3.5 sm:p-4 rounded-[24px] text-left transition-all overflow-hidden shadow-xs",
                        theme.card,
                        isSelected
                          ? "ring-2 ring-current ring-offset-2 ring-offset-[#f8f7f4] shadow-md scale-[1.01]"
                          : "opacity-75 hover:opacity-100 hover:shadow-sm",
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={cn("relative size-12 sm:size-14 shrink-0 overflow-hidden rounded-2xl flex items-center justify-center shadow-2xs", theme.visualBg)}>
                          {p.photoDataUrl ? (
                            <img
                              src={p.photoDataUrl}
                              alt={p.alias}
                              className="size-full object-cover transition-transform group-hover:scale-105"
                            />
                          ) : (
                            <AnimalTypeIcon
                              type={p.type}
                              className="size-12 sm:size-14 rounded-2xl"
                              iconClassName="size-6"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-base font-bold tracking-tight">{p.alias}</p>
                          <p className="truncate text-xs opacity-80">{label}</p>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {isSelected ? (
                          <span className={cn("inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold shadow-xs", theme.pill)}>
                            <Check className="size-3.5 stroke-[2.5]" />
                            <span>[ВЫБРАН]</span>
                          </span>
                        ) : (
                          <span className="text-xs opacity-50 font-medium group-hover:opacity-80 transition-opacity">
                            Выбрать
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 2. Выбор филиала (если клиника имеет несколько адресов) */}
          {info.branches && info.branches.length > 1 && (
            <section className="space-y-3">
              <span className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80 flex items-center gap-1.5">
                <MapPin className="size-3.5" />
                <span>2. Филиал клиники</span>
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {info.branches.map((b) => {
                  const isSelected = selectedBranchId === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelectedBranchId(b.id)}
                      className={cn(
                        "flex flex-col items-start p-4 rounded-2xl text-left transition-all border shadow-2xs",
                        isSelected
                          ? "bg-[#f4f0fb] border-[#ddd0f1] text-[#341d57] ring-1.5 ring-[#ddd0f1] shadow-xs"
                          : "bg-white border-black/[0.04] hover:bg-[#f8f7f4] text-[#202326]",
                      )}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-sm font-bold">{b.name}</span>
                        {isSelected && <Check className="size-4 text-[#341d57]" />}
                      </div>
                      {b.address && (
                        <span className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                          <MapPin className="size-3 text-muted-foreground/60 shrink-0" />
                          <span className="truncate">{b.address}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. Выбор услуги/направления */}
          {info.services && info.services.length > 0 && (
            <section className="space-y-3">
              <span className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80 flex items-center gap-1.5">
                <Sparkles className="size-3.5" />
                <span>3. Направление приёма / Услуга</span>
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 max-h-72 overflow-y-auto pr-1">
                {info.services.map((s) => {
                  const isSelected = selectedServiceId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedServiceId(s.id)}
                      className={cn(
                        "flex items-center justify-between p-4 rounded-2xl text-left transition-all border shadow-2xs group",
                        isSelected
                          ? "bg-[#f4f0fb] border-[#ddd0f1] text-[#341d57] ring-1.5 ring-[#ddd0f1] shadow-xs"
                          : "bg-white border-black/[0.04] hover:bg-[#f8f7f4] text-[#202326]",
                      )}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="text-xs font-bold truncate">{s.name}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1">
                          <Clock className="size-3 text-muted-foreground/60" />
                          <span>{s.durationMinutes} мин</span>
                        </div>
                      </div>
                      {info.showServicePrice && s.basePrice != null && (
                        <span className="text-xs font-bold text-[#202326] shrink-0 bg-white/90 border border-black/[0.05] px-2.5 py-1 rounded-xl shadow-2xs">
                          {s.basePrice.toLocaleString("ru-RU")} ₽
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. Горизонтальная лента дат + Слоты свободного времени */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#202326]/70 flex items-center gap-1.5">
                <CalendarIcon className="size-3.5 text-muted-foreground" />
                <span>4. Дата и время визита</span>
              </span>

              {/* Кнопка открытия полноразмерного календаря поповером */}
              <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
                <PopoverTrigger
                  type="button"
                  className="h-8 inline-flex items-center justify-center rounded-xl border border-black/10 bg-white px-3 text-xs font-semibold text-[#202326] gap-1.5 hover:bg-black/[0.04] transition-colors"
                >
                  <CalendarIcon className="size-3.5" />
                  <span>Все дни месяца</span>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-auto p-3 rounded-2xl bg-white shadow-xl border-black/10">
                  <Calendar
                    mode="single"
                    selected={selectedDateObj}
                    onSelect={handleSelectDate}
                    locale={ru}
                    disabled={(date) => {
                      return date < minDate || date > maxDate;
                    }}
                    className="rounded-xl"
                  />
                </PopoverContent>
              </Popover>
            </div>

            {/* Лента дат (Date Ribbon) с удобной навигацией */}
            <div className="relative group">
              {/* Кнопки прокрутки ленты на десктопе */}
              <button
                type="button"
                onClick={() => scrollRibbon("left")}
                aria-label="Назад по датам"
                className="hidden sm:flex absolute -left-3.5 top-1/2 -translate-y-1/2 z-10 size-8 items-center justify-center rounded-full bg-white border border-black/10 shadow-sm text-[#202326] hover:bg-neutral-50 transition-all opacity-0 group-hover:opacity-100"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollRibbon("right")}
                aria-label="Вперёд по датам"
                className="hidden sm:flex absolute -right-3.5 top-1/2 -translate-y-1/2 z-10 size-8 items-center justify-center rounded-full bg-white border border-black/10 shadow-sm text-[#202326] hover:bg-neutral-50 transition-all opacity-0 group-hover:opacity-100"
              >
                <ChevronRight className="size-4" />
              </button>

              <div
                ref={ribbonRef}
                className="flex items-center gap-2.5 overflow-x-auto pb-2 pt-1 px-1 scroll-smooth no-scrollbar"
              >
                {ribbonDays.map((d) => {
                  const dateStr = format(d, "yyyy-MM-dd");
                  const isSelected = selectedDate === dateStr;
                  const isToday = isSameDay(d, new Date());
                  const isTomorrow = isSameDay(d, addDays(new Date(), 1));

                  const weekday = format(d, "EE", { locale: ru });
                  const dayNum = format(d, "d");
                  const monthName = format(d, "MMM", { locale: ru });

                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => handleSelectDate(d)}
                      className={cn(
                        "flex flex-col items-center justify-center min-w-[76px] sm:min-w-[84px] py-3 px-2 rounded-2xl border text-center transition-all shrink-0",
                        isSelected
                          ? "bg-[#202326] text-white border-[#202326] shadow-sm ring-1 ring-[#202326] scale-[1.02]"
                          : "bg-white text-[#202326] border-black/[0.06] hover:border-black/20 hover:bg-neutral-50/80 active:scale-95",
                      )}
                    >
                      <span
                        className={cn(
                          "text-[10px] uppercase font-bold tracking-wider",
                          isSelected ? "text-white/70" : isToday ? "text-emerald-600" : "text-muted-foreground",
                        )}
                      >
                        {isToday ? "Сегодня" : isTomorrow ? "Завтра" : weekday}
                      </span>
                      <span className="text-lg font-extrabold tracking-tight mt-0.5 leading-none">
                        {dayNum}
                      </span>
                      <span
                        className={cn(
                          "text-[11px] font-medium capitalize mt-1",
                          isSelected ? "text-white/80" : "text-muted-foreground",
                        )}
                      >
                        {monthName}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Панель доступных слотов для выбранного дня на всю ширину */}
            <div className="rounded-[32px] bg-white p-6 sm:p-7 border border-black/[0.06] shadow-xs space-y-6">
              {/* Информационная шапка выбранного дня */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/[0.06] pb-4">
                <div className="flex items-center gap-3">
                  <div className="size-10 rounded-2xl bg-[#f4f0fb] text-[#341d57] flex items-center justify-center shrink-0">
                    <Clock className="size-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#202326] capitalize">
                      {selectedDateObj
                        ? format(selectedDateObj, "EEEE, d MMMM yyyy", { locale: ru })
                        : selectedDate}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {slots.length > 0
                        ? `Доступно ${slots.length} ${slots.length === 1 ? "окно" : slots.length < 5 ? "окна" : "окон"} для записи`
                        : "Поиск свободного времени для визита..."}
                    </p>
                  </div>
                </div>

                {selectedSlot && (
                  <div className="inline-flex items-center gap-2 rounded-full bg-[#d9ecea] px-3.5 py-1.5 text-xs font-semibold text-[#133c38] self-start sm:self-auto">
                    <Check className="size-3.5 text-[#133c38]" />
                    <span>
                      Выбрано время: {slots.find((s) => s.datetime === selectedSlot)?.time || selectedSlot}
                    </span>
                  </div>
                )}
              </div>

              {/* Сетка доступных временных окон */}
              {loadingSlots ? (
                <div className="space-y-4 py-4">
                  <div className="h-4 w-28 bg-black/[0.04] rounded animate-pulse" />
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => (
                      <div key={i} className="h-12 animate-pulse rounded-2xl bg-black/[0.04]" />
                    ))}
                  </div>
                </div>
              ) : slots.length === 0 ? (
                <div className="rounded-2xl bg-[#fff8f2] p-6 text-xs text-[#4a2408] border border-[#fed7aa] flex items-start gap-3.5">
                  <AlertCircle className="size-5 shrink-0 text-[#4a2408] mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold text-sm text-[#4a2408]">Нет свободных окон на этот день</p>
                    <p className="text-[#4a2408]/80 text-xs leading-relaxed max-w-lg">
                      На эту дату все слоты уже забронированы либо врачи не ведут приём. Пожалуйста, выберите соседний день в ленте выше или воспользуйтесь кнопкой «Все дни месяца».
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Утренние слоты */}
                  {slotGroups.morning.length > 0 && (
                    <div className="space-y-2.5">
                      <span className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80 flex items-center gap-1.5">
                        <Sun className="size-3.5 text-[#3d2f0a]" />
                        <span>Утро (до 12:00)</span>
                      </span>
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
                        {slotGroups.morning.map((s) => (
                          <button
                            key={s.datetime}
                            type="button"
                            onClick={() => setSelectedSlot(s.datetime)}
                            className={cn(
                              "h-12 rounded-2xl text-xs font-semibold tabular-nums border transition-all text-center flex items-center justify-center",
                              selectedSlot === s.datetime
                                ? "bg-[#202326] text-white border-[#202326] shadow-xs font-bold scale-[1.03]"
                                : "bg-[#f8f7f4] text-[#202326] border-black/[0.04] hover:border-black/20 hover:bg-white active:scale-95",
                            )}
                          >
                            {s.time}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Дневные слоты */}
                  {slotGroups.day.length > 0 && (
                    <div className="space-y-2.5">
                      <span className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80 flex items-center gap-1.5">
                        <Compass className="size-3.5 text-[#341d57]" />
                        <span>День (12:00 – 17:00)</span>
                      </span>
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
                        {slotGroups.day.map((s) => (
                          <button
                            key={s.datetime}
                            type="button"
                            onClick={() => setSelectedSlot(s.datetime)}
                            className={cn(
                              "h-12 rounded-2xl text-xs font-semibold tabular-nums border transition-all text-center flex items-center justify-center",
                              selectedSlot === s.datetime
                                ? "bg-[#202326] text-white border-[#202326] shadow-xs font-bold scale-[1.03]"
                                : "bg-[#f8f7f4] text-[#202326] border-black/[0.04] hover:border-black/20 hover:bg-white active:scale-95",
                            )}
                          >
                            {s.time}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Вечерние слоты */}
                  {slotGroups.evening.length > 0 && (
                    <div className="space-y-2.5">
                      <span className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80 flex items-center gap-1.5">
                        <Sunset className="size-3.5 text-[#4a2408]" />
                        <span>Вечер (после 17:00)</span>
                      </span>
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
                        {slotGroups.evening.map((s) => (
                          <button
                            key={s.datetime}
                            type="button"
                            onClick={() => setSelectedSlot(s.datetime)}
                            className={cn(
                              "h-12 rounded-2xl text-xs font-semibold tabular-nums border transition-all text-center flex items-center justify-center",
                              selectedSlot === s.datetime
                                ? "bg-[#202326] text-white border-[#202326] shadow-xs font-bold scale-[1.03]"
                                : "bg-[#f8f7f4] text-[#202326] border-black/[0.04] hover:border-black/20 hover:bg-white active:scale-95",
                            )}
                          >
                            {s.time}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 5. Комментарий или пожелания */}
          <section className="space-y-2">
            <label
              htmlFor="portal-client-comment"
              className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80 flex items-center gap-1.5"
            >
              <HelpCircle className="size-3.5 text-muted-foreground" />
              <span>5. Жалобы или пожелания к визиту (по желанию)</span>
            </label>
            <textarea
              id="portal-client-comment"
              rows={2}
              value={clientComment}
              onChange={(e) => setClientComment(e.target.value)}
              placeholder="Кратко опишите симптомы или вопросы для доктора..."
              className="w-full rounded-2xl border border-black/10 bg-white p-3.5 text-xs text-[#202326] placeholder:text-muted-foreground/70 focus:border-[#202326] focus:ring-1 focus:ring-[#202326] focus:outline-none resize-none shadow-xs transition-colors"
            />
          </section>

          {/* Якорная карточка подтверждения заявки в светлом стиле Heew Care */}
          <div className="rounded-[32px] bg-white border border-black/[0.06] p-6 sm:p-7 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex size-7 items-center justify-center rounded-xl bg-[#d9ecea] text-[#133c38]">
                  <CalendarIcon className="size-4" />
                </div>
                <span className="text-[11px] font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
                  Сводка бронирования
                </span>
              </div>
              {selectedSlot ? (
                <div className="flex items-center gap-2 flex-wrap text-sm">
                  <span className="font-bold text-[#202326] text-base">{currentPetName}</span>
                  <span className="text-black/20">•</span>
                  <span className="font-medium text-[#202326]">
                    {selectedDateObj ? format(selectedDateObj, "d MMMM yyyy", { locale: ru }) : selectedDate}
                  </span>
                  <span className="text-black/20">•</span>
                  <span className="rounded-full bg-[#d9ecea] border border-[#b8d6d3]/60 px-3 py-0.5 text-xs font-bold text-[#133c38]">
                    {slots.find((s) => s.datetime === selectedSlot)?.time}
                  </span>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Выберите дату и свободное время выше для завершения оформления записи
                </p>
              )}
            </div>

            <Button
              type="submit"
              disabled={submitting || !selectedSlot}
              className="w-full sm:w-auto rounded-2xl bg-[#202326] hover:bg-[#303438] text-white text-xs font-bold px-8 py-3.5 gap-2 shadow-xs transition-all active:scale-[0.98] shrink-0 disabled:opacity-40 disabled:hover:bg-[#202326]"
            >
              <Send className="size-3.5 text-white" />
              <span>{submitting ? "Отправка заявки..." : "Подтвердить запись"}</span>
            </Button>
          </div>
        </form>
      )}

      {/* Вкладка 2: История моих заявок */}
      {activeTab === "requests" && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground/80">
              Все ваши заявки на приём
            </h2>
            <Button
              variant="outline"
              size="sm"
              onClick={loadMyRequests}
              className="text-xs rounded-xl border-black/10 h-8 hover:bg-black/[0.04]"
            >
              Обновить список
            </Button>
          </div>

          {myRequests.length === 0 ? (
            <div className="rounded-[32px] bg-white p-12 text-center border border-black/[0.06] shadow-xs">
              <div className="size-14 rounded-2xl bg-[#f8f7f4] flex items-center justify-center text-[#202326] mx-auto mb-3">
                <FileText className="size-7 stroke-[1.5]" />
              </div>
              <p className="text-base font-bold text-[#202326]">Заявок на приём пока нет</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                Здесь будут сохраняться поданные вами заявки со статусами рассмотрения регистратурой
              </p>
              <Button
                type="button"
                onClick={() => setActiveTab("book")}
                className="mt-5 rounded-2xl bg-[#202326] text-white text-xs px-6 py-2.5 font-bold"
              >
                Записаться сейчас
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {myRequests.map((r) => {
                const isPending = r.status === "pending";
                const isConfirmed = r.status === "confirmed";
                const isDeclined = r.status === "declined";
                const isWithdrawn = r.status === "cancelled_by_client";

                return (
                  <div
                    key={r.id}
                    className="rounded-[28px] bg-white p-5 sm:p-6 shadow-xs border border-black/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all hover:border-black/15"
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={cn(
                            "rounded-full px-3 py-1 text-[11px] font-bold inline-flex items-center gap-1.5",
                            isPending && "bg-[#ffe6a8] text-[#3d2f0a]",
                            isConfirmed && "bg-[#d9ecea] text-[#133c38]",
                            isDeclined && "bg-[#fed7aa] text-[#4a2408]",
                            isWithdrawn && "bg-black/[0.05] text-[#202326]/70",
                          )}
                        >
                          {isPending && "[ОЖИДАЕТ]"}
                          {isConfirmed && "[ПОДТВЕРЖДЕНО]"}
                          {isDeclined && "[ОТКЛОНЕНО]"}
                          {isWithdrawn && "[ОТОЗВАНО]"}
                        </span>

                        {r.petAlias && (
                          <span className="rounded-lg bg-black/[0.04] px-2.5 py-0.5 text-xs font-bold text-[#202326] flex items-center gap-1">
                            <PawPrint className="size-3 text-muted-foreground" />
                            {r.petAlias}
                          </span>
                        )}

                        <span className="text-[11px] text-muted-foreground">
                          Подано {new Date(r.createdAt).toLocaleDateString("ru-RU")}
                        </span>
                      </div>

                      <p className="text-sm font-bold text-[#202326]">
                        {r.serviceName || "Приём ветеринарного врача"}
                      </p>

                      {r.requestedAt && (
                        <p className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                          <span className="flex items-center gap-1 text-[#202326] font-medium">
                            <Clock className="size-3.5 text-muted-foreground/70" />
                            {new Date(r.requestedAt).toLocaleString("ru-RU", {
                              timeZone: clinicTimezone,
                              dateStyle: "full",
                              timeStyle: "short",
                            })}
                          </span>
                          {r.branchName && (
                            <span className="flex items-center gap-1">
                              <MapPin className="size-3.5 text-muted-foreground/70" />
                              {r.branchName}
                            </span>
                          )}
                        </p>
                      )}

                      {r.clientComment && (
                        <p className="text-xs text-muted-foreground/90 bg-[#f8f7f4] p-3 rounded-xl mt-1 border border-black/[0.03]">
                          <b>Пожелание:</b> {r.clientComment}
                        </p>
                      )}

                      {r.declineReason && (
                        <p className="text-xs text-[#4a2408] bg-[#fff8f2] p-3 rounded-xl mt-1 border border-[#fed7aa]">
                          <b>Причина отмены:</b> {r.declineReason}
                        </p>
                      )}
                    </div>

                    {isPending && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleWithdrawRequest(r.id)}
                        className="rounded-xl border-black/10 text-xs text-muted-foreground hover:text-red-700 hover:border-red-200 hover:bg-red-50/50 self-start sm:self-center shrink-0"
                      >
                        Отозвать заявку
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

