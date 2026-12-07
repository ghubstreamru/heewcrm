import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CalendarPlus,
  ExternalLink,
  HeartPulse,
  Loader2,
  Pencil,
  Syringe,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel } from "@/components/clients/animal-type-data";
import { formatClinicDate } from "@/lib/clinic-time";
import { domainLabel } from "@/lib/domain-labels";
import { cn } from "@/lib/utils";

export interface QuickPetSummary {
  id: number;
  alias: string;
  type: string;
  breed: string;
  sex: string;
  birthday: string | null;
  weight: number | null;
  latestWeight: number | null;
  chipNumber: string;
  status: string;
  photoDataUrl: string;
  clientId: number;
  clientName: string;
  clientPhone: string;
  lastVisitAt: string | null;
  nextVisitAt: string | null;
  alertsCount: number;
  nextVaccineAt: string | null;
}

interface QuickPetDetailResponse {
  pet: QuickPetSummary & {
    clientEmail?: string;
    passportNumber?: string;
  };
  clinicalSummary: {
    conditions: Array<{ id: number; conditionType: "allergy" | "chronic"; name: string }>;
    prescriptions: Array<{ id: number; name: string }>;
  };
  timeline: Array<{ kind: string; at: string; title: string }>;
}

function formatAge(birthday: string | null) {
  if (!birthday) return "Возраст не указан";
  const born = new Date(birthday);
  if (Number.isNaN(born.getTime())) return "Возраст не указан";
  const now = new Date();
  let months = (now.getFullYear() - born.getFullYear()) * 12 + now.getMonth() - born.getMonth();
  if (now.getDate() < born.getDate()) months -= 1;
  if (months < 12) return `${Math.max(months, 0)} мес.`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest ? `${years} г. ${rest} мес.` : `${years} г.`;
}

function statusDotClass(status: string) {
  if (status === "active") return "bg-[#0F766E]";
  if (status === "deceased") return "bg-[#B42318]";
  return "bg-[#98A2B3]";
}

