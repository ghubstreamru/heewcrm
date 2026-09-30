/**
 * Единый реестр эталонных демо-данных и продуктовых материалов для публичных сцен Heew CRM.
 * 
 * Источник истины:
 * - Раздел 14.7 docs/landing-audit-and-work-plan.md
 * - База данных database.sqlite (клиника 1, филиал "Айболит Центр", пациент "Барсик")
 * 
 * Принципы:
 * 1. Строгая фактологическая согласованность всех сцен (один пациент, один врач, реальные суммы и даты).
 * 2. Запрет на вымышленные функции (только фактически реализованные в CRM).
 * 3. Отсутствие секретов и персональных данных.
 */

export interface DemoClinicInfo {
  clinicId: number;
  clinicName: string;
  subdomain: string;
  branches: Array<{
    id: number;
    name: string;
    subdomain: string;
    isMain?: boolean;
  }>;
}

export interface DemoPatientInfo {
  id: number;
  name: string;
  species: string;
  breed: string;
  age: string;
  birthDate: string;
  gender: string;
  chipNumber: string;
  owner: {
    id: number;
    fullName: string;
    phone: string;
    email: string;
  };
}

export interface DemoDoctorEncounter {
  appointmentId: number;
  appointmentTime: string;
  appointmentDate: string;
  statusText: string;
  doctorName: string;
  specialty: string;
  cabinet: string;
  reason: string;
  soap: {
    subjective: string;
    objective: {
      vitals: Array<{
        code: string;
        label: string;
        value: string;
        unit: string;
        status: "normal" | "warning" | "critical";
      }>;
      notes: string;
    };
    assessment: {
      diagnoses: Array<{
        code: string;
        title: string;
        type: "primary" | "concomitant";
      }>;
      clinicalComment: string;
    };
    plan: {
      orders: string[];
      medications: Array<{
        name: string;
        dosage: string;
        duration: string;
      }>;
      recommendations: string[];
    };
  };
  voiceDictation: {
    duration: string;
    waveformActive: boolean;
    transcriptionSnippet: string;
  };
  aiDraft: {
    statusText: string; // "Требует проверки врачом"
    modelName: string;
    draftSummary: string;
  };
}

export interface DemoLaboratoryOrder {
  orderId: string;
  appointmentId: number;
  barcode: string;
  testTitle: string;
  statusText: string;
  sampleType: string;
  collectedAt: string;
  results: Array<{
    parameter: string;
    value: string;
    unit: string;
    referenceRange: string;
    status: "normal" | "warning" | "critical";
  }>;
  doctorValidation: string;
  pdfAvailable: boolean;
}

export interface DemoInventoryBatch {
  itemId: string;
  code: string;
  name: string;
  batchNumber: string;
  expiresAt: string;
  quantity: number;
  unit: string;
  fefoPriority: number;
  status: "active" | "expiring_soon";
}

export interface DemoFinanceInvoice {
  invoiceId: number;
  statusText: string;
  totalAmount: number;
  paidAmount: number;
  debtAmount: number;
  items: Array<{
    name: string;
    quantity: number;
    price: number;
    total: number;
  }>;
  shiftStatus: string;
  receipt54Fz: boolean;
}

export interface DemoTelephonyEvent {
  callerName: string;
  callerPhone: string;
  provider: string; // "Mango Office"
  matchedPatient: string;
  matchedBreed: string;
  slotSuggested: string;
}

export interface DemoPortalState {
  patientAlias: string;
  speciesBreed: string;
  upcomingVisit: {
    date: string;
    time: string;
    doctor: string;
    branch: string;
  };
  healthDiaryEntry: {
    date: string;
    metric: string;
    value: string;
    doctorRemark: string;
  };
  latestInvoiceStatus: string;
  latestInvoiceAmount: number;
  latestLabStatus: string;
}

export interface DemoMetadataSchema {
  customObject: {
    code: string;
    pluralLabel: string;
    fieldsCount: number;
    fields: Array<{
      code: string;
      label: string;
      type: string;
    }>;
    relations: Array<{
      targetObject: string;
      relationType: string;
      label: string;
    }>;
  };
  workflow: {
    code: string;
    name: string;
    trigger: string;
    actions: string[];
    status: "published" | "active";
  };
}

// --------------------------------------------------------------------------
// Согласованные эталонные данные
// --------------------------------------------------------------------------

