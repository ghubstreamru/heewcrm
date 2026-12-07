import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  Loader2,
  Package,
  RotateCcw,
  Syringe,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatClinicDate, formatClinicDateTime } from "@/lib/clinic-time";
import {
  VacField,
  VacSelect,
  VacSlideOver,
  VacStatusDot,
  addDaysToIsoDate,
  daysUntilDate,
  formatSpeciesLabel,
  pluralizeRu,
  vacApi,
  type VaccinationFormState,
  type VaccinationOptions,
  type VaccinationRecord,
  type VaccinationReminder,
  type VaccineFormState,
  type WarehouseBatchOption,
} from "./vaccination-shared";

function DetailRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
      <span className="shrink-0 text-xs text-[#868C98]">{label}</span>
      <span className="text-right font-medium text-[#111318] tabular-nums">
        {value && String(value).trim() ? value : "—"}
      </span>
    </div>
  );
}

export function VaccinationDetailDrawer({
  record,
  canManage,
  onClose,
  onNavigate,
  onRevaccinate,
  onRequestCancel,
}: {
  record: VaccinationRecord | null;
  canManage: boolean;
  onClose: () => void;
  onNavigate?: (path: string) => void;
  onRevaccinate: (record: VaccinationRecord) => void;
  onRequestCancel: (record: VaccinationRecord) => void;
}) {
  if (!record) return null;
  const daysLeft = record.status !== "cancelled" ? daysUntilDate(record.nextDueAt) : null;
  const isOverdue = daysLeft !== null && daysLeft < 0;
  const isDueSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 30;

  return (
    <VacSlideOver
      open={Boolean(record)}
      onClose={onClose}
      title={record.vaccineName}
      description={`Вакцинация #${record.id} · ${formatClinicDateTime(record.administeredAt)}`}
      widthClass="sm:max-w-[520px]"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div>
            {canManage && record.status !== "cancelled" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onRequestCancel(record)}
                className="h-8.5 border-[#FECDCA] text-[#B42318] hover:bg-[#FEF3F2] hover:text-[#B42318]"
              >
                <Trash2 className="size-3.5" />
                Отменить запись
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="h-8.5 border-[#E4E7EC] text-[#111318]"
            >
              Закрыть
            </Button>
            {canManage && record.status !== "cancelled" ? (
              <Button
                type="button"
                size="sm"
                onClick={() => onRevaccinate(record)}
                className="h-8.5 bg-[#111318] text-white hover:bg-[#232732]"
              >
                <RotateCcw className="size-3.5" />
                Провести ревакцинацию
              </Button>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Status summary banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF0F3] pb-4">
          <VacStatusDot
            tone={
              record.status === "cancelled"
                ? "neutral"
                : isOverdue
                  ? "risk"
                  : "positive"
            }
            label={
              record.status === "cancelled"
                ? "Отменена"
                : isOverdue
                  ? `Просрочена на ${pluralizeRu(Math.abs(daysLeft!), ["день", "дня", "дней"])}`
                  : isDueSoon
                    ? `Ревакцинация через ${pluralizeRu(daysLeft!, ["день", "дня", "дней"])}`
                    : "Активна"
            }
          />
          {record.nextDueAt && record.status !== "cancelled" ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#525866] tabular-nums">
              <CalendarClock className="size-3.5 text-[#868C98]" />
              Следующая: {formatClinicDate(record.nextDueAt)}
            </span>
          ) : null}
        </div>

        {record.status === "cancelled" ? (
          <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-xs text-[#B42318]">
            <p className="font-semibold">Запись отменена</p>
            {record.cancellationReason ? (
              <p className="mt-1 text-[#7A271A]">Причина: {record.cancellationReason}</p>
            ) : null}
            {record.cancelledAt ? (
              <p className="mt-1 text-[#7A271A] tabular-nums">
                Дата отмены: {formatClinicDateTime(record.cancelledAt)}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Patient & Owner */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-[#868C98]">
              Пациент и владелец
            </h3>
            {onNavigate ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate(`/pets/${record.petId}`);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
              >
                Карточка питомца
                <ArrowUpRight className="size-3.5" />
              </button>
            ) : null}
          </div>
          <div className="divide-y divide-[#EEF0F3] border-y border-[#EEF0F3]">
            <DetailRow
              label="Питомец"
              value={`${record.petName}${record.petSpecies ? ` · ${formatSpeciesLabel(record.petSpecies)}` : ""}`}
            />
            <DetailRow label="Владелец" value={record.clientName} />
            <DetailRow label="Телефон" value={record.clientPhone} />
            <DetailRow label="Врач" value={record.doctorName || "Не указан"} />
          </div>
        </section>

        {/* Vaccine & Batch */}
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.04em] text-[#868C98]">
            Препарат и партия
          </h3>
          <div className="divide-y divide-[#EEF0F3] border-y border-[#EEF0F3]">
            <DetailRow label="Вакцина" value={record.vaccineName} />
            <DetailRow label="Производитель" value={record.manufacturer} />
            <DetailRow label="Заболевания" value={record.vaccineDisease} />
            <DetailRow label="Серия" value={record.batchNumber} />
            <DetailRow
              label="Срок годности"
              value={record.expiresAt ? formatClinicDate(record.expiresAt) : "—"}
            />
            <DetailRow label="Доза" value={record.dose} />
            <DetailRow label="Способ введения" value={record.administrationRoute} />
            <DetailRow label="Схема" value={record.scheme} />
          </div>
        </section>

        {/* Clinical notes */}
        {(record.contraindications || record.reactions || record.notes) ? (
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-[#868C98]">
              Клинические заметки
            </h3>
            {record.contraindications ? (
              <div className="border-t border-[#EEF0F3] pt-2.5">
                <p className="text-xs font-medium text-[#525866]">Противопоказания</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-[#111318]">
                  {record.contraindications}
                </p>
              </div>
            ) : null}
            {record.reactions ? (
              <div className="border-t border-[#EEF0F3] pt-2.5">
                <p className="text-xs font-medium text-[#525866]">Поствакцинальные реакции</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-[#111318]">
                  {record.reactions}
                </p>
              </div>
            ) : null}
            {record.notes ? (
              <div className="border-t border-[#EEF0F3] pt-2.5">
                <p className="text-xs font-medium text-[#525866]">Комментарий</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-[#111318]">
                  {record.notes}
                </p>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </VacSlideOver>
  );
}

export function VaccinationFormDrawer({
  open,
  form,
  options,
  saving,
  onChange,
  onClose,
  onSubmit,
}: {
  open: boolean;
  form: VaccinationFormState;
  options: VaccinationOptions;
  saving: boolean;
  onChange: (updater: (current: VaccinationFormState) => VaccinationFormState) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const [batches, setBatches] = useState<WarehouseBatchOption[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);

  useEffect(() => {
    if (!open || !form.warehouseId) {
      setBatches([]);
      return;
    }
    const qs = new URLSearchParams({ warehouseId: form.warehouseId });
    if (form.vaccineId) qs.set("vaccineId", String(form.vaccineId));
    let cancelled = false;
    setLoadingBatches(true);
    vacApi<{ items: WarehouseBatchOption[] }>(`/api/vaccinations/warehouse-batches?${qs.toString()}`)
      .then((res) => {
        if (!cancelled) setBatches(res.items || []);
      })
      .catch(() => {
        if (!cancelled) setBatches([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingBatches(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, form.warehouseId, form.vaccineId]);

  const canSubmit = Boolean(form.vaccineId && form.petId && form.doctorId && form.administeredAt && !saving);

  return (
    <VacSlideOver
      open={open}
      onClose={onClose}
      title="Записать вакцинацию"
      description="Запись попадёт в журнал, карту питомца и автоматически создаст напоминание о ревакцинации."
      widthClass="sm:max-w-[560px]"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8.5 border-[#E4E7EC] text-[#111318]"
          >
            Отмена
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={onSubmit}
            className="h-8.5 bg-[#111318] text-white hover:bg-[#232732] disabled:opacity-50"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Syringe className="size-3.5" />}
            Сохранить вакцинацию
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Section 1: Patient & Doctor */}
        <section className="space-y-3.5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-[#868C98]">
            Пациент и врач
          </h3>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <VacField label="Питомец" required className="sm:col-span-2">
              <VacSelect
                ariaLabel="Питомец"
                placeholder="Выберите питомца"
                value={form.petId ? String(form.petId) : ""}
                onChange={(value) =>
                  onChange((current) => ({ ...current, petId: Number(value) || 0 }))
                }
                options={options.pets.map((pet) => ({
                  value: String(pet.id),
                  label: `${pet.alias} · ${pet.clientName}`,
                  hint: pet.species ? formatSpeciesLabel(pet.species) : undefined,
                }))}
              />
            </VacField>

            <VacField label="Врач" required>
              <VacSelect
                ariaLabel="Врач"
                placeholder="Выберите врача"
                value={form.doctorId ? String(form.doctorId) : ""}
                onChange={(value) =>
                  onChange((current) => ({ ...current, doctorId: Number(value) || 0 }))
                }
                options={options.doctors.map((doctor) => ({
                  value: String(doctor.id),
                  label: doctor.name,
                }))}
              />
            </VacField>

            <VacField label="Дата и время введения" required>
              <Input
                type="datetime-local"
                value={form.administeredAt}
                onChange={(event) => {
                  const administeredAt = event.target.value;
                  onChange((current) => {
                    const selectedVaccine = options.vaccines.find((v) => v.id === current.vaccineId);
                    const nextDueAt =
                      selectedVaccine?.defaultIntervalDays && administeredAt
                        ? addDaysToIsoDate(administeredAt, Number(selectedVaccine.defaultIntervalDays))
                        : current.nextDueAt;
                    return { ...current, administeredAt, nextDueAt };
                  });
                }}
                className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318] tabular-nums"
              />
            </VacField>
          </div>
        </section>

        {/* Section 2: Vaccine & Stock batch */}
        <section className="space-y-3.5 border-t border-[#EEF0F3] pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-[#868C98]">
            Препарат и складская партия
          </h3>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <VacField label="Вакцина" required className="sm:col-span-2">
              <VacSelect
                ariaLabel="Вакцина"
                placeholder="Выберите вакцину из справочника"
                value={form.vaccineId ? String(form.vaccineId) : ""}
                onChange={(value) => {
                  const vaccineId = Number(value) || 0;
                  const selected = options.vaccines.find((v) => v.id === vaccineId);
                  onChange((current) => ({
                    ...current,
                    vaccineId,
                    scheme: selected?.defaultScheme || current.scheme,
                    nextDueAt: selected?.defaultIntervalDays
                      ? addDaysToIsoDate(current.administeredAt, Number(selected.defaultIntervalDays))
                      : current.nextDueAt,
                  }));
                }}
                options={options.vaccines.map((vaccine) => ({
                  value: String(vaccine.id),
                  label: vaccine.name,
                  hint: vaccine.manufacturer || undefined,
                }))}
              />
            </VacField>

            {options.warehouses.length > 0 ? (
              <VacField label="Склад списания" className="sm:col-span-2">
                <VacSelect
                  ariaLabel="Склад списания"
                  placeholder="Без привязки к складу"
                  value={form.warehouseId}
                  onChange={(value) =>
                    onChange((current) => ({
                      ...current,
                      warehouseId: value,
                      stockBatchId: "",
                    }))
                  }
                  options={[
                    { value: "", label: "Без привязки к складу" },
                    ...options.warehouses.map((warehouse) => ({
                      value: warehouse.id,
                      label: warehouse.name,
                    })),
                  ]}
                />
              </VacField>
            ) : null}

            {form.warehouseId ? (
              <VacField
                label="Партия со склада"
                hint={
                  loadingBatches
                    ? "Загружаем доступные партии..."
                    : batches.length > 0
                      ? "Выбор партии автоматически заполнит серию и срок годности."
                      : "На выбранном складе нет доступных непросроченных партий."
                }
                className="sm:col-span-2"
              >
                <div className="flex items-center gap-2">
                  <Package className="size-4 shrink-0 text-[#868C98]" />
                  <VacSelect
                    ariaLabel="Партия со склада"
                    placeholder="Выбрать партию (необязательно)"
                    className="flex-1"
                    disabled={loadingBatches || batches.length === 0}
                    value={form.stockBatchId}
                    onChange={(value) => {
                      const batch = batches.find((b) => b.id === value);
                      onChange((current) => ({
                        ...current,
                        stockBatchId: value,
                        batchNumber: batch?.batchNumber || current.batchNumber,
                        expiresAt: batch?.expiresAt
                          ? String(batch.expiresAt).slice(0, 10)
                          : current.expiresAt,
                      }));
                    }}
                    options={[
                      { value: "", label: "Не выбрана" },
                      ...batches.map((batch) => ({
                        value: batch.id,
                        label: `${batch.itemName} · серия ${batch.batchNumber || "—"}`,
                        hint: [
                          batch.expiresAt ? `до ${formatClinicDate(batch.expiresAt)}` : "",
                          `остаток ${batch.availableQuantity} ${batch.unit}`,
                        ]
                          .filter(Boolean)
                          .join(" · "),
                        group: batch.recommended ? "Вакцины и препараты" : "Прочие партии склада",
                      })),
                    ]}
                  />
                </div>
              </VacField>
            ) : null}

            <VacField label="Серия">
              <Input
                value={form.batchNumber}
                placeholder="Например, NV-2026-041"
                onChange={(event) =>
                  onChange((current) => ({ ...current, batchNumber: event.target.value }))
                }
                className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]"
              />
            </VacField>

            <VacField label="Срок годности">
              <Input
                type="date"
                value={form.expiresAt}
                onChange={(event) =>
                  onChange((current) => ({ ...current, expiresAt: event.target.value }))
                }
                className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318] tabular-nums"
              />
            </VacField>
          </div>
        </section>

        {/* Section 3: Clinical parameters & Revaccination */}
        <section className="space-y-3.5 border-t border-[#EEF0F3] pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-[#868C98]">
            Клинические параметры и ревакцинация
          </h3>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <VacField label="Доза">
              <Input
                value={form.dose}
                placeholder="1 доза (1 мл)"
                onChange={(event) =>
                  onChange((current) => ({ ...current, dose: event.target.value }))
                }
                className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]"
              />
            </VacField>

            <VacField label="Способ введения">
              <Input
                value={form.administrationRoute}
                placeholder="Подкожно / внутримышечно"
                onChange={(event) =>
                  onChange((current) => ({
                    ...current,
                    administrationRoute: event.target.value,
                  }))
                }
                className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]"
              />
            </VacField>

            <VacField label="Схема вакцинации">
              <Input
                value={form.scheme}
                placeholder="Ежегодная ревакцинация"
                onChange={(event) =>
                  onChange((current) => ({ ...current, scheme: event.target.value }))
                }
                className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]"
              />
            </VacField>

            <VacField
              label="Следующая ревакцинация"
              hint="Создаст автоматическое напоминание в календаре."
            >
              <Input
                type="date"
                value={form.nextDueAt}
                onChange={(event) =>
                  onChange((current) => ({ ...current, nextDueAt: event.target.value }))
                }
                className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318] tabular-nums"
              />
            </VacField>

            <VacField label="Противопоказания" className="sm:col-span-2">
              <Textarea
                rows={2}
                value={form.contraindications}
                placeholder="Если выявлены противопоказания или ограничения"
                onChange={(event) =>
                  onChange((current) => ({
                    ...current,
                    contraindications: event.target.value,
                  }))
                }
                className="border-[#E4E7EC] bg-white text-sm text-[#111318]"
              />
            </VacField>

            <VacField label="Поствакцинальные реакции" className="sm:col-span-2">
              <Textarea
                rows={2}
                value={form.reactions}
                placeholder="Перенесено без осложнений / местная реакция"
                onChange={(event) =>
                  onChange((current) => ({ ...current, reactions: event.target.value }))
                }
                className="border-[#E4E7EC] bg-white text-sm text-[#111318]"
              />
            </VacField>

            <VacField label="Комментарий врача" className="sm:col-span-2">
              <Textarea
                rows={2}
                value={form.notes}
                placeholder="Дополнительная информация для истории"
                onChange={(event) =>
                  onChange((current) => ({ ...current, notes: event.target.value }))
                }
                className="border-[#E4E7EC] bg-white text-sm text-[#111318]"
              />
            </VacField>
          </div>
        </section>
      </div>
    </VacSlideOver>
  );
}

export function VaccineCatalogDrawer({
  open,
  form,
  services,
  saving,
  onChange,
  onClose,
  onSubmit,
}: {
  open: boolean;
  form: VaccineFormState;
  services: Array<{ id: number; name: string }>;
  saving: boolean;
  onChange: (updater: (current: VaccineFormState) => VaccineFormState) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const isEditing = Boolean(form.id);
  const canSubmit = Boolean(form.name.trim() && !saving);

  return (
    <VacSlideOver
      open={open}
      onClose={onClose}
      title={isEditing ? "Редактировать вакцину" : "Новая вакцина в справочнике"}
      description="Параметры препарата используются для автоподстановки схемы, срока ревакцинации и складских норм."
      widthClass="sm:max-w-[480px]"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8.5 border-[#E4E7EC] text-[#111318]"
          >
            Отмена
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={onSubmit}
            className="h-8.5 bg-[#111318] text-white hover:bg-[#232732] disabled:opacity-50"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {isEditing ? "Сохранить изменения" : "Добавить вакцину"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3.5 sm:grid-cols-2">
        <VacField label="Название вакцины" required className="sm:col-span-2">
          <Input
            value={form.name}
            placeholder="Например, Nobivac DHPPi + RL"
            onChange={(event) => onChange((c) => ({ ...c, name: event.target.value }))}
            className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]"
          />
        </VacField>

        <VacField label="Производитель">
          <Input
            value={form.manufacturer}
            placeholder="MSD Animal Health"
            onChange={(event) => onChange((c) => ({ ...c, manufacturer: event.target.value }))}
            className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]"
          />
        </VacField>

        <VacField label="Вид животных">
          <Input
            value={form.species}
            placeholder="Собаки / Кошки"
            onChange={(event) => onChange((c) => ({ ...c, species: event.target.value }))}
            className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]"
          />
        </VacField>

        <VacField label="Заболевания" className="sm:col-span-2">
          <Input
            value={form.disease}
            placeholder="Чума, парвовироз, гепатит, бешенство"
            onChange={(event) => onChange((c) => ({ ...c, disease: event.target.value }))}
            className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]"
          />
        </VacField>

        <VacField label="Схема по умолчанию">
          <Input
            value={form.defaultScheme}
            placeholder="Ежегодно"
            onChange={(event) => onChange((c) => ({ ...c, defaultScheme: event.target.value }))}
            className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318]"
          />
        </VacField>

        <VacField label="Повтор через, дней">
          <Input
            type="number"
            min={1}
            max={3650}
            value={form.defaultIntervalDays}
            placeholder="365"
            onChange={(event) =>
              onChange((c) => ({ ...c, defaultIntervalDays: event.target.value }))
            }
            className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318] tabular-nums"
          />
        </VacField>

        {services.length > 0 ? (
          <VacField
            label="Услуга для нормы расхода"
            hint="Если к услуге привязана норма на складе, препараты спишутся автоматически."
            className="sm:col-span-2"
          >
            <VacSelect
              ariaLabel="Услуга для нормы расхода"
              placeholder="Не привязана"
              value={form.serviceId ? String(form.serviceId) : ""}
              onChange={(value) =>
                onChange((c) => ({ ...c, serviceId: Number(value) || 0 }))
              }
              options={[
                { value: "", label: "Не привязана" },
                ...services.map((service) => ({
                  value: String(service.id),
                  label: service.name,
                })),
              ]}
            />
          </VacField>
        ) : null}
      </div>
    </VacSlideOver>
  );
}

export function CancelVaccinationDialog({
  record,
  reason,
  saving,
  onReasonChange,
  onClose,
  onConfirm,
}: {
  record: VaccinationRecord | null;
  reason: string;
  saving: boolean;
  onReasonChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={Boolean(record)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="border-[#E4E7EC] bg-white sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-heading text-[17px] font-semibold text-[#111318]">
            Отменить вакцинацию?
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-xs text-[#B42318]">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <p>
              Запись <strong>{record?.vaccineName}</strong> ({record?.petName}) останется в истории
              со статусом «Отменена». Запланированные напоминания отменятся, а складское списание
              по норме будет автоматически сторнировано.
            </p>
          </div>
          <VacField label="Причина отмены" required>
            <Textarea
              rows={3}
              value={reason}
              onChange={(event) => onReasonChange(event.target.value)}
              placeholder="Укажите, почему запись и расход материалов отменяются"
              className="border-[#E4E7EC] bg-white text-sm text-[#111318]"
            />
          </VacField>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8.5 border-[#E4E7EC] text-[#111318]"
          >
            Назад
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!reason.trim() || saving}
            onClick={onConfirm}
            className="h-8.5 bg-[#B42318] text-white hover:bg-[#912018] disabled:opacity-50"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
            Отменить и сторнировать
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RescheduleReminderDialog({
  reminder,
  date,
  saving,
  onDateChange,
  onClose,
  onConfirm,
}: {
  reminder: VaccinationReminder | null;
  date: string;
  saving: boolean;
  onDateChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={Boolean(reminder)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="border-[#E4E7EC] bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-heading text-[17px] font-semibold text-[#111318]">
            Перенести напоминание
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {reminder ? (
            <p className="text-xs text-[#525866]">
              {reminder.petName} ({reminder.clientName}) · {reminder.vaccineName}
            </p>
          ) : null}
          <VacField label="Новая дата напоминания" required>
            <Input
              type="date"
              value={date}
              onChange={(event) => onDateChange(event.target.value)}
              className="h-9 border-[#E4E7EC] bg-white text-sm text-[#111318] tabular-nums"
            />
          </VacField>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8.5 border-[#E4E7EC] text-[#111318]"
          >
            Отмена
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!date || saving}
            onClick={onConfirm}
            className="h-8.5 bg-[#111318] text-white hover:bg-[#232732] disabled:opacity-50"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
            Сохранить дату
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
