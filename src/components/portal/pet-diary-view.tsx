import { useState, useEffect, useCallback, useMemo } from "react";
import { Loader2 } from "lucide-react";
import { PetDiaryHeader } from "./diary/pet-diary-header";
import { PetDiaryHeroCard } from "./diary/pet-diary-hero-card";
import { PetDiaryMedicationCard } from "./diary/pet-diary-medication-card";
import {
  PetDiaryCheckinSheet,
  type NewDiaryAttachment,
} from "./diary/pet-diary-checkin-sheet";
import { PetDiaryHistoryFeed } from "./diary/pet-diary-history-feed";
import type {
  DiaryData,
  DiaryPetItem,
  PetDiaryViewProps,
} from "./diary/diary-types";

export type {
  DiaryData,
  DiaryEntry,
  DiaryPetItem,
  PetDiaryViewProps,
} from "./diary/diary-types";

function isDateToday(dateString?: string): boolean {
  if (!dateString) return false;
  const now = new Date();
  const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const rawDatePart = dateString.split(" ")[0].split("T")[0];
  if (rawDatePart === todayLocal) return true;
  const d = new Date(dateString);
  if (!isNaN(d.getTime())) {
    const entryLocal = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return entryLocal === todayLocal;
  }
  return false;
}

export function PetDiaryView({
  petId,
  pets = [],
  petAlias,
  onSelectPet,
}: PetDiaryViewProps) {
  const initialPetId = petId || pets[0]?.id || 0;
  const [activePetId, setActivePetId] = useState<number>(initialPetId);
  const [data, setData] = useState<DiaryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Состояние модального окна чекина (Focus Sheet)
  const [isCheckinOpen, setIsCheckinOpen] = useState(false);

  // Форма отметки
  const [selectedCondition, setSelectedCondition] = useState<"normal" | "sluggish" | "bad">("normal");
  const [appetite, setAppetite] = useState<string>("normal");
  const [water, setWater] = useState<string>("normal");
  const [activity, setActivity] = useState<string>("normal");
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [weight, setWeight] = useState("");
  const [temperature, setTemperature] = useState("");
  const [respiratoryRate, setRespiratoryRate] = useState("");
  const [attachments, setAttachments] = useState<NewDiaryAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submittingMedication, setSubmittingMedication] = useState<string | null>(null);

  // Синхронизация активного питомца
  useEffect(() => {
    if (petId) {
      setActivePetId(petId);
    } else if (pets.length > 0 && !activePetId) {
      setActivePetId(pets[0].id);
    }
  }, [petId, pets, activePetId]);

  // Загрузка данных дневника питомца
  const fetchDiaryData = useCallback(async (id: number) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/pets/${id}/diary`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        throw new Error(`Ошибка загрузки дневника: ${res.status}`);
      }
      const json: DiaryData = await res.json();
      setData(json);

      // Предзаполнение данных из сегодняшней отметки, если она есть
      const today = json.entries?.find((e) => isDateToday(e.entryDate));
      if (today) {
        if (today.overallCondition === "normal" || today.overallCondition === "sluggish" || today.overallCondition === "bad") {
          setSelectedCondition(today.overallCondition);
        }
        setAppetite(today.appetite || "normal");
        if (today.notes?.toLowerCase().includes("почти не пьёт") || today.symptoms?.includes("refusal_water")) {
          setWater("low");
        } else if (today.notes?.toLowerCase().includes("пьёт много") || today.notes?.toLowerCase().includes("заметно больше") || today.symptoms?.includes("increased_thirst")) {
          setWater("increased");
        } else {
          setWater("normal");
        }
        setActivity(today.activity || "normal");
        setSelectedSymptoms(today.symptoms || []);

        let cleanNotes = (today.notes || "").trim();
        if (/^(?:Жажда|Вода):\s*[^\n\r.]+$/i.test(cleanNotes)) {
          cleanNotes = "";
        } else {
          cleanNotes = cleanNotes.replace(/^(?:Жажда|Вода):\s*[^\n\r.]+[.\n\r]*/i, "").trim();
        }
        setNotes(cleanNotes);
        setWeight(today.weight != null ? String(today.weight) : "");
        setTemperature(today.temperature != null ? String(today.temperature) : "");
        setRespiratoryRate(today.respiratoryRate != null ? String(today.respiratoryRate) : "");
      } else {
        // Сброс формы для новой записи
        setSelectedCondition("normal");
        setAppetite("normal");
        setWater("normal");
        setActivity("normal");
        setSelectedSymptoms([]);
        setNotes("");
        setWeight(json.pet?.weight != null ? String(json.pet.weight) : "");
        setTemperature("");
        setRespiratoryRate("");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить дневник");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activePetId) {
      fetchDiaryData(activePetId);
    }
  }, [activePetId, fetchDiaryData]);

  // Отметка за сегодня
  const todayEntry = useMemo(() => {
    return data?.entries?.find((e) => isDateToday(e.entryDate)) || null;
  }, [data?.entries]);

  // Зафиксированные сегодня лекарства
  const loggedMedicationsToday = useMemo(() => {
    if (!todayEntry?.medicationLogs) return [];
    return todayEntry.medicationLogs
      .filter((log) => log.status === "taken")
      .map((log) => log.medicationName);
  }, [todayEntry]);

  // Список питомцев с отметками за сегодня
  const todayPetIdsWithEntry = useMemo(() => {
    if (todayEntry && activePetId) {
      return [activePetId];
    }
    return [];
  }, [todayEntry, activePetId]);

  // Переключение активного питомца
  const handleSelectPet = (id: number) => {
    setActivePetId(id);
    setAttachments([]);
    onSelectPet?.(id);
  };

  // Быстрая отметка приёма назначенного лекарства
  const handleQuickLogMedication = async (medicationName: string, dosage?: string) => {
    if (!activePetId) return;
    setSubmittingMedication(medicationName);
    try {
      const res = await fetch(`/api/portal/pets/${activePetId}/diary/medications/log`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          medicationName,
          dosage,
          status: "taken",
          timeSlot: "morning",
        }),
      });
      if (!res.ok) {
        throw new Error("Не удалось зафиксировать приём");
      }
      await fetchDiaryData(activePetId);
    } catch (err) {
      console.error("Ошибка фиксации лекарства:", err);
    } finally {
      setSubmittingMedication(null);
    }
  };

  // Переключение симптома
  const handleToggleSymptom = (symId: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(symId) ? prev.filter((s) => s !== symId) : [...prev, symId],
    );
  };

  // Сохранение чекина
  const handleSaveCheckin = async () => {
    if (!activePetId) return;
    setSubmitting(true);
    try {
      const finalSymptoms = [...selectedSymptoms];
      if (water === "low" && !finalSymptoms.includes("refusal_water")) {
        finalSymptoms.push("refusal_water");
      } else if (water === "increased" && !finalSymptoms.includes("increased_thirst")) {
        finalSymptoms.push("increased_thirst");
      }

      const payload = {
        overallCondition: selectedCondition,
        appetite,
        activity,
        symptoms: finalSymptoms,
        notes: notes.trim(),
        weight: weight ? parseFloat(weight) : undefined,
        temperature: temperature ? parseFloat(temperature) : undefined,
        respiratoryRate: respiratoryRate ? parseInt(respiratoryRate, 10) : undefined,
        attachments: attachments.map((a) => ({
          fileName: a.fileName,
          mimeType: a.mimeType,
          dataUrl: a.dataUrl,
          caption: a.caption || "",
        })),
      };

      const res = await fetch(`/api/portal/pets/${activePetId}/diary`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error("Не удалось сохранить отметку");
      }

      setAttachments([]);
      setIsCheckinOpen(false);
      await fetchDiaryData(activePetId);
    } catch (err) {
      console.error("Ошибка сохранения отметки:", err);
    } finally {
      setSubmitting(false);
    }
  };

  // Активный питомец из списка
  const currentPetItem: DiaryPetItem = useMemo(() => {
    const found = pets.find((p) => p.id === activePetId);
    if (found) return found;
    return {
      id: activePetId,
      alias: data?.pet?.alias || petAlias || "Питомец",
      type: "cat",
      typeLabel: "Кошка",
      themeIndex: 0,
    };
  }, [pets, activePetId, data?.pet, petAlias]);

  return (
    <div className="space-y-8 pb-16">
      {/* 1. Верхний селектор питомцев и заголовок */}
      <PetDiaryHeader
        pets={pets}
        selectedPetId={activePetId}
        onSelectPet={handleSelectPet}
        todayPetIdsWithEntry={todayPetIdsWithEntry}
      />

      {/* Индикатор загрузки / ошибки */}
      {loading && !data && (
        <div className="flex items-center justify-center p-12 text-stone-400">
          <Loader2 className="size-6 animate-spin mr-2" />
          <span className="text-sm font-semibold">Загрузка данных дневника...</span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-900 font-medium">
          {error}
        </div>
      )}

      {/* 2. Главный экранный дуэт: Пастельная Hero-карточка + Тёмная карточка назначений */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Левая карточка: Питомец и его самочувствие сегодня */}
        <PetDiaryHeroCard
          pet={currentPetItem}
          currentWeight={data?.pet?.weight}
          todayEntry={todayEntry}
          onOpenCheckin={() => setIsCheckinOpen(true)}
        />

        {/* Правая карточка: Тёмный блок контроля назначений (Stone-900) */}
        <PetDiaryMedicationCard
          prescriptions={data?.activePrescriptions || []}
          adherence={data?.adherence}
          onQuickLogMedication={handleQuickLogMedication}
          loggedMedicationsToday={loggedMedicationsToday}
          submittingMedication={submittingMedication}
        />
      </div>

      {/* 3. Лента истории наблюдений за 14 дней */}
      <PetDiaryHistoryFeed
        entries={data?.entries || []}
        onRefresh={() => fetchDiaryData(activePetId)}
        loading={loading}
      />

      {/* 4. Фокусный модал/bottom-sheet для чекина самочувствия */}
      <PetDiaryCheckinSheet
        isOpen={isCheckinOpen}
        onClose={() => {
          setIsCheckinOpen(false);
          setAttachments([]);
        }}
        petAlias={currentPetItem.alias}
        selectedCondition={selectedCondition}
        setSelectedCondition={setSelectedCondition}
        appetite={appetite}
        setAppetite={setAppetite}
        water={water}
        setWater={setWater}
        activity={activity}
        setActivity={setActivity}
        selectedSymptoms={selectedSymptoms}
        setSelectedSymptoms={setSelectedSymptoms}
        onToggleSymptom={handleToggleSymptom}
        notes={notes}
        setNotes={setNotes}
        weight={weight}
        setWeight={setWeight}
        temperature={temperature}
        setTemperature={setTemperature}
        respiratoryRate={respiratoryRate}
        setRespiratoryRate={setRespiratoryRate}
        attachments={attachments}
        setAttachments={setAttachments}
        onSaveCheckin={handleSaveCheckin}
        submitting={submitting}
        isEditing={Boolean(todayEntry)}
        defaultPetWeight={data?.pet?.weight}
      />
    </div>
  );
}