import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  Field,
  Pick,
  SlideOverDrawer,
  careLabels,
  isolationLabels,
  observationLabels,
  operationalLabels,
  orderLabels,
  severityLabels,
  type Option,
  type Place,
  type References,
  type Ward,
} from "./inpatient-shared";

export function RegistryDrawers({
  dialog,
  onClose,
  form,
  setForm,
  refs,
  wards,
  freePlaces,
  busy,
  onSubmit,
}: {
  dialog: string | null;
  onClose: () => void;
  form: Record<string, string>;
  setForm: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  refs: References | null;
  wards: Ward[];
  freePlaces: Place[];
  busy: boolean;
  onSubmit: (kind: string) => void;
}) {
  const change = (key: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const petDraftInvoices = (refs?.invoices || []).filter(
    (inv) => !form.petId || String(inv.petId) === form.petId,
  );

  return (
    <>
      <SlideOverDrawer
        open={dialog === "ward"}
        onOpenChange={(v) => !v && onClose()}
        title="Новая палата"
        description="Добавьте палату для размещения пациентов в выбранном филиале."
        submitLabel="Создать палату"
        busy={busy}
        onSubmit={() => onSubmit("ward")}
      >
        <Field label="Филиал">
          <Pick
            value={form.branchId || ""}
            onChange={(v) => set("branchId", v)}
            placeholder="Выберите филиал"
            items={(refs?.branches || []).map((x) => ({ value: String(x.id), label: x.name }))}
          />
        </Field>
        <Field label="Название палаты">
          <Input value={form.name || ""} onChange={change("name")} placeholder="Например, Терапевтический стационар" />
        </Field>
        <Field label="Тип палаты">
          <Pick
            value={form.wardType || "general"}
            onChange={(v) => set("wardType", v)}
            placeholder="Тип палаты"
            items={[
              { value: "general", label: "Общая палата" },
              { value: "intensive", label: "Интенсивная терапия (ОРИТ)" },
              { value: "infectious", label: "Инфекционная палата" },
              { value: "quarantine", label: "Карантин" },
            ]}
          />
        </Field>
        <Field label="Описание">
          <Textarea value={form.description || ""} onChange={change("description")} placeholder="Краткое назначение палаты" />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "place"}
        onOpenChange={(v) => !v && onClose()}
        title="Новое место"
        description="Одно физическое место рассчитано на одного пациента."
        submitLabel="Создать место"
        busy={busy}
        onSubmit={() => onSubmit("place")}
      >
        <Field label="Палата">
          <Pick
            value={form.wardId || ""}
            onChange={(v) => set("wardId", v)}
            placeholder="Выберите палату"
            items={wards.map((x) => ({ value: x.id, label: `${x.branchName} · ${x.name}` }))}
          />
        </Field>
        <Field label="Название места">
          <Input value={form.name || ""} onChange={change("name")} placeholder="Например, Бокс Т-3" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Тип">
            <Pick
              value={form.placeType || "cage"}
              onChange={(v) => set("placeType", v)}
              placeholder="Тип"
              items={[
                { value: "cage", label: "Клетка" },
                { value: "box", label: "Бокс" },
                { value: "pen", label: "Вольер" },
                { value: "oxygen_box", label: "Кислородный бокс" },
              ]}
            />
          </Field>
          <Field label="Макс. вес, кг">
            <Input type="number" min="0" step="0.5" value={form.maxWeight || ""} onChange={change("maxWeight")} placeholder="Без лимита" />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Кислород">
            <Pick
              value={form.hasOxygen || "no"}
              onChange={(v) => set("hasOxygen", v)}
              placeholder="Нет"
              items={[{ value: "no", label: "Нет" }, { value: "yes", label: "Есть" }]}
            />
          </Field>
          <Field label="Обогрев">
            <Pick
              value={form.hasHeating || "no"}
              onChange={(v) => set("hasHeating", v)}
              placeholder="Нет"
              items={[{ value: "no", label: "Нет" }, { value: "yes", label: "Есть" }]}
            />
          </Field>
          <Field label="Изоляция">
            <Pick
              value={form.isIsolation || "no"}
              onChange={(v) => set("isIsolation", v)}
              placeholder="Нет"
              items={[{ value: "no", label: "Нет" }, { value: "yes", label: "Да" }]}
            />
          </Field>
        </div>
        <Field label="Комментарий">
          <Textarea value={form.note || ""} onChange={change("note")} placeholder="Особенности оборудования или размера" />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "place_status"}
        onOpenChange={(v) => !v && onClose()}
        title="Статус места"
        description={form.placeTitle ? `${form.placeTitle}` : "Измените операционную доступность места."}
        submitLabel="Сохранить статус"
        busy={busy}
        onSubmit={() => onSubmit("place_status")}
      >
        <Field label="Доступность">
          <Pick
            value={form.operationalStatus || "available"}
            onChange={(v) => set("operationalStatus", v)}
            placeholder="Выберите статус"
            items={Object.entries(operationalLabels).map(([value, label]) => ({ value, label }))}
          />
        </Field>
        <Field label="Причина / заметка" hint="Обязательно при переводе на дезинфекцию или закрытии места.">
          <Textarea
            value={form.note || ""}
            onChange={change("note")}
            placeholder="Например, кварцевание и дезинфекция после инфекционного пациента"
          />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "admission"}
        onOpenChange={(v) => !v && onClose()}
        title="Принять в стационар"
        description="Укажите пациента, место размещения, ответственного врача и причину госпитализации."
        submitLabel="Принять пациента"
        busy={busy}
        onSubmit={() => onSubmit("admission")}
      >
        <Field label="Пациент">
          <Pick
            value={form.petId || ""}
            onChange={(v) => setForm((f) => ({ ...f, petId: v, invoiceId: "" }))}
            placeholder="Выберите пациента"
            items={(refs?.patients || []).map((x) => ({ value: String(x.id), label: `${x.alias} · ${x.clientName}` }))}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Филиал">
            <Pick
              value={form.branchId || ""}
              onChange={(v) => setForm((f) => ({ ...f, branchId: v, placeId: "", tariffId: "" }))}
              placeholder="Выберите филиал"
              items={(refs?.branches || []).map((x) => ({ value: String(x.id), label: x.name }))}
            />
          </Field>
          <Field label="Место">
            <Pick
              value={form.placeId || ""}
              onChange={(v) => set("placeId", v)}
              placeholder="Свободное место"
              items={freePlaces
                .filter((x) => !form.branchId || String(x.branchId) === form.branchId)
                .map((x) => ({ value: x.id, label: `${x.wardName} · ${x.name}` }))}
            />
          </Field>
        </div>
        <Field label="Ответственный врач">
          <Pick
            value={form.responsibleId || ""}
            onChange={(v) => set("responsibleId", v)}
            placeholder="Выберите врача"
            items={(refs?.staff || []).map((x) => ({ value: String(x.id), label: x.name }))}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Поступление">
            <Input type="datetime-local" value={form.admittedAt || ""} onChange={change("admittedAt")} />
          </Field>
          <Field label="Ожидаемая выписка">
            <Input type="datetime-local" value={form.expectedDischargeAt || ""} onChange={change("expectedDischargeAt")} />
          </Field>
        </div>
        <Field label="Причина поступления">
          <Textarea value={form.reason || ""} onChange={change("reason")} placeholder="Например, инфузионная терапия, наблюдение после операции" />
        </Field>
        <Field label="Предварительный диагноз">
          <Textarea value={form.diagnosisSummary || ""} onChange={change("diagnosisSummary")} placeholder="Рабочий диагноз при поступлении" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Уровень ухода">
            <Pick
              value={form.careLevel || "standard"}
              onChange={(v) => set("careLevel", v)}
              placeholder="Уровень"
              items={Object.entries(careLabels).map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Field label="Изоляция">
            <Pick
              value={form.isolationMode || "none"}
              onChange={(v) => set("isolationMode", v)}
              placeholder="Режим"
              items={Object.entries(isolationLabels).map(([value, label]) => ({ value, label }))}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Вес при поступлении, кг">
            <Input type="number" step="0.1" min="0" value={form.admissionWeight || ""} onChange={change("admissionWeight")} placeholder="Например, 4.2" />
          </Field>
          <Field label="Тариф проживания">
            <Pick
              value={form.tariffId || "none"}
              onChange={(v) => set("tariffId", v === "none" ? "" : v)}
              placeholder="Без тарифа"
              items={[
                { value: "none", label: "Без тарифа" },
                ...(refs?.tariffs || [])
                  .filter((x) => !form.branchId || String(x.branchId) === form.branchId)
                  .map((x) => ({ value: x.id, label: `${x.name} · ${x.unitPrice.toLocaleString("ru-RU")} ₽` })),
              ]}
            />
          </Field>
        </div>
        {petDraftInvoices.length > 0 ? (
          <Field label="Счёт-черновик для начислений" hint="Опционально. Позволяет сразу начислять проживание и услуги в счёт.">
            <Pick
              value={form.invoiceId || "none"}
              onChange={(v) => set("invoiceId", v === "none" ? "" : v)}
              placeholder="Без привязки к счёту"
              items={[
                { value: "none", label: "Без привязки к счёту" },
                ...petDraftInvoices.map((inv) => ({
                  value: String(inv.id),
                  label: `Счёт №${inv.id} · ${Number(inv.amount || 0).toLocaleString("ru-RU")} ₽`,
                })),
              ]}
            />
          </Field>
        ) : null}
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "tariff"}
        onOpenChange={(v) => !v && onClose()}
        title="Новый тариф стационара"
        description="Стоимость проживания фиксируется на момент поступления пациента."
        submitLabel="Создать тариф"
        busy={busy}
        onSubmit={() => onSubmit("tariff")}
      >
        <Field label="Филиал">
          <Pick
            value={form.branchId || ""}
            onChange={(v) => set("branchId", v)}
            placeholder="Выберите филиал"
            items={(refs?.branches || []).map((x) => ({ value: String(x.id), label: x.name }))}
          />
        </Field>
        <Field label="Название тарифа">
          <Input value={form.name || ""} onChange={change("name")} placeholder="Например, Интенсивная терапия ОРИТ" />
        </Field>
        <Field label="Связанная услуга прайса">
          <Pick
            value={form.serviceId || ""}
            onChange={(v) => set("serviceId", v)}
            placeholder="Выберите услугу"
            items={(refs?.services || []).map((x) => ({ value: String(x.id), label: `${x.name} · ${x.basePrice} ₽` }))}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Режим тарификации">
            <Pick
              value={form.billingMode || "rolling_24h"}
              onChange={(v) => set("billingMode", v)}
              placeholder="Режим"
              items={[
                { value: "hourly", label: "Почасовой" },
                { value: "rolling_24h", label: "Каждые 24 часа" },
              ]}
            />
          </Field>
          <Field label="Цена, ₽">
            <Input type="number" min="0" value={form.unitPrice || ""} onChange={change("unitPrice")} />
          </Field>
        </div>
        <Field label="Уровень ухода">
          <Pick
            value={form.careLevel || "standard"}
            onChange={(v) => set("careLevel", v)}
            placeholder="Уровень"
            items={Object.entries(careLabels).map(([value, label]) => ({ value, label }))}
          />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "reservation"}
        onOpenChange={(v) => !v && onClose()}
        title="Резерв места"
        description="Забронируйте свободное место для плановой операции или поступления."
        submitLabel="Зарезервировать"
        busy={busy}
        onSubmit={() => onSubmit("reservation")}
      >
        <Field label="Пациент">
          <Pick
            value={form.petId || ""}
            onChange={(v) => set("petId", v)}
            placeholder="Выберите пациента"
            items={(refs?.patients || []).map((x) => ({ value: String(x.id), label: `${x.alias} · ${x.clientName}` }))}
          />
        </Field>
        <Field label="Место">
          <Pick
            value={form.placeId || ""}
            onChange={(v) => set("placeId", v)}
            placeholder="Свободное место"
            items={freePlaces.map((x) => ({ value: x.id, label: `${x.wardName} · ${x.name}` }))}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Начало">
            <Input type="datetime-local" value={form.startsAt || ""} onChange={change("startsAt")} />
          </Field>
          <Field label="Окончание">
            <Input type="datetime-local" value={form.endsAt || ""} onChange={change("endsAt")} />
          </Field>
        </div>
        <Field label="Приоритет">
          <Pick
            value={form.priority || "normal"}
            onChange={(v) => set("priority", v)}
            placeholder="Приоритет"
            items={[{ value: "normal", label: "Плановый" }, { value: "urgent", label: "Срочный" }]}
          />
        </Field>
        <Field label="Причина резерва">
          <Textarea value={form.reason || ""} onChange={change("reason")} placeholder="Например, послеоперационное наблюдение" />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "cancel_reservation"}
        onOpenChange={(v) => !v && onClose()}
        title="Отменить резерв"
        description="Место снова станет доступным для размещения других пациентов."
        submitLabel="Отменить резерв"
        submitTone="danger"
        busy={busy}
        onSubmit={() => onSubmit("cancel_reservation")}
      >
        <Field label="Причина отмены">
          <Textarea value={form.reason || ""} onChange={change("reason")} placeholder="Например, перенос операции" />
        </Field>
      </SlideOverDrawer>
    </>
  );
}

