import {
  Activity,
  AlertTriangle,
  FlaskConical,
  HeartPulse,
  Pill,
  Syringe,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatClinicDate } from "@/lib/clinic-time";
import { animalTypeLabel } from "@/components/clients/animal-type-data";

export interface ClinicalPetSummary {
  pet: {
    id: number;
    alias: string;
    type: string;
    breed: string;
    sex: string;
    birthday: string | null;
    chipNumber?: string;
    status: string;
    clientId: number;
    clientName: string;
  };
  weights: Array<{
    id: number | null;
    weight: number;
    recordedAt: string;
    source: "medical_record" | "pet_card";
  }>;
  conditions: Array<{
    id: number;
    conditionType: "allergy" | "chronic";
    name: string;
    details: string;
    updatedAt: string;
  }>;
  prescriptions: Array<{
    id: number;
    itemType: "prescription" | "medication";
    name: string;
    details: string;
    dosage: string;
    frequency: string;
    duration: string;
    createdAt: string;
    medicalRecordId: number;
    doctorName: string;
  }>;
  vaccinations: Array<{
    id: number;
    vaccineName: string;
    disease: string;
    administeredAt: string;
    nextDueAt: string | null;
    scheme: string;
    reactions: string;
  }>;
  laboratory?: Array<{
    id: string;
    testName: string;
    verifiedAt: string | null;
    totalCount: number;
    criticalCount: number;
    abnormalCount: number;
  }>;
}

