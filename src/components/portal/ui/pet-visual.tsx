import type { Pet } from "../portal-types";
import { getPetTheme } from "../portal-theme";
import { AnimalTypeIcon } from "@/components/clients/animal-type-icon";
import { cn } from "@/lib/utils";

export function PetVisual({ pet, large = false, themeIndex = 0 }: { pet: Pet; large?: boolean; themeIndex?: number }) {
  const theme = getPetTheme(pet, themeIndex);

  return (
    <div
      className={cn(
        "flex items-center justify-center overflow-hidden transition-transform",
        large ? "h-52 w-full rounded-[24px] sm:h-64" : "h-14 w-14 shrink-0 rounded-2xl",
        theme.visualBg,
      )}
    >
      {pet.photoDataUrl ? (
        <img src={pet.photoDataUrl} alt={`Питомец ${pet.alias}`} className="size-full object-cover" />
      ) : (
        <AnimalTypeIcon
          type={pet.type}
          className={large ? "size-28" : "size-10"}
          iconClassName={large ? "size-16" : "size-6"}
        />
      )}
    </div>
  );
}
