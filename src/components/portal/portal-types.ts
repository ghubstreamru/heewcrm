import { Home, Stethoscope, Pill, Syringe, FileText, CreditCard } from "lucide-react";

export type PetPreferences = {
  accent: "auto" | "yellow" | "lilac" | "mint" | "peach";
  primaryFocus: "balanced" | "health" | "appointments" | "passport";
  showWeight: boolean;
  customPhotoUrl?: string;
};

export type Pet = {
  id: number;
  alias: string;
  type: string;
  breed: string;
  sex: string;
  birthday: string | null;
  weight: number | null;
  color: string;
  chipNumber: string;
  photoDataUrl: string;
  status: "active" | "deceased" | "archived";
  preferences?: PetPreferences;
  access: { viewMedical: boolean; book: boolean; manageDocuments: boolean; finance: boolean };
  summary: {
    nextAppointment: { appointmentAt: string; reason: string; doctorName: string; status: string; confirmationStatus: string } | null;
    nextVaccine: { nextDueAt: string; vaccineName: string | null } | null;
    outstandingAmount: number;
    completedVisits: number;
  };
};

export type Bootstrap = {
  account: { name: string; avatarUrl: string | null };
  clinic: { name: string; timezone: string } | null;
  binding: { clientId: number; clientName: string; roleInFamily: string } | null;
  pets: Pet[];
};

export type MedicalRecordItem = {
  id: number;
  medicalRecordId: number;
  itemType: "diagnosis" | "prescription" | "procedure" | "medication";
  name: string;
  details: string;
  dosage: string;
  frequency: string;
  duration: string;
  status: "active" | "cancelled";
  createdAt: string;
};

export type TimelineEvent = {
  id: string;
  type: "medical_record" | "vaccination" | "document";
  date: string;
  title: string;
  doctorName?: string;
  details: {
    complaint?: string;
    diagnosis?: string;
    recommendation?: string;
    description?: string;
    weight?: number;
    temperature?: number;
    disease?: string;
    batchNumber?: string;
    nextDueAt?: string;
    formType?: string;
    documentId?: number;
    items?: MedicalRecordItem[];
  };
};

export type PrescriptionItem = {
  id: number;
  name: string;
  details: string;
  dosage: string;
  frequency: string;
  duration: string;
  prescribedAt: string;
  doctorName: string;
};

export type VaccinationItem = {
  id: number;
  administeredAt: string;
  batchNumber: string;
  expiresAt: string | null;
  dose: string;
  administrationRoute: string;
  scheme: string;
  nextDueAt: string | null;
  reactions: string;
  vaccineName: string | null;
  disease: string;
  manufacturer: string;
};

export type DocumentItem = {
  id: number;
  title: string;
  formType: string;
  format: string;
  issuedAt: string;
  doctorName: string;
};

export type PetHealthData = {
  petId: number;
  timeline: TimelineEvent[];
  prescriptions: PrescriptionItem[];
  vaccinations: VaccinationItem[];
  documents: DocumentItem[];
};

export type InvoiceItem = {
  id: number;
  invoiceId: number;
  itemType: "service" | "product" | "discount";
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
};

export type FinancePayment = {
  id: number;
  invoiceId: number;
  operationType: string;
  amount: number;
  method: string;
  createdAt: string;
};

export type PortalInvoice = {
  id: number;
  number: string;
  branchId: number;
  branchName: string;
  petId: number | null;
  petName: string;
  petType: string | null;
  appointmentId: number | null;
  invoiceDate: string;
  dueDate: string | null;
  status: "draft" | "issued" | "paid" | "cancelled";
  amount: number;
  paidAmount: number;
  outstandingAmount: number;
  items: InvoiceItem[];
  payments: FinancePayment[];
};

export type MonthlyTrend = {
  month: string;
  label: string;
  amount: number;
  visitCount: number;
};

export type CategoryBreakdown = {
  category: string;
  amount: number;
  percentage: number;
  color: string;
  icon: string;
};

export type PetBreakdown = {
  petId: number;
  petName: string;
  amount: number;
  percentage: number;
  accent: string;
};

export type FinancesData = {
  summary: {
    totalSpent: number;
    outstandingTotal: number;
    paidInvoicesCount: number;
    activeInvoicesCount: number;
  };
  monthlyTrends: MonthlyTrend[];
  categoryBreakdown: CategoryBreakdown[];
  petBreakdown: PetBreakdown[];
  invoices: PortalInvoice[];
};

export type PetTab = "overview" | "timeline" | "prescriptions" | "vaccinations" | "documents" | "finances";

export const PET_TABS: { id: PetTab; label: string; icon: typeof Home }[] = [
  { id: "overview", label: "Обзор", icon: Home },
  { id: "timeline", label: "История", icon: Stethoscope },
  { id: "prescriptions", label: "Назначения", icon: Pill },
  { id: "vaccinations", label: "Прививки", icon: Syringe },
  { id: "documents", label: "Документы", icon: FileText },
  { id: "finances", label: "Счета", icon: CreditCard },
];

export function getInitialTab(_primaryFocus?: string): PetTab {
  return "overview";
}

export async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Не удалось выполнить запрос");
  return data;
}

export function age(value: string | null): string {
  if (!value) return "Возраст не указан";
  const birthday = new Date(value);
  const now = new Date();
  const months = Math.max(0, (now.getFullYear() - birthday.getFullYear()) * 12 + now.getMonth() - birthday.getMonth() - (now.getDate() < birthday.getDate() ? 1 : 0));
  return months < 12 ? `${months} мес.` : `${Math.floor(months / 12)} г.`;
}

export function shortDate(value: string | null): string {
  if (!value) return "Нет даты";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(new Date(value));
}

export function shortDateTime(value: string | null): string {
  if (!value) return "Нет запланированных событий";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function money(value: number): string {
  return `${value.toLocaleString("ru-RU")} ₽`;
}

export async function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const maxDim = 800;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/webp", 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
