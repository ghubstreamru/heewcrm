import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  Sparkles,
  Sun,
  Upload,
  Video,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { cardGestures, motionSpring } from "../portal-motion";
import {
  ACTIVITY_OPTIONS,
  APPETITE_OPTIONS,
  SIMPLE_SYMPTOMS,
  WATER_OPTIONS,
} from "./diary-types";

export interface NewDiaryAttachment {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  caption?: string;
  mediaType: "image" | "video";
}

interface PetDiaryCheckinSheetProps {
  isOpen: boolean;
  onClose: () => void;
  petAlias: string;
  selectedCondition: "normal" | "sluggish" | "bad";
  setSelectedCondition: (val: "normal" | "sluggish" | "bad") => void;
  appetite: string;
  setAppetite: (val: string) => void;
  activity: string;
  setActivity: (val: string) => void;
  selectedSymptoms: string[];
  onToggleSymptom: (id: string) => void;
  notes: string;
  setNotes: (val: string) => void;
  weight: string;
  setWeight: (val: string) => void;
  temperature: string;
  setTemperature: (val: string) => void;
  respiratoryRate: string;
  setRespiratoryRate: (val: string) => void;
  onSaveCheckin: () => Promise<void>;
  submitting: boolean;
  isEditing: boolean;
  defaultPetWeight?: number | null;
  water?: string;
  setWater?: (val: string) => void;
  setSelectedSymptoms?: (syms: string[]) => void;
  attachments?: NewDiaryAttachment[];
  setAttachments?: React.Dispatch<React.SetStateAction<NewDiaryAttachment[]>>;
}

