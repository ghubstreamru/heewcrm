const animalTypes = {
  dog: { label: 'Собака', src: '/animal-icons/dog.svg', background: 'bg-blue-100', color: '#2563eb' },
  cat: { label: 'Кошка', src: '/animal-icons/cat.svg', background: 'bg-pink-100', color: '#db2777' },
  bird: { label: 'Птица', src: '/animal-icons/bird.svg', background: 'bg-emerald-100', color: '#16a34a' },
  reptile: { label: 'Рептилия', src: '/animal-icons/snake.svg', background: 'bg-amber-100', color: '#d97706' },
  other: { label: 'Другое', src: '/animal-icons/other.svg', background: 'bg-violet-100', color: '#7c3aed' }
} as const;

export type AnimalTypeKey = keyof typeof animalTypes;

export function normalizeAnimalType(value?: string): AnimalTypeKey {
  const normalized = String(value || '').trim().toLowerCase();
  if (/собак|п[её]с|dog/.test(normalized)) return 'dog';
  if (/кош|кот|cat/.test(normalized)) return 'cat';
  if (/птиц|попуг|bird/.test(normalized)) return 'bird';
  if (/репт|reptile|зме|ящер|snake|lizard/.test(normalized)) return 'reptile';
  return 'other';
}

export const animalTypeOptions = Object.entries(animalTypes).map(([value, item]) => ({ value: value as AnimalTypeKey, label: item.label }));
export function animalTypeLabel(value?: string) { return animalTypes[normalizeAnimalType(value)].label; }
export function animalTypeAppearance(value?: string) { return animalTypes[normalizeAnimalType(value)]; }