export function PetQuickInspector({
  pet,
  canManage,
  onClose,
  onOpenCard,
  onEdit,
  onBookAppointment,
  onOpenClient,
}: {
  pet: QuickPetSummary;
  canManage: boolean;
  onClose: () => void;
  onOpenCard: () => void;
  onEdit: () => void;
  onBookAppointment: () => void;
  onOpenClient: (clientId: number) => void;
}) {
  const [detail, setDetail] = useState<QuickPetDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/pets/${pet.id}`, { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Ошибка загрузки"))))
      .then((data: QuickPetDetailResponse) => {
        if (active) setDetail(data);
      })
      .catch(() => {
        if (active) setDetail(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pet.id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const allergies = detail?.clinicalSummary.conditions.filter((c) => c.conditionType === "allergy") || [];
  const chronic = detail?.clinicalSummary.conditions.filter((c) => c.conditionType === "chronic") || [];
  const recentEvents = detail?.timeline.slice(0, 4) || [];
  const currentWeight = pet.latestWeight || pet.weight;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/30"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pet-quick-inspector-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex h-dvh max-h-dvh w-full max-w-[440px] flex-col border-l border-[#E4E7EC] bg-white">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[#EEF0F3] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            {pet.photoDataUrl ? (
              <img
                src={pet.photoDataUrl}
                alt={pet.alias}
                className="size-12 shrink-0 rounded-[10px] border border-[#E4E7EC] object-cover"
              />
            ) : (
              <AnimalTypeIcon type={pet.type} className="size-12 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="pet-quick-inspector-title"
                  className="truncate text-[17px] font-semibold tracking-[-0.02em] text-[#111318]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {pet.alias}
                </h2>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#525866]">
                  <span className={cn("size-1.5 rounded-full", statusDotClass(pet.status))} />
                  {domainLabel("petStatus", pet.status)}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[13px] text-[#525866]">
                {animalTypeLabel(pet.type)}
                {pet.breed ? ` · ${pet.breed}` : ""}
                {` · ${formatAge(pet.birthday)}`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {canManage && (
              <button
                type="button"
                onClick={onEdit}
                aria-label="Редактировать питомца"
                title="Редактировать"
                className="grid size-8 place-items-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
              >
                <Pencil className="size-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть панель"
              className="grid size-8 place-items-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
            >
              <X className="size-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
          <section>
            <h3 className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#868C98]">
              Владелец
            </h3>
            <button
              type="button"
              onClick={() => onOpenClient(pet.clientId)}
              className="flex w-full items-center gap-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] px-3.5 py-2.5 text-left transition-colors hover:bg-[#F2F4F7]"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white border border-[#E4E7EC] text-[#525866]">
                <UserRound className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-[#111318]">
                  {pet.clientName}
                </span>
                <span className="block truncate text-xs text-[#525866] tabular-nums">
                  {pet.clientPhone || detail?.pet.clientEmail || "Контакты не указаны"}
                </span>
              </span>
              <ExternalLink className="size-3.5 shrink-0 text-[#868C98]" />
            </button>
          </section>

          <section className="border-t border-[#EEF0F3] pt-4">
            <h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-wider text-[#868C98]">
              Ключевые сведения
            </h3>
            <dl className="divide-y divide-[#EEF0F3] text-[13px]">
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-[#525866]">Пол</dt>
                <dd className="font-medium text-[#111318]">{domainLabel("petSex", pet.sex)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-[#525866]">Вес</dt>
                <dd className="font-medium text-[#111318] tabular-nums">
                  {currentWeight ? `${currentWeight} кг` : "Не измерен"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-[#525866]">Чип</dt>
                <dd className="font-medium text-[#111318] tabular-nums">
                  {pet.chipNumber || "Не установлен"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-[#525866]">Последний визит</dt>
                <dd className="font-medium text-[#111318] tabular-nums">
                  {pet.lastVisitAt ? formatClinicDate(pet.lastVisitAt) : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-[#525866]">Ближайший приём</dt>
                <dd className="font-medium text-[#0F766E] tabular-nums">
                  {pet.nextVisitAt ? formatClinicDate(pet.nextVisitAt) : "Не запланирован"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-[#525866]">Следующая вакцинация</dt>
                <dd className="font-medium text-[#111318] tabular-nums">
                  {pet.nextVaccineAt ? formatClinicDate(pet.nextVaccineAt) : "Не запланирована"}
                </dd>
              </div>
            </dl>
          </section>

          {(allergies.length > 0 || chronic.length > 0) && (
            <section className="border-t border-[#EEF0F3] pt-4">
              <h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-wider text-[#868C98]">
                Клинические маркеры
              </h3>
              <div className="space-y-2">
                {allergies.length > 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF3F2] px-3 py-2 text-[13px] text-[#B42318]">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <div>
                      <span className="font-medium">Аллергии: </span>
                      <span>{allergies.map((a) => a.name).join(", ")}</span>
                    </div>
                  </div>
                )}
                {chronic.length > 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 py-2 text-[13px] text-[#111318]">
                    <HeartPulse className="mt-0.5 size-4 shrink-0 text-[#525866]" />
                    <div>
                      <span className="font-medium">Хронические: </span>
                      <span className="text-[#525866]">{chronic.map((c) => c.name).join(", ")}</span>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          <section className="border-t border-[#EEF0F3] pt-4">
            <h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-wider text-[#868C98]">
              Последние события
            </h3>
            {loading ? (
              <div className="flex items-center gap-2 py-3 text-xs text-[#868C98]">
                <Loader2 className="size-3.5 animate-spin" />
                Загружаем историю…
              </div>
            ) : recentEvents.length > 0 ? (
              <ul className="divide-y divide-[#EEF0F3]">
                {recentEvents.map((event, idx) => (
                  <li key={`${event.kind}-${idx}`} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="min-w-0 truncate text-[13px] text-[#111318]">{event.title}</span>
                    <span className="shrink-0 text-xs text-[#868C98] tabular-nums">
                      {formatClinicDate(event.at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 py-2 text-[13px] text-[#868C98]">
                <Syringe className="size-3.5 shrink-0" />
                Событий в истории пока нет
              </p>
            )}
          </section>
        </div>

        <footer className="flex shrink-0 items-center gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-5 py-3.5">
          <Button
            type="button"
            variant="outline"
            className="h-9 flex-1 border-[#E4E7EC] bg-white text-[13px] font-medium text-[#111318] hover:bg-[#F9FAFB]"
            onClick={onOpenCard}
          >
            Открыть карточку
          </Button>
          <Button
            type="button"
            className="h-9 flex-1 bg-[#111318] text-[13px] font-medium text-white hover:bg-[#232732]"
            onClick={onBookAppointment}
          >
            <CalendarPlus className="size-4" />
            Записать на приём
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