export function PetDiaryCheckinSheet({
  isOpen,
  onClose,
  petAlias,
  selectedCondition,
  setSelectedCondition,
  appetite,
  setAppetite,
  water,
  setWater,
  activity,
  setActivity,
  selectedSymptoms,
  setSelectedSymptoms,
  onToggleSymptom,
  notes,
  setNotes,
  weight,
  setWeight,
  temperature,
  setTemperature,
  respiratoryRate,
  setRespiratoryRate,
  onSaveCheckin,
  submitting,
  isEditing,
  defaultPetWeight,
  attachments = [],
  setAttachments,
}: PetDiaryCheckinSheetProps) {
  const [fileError, setFileError] = useState<string | null>(null);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0 || !setAttachments) return;
    setFileError(null);

    const currentCount = attachments.length;
    const remainingSlots = 3 - currentCount;
    if (remainingSlots <= 0) {
      setFileError("К одной записи можно прикрепить не более 3 файлов");
      return;
    }

    const filesToProcess = Array.from(files).slice(0, remainingSlots);

    for (const file of filesToProcess) {
      const isVideo =
        file.type.startsWith("video/") ||
        file.name.toLowerCase().endsWith(".mp4") ||
        file.name.toLowerCase().endsWith(".webm");
      const isImage =
        file.type.startsWith("image/") ||
        file.name.toLowerCase().endsWith(".jpg") ||
        file.name.toLowerCase().endsWith(".jpeg") ||
        file.name.toLowerCase().endsWith(".png") ||
        file.name.toLowerCase().endsWith(".webp");

      if (!isImage && !isVideo) {
        setFileError("Разрешены только фотографии (JPEG, PNG, WebP) и видео (MP4, WebM)");
        continue;
      }

      if (isImage && file.size > 5 * 1024 * 1024) {
        setFileError(`Файл «${file.name}» превышает лимит 5 МБ`);
        continue;
      }
      if (isVideo && file.size > 20 * 1024 * 1024) {
        setFileError(`Файл «${file.name}» превышает лимит 20 МБ`);
        continue;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target?.result as string;
        if (!dataUrl) return;
        setAttachments((prev) => [
          ...prev,
          {
            fileName: file.name,
            mimeType: file.type || (isVideo ? "video/mp4" : "image/jpeg"),
            sizeBytes: file.size,
            dataUrl,
            caption: "",
            mediaType: isVideo ? "video" : "image",
          },
        ]);
      };
      reader.readAsDataURL(file);
    }
  };

  const removeAttachment = (idx: number) => {
    setAttachments?.((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateAttachmentCaption = (idx: number, caption: string) => {
    setAttachments?.((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, caption } : item)),
    );
  };

  if (!isOpen) return null;

  const isHealthyFlow = selectedCondition === "normal" || selectedCondition === "sluggish";

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
        {/* Мягкий тёмный блюр подложки */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-stone-950/60 backdrop-blur-sm transition-opacity"
        />

        {/* Фокусный модал в чистом стиле Heew Care */}
        <motion.div
          initial={{ opacity: 0, y: 32, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.98 }}
          transition={motionSpring.desktopTransition}
          className="relative w-full max-w-2xl bg-white rounded-t-[32px] sm:rounded-[32px] shadow-2xl border border-stone-100 p-6 sm:p-8 max-h-[90vh] overflow-y-auto z-10 flex flex-col"
        >
          {/* Верхняя шапка */}
          <div className="flex items-start justify-between pb-5 border-b border-stone-100">
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-400">
                {isEditing ? "РЕДАКТИРОВАНИЕ" : "САМОЧУВСТВИЕ СЕГОДНЯ"}
              </span>
              <h2 className="mt-1 text-2xl font-black text-stone-900 tracking-tight">
                Как поживает {petAlias}?
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="size-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 hover:bg-stone-200 hover:text-stone-900 transition-colors shrink-0"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="mt-6 space-y-6 flex-1">
            {/* 1. ТРИ КРУПНЫЕ ПЛИТЫ САМОЧУВСТВИЯ */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Всё отлично */}
              <motion.button
                type="button"
                whileHover={cardGestures.whileHover}
                whileTap={cardGestures.whileTap}
                onClick={() => {
                  setSelectedCondition("normal");
                  setAppetite("normal");
                  setWater?.("normal");
                  setActivity("normal");
                  setSelectedSymptoms?.([]);
                }}
                className={cn(
                  "rounded-[24px] p-4 text-left border transition-all duration-200 flex flex-col justify-between min-h-[116px] relative",
                  selectedCondition === "normal"
                    ? "bg-[#eef8f6] border-teal-500 text-teal-950 ring-2 ring-teal-500/30 shadow-xs"
                    : "bg-white border-stone-200/80 hover:bg-stone-50 text-stone-800",
                )}
              >
                <div className="flex items-center justify-between">
                  <div className="size-8 rounded-full bg-white/90 flex items-center justify-center text-teal-700 shadow-2xs">
                    <Sun className="size-4" />
                  </div>
                  {selectedCondition === "normal" && (
                    <span className="rounded-full bg-teal-800 px-2.5 py-0.5 text-[10px] font-bold text-white tracking-wide">
                      Выбрано
                    </span>
                  )}
                </div>
                <div className="mt-3">
                  <h4 className="font-extrabold text-sm">Всё отлично</h4>
                  <p className="text-[11px] text-teal-900/80 leading-snug mt-0.5">
                    Бодрый, ласковый, хороший аппетит
                  </p>
                </div>
              </motion.button>

              {/* Как обычно */}
              <motion.button
                type="button"
                whileHover={cardGestures.whileHover}
                whileTap={cardGestures.whileTap}
                onClick={() => {
                  setSelectedCondition("sluggish");
                  setAppetite("normal");
                  setWater?.("normal");
                  setActivity("normal");
                  setSelectedSymptoms?.([]);
                }}
                className={cn(
                  "rounded-[24px] p-4 text-left border transition-all duration-200 flex flex-col justify-between min-h-[116px] relative",
                  selectedCondition === "sluggish"
                    ? "bg-[#f4f0fb] border-purple-400 text-purple-950 ring-2 ring-purple-400/30 shadow-xs"
                    : "bg-white border-stone-200/80 hover:bg-stone-50 text-stone-800",
                )}
              >
                <div className="flex items-center justify-between">
                  <div className="size-8 rounded-full bg-white/90 flex items-center justify-center text-purple-700 shadow-2xs">
                    <Sparkles className="size-4" />
                  </div>
                  {selectedCondition === "sluggish" && (
                    <span className="rounded-full bg-purple-800 px-2.5 py-0.5 text-[10px] font-bold text-white tracking-wide">
                      Выбрано
                    </span>
                  )}
                </div>
                <div className="mt-3">
                  <h4 className="font-extrabold text-sm">Как обычно</h4>
                  <p className="text-[11px] text-purple-900/80 leading-snug mt-0.5">
                    Обычный день, всё стабильно
                  </p>
                </div>
              </motion.button>

              {/* Что-то беспокоит */}
              <motion.button
                type="button"
                whileHover={cardGestures.whileHover}
                whileTap={cardGestures.whileTap}
                onClick={() => setSelectedCondition("bad")}
                className={cn(
                  "rounded-[24px] p-4 text-left border transition-all duration-200 flex flex-col justify-between min-h-[116px] relative",
                  selectedCondition === "bad"
                    ? "bg-rose-50/70 border-rose-400 text-rose-950 ring-2 ring-rose-300 shadow-xs"
                    : "bg-white border-stone-200/80 hover:bg-stone-50 text-stone-800",
                )}
              >
                <div className="flex items-center justify-between">
                  <div className="size-8 rounded-full bg-white/90 flex items-center justify-center text-rose-700 shadow-2xs">
                    <AlertCircle className="size-4" />
                  </div>
                  {selectedCondition === "bad" && (
                    <span className="rounded-full bg-rose-800 px-2.5 py-0.5 text-[10px] font-bold text-white tracking-wide">
                      Выбрано
                    </span>
                  )}
                </div>
                <div className="mt-3">
                  <h4 className="font-extrabold text-sm">Что-то беспокоит</h4>
                  <p className="text-[11px] text-rose-900/80 leading-snug mt-0.5">
                    Вялый, есть жалобы или симптомы
                  </p>
                </div>
              </motion.button>
            </div>

            {/* 2. УМНЫЙ ФЛОУ В ЗАВИСИМОСТИ ОТ ВЫБРАННОГО СОСТОЯНИЯ */}
            {isHealthyFlow ? (
              /* Спокойный здоровый чекин — 3 секунды */
              <div className="rounded-[28px] bg-stone-50 border border-stone-100 p-5 space-y-4">
                <div className="flex items-center gap-3 text-stone-700">
                  <div className="size-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-800 shrink-0">
                    <CheckCircle2 className="size-4" />
                  </div>
                  <p className="text-xs font-semibold leading-relaxed">
                    {selectedCondition === "normal"
                      ? "День прошёл отлично. Аппетит и активность в норме, жалоб нет."
                      : "Обычный день без жалоб. Состояние питомца стабильное."}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-500 mb-2">
                      Заметка о дне (необязательно)
                    </label>
                    <Input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Например: гуляли в парке, играл с мячом..."
                      className="h-12 rounded-2xl bg-white border-stone-200 text-sm font-medium text-stone-900 px-4 focus:bg-white shadow-2xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-500 mb-2">
                      Текущий вес (кг)
                    </label>
                    <Input
                      value={weight}
                      onChange={(e) => setWeight(e.target.value)}
                      placeholder={defaultPetWeight ? String(defaultPetWeight) : "Напр. 4.2"}
                      className="h-12 rounded-2xl bg-white border-stone-200 text-sm font-medium text-stone-900 px-4 focus:bg-white shadow-2xs"
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* Фокусный диагностический чекин — если есть жалобы (чистый стиль Heew Care) */
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6 rounded-[28px] bg-white border border-stone-200/80 p-5 sm:p-7 shadow-xs"
              >
                {/* Сегментированные контролы аппетита, воды и поведения (элегантные строки без переноса текста) */}
                <div className="space-y-3">
                  {/* Аппетит */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-stone-600 sm:w-40 shrink-0">
                      Что с аппетитом?
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-stone-100/80 border border-stone-200/60 flex-1">
                      {APPETITE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setAppetite(opt.id)}
                          className={cn(
                            "h-9 rounded-xl text-xs font-bold transition-all text-center flex items-center justify-center px-2 whitespace-nowrap",
                            appetite === opt.id
                              ? "bg-stone-900 text-white shadow-xs"
                              : "text-stone-700 hover:text-stone-900",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Вода / Жажда */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-stone-600 sm:w-40 shrink-0">
                      Сколько пьёт воды?
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-stone-100/80 border border-stone-200/60 flex-1">
                      {WATER_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setWater?.(opt.id)}
                          className={cn(
                            "h-9 rounded-xl text-xs font-bold transition-all text-center flex items-center justify-center px-2 whitespace-nowrap",
                            water === opt.id
                              ? "bg-stone-900 text-white shadow-xs"
                              : "text-stone-700 hover:text-stone-900",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Поведение и активность */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-stone-600 sm:w-40 shrink-0">
                      Как себя ведёт?
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-stone-100/80 border border-stone-200/60 flex-1">
                      {ACTIVITY_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setActivity(opt.id)}
                          className={cn(
                            "h-9 rounded-xl text-xs font-bold transition-all text-center flex items-center justify-center px-2 whitespace-nowrap",
                            activity === opt.id
                              ? "bg-stone-900 text-white shadow-xs"
                              : "text-stone-700 hover:text-stone-900",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Симптомы и тревожные признаки */}
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                      Заметили конкретные признаки?
                    </label>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {SIMPLE_SYMPTOMS.map((sym) => {
                      const isChecked = selectedSymptoms.includes(sym.id);
                      return (
                        <button
                          key={sym.id}
                          type="button"
                          onClick={() => onToggleSymptom(sym.id)}
                          className={cn(
                            "h-10 px-2.5 rounded-2xl text-xs font-bold transition-all flex items-center justify-center text-center border",
                            isChecked
                              ? "bg-stone-900 text-white border-stone-900 shadow-xs"
                              : "bg-stone-50 border-stone-200/70 text-stone-800 hover:bg-stone-100",
                          )}
                        >
                          <span className="leading-tight">{sym.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Подробный комментарий */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-stone-600 mb-2">
                    Опишите подробнее (что насторожило?)
                  </label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Когда начались изменения, как проявляются, что необычного заметили..."
                    className="min-h-[104px] p-4 rounded-2xl bg-stone-50/70 border-stone-200 text-sm font-medium text-stone-900 placeholder:text-stone-400 focus:bg-white shadow-2xs leading-relaxed"
                  />
                </div>

                {/* Физические замеры прямо на виду: 1 замер на строку */}
                <div className="pt-4 border-t border-stone-100">
                  <span className="block text-[11px] font-extrabold uppercase tracking-wider text-stone-500 mb-4">
                    Замеры за сегодня (необязательно)
                  </span>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-stone-600 mb-2">
                        Вес (кг)
                      </label>
                      <Input
                        value={weight}
                        onChange={(e) => setWeight(e.target.value)}
                        placeholder={defaultPetWeight ? String(defaultPetWeight) : "4.2"}
                        className="h-12 rounded-2xl bg-stone-50/70 border-stone-200 text-sm font-medium text-stone-900 focus:bg-white px-4 shadow-2xs"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-stone-600 mb-2">
                        Температура (°C)
                      </label>
                      <Input
                        value={temperature}
                        onChange={(e) => setTemperature(e.target.value)}
                        placeholder="Напр. 38.5"
                        className="h-12 rounded-2xl bg-stone-50/70 border-stone-200 text-sm font-medium text-stone-900 focus:bg-white px-4 shadow-2xs"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-stone-600 mb-2">
                        Дыхание (в мин)
                      </label>
                      <Input
                        value={respiratoryRate}
                        onChange={(e) => setRespiratoryRate(e.target.value)}
                        placeholder="Напр. 22"
                        className="h-12 rounded-2xl bg-stone-50/70 border-stone-200 text-sm font-medium text-stone-900 focus:bg-white px-4 shadow-2xs"
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* Вложения фото и видео */}
            <div className="mt-6 pt-5 border-t border-stone-100">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
                    <Camera className="size-3.5 text-stone-500" />
                    Фото и видео симптомов
                  </h4>
                  <p className="text-xs text-stone-600 mt-0.5">
                    До 3 файлов (фото до 5 МБ, видео до 20 МБ) для врача клиники
                  </p>
                </div>
                <span className="text-xs font-semibold text-stone-500 bg-stone-100 px-2.5 py-1 rounded-full">
                  {attachments.length} из 3
                </span>
              </div>

              {/* Ошибка валидации файла */}
              {fileError && (
                <div className="mb-3 p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs font-medium text-rose-700">
                  <AlertCircle className="size-4 shrink-0 text-rose-600" />
                  <span>{fileError}</span>
                </div>
              )}

              {/* Список прикрепленных файлов и кнопка добавления */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {attachments.map((item, idx) => (
                  <div
                    key={idx}
                    className="relative group bg-stone-50 border border-stone-200 rounded-2xl p-2 flex flex-col gap-2 overflow-hidden shadow-2xs"
                  >
                    <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-stone-900 flex items-center justify-center">
                      {item.mediaType === "video" ? (
                        <>
                          <video
                            src={item.dataUrl}
                            className="w-full h-full object-cover"
                            preload="metadata"
                            controls={false}
                          />
                          <div className="absolute inset-0 bg-stone-950/30 flex items-center justify-center pointer-events-none">
                            <div className="size-8 rounded-full bg-stone-900/80 text-white flex items-center justify-center backdrop-blur-xs">
                              <Video className="size-4" />
                            </div>
                          </div>
                        </>
                      ) : (
                        <img
                          src={item.dataUrl}
                          alt={item.fileName}
                          className="w-full h-full object-cover"
                        />
                      )}

                      <button
                        type="button"
                        onClick={() => removeAttachment(idx)}
                        className="absolute top-1.5 right-1.5 size-7 rounded-full bg-stone-900/80 hover:bg-stone-900 text-white flex items-center justify-center shadow-sm transition-all focus:outline-hidden"
                        title="Удалить файл"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>

                    <div className="flex-1 flex flex-col justify-between">
                      <p className="text-[11px] font-medium text-stone-600 truncate mb-1">
                        {item.fileName}
                      </p>
                      <Input
                        value={item.caption || ""}
                        onChange={(e) => updateAttachmentCaption(idx, e.target.value)}
                        placeholder="Комментарий (необязательно)"
                        className="h-8 text-xs rounded-lg bg-white border-stone-200 px-2 text-stone-800 placeholder:text-stone-400"
                      />
                    </div>
                  </div>
                ))}

                {/* Дропзона добавления файла */}
                {attachments.length < 3 && (
                  <label
                    className={cn(
                      "flex flex-col items-center justify-center gap-2 p-4 rounded-2xl border-2 border-dashed border-stone-200 hover:border-stone-300 hover:bg-stone-50/60 cursor-pointer transition-all text-center min-h-[120px]",
                      attachments.length === 0 && "sm:col-span-3 py-6",
                    )}
                  >
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          handleFiles(e.target.files);
                          e.target.value = "";
                        }
                      }}
                    />
                    <div className="size-10 rounded-full bg-stone-100 flex items-center justify-center text-stone-600 group-hover:bg-stone-200 transition-colors">
                      <Upload className="size-5" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-stone-800">
                        Прикрепить фото или видео
                      </span>
                      <p className="text-[11px] text-stone-600 mt-0.5">
                        Нажмите для выбора или перетащите файл
                      </p>
                    </div>
                  </label>
                )}
              </div>
            </div>
          </div>

          {/* НИЖНЯЯ ПАНЕЛЬ ДЕЙСТВИЙ */}
          <div className="mt-8 pt-5 border-t border-stone-100 flex flex-col sm:flex-row items-center justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="w-full sm:w-auto h-12 rounded-full text-xs font-bold border-stone-200 text-stone-700 px-6"
            >
              Отмена
            </Button>
            <Button
              type="button"
              onClick={onSaveCheckin}
              disabled={submitting}
              className="w-full sm:w-auto min-w-[200px] h-12 rounded-full bg-stone-900 px-8 text-sm font-bold text-white shadow-sm hover:bg-stone-800 active:scale-[0.98] transition-all whitespace-nowrap"
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Сохранение...
                </>
              ) : (
                "Сохранить отметку"
              )}
            </Button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