function ageLabel(birthday: string | null) {
  if (!birthday) return "Возраст не указан";
  const birth = new Date(`${birthday.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(birth.getTime()) || birth > new Date())
    return "Возраст не указан";
  const now = new Date();
  let months =
    (now.getFullYear() - birth.getFullYear()) * 12 +
    now.getMonth() -
    birth.getMonth();
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 12) return `${Math.max(0, months)} мес.`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest ? `${years} г. ${rest} мес.` : `${years} г.`;
}

// eslint-disable-next-line react/only-export-components
export function petSexLabel(sex?: string) {
  if (sex === "male") return "Самец";
  if (sex === "female") return "Самка";
  return "Пол не указан";
}

// eslint-disable-next-line react/only-export-components
export function petAgeLabel(birthday: string | null) {
  return ageLabel(birthday);
}

function shortDate(value: string | null) {
  if (!value) return "";
  return formatClinicDate(value);
}

function EmptyValue({ children }: { children: string }) {
  return <span className="text-muted-foreground">{children}</span>;
}

export function ClinicalPetHeader({
  summary,
  sticky = true,
}: {
  summary: ClinicalPetSummary;
  sticky?: boolean;
}) {
  const allergies = summary.conditions.filter(
    (item) => item.conditionType === "allergy",
  );
  const chronic = summary.conditions.filter(
    (item) => item.conditionType === "chronic",
  );
  const laboratory = summary.laboratory || [];
  const latestLab = laboratory[0];
  const currentWeight = summary.weights[0];
  const previousWeight = summary.weights[1];
  const weightDelta =
    currentWeight && previousWeight
      ? currentWeight.weight - previousWeight.weight
      : null;
  const latestVaccination = summary.vaccinations[0];
  const nextVaccination = summary.vaccinations
    .filter((item) => item.nextDueAt)
    .sort((a, b) =>
      String(a.nextDueAt).localeCompare(String(b.nextDueAt)),
    )[0];
  const overdue =
    nextVaccination?.nextDueAt &&
    nextVaccination.nextDueAt.slice(0, 10) < new Date().toISOString().slice(0, 10);

  return (
    <section
      aria-label="Клиническая шапка питомца"
      className={cn(
        "rounded-xl border bg-background/95 shadow-sm backdrop-blur",
        sticky && "sticky top-0 z-20",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2 className="text-base font-semibold">{summary.pet.alias}</h2>
            <span className="text-sm text-muted-foreground">
              {[animalTypeLabel(summary.pet.type), summary.pet.breed].filter(Boolean).join(" · ") ||
                "Вид и порода не указаны"}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {ageLabel(summary.pet.birthday)} · владелец {summary.pet.clientName}
          </p>
        </div>
        <span className="rounded-full border bg-muted/40 px-2.5 py-1 text-xs font-medium">
          Клиническая сводка
        </span>
      </div>

      <div className="grid divide-y text-sm sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-6">
        <ClinicalCell icon={Activity} title="Вес и динамика">
          {currentWeight ? (
            <>
              <b>{currentWeight.weight.toLocaleString("ru-RU")} кг</b>
              {weightDelta != null && (
                <span
                  className={cn(
                    "ml-1 font-medium",
                    weightDelta > 0
                      ? "text-amber-700"
                      : weightDelta < 0
                        ? "text-blue-700"
                        : "text-muted-foreground",
                  )}
                >
                  {weightDelta > 0 ? "+" : ""}
                  {weightDelta.toLocaleString("ru-RU", {
                    maximumFractionDigits: 2,
                  })} кг
                </span>
              )}
              <div className="mt-1 text-xs text-muted-foreground">
                {shortDate(currentWeight.recordedAt)}
                {summary.weights.length > 1
                  ? ` · измерений: ${summary.weights.length}`
                  : " · динамики пока нет"}
              </div>
            </>
          ) : (
            <EmptyValue>Нет измерений</EmptyValue>
          )}
        </ClinicalCell>

        <ClinicalCell icon={AlertTriangle} title="Аллергии" danger={allergies.length > 0}>
          {allergies.length ? (
            <ClinicalList items={allergies.map((item) => item.name)} />
          ) : (
            <EmptyValue>Не зарегистрированы</EmptyValue>
          )}
        </ClinicalCell>

        <ClinicalCell icon={HeartPulse} title="Хронические состояния">
          {chronic.length ? (
            <ClinicalList items={chronic.map((item) => item.name)} />
          ) : (
            <EmptyValue>Не зарегистрированы</EmptyValue>
          )}
        </ClinicalCell>

        <ClinicalCell icon={Pill} title="Активные назначения">
          {summary.prescriptions.length ? (
            <ClinicalList
              items={summary.prescriptions.map((item) =>
                [item.name, item.dosage, item.frequency].filter(Boolean).join(" · "),
              )}
            />
          ) : (
            <EmptyValue>Нет активных</EmptyValue>
          )}
        </ClinicalCell>

        <ClinicalCell icon={Syringe} title="Вакцинации" danger={Boolean(overdue)}>
          {latestVaccination ? (
            <div className="space-y-1">
              <div className="font-medium">
                {latestVaccination.vaccineName} · {shortDate(latestVaccination.administeredAt)}
              </div>
              {nextVaccination?.nextDueAt ? (
                <div className={cn("text-xs", overdue ? "font-medium text-red-700" : "text-muted-foreground")}>
                  {overdue ? "Просрочена" : "Следующая"}: {shortDate(nextVaccination.nextDueAt)}
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">Следующая дата не указана</div>
              )}
            </div>
          ) : (
            <EmptyValue>Записей нет</EmptyValue>
          )}
        </ClinicalCell>

        <ClinicalCell
          icon={FlaskConical}
          title="Лаборатория"
          danger={Boolean(latestLab?.criticalCount)}
        >
          {latestLab ? (
            <div className="space-y-1">
              <div className="font-medium">
                {latestLab.testName} · {shortDate(latestLab.verifiedAt)}
              </div>
              <div className={cn("text-xs", latestLab.criticalCount ? "font-medium text-red-700" : "text-muted-foreground")}>
                {latestLab.criticalCount
                  ? `Критические показатели: ${latestLab.criticalCount}`
                  : latestLab.abnormalCount
                    ? `Отклонений: ${latestLab.abnormalCount} из ${latestLab.totalCount}`
                    : latestLab.totalCount > 0
                      ? `Показателей: ${latestLab.totalCount}, без отклонений`
                      : "Результаты ещё не заполнены"}
              </div>
              {laboratory.length > 1 && (
                <div className="text-xs text-muted-foreground">
                  Всего исследований: {laboratory.length}
                </div>
              )}
            </div>
          ) : (
            <EmptyValue>Подтверждённых результатов нет</EmptyValue>
          )}
        </ClinicalCell>
      </div>
    </section>
  );
}

function ClinicalCell({
  icon: Icon,
  title,
  danger = false,
  children,
}: {
  icon: typeof Activity;
  title: string;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0 p-3", danger && "bg-red-50/60")}>
      <div className={cn("mb-1.5 flex items-center gap-1.5 text-xs font-medium", danger ? "text-red-700" : "text-muted-foreground")}>
        <Icon className="size-3.5 shrink-0" />
        {title}
      </div>
      {children}
    </div>
  );
}

function ClinicalList({ items }: { items: string[] }) {
  const visible = items.slice(0, 2);
  return (
    <div className="space-y-1">
      {visible.map((item, index) => (
        <div key={`${item}-${index}`} className="truncate font-medium" title={item}>
          {item}
        </div>
      ))}
      {items.length > visible.length && (
        <div className="text-xs text-muted-foreground">
          Ещё {items.length - visible.length}
        </div>
      )}
    </div>
  );
}
