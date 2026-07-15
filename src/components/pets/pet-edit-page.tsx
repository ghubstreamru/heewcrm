import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { ArrowLeft, CalendarDays, Camera, Check, ChevronsUpDown, Loader2, PawPrint, Plus } from "lucide-react";
import { toast } from "sonner";
import { parseISO, format } from "date-fns";
import { ru } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { animalTypeLabel, normalizeAnimalType } from "@/components/clients/animal-type-data";
import { PetAnamnesisEditor, type PetAnamnesisValue } from "@/components/pets/pet-anamnesis-editor";
import { breedsByAnimalType } from "@/components/pets/pet-breeds";
import { useAuth } from "@/context/auth-context";
import { domainLabel } from "@/lib/domain-labels";
import { cn } from "@/lib/utils";

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", headers: { "Content-Type": "application/json", ...options?.headers }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Не удалось выполнить запрос");
  return data;
}

type Navigate = (path: string) => void;

interface PetData {
  id: number;
  alias: string;
  type: string;
  breed: string;
  sex: string;
  birthday: string;
  weight: number | null;
  color: string;
  chipNumber: string;
  labNumber: string;
  passportNumber: string;
  insurancePolicy: string;
  distinguishingMarks: string;
  note: string;
  photoDataUrl: string;
  reproductiveStatus: string;
  tattooNumber: string;
  insuranceExpiresAt: string;
  chipImplantedAt: string;
  chipImplantLocation: string;
  bloodType: string;
  coatType: string;
  sizeCategory: string;
  temperament: string;
  acquiredAt: string;
  acquisitionSource: string;
  birthDateEstimated: boolean;
  status: string;
  deathDate: string;
  deathNote: string;
}

type PetFormState = Omit<PetData, "id" | "weight" | "birthDateEstimated" | "deathDate" | "deathNote"> & {
  weight: number | "";
  birthDateEstimated: boolean;
};

const speciesOptions = [
  { value: "unknown", label: "Не указан" },
  { value: "dog", label: "Собака" },
  { value: "cat", label: "Кошка" },
  { value: "bird", label: "Птица" },
  { value: "reptile", label: "Рептилия" },
  { value: "other", label: "Другой" },
];

const sexOptions = [
  { value: "male", label: "Самец" },
  { value: "female", label: "Самка" },
  { value: "unknown", label: "Не указан" },
];

const reproductiveOptions = [
  { value: "unknown", label: "Не указано" },
  { value: "intact", label: "Интактный" },
  { value: "neutered", label: "Кастрирован" },
  { value: "sterilized", label: "Стерилизована" },
];

const statusOptions = [
  { value: "active", label: "Активен" },
  { value: "deceased", label: "Умер" },
  { value: "archived", label: "В архиве" },
];

const parseDate = (value: string) => (value ? parseISO(value) : undefined);
const formatApiDate = (date: Date) => format(date, "yyyy-MM-dd");
const formatPickerDate = (date: Date) => format(date, "dd.MM.yyyy", { locale: ru });

