import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, ChevronsUpDown, PawPrint, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { ClinicalRichEditor } from "@/components/medical/clinical-rich-editor";
import { normalizeAnimalType } from "@/components/clients/animal-type-data";
import { cn } from "@/lib/utils";

export type PetAnamnesisValue = Record<string, string | string[] | undefined>;

export type CatalogType = "housing" | "nutrition" | "endoparasite" | "ectoparasite";
type CatalogItem = { id: string | number; name: string; group: string; species: string; custom: boolean | number };

const medicalGroups = [
  { label: "Медицинская история", fields: [["pastDiseases", "Перенесённые заболевания"], ["surgeries", "Операции"], ["currentMedications", "Текущие препараты"]] as const },
  { label: "Репродукция и наследственность", fields: [["reproductiveHistory", "Репродуктивный анамнез"], ["familyHistory", "Наследственность"]] as const },
  { label: "Факторы риска", fields: [["travelHistory", "Поездки и регионы"], ["infectiousRisks", "Инфекционные риски"]] as const },
] as const;

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Не удалось выполнить запрос");
  return data;
}

function textValue(value: PetAnamnesisValue, key: string) {
  return typeof value[key] === "string" ? value[key] : "";
}

function listValue(value: PetAnamnesisValue, key: string) {
  return Array.isArray(value[key]) ? value[key] as string[] : [];
}

function hasContent(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value.length > 0;
  if (!value) return false;
  return value.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, "").trim().length > 0 || /<(img|video)\b/i.test(value);
}

