export type DiaryAttachment = {
  id: number;
  diaryEntryId?: number;
  dataUrl?: string;
  url?: string;
  fileName: string;
  mimeType?: string;
  sizeBytes?: number;
  caption?: string;
  mediaType?: "image" | "video";
  scanStatus?: "clean" | "infected" | "quarantined";
  createdAt?: string;
};

export type DiaryEntry = {
  id: number;
  entryDate: string;
  overallCondition: "excellent" | "normal" | "sluggish" | "bad" | "critical";
  appetite: "normal" | "low" | "none" | "increased";
  activity: "normal" | "low" | "restless" | "prostrate";
  temperature?: number | null;
  weight?: number | null;
  respiratoryRate?: number | null;
  glucose?: number | null;
  symptoms: string[];
  notes: string;
  triageLevel: "routine" | "attention" | "urgent";
  triageStatus: "new" | "reviewed" | "contacted" | "resolved";
  clinicalReply?: string;
  reviewedAt?: string | null;
  reviewerName?: string | null;
  attachments: DiaryAttachment[];
  medicationLogs: Array<{
    id: number;
    medicationName: string;
    dosage?: string;
    status: "taken" | "skipped" | "adverse_reaction";
    timeSlot: string;
    reasonSkipped?: string;
  }>;
};

export type ActivePrescription = {
  id: number;
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  details: string;
  doctorName: string;
};

export type DiaryData = {
  pet: { id: number; alias: string; weight?: number | null };
  entries: DiaryEntry[];
  activePrescriptions: ActivePrescription[];
  adherence: {
    adherenceRate: number | null;
    takenCount: number;
    skippedCount: number;
    adverseCount: number;
    totalLogged: number;
  };
};

export type DiaryPetItem = {
  id: number;
  alias: string;
  type: string;
  typeLabel?: string;
  photoDataUrl?: string;
  themeIndex?: number;
  preferences?: {
    accent?: string;
  };
};

export interface PetDiaryViewProps {
  petId?: number;
  pets?: DiaryPetItem[];
  petAlias?: string;
  onSelectPet?: (petId: number) => void;
}

export const CONDITION_PRESETS = [
  {
    id: "normal",
    value: "normal" as const,
    title: "Всё отлично",
    subtitle: "Бодрый, ласковый, хороший аппетит",
    theme: "border-stone-200 bg-[#eef8f6] text-teal-950 hover:bg-[#e4f4f1]",
    activeTheme: "border-teal-500 bg-[#eef8f6] text-teal-950 ring-2 ring-teal-500/30 shadow-xs",
    dot: "bg-teal-600",
  },
  {
    id: "sluggish",
    value: "sluggish" as const,
    title: "Как обычно",
    subtitle: "Обычный день, всё стабильно",
    theme: "border-stone-200 bg-[#f4f0fb] text-[#202326] hover:bg-[#ede6f8]",
    activeTheme: "border-purple-400 bg-[#f4f0fb] text-[#202326] ring-2 ring-purple-400/30 shadow-xs",
    dot: "bg-purple-600",
  },
  {
    id: "bad",
    value: "bad" as const,
    title: "Что-то беспокоит",
    subtitle: "Вялый, есть жалобы или симптомы",
    theme: "border-stone-200 bg-stone-50 text-stone-900 hover:bg-stone-100",
    activeTheme: "border-rose-400 bg-rose-50/70 text-rose-950 ring-2 ring-rose-300 shadow-xs",
    dot: "bg-rose-600",
  },
];

export const APPETITE_OPTIONS = [
  { id: "normal", label: "В норме" },
  { id: "low", label: "Снижен" },
  { id: "none", label: "Отказ от еды" },
];

export const WATER_OPTIONS = [
  { id: "normal", label: "В норме" },
  { id: "increased", label: "Пьёт много" },
  { id: "low", label: "Не пьёт" },
];

export const ACTIVITY_OPTIONS = [
  { id: "normal", label: "В норме" },
  { id: "low", label: "Вялый" },
  { id: "restless", label: "Беспокойный" },
];

export const SIMPLE_SYMPTOMS = [
  { id: "vomiting_once", label: "Рвота" },
  { id: "diarrhea", label: "Жидкий стул" },
  { id: "cough", label: "Кашель или чихание" },
  { id: "itching", label: "Чешется / зуд" },
  { id: "limping", label: "Прихрамывает" },
  { id: "severe_dyspnea", label: "Тяжело дышит", urgent: true },
  { id: "urinary_retention", label: "Проблемы с лотком", urgent: true },
  { id: "seizures", label: "Судороги / тремор", urgent: true },
];

export const SYMPTOM_LABELS: Record<string, string> = {
  vomiting_once: "Рвота",
  repeated_vomiting: "Многократная рвота",
  diarrhea: "Жидкий стул",
  cough: "Кашель или чихание",
  sneezing: "Чихание",
  itching: "Чешется / зуд",
  limping: "Прихрамывает",
  severe_dyspnea: "Тяжело дышит",
  urinary_retention: "Задержка мочи / проблемы с лотком",
  seizures: "Судороги / тремор",
  collapse: "Обморок / слабость",
  profuse_bleeding: "Кровотечение",
  acute_abdomen: "Острая боль в животе",
  refusal_food: "Отказ от еды",
  refusal_water: "Почти не пьёт воду",
  increased_thirst: "Сильная жажда (пьёт много воды)",
  lethargy: "Вялость",
  eye_discharge: "Выделения из глаз",
};

export const APPETITE_LABELS: Record<string, string> = {
  low: "Снижен аппетит (съел только часть)",
  none: "Отказ от еды (не притронулся к пище)",
  increased: "Повышенный аппетит",
  unknown: "Не уверен с аппетитом (сухой корм)",
};

export const ACTIVITY_LABELS: Record<string, string> = {
  low: "Снижена активность (вялый, много спит)",
  prostrate: "Слабость (прячется в тёмных углах)",
  restless: "Беспокойное поведение (скулит, мечется)",
};