function DatePicker({
  value,
  onChange,
  placeholder = "Выберите дату",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = parseDate(value);
  const [visibleMonth, setVisibleMonth] = useState(selected || new Date());
  const monthNames = [
    "Январь",
    "Февраль",
    "Март",
    "Апрель",
    "Май",
    "Июнь",
    "Июль",
    "Август",
    "Сентябрь",
    "Октябрь",
    "Ноябрь",
    "Декабрь",
  ];
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 101 }, (_, index) => currentYear - index);

  useEffect(() => {
    if (open) setVisibleMonth(value ? parseISO(value) : new Date());
  }, [open, value]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start font-normal h-10 px-3 cursor-pointer text-left flex gap-2 items-center border bg-card hover:bg-muted/50"
          />
        }
      >
        <CalendarDays className="size-4 text-muted-foreground" />
        <span className={cn(!selected && "text-muted-foreground")}>
          {selected ? formatPickerDate(selected) : placeholder}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0 z-50 bg-card border shadow-md rounded-lg">
        <div className="grid grid-cols-[1fr_96px] gap-2 border-b p-2">
          <Select
            value={String(visibleMonth.getMonth())}
            onValueChange={(month) =>
              setVisibleMonth(
                new Date(visibleMonth.getFullYear(), Number(month), 1),
              )
            }
          >
            <SelectTrigger className="w-full h-8 text-xs">
              <SelectValue>{monthNames[visibleMonth.getMonth()]}</SelectValue>
            </SelectTrigger>
            <SelectContent className="max-h-60 overflow-y-auto">
              {monthNames.map((month, index) => (
                <SelectItem key={month} value={String(index)} className="text-xs">
                  {month}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={String(visibleMonth.getFullYear())}
            onValueChange={(year) =>
              setVisibleMonth(
                new Date(Number(year), visibleMonth.getMonth(), 1),
              )
            }
          >
            <SelectTrigger className="w-full h-8 text-xs">
              <SelectValue>{visibleMonth.getFullYear()}</SelectValue>
            </SelectTrigger>
            <SelectContent className="max-h-60 overflow-y-auto">
              {years.map((year) => (
                <SelectItem key={year} value={String(year)} className="text-xs">
                  {year}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Calendar
          mode="single"
          selected={selected}
          onSelect={(date) => {
            onChange(date ? formatApiDate(date) : "");
            setOpen(false);
          }}
          locale={ru}
          weekStartsOn={1}
          disabled={{ after: new Date() }}
          month={visibleMonth}
          onMonthChange={setVisibleMonth}
        />
        {selected && (
          <div className="border-t p-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="w-full text-xs font-semibold text-destructive hover:bg-destructive/10 cursor-pointer"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              Очистить дату
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function calculateAge(birthday: string | null) {
  if (!birthday) return "";
  const born = new Date(birthday);
  if (isNaN(born.getTime())) return "";
  const now = new Date();
  if (born > now) return "Дата рождения в будущем";
  
  let months = (now.getFullYear() - born.getFullYear()) * 12 + now.getMonth() - born.getMonth();
  if (now.getDate() < born.getDate()) months--;
  
  if (months < 0) return "";
  
  const yearsVal = Math.floor(months / 12);
  const monthsVal = months % 12;
  
  const formatYears = (y: number) => {
    if (y % 10 === 1 && y % 100 !== 11) return `${y} год`;
    if ([2, 3, 4].includes(y % 10) && ![12, 13, 14].includes(y % 100)) return `${y} года`;
    return `${y} лет`;
  };
  
  const formatMonths = (m: number) => {
    if (m % 10 === 1 && m % 100 !== 11) return `${m} месяц`;
    if ([2, 3, 4].includes(m % 10) && ![12, 13, 14].includes(m % 100)) return `${m} месяца`;
    return `${m} месяцев`;
  };
  
  if (yearsVal === 0) return formatMonths(monthsVal);
  if (monthsVal === 0) return formatYears(yearsVal);
  return `${formatYears(yearsVal)} ${formatMonths(monthsVal)}`;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function BreedCombobox({ type, value, onChange, disabled }: { type: string; value: string; onChange: (value: string) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const typeSelected = Boolean(type);
  const options = breedsByAnimalType[normalizeAnimalType(type)];
  const normalizedQuery = query.trim().toLocaleLowerCase("ru");
  const filtered = normalizedQuery
    ? options.filter(option => option.toLocaleLowerCase("ru").includes(normalizedQuery))
    : options;
  const exactMatch = options.some(option => option.toLocaleLowerCase("ru") === normalizedQuery);

  const choose = (breed: string) => {
    onChange(breed);
    setQuery("");
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={next => { setOpen(next); if (!next) setQuery(""); }}>
      <PopoverTrigger
        render={
          <Button type="button" variant="outline" role="combobox" aria-expanded={open} disabled={disabled || !typeSelected} className="w-full justify-between px-3 font-normal" />
        }
      >
        <span className={cn("truncate", !value && "text-muted-foreground")}>{value || (typeSelected ? "Не указана" : "Сначала выберите вид")}</span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(28rem,calc(100vw-2rem))] gap-2 p-2">
        <Input value={query} onChange={event => setQuery(event.target.value)} placeholder={options.length ? `Поиск среди ${options.length} пород…` : "Введите породу…"} autoFocus />
        <div className="max-h-72 overflow-y-auto rounded-md border">
          {value && !query && <button type="button" className="flex w-full items-center gap-2 border-b px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted" onClick={() => choose("")}>Не указана</button>}
          {filtered.map(option => (
            <button key={option} type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => choose(option)}>
              <Check className={cn("size-4 shrink-0", value === option ? "opacity-100" : "opacity-0")} />
              <span>{option}</span>
            </button>
          ))}
          {query.trim() && !exactMatch && (
            <button type="button" className="flex w-full items-center gap-2 border-t px-3 py-2 text-left text-sm font-medium text-primary hover:bg-muted" onClick={() => choose(query.trim())}>
              <Plus className="size-4" />Добавить свою: «{query.trim()}»
            </button>
          )}
          {!filtered.length && !query.trim() && <div className="px-3 py-5 text-center text-sm text-muted-foreground">Для этого вида нет готового справочника</div>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function SectionCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function formFromPet(pet: PetData): PetFormState {
  return {
    alias: pet.alias || "",
    type: pet.type || "",
    breed: pet.breed || "",
    sex: pet.sex || "unknown",
    birthday: pet.birthday || "",
    weight: pet.weight ?? "",
    color: pet.color || "",
    chipNumber: pet.chipNumber || "",
    labNumber: pet.labNumber || "",
    passportNumber: pet.passportNumber || "",
    insurancePolicy: pet.insurancePolicy || "",
    distinguishingMarks: pet.distinguishingMarks || "",
    note: pet.note || "",
    photoDataUrl: pet.photoDataUrl || "",
    reproductiveStatus: pet.reproductiveStatus || "unknown",
    tattooNumber: pet.tattooNumber || "",
    insuranceExpiresAt: pet.insuranceExpiresAt || "",
    chipImplantedAt: pet.chipImplantedAt || "",
    chipImplantLocation: pet.chipImplantLocation || "",
    bloodType: pet.bloodType || "",
    coatType: pet.coatType || "",
    sizeCategory: pet.sizeCategory || "",
    temperament: pet.temperament || "",
    acquiredAt: pet.acquiredAt || "",
    acquisitionSource: pet.acquisitionSource || "",
    birthDateEstimated: Boolean(pet.birthDateEstimated),
    status: pet.status || "active",
  };
}

export function PetEditPage({ petId, navigate }: { petId: number; navigate: Navigate }) {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes("pets.manage"));
  const canWriteAnamnesis = Boolean(user?.permissions.includes("medical_records.write"));
  const [pet, setPet] = useState<PetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<PetFormState | null>(null);
  const [savedForm, setSavedForm] = useState<PetFormState | null>(null);
  const [anamnesis, setAnamnesis] = useState<PetAnamnesisValue>({});
  const [anamnesisDirty, setAnamnesisDirty] = useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);

  useEffect(() => {
    setLoading(true);
    api<{ pet: PetData; anamnesis: PetAnamnesisValue }>(`/api/pets/${petId}`)
      .then(data => {
        const nextForm = formFromPet(data.pet);
        setPet(data.pet);
        setForm(nextForm);
        setSavedForm(nextForm);
        setAnamnesis(data.anamnesis || {});
      })
      .catch(() => toast.error("Не удалось загрузить данные питомца"))
      .finally(() => setLoading(false));
  }, [petId]);

  const profileDirty = useMemo(() => Boolean(form && savedForm && JSON.stringify(form) !== JSON.stringify(savedForm)), [form, savedForm]);
  const hasUnsavedChanges = profileDirty || anamnesisDirty;

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges) return;
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedChanges]);

  const set = useCallback(<K extends keyof PetFormState>(key: K, value: PetFormState[K]) => {
    setForm(current => current ? { ...current, [key]: value } : current);
  }, []);

  const handlePhotoUpload = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) { toast.error("Фото не должно превышать 1,5 МБ"); return; }
    const reader = new FileReader();
    reader.onload = () => set("photoDataUrl", String(reader.result || ""));
    reader.readAsDataURL(file);
  }, [set]);

  const handleSave = useCallback(async () => {
    if (!form) return;
    if (!form.alias.trim()) { toast.error("Укажите кличку питомца"); return; }
    setSaving(true);
    try {
      await api(`/api/pets/${petId}`, { method: "PUT", body: JSON.stringify(form) });
      setSavedForm(form);
      toast.success("Профиль питомца сохранён");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  }, [form, petId]);

  const requestLeave = () => {
    if (hasUnsavedChanges) setLeaveDialogOpen(true);
    else navigate(`/pets/${petId}`);
  };

  if (loading) return <div className="flex items-center justify-center py-32 text-muted-foreground"><Loader2 className="size-6 animate-spin mr-2" />Загрузка…</div>;
  if (!pet || !form) return <div className="py-32 text-center text-muted-foreground">Питомец не найден</div>;

  const typeValue = form.type || "unknown";
  const typeLabel = form.type ? animalTypeLabel(form.type) : "Вид не указан";
  const age = form.birthday ? calculateAge(form.birthday) : "Возраст не указан";

  return (
    <div className="min-h-full bg-muted/20 pb-8">
      <div className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <div className="flex w-full items-center justify-between gap-3 px-3 py-2.5 lg:px-4">
          <Button variant="ghost" size="sm" onClick={requestLeave} aria-label="К карточке питомца">
            <ArrowLeft className="size-4" /><span className="hidden sm:inline">К карточке питомца</span>
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="hidden sm:inline-flex" onClick={requestLeave}>Отмена</Button>
            <Button size="sm" onClick={handleSave} disabled={!canManage || saving || !profileDirty}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              <span className="sm:hidden">Сохранить</span><span className="hidden sm:inline">Сохранить профиль</span>
            </Button>
          </div>
        </div>
      </div>

      <div className="w-full space-y-4 p-3 lg:p-4">
        <Card size="sm">
          <CardContent className="flex items-center gap-4">
            <label className={cn("group relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted/50", canManage && "cursor-pointer hover:border-primary/50")}>
              {form.photoDataUrl ? <img src={form.photoDataUrl} alt={form.alias || "Фото питомца"} className="size-full object-cover" /> : form.type ? <AnimalTypeIcon type={form.type} className="size-11" /> : <PawPrint className="size-6 text-muted-foreground" />}
              {canManage && <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100"><Camera className="size-4 text-white" /></span>}
              <input aria-label="Загрузить фото питомца" type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} disabled={!canManage} />
            </label>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="truncate text-xl font-semibold">{form.alias || "Без клички"}</h1>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{domainLabel("petStatus", form.status)}</span>
              </div>
              <p className="mt-1 truncate text-sm text-muted-foreground">{typeLabel}{form.breed ? ` · ${form.breed}` : ""} · {domainLabel("petSex", form.sex)} · {age}</p>
            </div>
            {profileDirty && <span className="hidden text-xs font-medium text-amber-700 sm:block">Есть несохранённые изменения</span>}
          </CardContent>
        </Card>

        <Tabs defaultValue="basic" className="w-full">
          <div className="overflow-x-auto">
            <TabsList variant="line" className="h-10 min-w-max border-b px-1">
              <TabsTrigger value="basic">Основное</TabsTrigger>
              <TabsTrigger value="identity">Идентификация</TabsTrigger>
              <TabsTrigger value="anamnesis">Анамнез</TabsTrigger>
              <TabsTrigger value="additional">Дополнительно</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="basic" className="space-y-4">
            <SectionCard title="Основные данные" description="Сведения, которые используются в регистратуре и медицинских документах.">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Кличка *"><Input value={form.alias} onChange={event => set("alias", event.target.value)} disabled={!canManage} /></Field>
                <Field label="Вид животного">
                  <Select value={typeValue} onValueChange={value => { if (!value) return; const nextType = value === "unknown" ? "" : value; if (nextType !== form.type) set("breed", ""); set("type", nextType); }} disabled={!canManage}>
                    <SelectTrigger className="w-full"><SelectValue>{form.type ? <span className="flex items-center gap-2"><AnimalTypeIcon type={form.type} className="size-7" />{typeLabel}</span> : "Не указан"}</SelectValue></SelectTrigger>
                    <SelectContent>{speciesOptions.map(option => <SelectItem key={option.value} value={option.value}>{option.value === "unknown" ? option.label : <span className="flex items-center gap-2"><AnimalTypeIcon type={option.value} className="size-7" />{option.label}</span>}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Порода"><BreedCombobox type={form.type} value={form.breed} onChange={value => set("breed", value)} disabled={!canManage} /></Field>
                <Field label="Пол">
                  <Select value={form.sex} onValueChange={value => value && set("sex", value)} disabled={!canManage}>
                    <SelectTrigger className="w-full"><SelectValue>{sexOptions.find(option => option.value === form.sex)?.label || "Не указан"}</SelectValue></SelectTrigger>
                    <SelectContent>{sexOptions.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <div className="min-w-0 space-y-1.5 xl:col-span-2">
                  <Label>Дата рождения</Label>
                  <div className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="space-y-1"><DatePicker value={form.birthday} onChange={value => set("birthday", value)} placeholder="дд.мм.гггг" /><p className="text-xs text-muted-foreground">{age}</p></div>
                    <label htmlFor="estimated-birthday" className="flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-muted/50 px-3 text-sm whitespace-nowrap">
                      <Switch id="estimated-birthday" checked={form.birthDateEstimated} onCheckedChange={value => set("birthDateEstimated", value)} disabled={!canManage} />
                      Приблизительная дата
                    </label>
                  </div>
                </div>
                <Field label="Окрас"><Input value={form.color} onChange={event => set("color", event.target.value)} placeholder="Не указан" disabled={!canManage} /></Field>
                <Field label="Вес, кг"><Input type="number" step="0.1" min="0" value={form.weight} onChange={event => set("weight", event.target.value ? Number(event.target.value) : "")} placeholder="0,0" disabled={!canManage} /></Field>
                <Field label="Статус">
                  <Select value={form.status} onValueChange={value => value && set("status", value)} disabled={!canManage}>
                    <SelectTrigger className="w-full"><SelectValue>{statusOptions.find(option => option.value === form.status)?.label}</SelectValue></SelectTrigger>
                    <SelectContent>{statusOptions.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
              </div>
            </SectionCard>
            <SectionCard title="Заметка"><Textarea value={form.note} onChange={event => set("note", event.target.value)} placeholder="Общая заметка о питомце…" rows={4} disabled={!canManage} /></SectionCard>
          </TabsContent>

          <TabsContent value="identity" className="space-y-4">
            <SectionCard title="Документы">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Номер чипа"><Input value={form.chipNumber} onChange={event => set("chipNumber", event.target.value)} disabled={!canManage} /></Field>
                <Field label="Татуировка"><Input value={form.tattooNumber} onChange={event => set("tattooNumber", event.target.value)} disabled={!canManage} /></Field>
                <Field label="Лабораторный номер"><Input value={form.labNumber} onChange={event => set("labNumber", event.target.value)} disabled={!canManage} /></Field>
                <Field label="Номер паспорта"><Input value={form.passportNumber} onChange={event => set("passportNumber", event.target.value)} disabled={!canManage} /></Field>
                <Field label="Номер страхового полиса"><Input value={form.insurancePolicy} onChange={event => set("insurancePolicy", event.target.value)} disabled={!canManage} /></Field>
                <Field label="Срок действия полиса"><DatePicker value={form.insuranceExpiresAt} onChange={value => set("insuranceExpiresAt", value)} placeholder="дд.мм.гггг" /></Field>
              </div>
            </SectionCard>
            <SectionCard title="Чипирование">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Дата чипирования"><DatePicker value={form.chipImplantedAt} onChange={value => set("chipImplantedAt", value)} placeholder="дд.мм.гггг" /></Field>
                <Field label="Место имплантации"><Input value={form.chipImplantLocation} onChange={event => set("chipImplantLocation", event.target.value)} placeholder="Например, холка" disabled={!canManage} /></Field>
              </div>
            </SectionCard>
          </TabsContent>

          <TabsContent value="anamnesis">
            <PetAnamnesisEditor petId={petId} petType={form.type} initial={anamnesis} canWrite={canWriteAnamnesis} onDirtyChange={setAnamnesisDirty} onSaved={value => { setAnamnesis(value); setAnamnesisDirty(false); }} />
          </TabsContent>

          <TabsContent value="additional" className="space-y-4">
            <SectionCard title="Клинические параметры">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Группа крови"><Input value={form.bloodType} onChange={event => set("bloodType", event.target.value)} disabled={!canManage} /></Field>
                <Field label="Репродуктивный статус">
                  <Select value={form.reproductiveStatus} onValueChange={value => value && set("reproductiveStatus", value)} disabled={!canManage}>
                    <SelectTrigger className="w-full"><SelectValue>{reproductiveOptions.find(option => option.value === form.reproductiveStatus)?.label || "Не указано"}</SelectValue></SelectTrigger>
                    <SelectContent>{reproductiveOptions.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Темперамент"><Input value={form.temperament} onChange={event => set("temperament", event.target.value)} placeholder="Например, спокойный" disabled={!canManage} /></Field>
                <Field label="Тип шерсти"><Input value={form.coatType} onChange={event => set("coatType", event.target.value)} placeholder="Короткая, длинная…" disabled={!canManage} /></Field>
                <Field label="Категория размера"><Input value={form.sizeCategory} onChange={event => set("sizeCategory", event.target.value)} placeholder="Маленький, средний, крупный" disabled={!canManage} /></Field>
                <Field label="Отличительные признаки"><Input value={form.distinguishingMarks} onChange={event => set("distinguishingMarks", event.target.value)} placeholder="Шрамы, метки…" disabled={!canManage} /></Field>
              </div>
            </SectionCard>
            <SectionCard title="Происхождение">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Дата появления у владельца"><DatePicker value={form.acquiredAt} onChange={value => set("acquiredAt", value)} placeholder="дд.мм.гггг" /></Field>
                <Field label="Источник"><Input value={form.acquisitionSource} onChange={event => set("acquisitionSource", event.target.value)} placeholder="Приют, заводчик, найден…" disabled={!canManage} /></Field>
              </div>
            </SectionCard>
          </TabsContent>
        </Tabs>
      </div>

      <AlertDialog open={leaveDialogOpen} onOpenChange={setLeaveDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Выйти без сохранения?</AlertDialogTitle><AlertDialogDescription>Несохранённые изменения профиля или анамнеза будут потеряны.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Остаться</AlertDialogCancel><AlertDialogAction onClick={() => navigate(`/pets/${petId}`)}>Выйти без сохранения</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
