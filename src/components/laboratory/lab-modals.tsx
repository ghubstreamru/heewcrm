import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  LabField,
  LabFlagDot,
  LabSlideOver,
  ackActionLabels,
  flagLabels,
  previewNumericFlag,
  rangeText,
  type OrderTest,
  type Report,
  type ResultFlag,
  type Sample,
} from "./lab-shared";

export type SampleFormState = {
  specimenType: string;
  container: string;
  volume: string;
  barcode: string;
  parentSampleId: string;
};

export function SampleCollectDialog({
  open,
  onOpenChange,
  form,
  onChange,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: SampleFormState;
  onChange: (next: SampleFormState) => void;
  busy: boolean;
  onSubmit: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-[#E4E7EC] bg-white sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-heading text-base font-semibold text-[#111318]">
            Зарегистрировать забор пробы
          </DialogTitle>
          <DialogDescription className="text-xs text-[#525866]">
            Этикетка и запись в истории передачи образца будут привязаны к заявке.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <LabField label="Биоматериал">
            <Input
              value={form.specimenType}
              onChange={(e) => onChange({ ...form, specimenType: e.target.value })}
              placeholder="Например, Венозная кровь"
            />
          </LabField>
          <LabField label="Контейнер">
            <Input
              value={form.container}
              onChange={(e) => onChange({ ...form, container: e.target.value })}
              placeholder="Например, Пробирка ЭДТА"
            />
          </LabField>
          <LabField label="Объём">
            <Input
              value={form.volume}
              onChange={(e) => onChange({ ...form, volume: e.target.value })}
              placeholder="Например, 2 мл"
            />
          </LabField>
          <LabField label="Штрих-код (необязательно)">
            <Input
              value={form.barcode}
              onChange={(e) => onChange({ ...form, barcode: e.target.value })}
              placeholder="Создастся автоматически"
            />
          </LabField>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="border-[#E4E7EC] text-[#111318]"
          >
            Отмена
          </Button>
          <Button
            disabled={busy || !form.specimenType.trim() || !form.container.trim()}
            onClick={onSubmit}
            className="bg-[#111318] text-white hover:bg-[#232732]"
          >
            Подтвердить забор
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ResultEntryDrawer({
  test,
  correctionTarget,
  values,
  onValuesChange,
  conclusion,
  onConclusionChange,
  correctionReason,
  onCorrectionReasonChange,
  onFileChange,
  busy,
  onClose,
  onSave,
}: {
  test: OrderTest | null;
  correctionTarget: Report | null;
  values: Record<string, { value: string; flag: ResultFlag }>;
  onValuesChange: (next: Record<string, { value: string; flag: ResultFlag }>) => void;
  conclusion: string;
  onConclusionChange: (value: string) => void;
  correctionReason: string;
  onCorrectionReasonChange: (value: string) => void;
  onFileChange: (file: File | null) => void;
  busy: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  const hasAnyValue = Object.values(values).some((item) => item.value.trim());
  const canSave =
    !busy && hasAnyValue && (!correctionTarget || Boolean(correctionReason.trim()));

  return (
    <LabSlideOver
      open={Boolean(test)}
      onClose={onClose}
      widthClass="sm:max-w-[640px]"
      title={
        correctionTarget
          ? `Исправление: ${test?.name} (версия ${correctionTarget.version})`
          : `Ввод результата: ${test?.name || ""}`
      }
      description={
        correctionTarget
          ? "Предыдущая версия сохранится в истории со статусом «Заменён», новая потребует подтверждения."
          : "Данные сохранятся как предварительный результат. Подтверждение выполняется отдельным шагом."
      }
      footer={
        <>
          <Button
            variant="outline"
            onClick={onClose}
            className="h-9 border-[#E4E7EC] text-xs text-[#111318]"
          >
            Отмена
          </Button>
          <Button
            disabled={!canSave}
            onClick={onSave}
            className="h-9 bg-[#111318] text-xs text-white hover:bg-[#232732]"
          >
            {correctionTarget
              ? "Сохранить исправленную версию"
              : "Сохранить предварительный результат"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="overflow-hidden rounded-lg border border-[#E4E7EC]">
          <div className="grid grid-cols-[minmax(0,1.2fr)_140px_140px] gap-3 border-b border-[#EEF0F3] bg-[#FAFBFB] px-3.5 py-2 text-[11px] font-medium text-[#868C98]">
            <span>Показатель и референс</span>
            <span>Значение</span>
            <span>Оценка</span>
          </div>
          <div className="divide-y divide-[#EEF0F3]">
            {(test?.analytes || []).map((analyte) => {
              const entry = values[analyte.id] || { value: "", flag: "normal" as ResultFlag };
              const computedFlag =
                analyte.valueType === "number"
                  ? previewNumericFlag(entry.value, analyte.range)
                  : null;
              return (
                <div
                  key={analyte.id}
                  className="grid items-center gap-3 px-3.5 py-3 sm:grid-cols-[minmax(0,1.2fr)_140px_140px]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#111318]">{analyte.name}</p>
                    <p className="text-[11px] text-[#868C98]">
                      {analyte.unit || "Без единицы"}
                      {analyte.method ? ` · ${analyte.method}` : ""}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#525866] tabular-nums">
                      {rangeText(analyte)}
                    </p>
                  </div>
                  <Input
                    type={analyte.valueType === "number" ? "number" : "text"}
                    step="any"
                    value={entry.value}
                    onChange={(e) =>
                      onValuesChange({
                        ...values,
                        [analyte.id]: { ...entry, value: e.target.value },
                      })
                    }
                    placeholder={analyte.unit || "Значение"}
                    className="h-9 tabular-nums"
                  />
                  <div>
                    {analyte.valueType === "number" ? (
                      computedFlag ? (
                        <LabFlagDot flag={computedFlag} />
                      ) : (
                        <span className="text-xs text-[#868C98]">Авторасчёт</span>
                      )
                    ) : (
                      <Select
                        value={entry.flag}
                        onValueChange={(value) =>
                          value &&
                          onValuesChange({
                            ...values,
                            [analyte.id]: { ...entry, flag: value as ResultFlag },
                          })
                        }
                      >
                        <SelectTrigger className="h-9 w-full">
                          <SelectValue>{flagLabels[entry.flag]}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="normal">Норма</SelectItem>
                          <SelectItem value="abnormal">Отклонение</SelectItem>
                          <SelectItem value="critical">Критическое</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <LabField label="Заключение лаборатории">
          <Textarea
            value={conclusion}
            onChange={(e) => onConclusionChange(e.target.value)}
            rows={3}
            placeholder="Краткий комментарий или интерпретация результата"
          />
        </LabField>

        {correctionTarget ? (
          <LabField label="Причина исправления">
            <Textarea
              value={correctionReason}
              onChange={(e) => onCorrectionReasonChange(e.target.value)}
              rows={2}
              placeholder="Например, ошибка переноса с анализатора"
            />
          </LabField>
        ) : null}

        <LabField
          label="Вложение (PDF или изображение, до 8 МБ)"
          hint="Необязательно. Прикрепляется к версии результата."
        >
          <Input
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            onChange={(e) => onFileChange(e.target.files?.[0] || null)}
          />
        </LabField>
      </div>
    </LabSlideOver>
  );
}

export function AcknowledgeDialog({
  open,
  onOpenChange,
  action,
  onActionChange,
  note,
  onNoteChange,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action: string;
  onActionChange: (value: string) => void;
  note: string;
  onNoteChange: (value: string) => void;
  busy: boolean;
  onSubmit: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-[#E4E7EC] bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-heading text-base font-semibold text-[#111318]">
            Реакция на критический результат
          </DialogTitle>
          <DialogDescription className="text-xs text-[#525866]">
            Просмотр бланка не закрывает критическое оповещение. Зафиксируйте принятое
            клиническое решение.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3.5">
          <LabField label="Принятое действие">
            <Select
              value={action}
              onValueChange={(value) => value && onActionChange(value)}
            >
              <SelectTrigger className="w-full">
                <SelectValue>{ackActionLabels[action]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {Object.entries(ackActionLabels).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </LabField>
          <LabField label="Комментарий врача">
            <Textarea
              rows={3}
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              placeholder="Укажите детали решения или договорённость с владельцем"
            />
          </LabField>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="border-[#E4E7EC] text-[#111318]"
          >
            Отмена
          </Button>
          <Button
            disabled={busy || !note.trim()}
            onClick={onSubmit}
            className="bg-[#111318] text-white hover:bg-[#232732]"
          >
            Подтвердить ознакомление
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReasonDialog({
  action,
  reason,
  onReasonChange,
  busy,
  onClose,
  onConfirm,
}: {
  action: { kind: "reject"; sample: Sample } | { kind: "cancel" } | null;
  reason: string;
  onReasonChange: (value: string) => void;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const isReject = action?.kind === "reject";
  const presets = isReject
    ? ["Гемолиз", "Недостаточный объём", "Нарушение условий хранения"]
    : ["Отказ владельца", "Создано по ошибке", "Отмена врачом"];

  return (
    <Dialog open={Boolean(action)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="border-[#E4E7EC] bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-heading text-base font-semibold text-[#111318]">
            {isReject ? "Отклонить пробу" : "Отменить заявку"}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#525866]">
            {isReject
              ? "После отклонения потребуется зарегистрировать повторный забор."
              : "Заявка будет отменена и сохранится в истории."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onReasonChange(preset)}
              className="rounded-md border border-[#E4E7EC] bg-white px-2.5 py-1 text-xs text-[#525866] transition-colors hover:bg-[#FAFBFB] hover:text-[#111318]"
            >
              {preset}
            </button>
          ))}
        </div>
        <LabField label="Причина">
          <Textarea
            autoFocus
            rows={3}
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder={
              isReject
                ? "Например, гемолиз или недостаточный объём"
                : "Укажите клиническую или организационную причину"
            }
          />
        </LabField>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={onClose}
            className="border-[#E4E7EC] text-[#111318]"
          >
            Назад
          </Button>
          <Button
            disabled={busy || !reason.trim()}
            onClick={onConfirm}
            className="bg-[#B42318] text-white hover:bg-[#912018]"
          >
            {isReject ? "Отклонить пробу" : "Отменить заявку"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LabelReprintDialog({
  sample,
  reason,
  onReasonChange,
  busy,
  onClose,
  onPrint,
}: {
  sample: Sample | null;
  reason: string;
  onReasonChange: (value: string) => void;
  busy: boolean;
  onClose: () => void;
  onPrint: () => void;
}) {
  const presets = [
    "Этикетка повреждена",
    "Штрих-код не считывается",
    "Дополнительная пробирка",
  ];
  return (
    <Dialog open={Boolean(sample)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="border-[#E4E7EC] bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-heading text-base font-semibold text-[#111318]">
            Повторная печать этикетки
          </DialogTitle>
          <DialogDescription className="text-xs text-[#525866]">
            Этикетка для пробы{" "}
            <span className="font-mono font-medium text-[#111318]">
              {sample?.barcode}
            </span>{" "}
            уже печаталась. Укажите причину для журнала передачи образца.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onReasonChange(preset)}
              className="rounded-md border border-[#E4E7EC] bg-white px-2.5 py-1 text-xs text-[#525866] transition-colors hover:bg-[#FAFBFB] hover:text-[#111318]"
            >
              {preset}
            </button>
          ))}
        </div>
        <LabField label="Причина повторной печати">
          <Textarea
            autoFocus
            rows={2}
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder="Например, этикетка повреждена"
          />
        </LabField>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={onClose}
            className="border-[#E4E7EC] text-[#111318]"
          >
            Отмена
          </Button>
          <Button
            disabled={busy || !reason.trim()}
            onClick={onPrint}
            className="bg-[#111318] text-white hover:bg-[#232732]"
          >
            <Printer className="size-3.5" />
            Напечатать
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