export function CatalogPicker({
  type,
  species,
  value,
  multiple = false,
  disabled,
  placeholder,
  allowCreate = true,
  onChange,
}: {
  type: CatalogType;
  species: string;
  value: string | string[];
  multiple?: boolean;
  disabled: boolean;
  placeholder: string;
  allowCreate?: boolean;
  onChange: (value: string | string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const selected = Array.isArray(value) ? value : value ? [value] : [];

  useEffect(() => {
    if (!open || !species) return;
    setLoading(true);
    api<{ items: CatalogItem[] }>(`/api/pet-anamnesis-catalog?type=${type}&species=${species || "all"}`)
      .then(data => setItems(data.items))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [open, species, type]);

  const normalizedQuery = query.trim().toLocaleLowerCase("ru");
  const filtered = normalizedQuery
    ? items.filter(item => item.name.toLocaleLowerCase("ru").includes(normalizedQuery))
    : items;
  const groupedItems = useMemo(() => {
    const groups = new Map<string, CatalogItem[]>();
    filtered.forEach(item => groups.set(item.group, [...(groups.get(item.group) || []), item]));
    return [...groups.entries()];
  }, [filtered]);
  const exactMatch = items.some(item => item.name.toLocaleLowerCase("ru") === normalizedQuery);

  const choose = (name: string) => {
    if (multiple) {
      const next = selected.includes(name) ? selected.filter(item => item !== name) : [...selected, name];
      onChange(next);
    } else {
      onChange(name);
      setOpen(false);
    }
    setQuery("");
  };

  const create = async () => {
    const name = query.trim();
    if (!name) return;
    setCreating(true);
    try {
      const result = await api<{ item: CatalogItem }>("/api/pet-anamnesis-catalog", {
        method: "POST",
        body: JSON.stringify({ type, name, species: species || "all", group: "Свои варианты" }),
      });
      setItems(current => current.some(item => item.name.toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru")) ? current : [result.item, ...current]);
      choose(result.item.name);
      toast.success("Добавлено в справочник клиники");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось добавить вариант");
    } finally {
      setCreating(false);
    }
  };

  const summary = multiple
    ? selected.length ? `Выбрано: ${selected.length}` : placeholder
    : selected[0] || placeholder;

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={next => { setOpen(next); if (!next) setQuery(""); }}>
        <PopoverTrigger
          render={<Button type="button" variant="outline" role="combobox" aria-expanded={open} disabled={disabled} className="w-full justify-between px-3 font-normal" />}
        >
          <span className={cn("truncate", !selected.length && "text-muted-foreground")}>{summary}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(38rem,calc(100vw-2rem))] gap-2 p-2">
          <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Поиск по справочнику…" autoFocus />
          <div className="max-h-80 overflow-y-auto rounded-md border">
            {loading && <div className="px-3 py-6 text-center text-sm text-muted-foreground">Загружаем справочник…</div>}
            {!loading && groupedItems.map(([group, groupItems]) => (
              <div key={group}>
                <div className="sticky top-0 border-y bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground first:border-t-0">{group}</div>
                {groupItems.map(item => (
                  <button key={`${item.id}-${item.name}`} type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => choose(item.name)}>
                    <Check className={cn("size-4 shrink-0", selected.includes(item.name) ? "opacity-100" : "opacity-0")} />
                    <span>{item.name}</span>
                  </button>
                ))}
              </div>
            ))}
            {allowCreate && query.trim() && !exactMatch && (
              <button type="button" disabled={creating} className="flex w-full items-center gap-2 border-t px-3 py-2 text-left text-sm font-medium text-primary hover:bg-muted" onClick={create}>
                <Plus className="size-4" />{creating ? "Добавляем…" : `Добавить своё: «${query.trim()}»`}
              </button>
            )}
            {!loading && !filtered.length && !query.trim() && <div className="px-3 py-6 text-center text-sm text-muted-foreground">Справочник пуст</div>}
          </div>
          {multiple && <Button type="button" size="sm" onClick={() => setOpen(false)}>Готово</Button>}
        </PopoverContent>
      </Popover>
      {multiple && selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map(item => (
            <span key={item} className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs">
              {item}
              {!disabled && <button type="button" aria-label={`Удалить ${item}`} className="rounded-sm hover:bg-background" onClick={() => onChange(selected.filter(valueItem => valueItem !== item))}><X className="size-3" /></button>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function TreatmentField({
  title,
  catalogType,
  species,
  product,
  date,
  disabled,
  onProductChange,
  onDateChange,
}: {
  title: string;
  catalogType: "endoparasite" | "ectoparasite";
  species: string;
  product: string;
  date: string;
  disabled: boolean;
  onProductChange: (value: string) => void;
  onDateChange: (value: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="text-[13px] font-medium text-[#111318]">{title}</div>
      <div className="space-y-1.5">
        <Label className="text-xs text-[#525866]">Препарат</Label>
        <CatalogPicker type={catalogType} species={species} value={product} disabled={disabled} placeholder={species ? "Не указан" : "Сначала выберите вид животного"} onChange={value => onProductChange(String(value))} />
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs text-[#525866]">Дата обработки</Label>
        <Input type="date" value={date} disabled={disabled} onChange={event => onDateChange(event.target.value)} className="tabular-nums" />
      </div>
    </div>
  );
}

export function PetAnamnesisEditor({
  petId,
  petType = "",
  initial,
  canWrite,
  onSaved,
  onDirtyChange,
  className,
}: {
  petId: number;
  petType?: string;
  initial: PetAnamnesisValue;
  canWrite: boolean;
  onSaved?: (value: PetAnamnesisValue) => void;
  onDirtyChange?: (dirty: boolean) => void;
  className?: string;
}) {
  const [value, setValue] = useState<PetAnamnesisValue>(initial);
  const [changeNote, setChangeNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<number, boolean>>(() => ({ 0: true }));
  const dirty = useMemo(() => JSON.stringify(value) !== JSON.stringify(initial), [initial, value]);
  const species = petType ? normalizeAnimalType(petType) : "";
  const speciesSelected = Boolean(species);
  const speciesFieldsDisabled = !canWrite || !speciesSelected;
  const catalogPlaceholder = speciesSelected ? undefined : "Сначала выберите вид животного";

  useEffect(() => {
    setValue(initial);
    const next: Record<number, boolean> = {};
    medicalGroups.forEach((group, index) => {
      next[index] = index === 0 || group.fields.some(([key]) => hasContent(initial[key]));
    });
    setOpenGroups(next);
    setChangeNote("");
  }, [initial]);

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const update = (key: string, nextValue: string | string[]) => setValue(current => ({ ...current, [key]: nextValue }));
  const save = async () => {
    setSaving(true);
    try {
      const result = await api<{ anamnesis: PetAnamnesisValue }>(`/api/pets/${petId}/anamnesis`, {
        method: "PUT",
        body: JSON.stringify({ ...value, changeNote }),
      });
      setValue(result.anamnesis);
      setChangeNote("");
      onSaved?.(result.anamnesis);
      toast.success("Анамнез сохранён новой версией");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить анамнез");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={cn("space-y-5 border-t border-[#EEF0F3] pt-5", className)}>
      <div>
        <h2 className="text-[14px] font-semibold text-[#111318]">Анамнез жизни и заболевания</h2>
        <p className="mt-0.5 text-xs text-[#525866]">
          {canWrite ? "Медицинские сведения сохраняются отдельными версиями." : "Доступен только просмотр медицинских сведений."}
        </p>
      </div>

      <div className="space-y-5">
        {!speciesSelected && (
          <div className="flex items-start gap-3 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-4 py-3 text-[13px] text-[#111318]">
            <PawPrint className="mt-0.5 size-4 shrink-0 text-[#525866]" />
            <div>
              <b>Сначала выберите вид животного.</b>
              <div className="mt-0.5 text-xs text-[#525866]">
                После выбора будут доступны только подходящие этому виду содержание, питание и препараты.
              </div>
            </div>
          </div>
        )}

        <div className="grid gap-6 border-t border-[#EEF0F3] pt-4 xl:grid-cols-2">
          <div className="space-y-3">
            <div>
              <h3 className="text-[13px] font-semibold text-[#111318]">Содержание</h3>
              <p className="mt-0.5 text-xs text-[#525866]">
                Где животное живёт и насколько свободно контактирует с внешней средой.
              </p>
            </div>
            <CatalogPicker
              type="housing"
              species={species}
              value={textValue(value, "housingType")}
              disabled={speciesFieldsDisabled}
              placeholder={catalogPlaceholder || "Выберите вид содержания"}
              onChange={(next) => update("housingType", String(next))}
            />
            <div className="space-y-1.5">
              <Label htmlFor="housing-comment" className="text-xs text-[#525866]">
                Короткий комментарий
              </Label>
              <Textarea
                id="housing-comment"
                rows={2}
                maxLength={2000}
                disabled={speciesFieldsDisabled}
                value={textValue(value, "housingComment")}
                onChange={(event) => update("housingComment", event.target.value)}
                placeholder={catalogPlaceholder || "Например: две прогулки в день, контактирует с другими собаками"}
              />
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <h3 className="text-[13px] font-semibold text-[#111318]">Питание</h3>
              <p className="mt-0.5 text-xs text-[#525866]">
                Укажите тип рациона, марки кормов, натуральные компоненты, лакомства и добавки.
              </p>
            </div>
            <CatalogPicker
              type="nutrition"
              species={species}
              value={listValue(value, "nutritionItems")}
              multiple
              disabled={speciesFieldsDisabled}
              placeholder={catalogPlaceholder || "Добавить рацион или корм"}
              onChange={(next) => update("nutritionItems", next)}
            />
            <div className="space-y-1.5">
              <Label htmlFor="nutrition-comment" className="text-xs text-[#525866]">
                Комментарий к рациону
              </Label>
              <Textarea
                id="nutrition-comment"
                rows={2}
                maxLength={4000}
                disabled={speciesFieldsDisabled}
                value={textValue(value, "nutritionComment")}
                onChange={(event) => update("nutritionComment", event.target.value)}
                placeholder={catalogPlaceholder || "Количество, частота, вкус или линейка, длительность кормления"}
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 border-t border-[#EEF0F3] pt-4">
          <div>
            <h3 className="text-[13px] font-semibold text-[#111318]">Обработка от паразитов</h3>
            <p className="mt-0.5 text-xs text-[#525866]">
              Последние обработки фиксируются отдельно по типу паразитов.
            </p>
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <TreatmentField
              title="От эндопаразитов"
              catalogType="endoparasite"
              species={species}
              product={textValue(value, "endoparasiteProduct")}
              date={textValue(value, "endoparasiteDate")}
              disabled={speciesFieldsDisabled}
              onProductChange={(next) => update("endoparasiteProduct", next)}
              onDateChange={(next) => update("endoparasiteDate", next)}
            />
            <TreatmentField
              title="От эктопаразитов"
              catalogType="ectoparasite"
              species={species}
              product={textValue(value, "ectoparasiteProduct")}
              date={textValue(value, "ectoparasiteDate")}
              disabled={speciesFieldsDisabled}
              onProductChange={(next) => update("ectoparasiteProduct", next)}
              onDateChange={(next) => update("ectoparasiteDate", next)}
            />
          </div>
        </div>

        <div className="divide-y divide-[#EEF0F3] border-t border-[#EEF0F3]">
          {medicalGroups.map((group, groupIndex) => {
            const filledCount = group.fields.filter(([key]) => hasContent(value[key])).length;
            const isOpen = openGroups[groupIndex] ?? false;
            return (
              <div key={group.label}>
                <button
                  type="button"
                  onClick={() => setOpenGroups((current) => ({ ...current, [groupIndex]: !isOpen }))}
                  className="flex w-full items-center justify-between gap-3 py-3 text-left text-[13px] font-medium text-[#111318] transition-colors hover:text-[#0F766E]"
                  aria-expanded={isOpen}
                >
                  <span className="flex items-center gap-2">
                    {isOpen ? <ChevronDown className="size-4 text-[#525866]" /> : <ChevronRight className="size-4 text-[#525866]" />}
                    {group.label}
                  </span>
                  <span className={cn("text-xs tabular-nums", filledCount > 0 ? "font-medium text-[#0F766E]" : "text-[#868C98]")}>
                    {filledCount} из {group.fields.length}
                  </span>
                </button>
                {isOpen && (
                  <div className="grid gap-5 pb-4 pt-1 xl:grid-cols-2">
                    {group.fields.map(([key, label]) => (
                      <div
                        key={key}
                        className={cn(
                          "space-y-2",
                          group.fields.length % 2 === 1 && key === group.fields[group.fields.length - 1][0] && "xl:col-span-2",
                        )}
                      >
                        <Label className="text-xs text-[#525866]">{label}</Label>
                        <ClinicalRichEditor
                          disabled={!canWrite}
                          value={textValue(value, key)}
                          onChange={(html) => update(key, html)}
                          petId={petId}
                          contextType={`anamnesis_${key}`}
                          minHeight="96px"
                          placeholder="Не заполнено"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {canWrite && (
        <div className="flex flex-col items-stretch gap-3 border-t border-[#EEF0F3] pt-4 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="anamnesis-change-note" className="text-xs text-[#525866]">
              Комментарий к версии
            </Label>
            <Input
              id="anamnesis-change-note"
              value={changeNote}
              onChange={(event) => setChangeNote(event.target.value)}
              placeholder="Что изменилось — необязательно"
              maxLength={500}
            />
          </div>
          <Button
            type="button"
            className="h-9 bg-[#111318] text-[13px] text-white hover:bg-[#232732]"
            onClick={save}
            disabled={saving || !dirty}
          >
            {saving ? "Сохраняем…" : "Сохранить новую версию"}
          </Button>
        </div>
      )}
    </section>
  );
}
