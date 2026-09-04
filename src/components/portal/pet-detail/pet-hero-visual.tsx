import { useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import { compressImage, type Pet } from "../portal-types";
import { getPetTheme } from "../portal-theme";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { cn } from "@/lib/utils";

export function PetHeroVisual({
  pet,
  themeIndex,
  onUploadPhoto,
  onRemovePhoto,
}: {
  pet: Pet;
  themeIndex: number;
  onUploadPhoto: (url: string) => void;
  onRemovePhoto: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [compressing, setCompressing] = useState(false);
  const theme = getPetTheme(pet, themeIndex);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressing(true);
    try {
      const compressed = await compressImage(file);
      onUploadPhoto(compressed);
    } catch (err) {
      console.error("Ошибка сжатия фото:", err);
    } finally {
      setCompressing(false);
    }
  };

  return (
    <div className="relative group">
      <div
        className={cn(
          "flex items-center justify-center overflow-hidden transition-transform h-56 w-full rounded-[24px] sm:h-64",
          theme.visualBg,
        )}
      >
        {pet.photoDataUrl ? (
          <img src={pet.photoDataUrl} alt={`Питомец ${pet.alias}`} className="size-full object-cover" />
        ) : (
          <AnimalTypeIcon
            type={pet.type}
            className="size-28"
            iconClassName="size-16"
          />
        )}
        {compressing && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-xs">
            Сжатие…
          </div>
        )}
      </div>

      {/* Кнопки смены и удаления фото прямо на аватаре */}
      <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
        <input
          type="file"
          ref={fileInputRef}
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title={pet.photoDataUrl ? "Сменить фото" : "Добавить фото"}
          className="flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-[#202326] shadow-sm transition hover:bg-white active:scale-95"
        >
          <Camera className="size-3.5" />
          <span>{pet.photoDataUrl ? "Сменить" : "Добавить фото"}</span>
        </button>
        {pet.photoDataUrl && (
          <button
            type="button"
            onClick={onRemovePhoto}
            title="Удалить персональное фото"
            className="flex size-8 items-center justify-center rounded-full bg-white/95 text-destructive shadow-sm transition hover:bg-white active:scale-95"
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
