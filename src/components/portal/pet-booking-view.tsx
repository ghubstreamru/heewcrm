import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Download,
  FileText,
  HelpCircle,
  MapPin,
  PawPrint,
  Phone,
  RefreshCw,
  Send,
  Sparkles,
  Sun,
  Sunset,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { addDays, format, isSameDay, startOfDay } from "date-fns";
import { ru } from "date-fns/locale";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { cn } from "@/lib/utils";
import { getPetTheme } from "./portal-theme";
import {
  ACTIVITY_LABELS,
  APPETITE_LABELS,
  SYMPTOM_LABELS,
} from "./diary/diary-types";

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

// Генерация файла .ics для календаря (Apple / Google / Outlook)
function downloadIcsFile(req: BookingRequest) {
  if (!req.requestedAt) return;
  const start = new Date(req.requestedAt);
  const end = new Date(start.getTime() + 45 * 60 * 1000);
  const formatIcsDate = (d: Date) =>
    d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";

  const icsLines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Heew CRM//Heew Care Booking//RU",
    "BEGIN:VEVENT",
    `SUMMARY:Визит в клинику: ${req.petAlias || "питомец"} (${req.serviceName || "Приём ветеринара"})`,
    `DESCRIPTION:${req.clientComment ? "Пожелания: " + req.clientComment : "Запись через личный кабинет Heew Care"}`,
    `LOCATION:${req.branchName || "Ветеринарная клиника"}`,
    `DTSTART:${formatIcsDate(start)}`,
    `DTEND:${formatIcsDate(end)}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  const blob = new Blob([icsLines.join("\r\n")], {
    type: "text/calendar;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `appointment-${format(start, "yyyyMMdd-HHmm")}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast.success("Файл календаря скачан (.ics)");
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

  // Симптомы сегодняшнего чек-ина из дневника (сквозная связка)
  const [diaryComplaintsToday, setDiaryComplaintsToday] = useState<string[]>([]);

  // Слоты
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Загрузка параметров записи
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

  // Загрузка моих заявок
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

  // Сквозная подгрузка сегодняшних симптомов из Дневника самочувствия
  useEffect(() => {
    if (!currentPetId) {
      setDiaryComplaintsToday([]);
      return;
    }
    let active = true;
    async function checkDiarySymptoms() {
      try {
        const res = await fetch(`/api/portal/pets/${currentPetId}/diary`, {
          credentials: "same-origin",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        const todayEntry = data.entries?.find((e: any) => {
          if (!e.entryDate) return false;
          const entryD = new Date(e.entryDate);
          const now = new Date();
          return entryD.toDateString() === now.toDateString();
        });

        if (todayEntry) {
          const list: string[] = [];
          if (Array.isArray(todayEntry.symptoms)) {
            todayEntry.symptoms.forEach((s: string) => {
              const label = SYMPTOM_LABELS[s] || s;
              if (label && !list.includes(label)) list.push(label);
            });
          }
          if (todayEntry.appetite && todayEntry.appetite !== "normal") {
            const appLabel = APPETITE_LABELS[todayEntry.appetite];
            if (appLabel && !list.includes(appLabel)) list.push(appLabel);
          }
          if (todayEntry.activity && todayEntry.activity !== "normal") {
            const actLabel = ACTIVITY_LABELS[todayEntry.activity];
            if (actLabel && !list.includes(actLabel)) list.push(actLabel);
          }
          setDiaryComplaintsToday(list);
        } else {
          setDiaryComplaintsToday([]);
        }
      } catch {
        /* silent */
      }
    }
    checkDiarySymptoms();
    return () => {
      active = false;
    };
  }, [currentPetId]);

  // Расчёт диапазона дат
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

  // Дни для горизонтальной ленты (до 30 дней)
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

  // Автоматический выбор первого доступного дня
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

  // Группировка доступных слотов по времени суток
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

  // Выбранная услуга
  const selectedService = useMemo(() => {
    return info?.services?.find((s) => s.id === selectedServiceId) || null;
  }, [info?.services, selectedServiceId]);

  // Выбранный филиал
  const selectedBranch = useMemo(() => {
    return info?.branches?.find((b) => b.id === selectedBranchId) || null;
  }, [info?.branches, selectedBranchId]);

  // Отправка заявки
  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!currentPetId) {
      toast.error("Пожалуйста, выберите питомца");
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
          clientComment: clientComment.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || "Не удалось отправить заявку");
      }

      if (data.request?.status === "confirmed") {
        toast.success(info?.confirmationMessage || "Запись подтверждена клиникой!");
      } else {
        toast.success("Заявка успешно отправлена! Регистратура свяжется с вами для подтверждения.");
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

  // Отзыв заявки
  const handleWithdrawRequest = async (id: number) => {
    if (!confirm("Вы уверены, что хотите отозвать эту заявку на приём?")) return;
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
      <div className="space-y-4 py-8 max-w-5xl mx-auto">
        <div className="h-14 animate-pulse rounded-3xl bg-stone-100" />
        <div className="h-96 animate-pulse rounded-[32px] bg-stone-100" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-[28px] border border-rose-200 bg-rose-50/70 p-6 text-sm text-rose-950 shadow-xs flex items-start gap-4">
        <AlertCircle className="size-5 shrink-0 text-rose-600 mt-0.5" />
        <div className="space-y-2">
          <h4 className="font-bold text-base text-rose-950">Не удалось загрузить онлайн-запись</h4>
          <p className="text-xs text-rose-800/90 leading-relaxed">{error}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadInfo}
            className="mt-2 rounded-xl border-rose-200 text-xs font-bold text-rose-900 hover:bg-rose-100/60"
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
      <div className="max-w-xl mx-auto my-12 rounded-[32px] bg-white p-8 sm:p-12 text-center shadow-xs border border-stone-100">
        <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 ring-8 ring-amber-50/50">
          <CalendarIcon className="size-8 stroke-[1.75]" />
        </div>
        <h2 className="mt-6 text-2xl font-black tracking-tight text-stone-900">
          Онлайн-запись приостановлена
        </h2>
        <p className="mt-2.5 text-xs text-stone-500 leading-relaxed max-w-md mx-auto">
          В данный момент приём заявок через личный кабинет закрыт. Вы можете записаться на приём, связавшись с регистратурой по телефону.
        </p>

        {info?.phone && (
          <div className="mt-8 pt-6 border-t border-stone-100 inline-flex flex-col items-center">
            <span className="text-[11px] font-extrabold text-stone-400 uppercase tracking-wider mb-3">
              Телефон регистратуры
            </span>
            <a
              href={`tel:${info.phone}`}
              className="inline-flex items-center gap-2.5 rounded-full bg-stone-900 px-6 py-3.5 text-sm font-bold text-white shadow-xs hover:bg-stone-800 transition-all active:scale-[0.98]"
            >
              <Phone className="size-4" />
              <span>{info.phone}</span>
            </a>
          </div>
        )}
      </div>
    );
  }

  // Режим B: Онлайн-запись активна
  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-8">
      {/* Шапка экрана в едином стиле Heew Care */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-500">
            ОНЛАЙН-ЗАПИСЬ
          </span>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
            Запись на приём
          </h1>
          <p className="mt-1.5 max-w-xl text-xs text-stone-500 leading-relaxed">
            Выберите питомца, направление приёма и удобное время визита в клинику.
          </p>
        </div>

        {/* Переключатель режимов: Записаться / Мои заявки */}
        <div className="inline-flex p-1.5 rounded-2xl bg-stone-100 border border-stone-200/60 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("book")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2",
              activeTab === "book"
                ? "bg-white text-stone-900 shadow-xs"
                : "text-stone-600 hover:text-stone-900",
            )}
          >
            <CalendarIcon className="size-3.5" />
            <span>Записаться</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("requests")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2",
              activeTab === "requests"
                ? "bg-white text-stone-900 shadow-xs"
                : "text-stone-600 hover:text-stone-900",
            )}
          >
            <Clock className="size-3.5" />
            <span>Мои заявки</span>
            {pendingCount > 0 && (
              <span className="flex size-5 items-center justify-center rounded-full bg-amber-500 text-[10px] font-extrabold text-white">
                {pendingCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Вкладка 1: Форма оформления новой записи */}
      {activeTab === "book" && (
        <form onSubmit={handleSubmitBooking} className="space-y-8">
          {/* 1. Селектор питомца в стиле карточек Главного экрана и Дневника */}
          {pets.length > 1 && (
            <div>
              <div className="flex items-center justify-between pb-4">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-500">
                  Выберите питомца
                </span>
                <span className="text-xs font-semibold text-stone-600">
                  Запись для: <strong className="text-stone-900">{currentPetName}</strong>
                </span>
              </div>

              <div className="flex flex-wrap gap-4">
                {pets.map((p, idx) => {
                  const isSelected = p.id === currentPetId;
                  const theme = getPetTheme(p.preferences?.accent || null, idx);
                  const label = p.typeLabel || animalTypeLabel(p.type);

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPetId(p.id)}
                      style={{
                        backgroundColor: isSelected ? theme.hex : "#ffffff",
                        borderColor: isSelected ? theme.strokeHex : "rgba(0,0,0,0.06)",
                      }}
                      className={cn(
                        "min-w-[240px] flex-1 max-w-sm text-left rounded-[28px] p-4 border transition-all duration-200 flex items-center justify-between group shadow-xs",
                        isSelected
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
                              className="size-full object-cover transition-transform group-hover:scale-105"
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
                            {label}
                          </p>
                        </div>
                      </div>

                      {isSelected && (
                        <span className="rounded-full bg-stone-900 px-3 py-1 text-xs font-bold text-white shadow-2xs">
                          Выбран
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ДВУХКОЛОНОЧНАЯ РАСКЛАДКА НА ДЕСКТОПЕ: ПАРАМЕТРЫ СЛЕВА, СЛОТЫ И СВОДКА СПРАВА */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* ЛЕВАЯ КОЛОНКА (7 колонок): ФИЛИАЛ, УСЛУГА, ЖАЛОБЫ */}
            <div className="lg:col-span-7 space-y-6">
              {/* 2. Выбор филиала клиники */}
              {info.branches && info.branches.length > 1 && (
                <div className="rounded-[28px] bg-white border border-stone-200/80 p-5 sm:p-6 shadow-xs space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
                      <MapPin className="size-3.5 text-stone-400" />
                      <span>Филиал клиники</span>
                    </span>
                    {selectedBranch && (
                      <span className="text-xs font-semibold text-stone-500">
                        {selectedBranch.name}
                      </span>
                    )}
                  </div>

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
                              ? "bg-stone-900 text-white border-stone-900 ring-2 ring-stone-900/10 shadow-xs"
                              : "bg-stone-50/70 border-stone-200 text-stone-800 hover:bg-white hover:border-stone-300",
                          )}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="text-sm font-bold">{b.name}</span>
                            {isSelected && <Check className="size-4 text-white" />}
                          </div>
                          {b.address && (
                            <span
                              className={cn(
                                "text-xs mt-1 truncate flex items-center gap-1",
                                isSelected ? "text-white/80" : "text-stone-500",
                              )}
                            >
                              <MapPin className="size-3 shrink-0" />
                              <span>{b.address}</span>
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Выбор услуги / направления приёма */}
              {info.services && info.services.length > 0 && (
                <div className="rounded-[28px] bg-white border border-stone-200/80 p-5 sm:p-6 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
                      <Sparkles className="size-3.5 text-stone-400" />
                      <span>Направление приёма / Услуга</span>
                    </span>
                    {selectedService && (
                      <span className="text-xs font-bold text-stone-700 bg-stone-100 px-2.5 py-0.5 rounded-full">
                        {selectedService.durationMinutes} мин
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-80 overflow-y-auto pr-1">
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
                              ? "bg-stone-900 text-white border-stone-900 ring-2 ring-stone-900/10 shadow-xs"
                              : "bg-stone-50/70 border-stone-200 text-stone-800 hover:bg-white hover:border-stone-300",
                          )}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="text-xs font-bold truncate">{s.name}</div>
                            <div
                              className={cn(
                                "text-[11px] mt-0.5 flex items-center gap-1",
                                isSelected ? "text-white/75" : "text-stone-500",
                              )}
                            >
                              <Clock className="size-3 shrink-0" />
                              <span>{s.durationMinutes} мин</span>
                            </div>
                          </div>
                          {info.showServicePrice && s.basePrice != null && (
                            <span
                              className={cn(
                                "text-xs font-bold shrink-0 px-2.5 py-1 rounded-xl shadow-2xs whitespace-nowrap",
                                isSelected
                                  ? "bg-white/20 text-white border border-white/20"
                                  : "bg-white text-stone-900 border border-stone-200",
                              )}
                            >
                              {s.basePrice.toLocaleString("ru-RU")} ₽
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 4. Пожелания или жалобы с кнопкой переноса из Дневника */}
              <div className="rounded-[28px] bg-white border border-stone-200/80 p-5 sm:p-6 shadow-xs space-y-3.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="portal-client-comment"
                    className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5"
                  >
                    <HelpCircle className="size-3.5 text-stone-400" />
                    <span>Жалобы или пожелания к визиту</span>
                  </label>
                  <span className="text-[11px] text-stone-400 font-medium">необязательно</span>
                </div>

                {/* Сквозная связка: предложение подставить симптомы из сегодняшнего чекина */}
                {diaryComplaintsToday.length > 0 && (
                  <div className="rounded-2xl bg-amber-50/80 border border-amber-200/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                    <div className="flex items-start sm:items-center gap-2">
                      <AlertCircle className="size-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                      <span className="leading-snug">
                        В сегодняшнем чекине зафиксировано:{" "}
                        <strong className="font-extrabold text-amber-950">
                          {diaryComplaintsToday.join(", ")}
                        </strong>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const snippet = `Симптомы из дневника: ${diaryComplaintsToday.join(", ")}`;
                        setClientComment((prev) =>
                          prev ? `${prev}. ${snippet}` : snippet,
                        );
                        toast.success("Симптомы из дневника добавлены в описание");
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-950 font-bold hover:bg-amber-100/60 transition-all shrink-0 self-start sm:self-auto shadow-2xs active:scale-95"
                    >
                      <Sparkles className="size-3 text-amber-600" />
                      <span>Вставить в описание</span>
                    </button>
                  </div>
                )}

                <Textarea
                  id="portal-client-comment"
                  value={clientComment}
                  onChange={(e) => setClientComment(e.target.value)}
                  placeholder="Опишите, что беспокоит питомца, или укажите вопросы для лечащего врача..."
                  className="min-h-[104px] p-4 rounded-2xl bg-stone-50/70 border-stone-200 text-sm font-medium text-stone-900 placeholder:text-stone-400 focus:bg-white shadow-2xs leading-relaxed"
                />
              </div>
            </div>

            {/* ПРАВАЯ КОЛОНКА (5 колонок): ЛЕНТА ДАТ, СЛОТЫ И СВОДКА */}
            <div className="lg:col-span-5 space-y-6">
              {/* Выбор даты и времени */}
              <div className="rounded-[28px] bg-white border border-stone-200/80 p-5 sm:p-6 shadow-xs space-y-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
                    <CalendarIcon className="size-3.5 text-stone-400" />
                    <span>Дата визита</span>
                  </span>

                  {/* Полноразмерный календарь через поповер */}
                  <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
                    <PopoverTrigger
                      type="button"
                      className="h-8 inline-flex items-center justify-center rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-bold text-stone-700 gap-1.5 hover:bg-stone-100 transition-colors"
                    >
                      <CalendarIcon className="size-3.5 text-stone-500" />
                      <span>Весь месяц</span>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      className="w-auto p-3 rounded-2xl bg-white shadow-xl border-stone-200"
                    >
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

                {/* Лента дат с плавной прокруткой */}
                <div className="relative group">
                  <button
                    type="button"
                    onClick={() => scrollRibbon("left")}
                    aria-label="Назад по датам"
                    className="hidden sm:flex absolute -left-3 top-1/2 -translate-y-1/2 z-10 size-7 items-center justify-center rounded-full bg-white border border-stone-200 shadow-sm text-stone-700 hover:bg-stone-50 transition-all opacity-0 group-hover:opacity-100"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollRibbon("right")}
                    aria-label="Вперёд по датам"
                    className="hidden sm:flex absolute -right-3 top-1/2 -translate-y-1/2 z-10 size-7 items-center justify-center rounded-full bg-white border border-stone-200 shadow-sm text-stone-700 hover:bg-stone-50 transition-all opacity-0 group-hover:opacity-100"
                  >
                    <ChevronRight className="size-4" />
                  </button>

                  <div
                    ref={ribbonRef}
                    className="flex items-center gap-2 overflow-x-auto pb-1.5 pt-0.5 px-0.5 scroll-smooth no-scrollbar"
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
                            "flex flex-col items-center justify-center min-w-[70px] py-2.5 px-1.5 rounded-2xl border text-center transition-all shrink-0",
                            isSelected
                              ? "bg-stone-900 text-white border-stone-900 shadow-xs ring-1 ring-stone-900 scale-[1.02]"
                              : "bg-stone-50/80 text-stone-800 border-stone-200 hover:border-stone-300 hover:bg-white active:scale-95",
                          )}
                        >
                          <span
                            className={cn(
                              "text-[10px] uppercase font-bold tracking-wider",
                              isSelected
                                ? "text-white/70"
                                : isToday
                                  ? "text-emerald-700"
                                  : "text-stone-500",
                            )}
                          >
                            {isToday ? "Сегодня" : isTomorrow ? "Завтра" : weekday}
                          </span>
                          <span className="text-base font-black tracking-tight mt-0.5 leading-none">
                            {dayNum}
                          </span>
                          <span
                            className={cn(
                              "text-[10px] font-semibold capitalize mt-0.5",
                              isSelected ? "text-white/80" : "text-stone-400",
                            )}
                          >
                            {monthName}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Сетка слотов */}
                <div className="pt-3 border-t border-stone-100 space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-stone-700 capitalize">
                      {selectedDateObj
                        ? format(selectedDateObj, "d MMMM, EEEE", { locale: ru })
                        : selectedDate}
                    </span>
                    <span className="text-[11px] text-stone-500 font-medium">
                      {loadingSlots
                        ? "Поиск слотов..."
                        : slots.length > 0
                          ? `Окон: ${slots.length}`
                          : "Нет слотов"}
                    </span>
                  </div>

                  {loadingSlots ? (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 py-2">
                      {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div
                          key={i}
                          className="h-11 animate-pulse rounded-xl bg-stone-100"
                        />
                      ))}
                    </div>
                  ) : slots.length === 0 ? (
                    <div className="rounded-2xl bg-stone-50 p-4 text-xs text-stone-600 border border-stone-200 flex items-start gap-3">
                      <AlertCircle className="size-4 shrink-0 text-stone-400 mt-0.5" />
                      <p className="leading-relaxed">
                        На эту дату нет свободных окон для выбранной услуги. Пожалуйста, выберите
                        соседний день в календаре выше.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Утро */}
                      {slotGroups.morning.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-stone-500 flex items-center gap-1">
                            <Sun className="size-3 text-amber-600" />
                            <span>Утро (до 12:00)</span>
                          </span>
                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                            {slotGroups.morning.map((s) => (
                              <button
                                key={s.datetime}
                                type="button"
                                onClick={() => setSelectedSlot(s.datetime)}
                                className={cn(
                                  "h-11 rounded-xl text-xs font-bold tabular-nums border transition-all flex items-center justify-center",
                                  selectedSlot === s.datetime
                                    ? "bg-stone-900 text-white border-stone-900 shadow-xs"
                                    : "bg-stone-50 text-stone-800 border-stone-200 hover:bg-white hover:border-stone-300 active:scale-95",
                                )}
                              >
                                {s.time}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* День */}
                      {slotGroups.day.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-stone-500 flex items-center gap-1">
                            <Compass className="size-3 text-teal-600" />
                            <span>День (12:00 – 17:00)</span>
                          </span>
                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                            {slotGroups.day.map((s) => (
                              <button
                                key={s.datetime}
                                type="button"
                                onClick={() => setSelectedSlot(s.datetime)}
                                className={cn(
                                  "h-11 rounded-xl text-xs font-bold tabular-nums border transition-all flex items-center justify-center",
                                  selectedSlot === s.datetime
                                    ? "bg-stone-900 text-white border-stone-900 shadow-xs"
                                    : "bg-stone-50 text-stone-800 border-stone-200 hover:bg-white hover:border-stone-300 active:scale-95",
                                )}
                              >
                                {s.time}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Вечер */}
                      {slotGroups.evening.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-stone-500 flex items-center gap-1">
                            <Sunset className="size-3 text-purple-600" />
                            <span>Вечер (после 17:00)</span>
                          </span>
                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                            {slotGroups.evening.map((s) => (
                              <button
                                key={s.datetime}
                                type="button"
                                onClick={() => setSelectedSlot(s.datetime)}
                                className={cn(
                                  "h-11 rounded-xl text-xs font-bold tabular-nums border transition-all flex items-center justify-center",
                                  selectedSlot === s.datetime
                                    ? "bg-stone-900 text-white border-stone-900 shadow-xs"
                                    : "bg-stone-50 text-stone-800 border-stone-200 hover:bg-white hover:border-stone-300 active:scale-95",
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
              </div>

              {/* Якорная сводка бронирования и кнопка подтверждения */}
              <div className="rounded-[28px] bg-white border border-stone-200/80 p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2">
                  <div className="size-7 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center">
                    <CalendarIcon className="size-4" />
                  </div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-600">
                    Сводка бронирования
                  </span>
                </div>

                {selectedSlot ? (
                  <div className="space-y-2 text-xs border-y border-stone-100 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500">Питомец:</span>
                      <strong className="text-stone-900 font-bold">{currentPetName}</strong>
                    </div>
                    {selectedService && (
                      <div className="flex items-center justify-between">
                        <span className="text-stone-500">Услуга:</span>
                        <strong className="text-stone-900 font-bold">{selectedService.name}</strong>
                      </div>
                    )}
                    {selectedBranch && (
                      <div className="flex items-center justify-between">
                        <span className="text-stone-500">Филиал:</span>
                        <strong className="text-stone-900 font-bold">{selectedBranch.name}</strong>
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-stone-500">Дата и время:</span>
                      <span className="rounded-full bg-teal-50 border border-teal-200/60 px-2.5 py-0.5 font-extrabold text-teal-900">
                        {selectedDateObj ? format(selectedDateObj, "d MMMM", { locale: ru }) : selectedDate} в{" "}
                        {slots.find((s) => s.datetime === selectedSlot)?.time}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-stone-500 leading-relaxed border-y border-stone-100 py-3">
                    Выберите удобное время визита выше для подтверждения оформления записи.
                  </p>
                )}

                <Button
                  type="submit"
                  disabled={submitting || !selectedSlot}
                  className="w-full h-12 rounded-full bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold gap-2 shadow-sm transition-all active:scale-[0.98] disabled:opacity-40"
                >
                  <Send className="size-3.5 text-white" />
                  <span>{submitting ? "Отправка заявки..." : "Подтвердить запись"}</span>
                </Button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Вкладка 2: История моих заявок */}
      {activeTab === "requests" && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-500">
              ВСЕ ЗАЯВКИ НА ПРИЁМ
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadMyRequests}
              className="rounded-2xl border-stone-200 text-xs font-bold text-stone-700 h-9 px-4 hover:bg-stone-50"
            >
              <RefreshCw className="size-3 mr-1.5" />
              <span>Обновить</span>
            </Button>
          </div>

          {myRequests.length === 0 ? (
            <div className="rounded-[32px] bg-white p-12 text-center border border-stone-100 shadow-xs">
              <div className="size-14 rounded-2xl bg-stone-100 flex items-center justify-center text-stone-400 mx-auto mb-3">
                <FileText className="size-7" />
              </div>
              <h4 className="text-base font-bold text-stone-900">Заявок на приём пока нет</h4>
              <p className="text-xs text-stone-500 mt-1 max-w-sm mx-auto">
                Здесь будут сохраняться поданные вами заявки со статусами рассмотрения регистратурой
                клиники.
              </p>
              <Button
                type="button"
                onClick={() => setActiveTab("book")}
                className="mt-5 rounded-full bg-stone-900 text-white text-xs px-6 py-2.5 font-bold hover:bg-stone-800"
              >
                Записаться сейчас
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {myRequests.map((r) => {
                const isPending = r.status === "pending";
                const isConfirmed = r.status === "confirmed";
                const isDeclined = r.status === "declined";
                const isWithdrawn = r.status === "cancelled_by_client";

                return (
                  <div
                    key={r.id}
                    className="rounded-[28px] bg-white p-6 shadow-xs border border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-5 transition-all hover:shadow-md"
                  >
                    <div className="space-y-2.5 min-w-0 flex-1">
                      {/* Верхняя строка статуса (БЕЗ квадратных скобок) */}
                      <div className="flex items-center gap-2.5 flex-wrap">
                        {isPending && (
                          <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-3 py-1 text-xs font-bold text-amber-950 inline-flex items-center gap-1.5">
                            <Clock className="size-3.5 text-amber-600" />
                            <span>Ожидает подтверждения</span>
                          </span>
                        )}
                        {isConfirmed && (
                          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-bold text-emerald-950 inline-flex items-center gap-1.5">
                            <CheckCircle2 className="size-3.5 text-emerald-600" />
                            <span>Подтверждено клиникой</span>
                          </span>
                        )}
                        {isDeclined && (
                          <span className="rounded-full bg-rose-500/15 border border-rose-500/30 px-3 py-1 text-xs font-bold text-rose-950 inline-flex items-center gap-1.5">
                            <AlertCircle className="size-3.5 text-rose-600" />
                            <span>Отклонено</span>
                          </span>
                        )}
                        {isWithdrawn && (
                          <span className="rounded-full bg-stone-100 border border-stone-200 px-3 py-1 text-xs font-bold text-stone-600 inline-flex items-center gap-1.5">
                            <XCircle className="size-3.5 text-stone-400" />
                            <span>Отозвано вами</span>
                          </span>
                        )}

                        {r.petAlias && (
                          <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-bold text-stone-800 flex items-center gap-1 border border-stone-200/60">
                            <PawPrint className="size-3 text-stone-500" />
                            <span>{r.petAlias}</span>
                          </span>
                        )}

                        <span className="text-[11px] text-stone-400">
                          подано {new Date(r.createdAt).toLocaleDateString("ru-RU")}
                        </span>
                      </div>

                      <h4 className="text-base font-extrabold text-stone-900">
                        {r.serviceName || "Приём ветеринарного врача"}
                      </h4>

                      {r.requestedAt && (
                        <div className="text-xs text-stone-600 flex items-center gap-3 flex-wrap">
                          <span className="flex items-center gap-1.5 font-bold text-stone-900">
                            <Clock className="size-3.5 text-stone-400" />
                            <span>
                              {new Date(r.requestedAt).toLocaleString("ru-RU", {
                                timeZone: clinicTimezone,
                                dateStyle: "full",
                                timeStyle: "short",
                              })}
                            </span>
                          </span>
                          {r.branchName && (
                            <span className="flex items-center gap-1 text-stone-500">
                              <MapPin className="size-3.5 text-stone-400" />
                              <span>{r.branchName}</span>
                            </span>
                          )}
                        </div>
                      )}

                      {r.clientComment && (
                        <p className="text-xs text-stone-700 bg-stone-50/80 p-3 rounded-2xl border border-stone-200/60">
                          <strong className="text-stone-900">Пожелания:</strong> {r.clientComment}
                        </p>
                      )}

                      {r.declineReason && (
                        <p className="text-xs text-rose-950 bg-rose-50/80 p-3 rounded-2xl border border-rose-200/60">
                          <strong className="text-rose-950">Причина отмены:</strong> {r.declineReason}
                        </p>
                      )}
                    </div>

                    {/* Кнопки действий */}
                    <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                      {isConfirmed && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => downloadIcsFile(r)}
                          className="rounded-full border-stone-200 text-xs font-bold text-stone-800 hover:bg-stone-50 h-10 px-4 gap-1.5 shadow-2xs"
                        >
                          <Download className="size-3.5 text-stone-500" />
                          <span>В календарь</span>
                        </Button>
                      )}

                      {isPending && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleWithdrawRequest(r.id)}
                          className="rounded-full border-stone-200 text-xs font-bold text-stone-500 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50/50 h-10 px-4"
                        >
                          Отозвать заявку
                        </Button>
                      )}
                    </div>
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