export const DEMO_CLINIC: DemoClinicInfo = {
  clinicId: 1,
  clinicName: "Айболит",
  subdomain: "myclinic",
  branches: [
    { id: 1, name: "Айболит Центр", subdomain: "myclinic", isMain: true },
    { id: 5, name: "Айболит Юг", subdomain: "myclinic" },
    { id: 6, name: "Айболит Север", subdomain: "myclinic" },
  ],
};

export const DEMO_PATIENT: DemoPatientInfo = {
  id: 1,
  name: "Барсик",
  species: "Кот",
  breed: "Британская короткошёрстная",
  age: "3 года",
  birthDate: "12.04.2023",
  gender: "Самец (кастрирован)",
  chipNumber: "643098100234512",
  owner: {
    id: 1,
    fullName: "Мария Орлова",
    phone: "+7 (926) 812-40-19",
    email: "orlova.m@example.com",
  },
};

export const DEMO_DOCTOR_ENCOUNTER: DemoDoctorEncounter = {
  appointmentId: 1,
  appointmentTime: "10:30",
  appointmentDate: "Сегодня",
  statusText: "Приём в процессе",
  doctorName: "Д-р Анна Смирнова",
  specialty: "Терапевт, эндокринолог",
  cabinet: "Кабинет № 1",
  reason: "Плановый осмотр, контроль гликемии, плановая вакцинация",
  soap: {
    subjective: "Владелец отмечает стабильный аппетит и активность. Жалоб на рвоту и диурез нет.",
    objective: {
      vitals: [
        { code: "temp", label: "Температура", value: "38,6", unit: "°C", status: "normal" },
        { code: "hr", label: "ЧСС", value: "120", unit: "уд/мин", status: "normal" },
        { code: "rr", label: "ЧДД", value: "24", unit: "дв/мин", status: "normal" },
        { code: "weight", label: "Вес", value: "4,8", unit: "кг", status: "normal" },
      ],
      notes: "Слизистые розовые, умеренно влажные. Брюшная стенка мягкая, безболезненная. Лимфоузлы не увеличены.",
    },
    assessment: {
      diagnoses: [
        { code: "K29.7", title: "Хронический гастрит в стадии ремиссии", type: "primary" },
        { code: "Z01.8", title: "Плановое профилактическое обследование", type: "concomitant" },
      ],
      clinicalComment: "Состояние стабильное. Показаний к экстренной терапии нет.",
    },
    plan: {
      orders: [
        "Биохимический профиль (12 показателей)",
        "Вакцинация Nobivac DHPPI (партия L402A01)",
      ],
      medications: [
        { name: "Омепразол 10 мг", dosage: "1 капс. 1 раз в сутки до еды", duration: "14 дней" },
      ],
      recommendations: [
        "Контроль массы тела 1 раз в 2 недели",
        "Повторная запись на приём через 3 месяца",
      ],
    },
  },
  voiceDictation: {
    duration: "02:14",
    waveformActive: true,
    transcriptionSnippet: "«Температура 38,6, пальпация безболезненная, назначаю биохимию крови и Nobivac»",
  },
  aiDraft: {
    statusText: "Требует подтверждения врачом",
    modelName: "Heew Clinical Copilot",
    draftSummary: "Сформирован черновик SOAP: витальные показатели в норме, диагноз K29.7, сформирована заявка в лабораторию.",
  },
};

export const DEMO_LABORATORY: DemoLaboratoryOrder = {
  orderId: "a4833353-8faa-4594-9afb-256cd93b3984",
  appointmentId: 1,
  barcode: "SMP-BARSIK-01",
  testTitle: "Биохимический профиль (12 показателей)",
  statusText: "Исследование завершено",
  sampleType: "Сыворотка венозной крови",
  collectedAt: "10:45",
  results: [
    { parameter: "Глюкоза", value: "5,4", unit: "ммоль/л", referenceRange: "3,3 — 6,8", status: "normal" },
    { parameter: "АЛТ", value: "38", unit: "Ед/л", referenceRange: "18 — 79", status: "normal" },
    { parameter: "АСТ", value: "29", unit: "Ед/л", referenceRange: "12 — 45", status: "normal" },
    { parameter: "Креатинин", value: "112", unit: "мкмоль/л", referenceRange: "71 — 159", status: "normal" },
    { parameter: "Мочевина", value: "7,8", unit: "ммоль/л", referenceRange: "5,4 — 12,1", status: "normal" },
  ],
  doctorValidation: "Д-р Анна Смирнова · подпись верифицирована",
  pdfAvailable: true,
};