export function AdmissionDrawers({
  dialog,
  onClose,
  form,
  setForm,
  refs,
  branchId,
  busy,
  onSubmit,
  skipTarget,
  skipReason,
  setSkipReason,
  onCloseSkip,
  onConfirmSkip,
}: {
  dialog: string | null;
  onClose: () => void;
  form: Record<string, string>;
  setForm: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  refs: References | null;
  branchId: number;
  busy: boolean;
  onSubmit: (kind: string) => void;
  skipTarget: string | null;
  skipReason: string;
  setSkipReason: (v: string) => void;
  onCloseSkip: () => void;
  onConfirmSkip: () => void;
}) {
  const [showExtendedVitals, setShowExtendedVitals] = useState(false);
  const change = (key: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const obsType = String(form.observationType || "vitals");

  return (
    <>
      <SlideOverDrawer
        open={dialog === "transfer"}
        onOpenChange={(v) => !v && onClose()}
        title="Перевести пациента"
        description="Выберите свободное место в этом филиале. История перемещений сохранится."
        submitLabel="Перевести"
        busy={busy}
        onSubmit={() => onSubmit("transfer")}
      >
        <Field label="Новое место">
          <Pick
            value={form.placeId || ""}
            onChange={(v) => set("placeId", v)}
            placeholder="Выберите свободное место"
            items={(refs?.places || [])
              .filter((x) => Number(x.branchId) === Number(branchId))
              .map((x) => ({ value: x.id, label: `${x.wardName} · ${x.name}` }))}
          />
        </Field>
        <Field label="Причина перевода">
          <Textarea value={form.reason || ""} onChange={change("reason")} placeholder="Например, стабилизация состояния, перевод из ОРИТ" />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "responsible"}
        onOpenChange={(v) => !v && onClose()}
        title="Сменить ответственного врача"
        description="Смена врача фиксируется в неизменяемой истории госпитализации."
        submitLabel="Назначить врача"
        busy={busy}
        onSubmit={() => onSubmit("responsible")}
      >
        <Field label="Новый ответственный врач">
          <Pick
            value={form.responsibleId || ""}
            onChange={(v) => set("responsibleId", v)}
            placeholder="Выберите врача"
            items={(refs?.staff || []).map((x: Option) => ({ value: String(x.id), label: x.name }))}
          />
        </Field>
        <Field label="Причина смены">
          <Textarea value={form.reason || ""} onChange={change("reason")} placeholder="Например, передача дежурному врачу смены" />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "handover"}
        onOpenChange={(v) => !v && onClose()}
        title="Передача смены"
        description="Зафиксируйте текущее состояние, риски и план действий для принимающей смены."
        submitLabel="Передать смену"
        busy={busy}
        onSubmit={() => onSubmit("handover")}
      >
        <Field label="Получатель">
          <Pick
            value={form.recipientId || "none"}
            onChange={(v) => set("recipientId", v === "none" ? "" : v)}
            placeholder="Вся принимающая смена"
            items={[
              { value: "none", label: "Вся принимающая смена" },
              ...(refs?.staff || []).map((x: Option) => ({ value: String(x.id), label: x.name })),
            ]}
          />
        </Field>
        <Field label="Состояние пациента">
          <Textarea value={form.conditionSummary || ""} onChange={change("conditionSummary")} placeholder="Общее состояние, аппетит, динамика" />
        </Field>
        <Field label="Риски и на что обратить внимание">
          <Textarea value={form.risks || ""} onChange={change("risks")} placeholder="Например, контроль боли, риск гипотермии" />
        </Field>
        <Field label="Изменения за смену">
          <Textarea value={form.changes || ""} onChange={change("changes")} />
        </Field>
        <Field label="Ожидаемые действия">
          <Textarea value={form.pending || ""} onChange={change("pending")} placeholder="Контрольные замеры, анализы, звонок владельцу" />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "order"}
        onOpenChange={(v) => !v && onClose()}
        title="Новое назначение"
        description="Плановые выполнения автоматически появятся в листе смены и карточке пациента."
        submitLabel="Создать назначение"
        busy={busy}
        onSubmit={() => onSubmit("order")}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Тип">
            <Pick
              value={form.orderType || "medication"}
              onChange={(v) => set("orderType", v)}
              placeholder="Тип"
              items={Object.entries(orderLabels).map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Field label="Важность">
            <Pick
              value={form.priority || "required"}
              onChange={(v) => set("priority", v)}
              placeholder="Важность"
              items={[
                { value: "required", label: "Обязательно" },
                { value: "recommended", label: "Желательно" },
                { value: "optional", label: "Опционально" },
              ]}
            />
          </Field>
        </div>
        <Field label="Название назначения">
          <Input value={form.title || ""} onChange={change("title")} placeholder="Например, Инфузия Рингер-Локка 15 мл/ч" />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Препарат">
            <Input value={form.medicationName || ""} onChange={change("medicationName")} placeholder="Название" />
          </Field>
          <Field label="Доза">
            <Input type="number" step="0.1" value={form.doseValue || ""} onChange={change("doseValue")} />
          </Field>
          <Field label="Ед. изм.">
            <Input value={form.doseUnit || ""} onChange={change("doseUnit")} placeholder="мл, мг" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Путь введения">
            <Input value={form.route || ""} onChange={change("route")} placeholder="в/в, п/к, в/м, перорально" />
          </Field>
          <Field label="Услуга прайса">
            <Pick
              value={form.serviceId || "none"}
              onChange={(v) => set("serviceId", v === "none" ? "" : v)}
              placeholder="Без услуги"
              items={[
                { value: "none", label: "Без начисления" },
                ...(refs?.services || []).map((x) => ({ value: String(x.id), label: x.name })),
              ]}
            />
          </Field>
        </div>
        <Field label="Расписание">
          <Pick
            value={form.scheduleKind || "one_time"}
            onChange={(v) => set("scheduleKind", v)}
            placeholder="Расписание"
            items={[
              { value: "one_time", label: "Однократно" },
              { value: "interval", label: "Через интервал" },
              { value: "times_daily", label: "В заданные часы суток" },
              { value: "prn", label: "По необходимости" },
            ]}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Начало">
            <Input type="datetime-local" value={form.startsAt || ""} onChange={change("startsAt")} />
          </Field>
          <Field label="Окончание">
            <Input type="datetime-local" value={form.endsAt || ""} onChange={change("endsAt")} />
          </Field>
        </div>
        {form.scheduleKind === "interval" ? (
          <Field label="Интервал, минут" hint="От 15 минут до 7 дней (например, 360 = каждые 6 часов).">
            <Input type="number" min="15" value={form.intervalMinutes || "360"} onChange={change("intervalMinutes")} />
          </Field>
        ) : null}
        {form.scheduleKind === "times_daily" ? (
          <Field label="Часы суток (ЧЧ:ММ через запятую)">
            <Input value={form.localTimes || ""} onChange={change("localTimes")} placeholder="08:00, 14:00, 20:00" />
          </Field>
        ) : null}
        <Field label="Указания для персонала">
          <Textarea value={form.instructions || ""} onChange={change("instructions")} placeholder="Скорость введения, особые условия" />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "stop_order"}
        onOpenChange={(v) => !v && onClose()}
        title="Остановить назначение"
        description={form.orderTitle ? `Назначение: ${form.orderTitle}. Все будущие плановые выполнения будут отменены.` : "Будущие плановые выполнения будут отменены."}
        submitLabel="Остановить"
        submitTone="danger"
        busy={busy}
        onSubmit={() => onSubmit("stop_order")}
      >
        <Field label="Причина остановки">
          <Textarea value={form.reason || ""} onChange={change("reason")} placeholder="Например, коррекция схемы терапии, стабилизация состояния" />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "observation"}
        onOpenChange={(v) => !v && onClose()}
        title="Новое наблюдение"
        description="Запись неизменяема после сохранения и попадает в клиническую динамику."
        submitLabel="Сохранить наблюдение"
        busy={busy}
        onSubmit={() => onSubmit("observation")}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Тип наблюдения">
            <Pick
              value={obsType}
              onChange={(v) => set("observationType", v)}
              placeholder="Тип"
              items={Object.entries(observationLabels).map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Field label="Время замера">
            <Input type="datetime-local" value={form.measuredAt || ""} onChange={change("measuredAt")} />
          </Field>
        </div>

        {obsType === "vitals" ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Температура, °C">
                <Input type="number" step="0.1" value={form.temperature || ""} onChange={change("temperature")} placeholder="38.5" />
              </Field>
              <Field label="ЧСС, уд/мин">
                <Input type="number" value={form.heartRate || ""} onChange={change("heartRate")} placeholder="120" />
              </Field>
              <Field label="ЧДД, /мин">
                <Input type="number" value={form.respiratoryRate || ""} onChange={change("respiratoryRate")} placeholder="24" />
              </Field>
              <Field label="SpO₂, %">
                <Input type="number" value={form.spo2 || ""} onChange={change("spo2")} placeholder="99" />
              </Field>
              <Field label="Вес, кг">
                <Input type="number" step="0.1" value={form.weight || ""} onChange={change("weight")} placeholder="4.2" />
              </Field>
              <Field label="Сознание">
                <Input value={form.consciousness || ""} onChange={change("consciousness")} placeholder="Ясное" />
              </Field>
            </div>
            <button
              type="button"
              onClick={() => setShowExtendedVitals((v) => !v)}
              className="flex items-center justify-between rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-3 py-2 text-xs font-medium text-[#525866] hover:text-[#111318]"
            >
              <span>Реанимационные показатели (АД, СНК, боль, кислород)</span>
              {showExtendedVitals ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </button>
            {showExtendedVitals ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field label="АД систол.">
                  <Input type="number" value={form.systolicPressure || ""} onChange={change("systolicPressure")} placeholder="120" />
                </Field>
                <Field label="АД диастол.">
                  <Input type="number" value={form.diastolicPressure || ""} onChange={change("diastolicPressure")} placeholder="80" />
                </Field>
                <Field label="СНК (CRT), сек">
                  <Input type="number" step="0.5" value={form.crtSeconds || ""} onChange={change("crtSeconds")} placeholder="1.5" />
                </Field>
                <Field label="Боль (балл)">
                  <Input type="number" value={form.painScore || ""} onChange={change("painScore")} placeholder="0–10" />
                </Field>
                <Field label="Кислород">
                  <Input value={form.oxygenSupport || ""} onChange={change("oxygenSupport")} placeholder="2 л/мин" />
                </Field>
              </div>
            ) : null}
          </>
        ) : null}

        {obsType === "nutrition" ? (
          <>
            <Field label="Тип питания">
              <Input value={form.intakeKind || ""} onChange={change("intakeKind")} placeholder="Влажный корм, вода, паштет" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Предложено">
                <Input type="number" step="0.1" value={form.offeredAmount || ""} onChange={change("offeredAmount")} />
              </Field>
              <Field label="Потреблено">
                <Input type="number" step="0.1" value={form.consumedAmount || ""} onChange={change("consumedAmount")} />
              </Field>
            </div>
          </>
        ) : null}

        {obsType === "output" ? (
          <>
            <Field label="Тип выделений">
              <Input value={form.outputKind || ""} onChange={change("outputKind")} placeholder="Моча, кал, рвота" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Объём / количество">
                <Input type="number" step="0.1" value={form.amount || ""} onChange={change("amount")} />
              </Field>
              <Field label="Единица">
                <Input value={form.unit || ""} onChange={change("unit")} placeholder="мл, г" />
              </Field>
            </div>
          </>
        ) : null}

        <Field label={obsType === "nursing_note" ? "Сестринская запись" : "Комментарий"}>
          <Textarea value={form.note || ""} onChange={change("note")} placeholder="Состояние, реакция на процедуры, поведение" />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Важность">
            <Pick
              value={form.severity || "normal"}
              onChange={(v) => set("severity", v)}
              placeholder="Важность"
              items={Object.entries(severityLabels).map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Field label="Требуется врач">
            <Pick
              value={form.requiresDoctor || "no"}
              onChange={(v) => set("requiresDoctor", v)}
              placeholder="Нет"
              items={[{ value: "no", label: "Нет" }, { value: "yes", label: "Да, срочно осмотреть" }]}
            />
          </Field>
        </div>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "ready"}
        onOpenChange={(v) => !v && onClose()}
        title="Подготовка к выписке"
        description="Переведёт госпитализацию в статус «Готов к выписке»."
        submitLabel="Подтвердить готовность"
        busy={busy}
        onSubmit={() => onSubmit("ready")}
      >
        <Field label="Комментарий" hint="Обязательно, если в листе остались просроченные назначения.">
          <Textarea value={form.overrideReason || ""} onChange={change("overrideReason")} placeholder="Основание готовности к выписке" />
        </Field>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={dialog === "discharge"}
        onOpenChange={(v) => !v && onClose()}
        title="Оформить выписку"
        description="Сформирует версионированную выписку, освободит место и закроет госпитализацию."
        submitLabel="Выписать пациента"
        busy={busy}
        onSubmit={() => onSubmit("discharge")}
      >
        <Field label="Итоговый диагноз">
          <Textarea value={form.finalDiagnosis || ""} onChange={change("finalDiagnosis")} />
        </Field>
        <Field label="Течение госпитализации">
          <Textarea value={form.courseSummary || ""} onChange={change("courseSummary")} />
        </Field>
        <Field label="Состояние при выписке">
          <Textarea value={form.conditionAtDischarge || ""} onChange={change("conditionAtDischarge")} />
        </Field>
        <Field label="Домашние препараты">
          <Textarea value={form.medications || ""} onChange={change("medications")} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Питание">
            <Input value={form.nutrition || ""} onChange={change("nutrition")} placeholder="Диета, кратность" />
          </Field>
          <Field label="Ограничения">
            <Input value={form.restrictions || ""} onChange={change("restrictions")} placeholder="Покой, защитный воротник" />
          </Field>
        </div>
        <Field label="Рекомендации владельцу">
          <Textarea value={form.recommendations || ""} onChange={change("recommendations")} />
        </Field>
        <Field label="Тревожные симптомы">
          <Textarea value={form.warningSigns || ""} onChange={change("warningSigns")} placeholder="При каких симптомах срочно обратиться в клинику" />
        </Field>
        <Field label="Контрольный визит" hint="Если указать дату, автоматически создастся план повторного визита.">
          <Input type="datetime-local" value={form.followUpAt || ""} onChange={change("followUpAt")} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Исход">
            <Pick
              value={form.outcome || "home"}
              onChange={(v) => set("outcome", v)}
              placeholder="Исход"
              items={[
                { value: "home", label: "Выписан домой" },
                { value: "transfer", label: "Перевод в другую клинику" },
                { value: "deceased", label: "Летальный исход" },
              ]}
            />
          </Field>
          <Field label="Владелец проинформирован">
            <Pick
              value={form.ownerInformed || "yes"}
              onChange={(v) => set("ownerInformed", v)}
              placeholder="Подтверждение"
              items={[{ value: "no", label: "Нет" }, { value: "yes", label: "Да, проинформирован" }]}
            />
          </Field>
        </div>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={Boolean(skipTarget)}
        onOpenChange={(v) => !v && onCloseSkip()}
        title="Пропустить назначение"
        description="Выберите быструю причину или укажите комментарий."
        submitLabel="Отметить пропуск"
        submitTone="danger"
        busy={busy}
        onSubmit={onConfirmSkip}
      >
        <div className="flex flex-wrap gap-1.5">
          {["Питомец спит", "Отмена врачом", "Отказ от еды", "Процедура перенесена"].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setSkipReason(preset)}
              className={cn(
                "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                skipReason === preset
                  ? "border-[#111318] bg-[#111318] text-white"
                  : "border-[#E4E7EC] bg-white text-[#525866] hover:bg-[#FAFBFB]",
              )}
            >
              {preset}
            </button>
          ))}
        </div>
        <Field label="Комментарий">
          <Input value={skipReason} onChange={(e) => setSkipReason(e.target.value)} placeholder="Причина пропуска" />
        </Field>
      </SlideOverDrawer>
    </>
  );
}
