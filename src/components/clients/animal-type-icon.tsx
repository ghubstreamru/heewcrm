import { cn } from '@/lib/utils';
import { animalTypeAppearance } from '@/components/clients/animal-type-data';

export function AnimalTypeIcon({ type, className, iconClassName }: { type?: string; className?: string; iconClassName?: string }) {
  const item = animalTypeAppearance(type);
  return <span className={cn('inline-flex size-10 shrink-0 items-center justify-center rounded-full', item.background, className)} aria-label={item.label} title={item.label}>
    <span className={cn('size-6', iconClassName)} style={{ backgroundColor: item.color, maskImage: `url(${item.src})`, WebkitMaskImage: `url(${item.src})`, maskPosition: 'center', WebkitMaskPosition: 'center', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskSize: 'contain', WebkitMaskSize: 'contain' }} />
  </span>;
}