export const DEMO_INVENTORY: DemoInventoryBatch[] = [
  {
    itemId: "item-nobivac-dhppi",
    code: "ITEM-NOBIVAC-DHPPI",
    name: "Вакцина Nobivac DHPPI (собаки)",
    batchNumber: "L402A01",
    expiresAt: "30.09.2026",
    quantity: 12,
    unit: "доз",
    fefoPriority: 1,
    status: "expiring_soon",
  },
  {
    itemId: "item-nobivac-dhppi",
    code: "ITEM-NOBIVAC-DHPPI",
    name: "Вакцина Nobivac DHPPI (собаки)",
    batchNumber: "L510B02",
    expiresAt: "30.10.2027",
    quantity: 80,
    unit: "доз",
    fefoPriority: 2,
    status: "active",
  },
  {
    itemId: "item-omeprazole",
    code: "ITEM-OMEPRAZOLE",
    name: "Омепразол 10 мг (капсулы)",
    batchNumber: "OM-2024",
    expiresAt: "27.04.2028",
    quantity: 45,
    unit: "упак.",
    fefoPriority: 1,
    status: "active",
  },
];

export const DEMO_FINANCE: DemoFinanceInvoice = {
  invoiceId: 167,
  statusText: "Сформирован к оплате",
  totalAmount: 3300,
  paidAmount: 3300,
  debtAmount: 0,
  items: [
    { name: "Первичный приём врача-терапевта", quantity: 1, price: 1500, total: 1500 },
    { name: "Забор венозной крови", quantity: 1, price: 450, total: 450 },
    { name: "Биохимический профиль (12 показателей)", quantity: 1, price: 1100, total: 1100 },
    { name: "Расходные материалы процедуры", quantity: 1, price: 250, total: 250 },
  ],
  shiftStatus: "Кассовая смена № 42 открыта",
  receipt54Fz: true,
};

export const DEMO_TELEPHONY: DemoTelephonyEvent = {
  callerName: "Мария Орлова",
  callerPhone: "+7 (926) 812-40-19",
  provider: "Mango Office",
  matchedPatient: "Барсик (кот, 3 года)",
  matchedBreed: "Британская короткошёрстная",
  slotSuggested: "Сегодня в 15:30 к д-ру Смирновой",
};

export const DEMO_PORTAL: DemoPortalState = {
  patientAlias: "Барсик",
  speciesBreed: "Кот · Британская короткошёрстная · 3 года",
  upcomingVisit: {
    date: "23 сентября",
    time: "15:30",
    doctor: "Д-р Анна Смирнова",
    branch: "Айболит Центр",
  },
  healthDiaryEntry: {
    date: "Сегодня",
    metric: "Аппетит и активность",
    value: "В норме, активен",
    doctorRemark: "Отлично, продолжайте приём омепразола по схеме.",
  },
  latestInvoiceStatus: "Оплачен",
  latestInvoiceAmount: 3300,
  latestLabStatus: "Результаты анализов готовы (PDF)",
};

export const DEMO_METADATA: DemoMetadataSchema = {
  customObject: {
    code: "insurance_policy",
    pluralLabel: "Страховые полисы",
    fieldsCount: 8,
    fields: [
      { code: "policy_number", label: "Номер полиса", type: "string" },
      { code: "company_name", label: "Страховая компания", type: "string" },
      { code: "coverage_amount", label: "Лимит покрытия", type: "currency" },
      { code: "valid_until", label: "Срок действия", type: "date" },
    ],
    relations: [
      { targetObject: "pets", relationType: "many_to_one", label: "Питомец" },
      { targetObject: "clients", relationType: "many_to_one", label: "Страхователь" },
    ],
  },
  workflow: {
    code: "on_lab_result_completed",
    name: "Оповещение о готовности результатов лаборатории",
    trigger: "laboratory_orders.status === 'completed'",
    actions: [
      "Проверка прав доступа к медкарте",
      "Публикация PDF-бланка в кабинет владельца",
      "Отправка SMS-уведомления владельцу",
    ],
    status: "published",
  },
};

export const DEMO_OWNER_METRICS = {
  periodRevenue: "482 000 ₽",
  periodInvoices: 142,
  periodPaidRatio: "96,4%",
  staffLoadDoctors: 4,
  staffAppointmentsThisWeek: 86,
  inventoryCriticalAlerts: 1, // Nobivac DHPPI L402A01
  aiSummary: "Выручка филиала «Центр» выше плана на 8%. Критический остаток Nobivac требует дозаказа (12 доз).",
};
