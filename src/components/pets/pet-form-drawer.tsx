import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Loader2, Search, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { breedsByAnimalType } from "@/components/pets/pet-breeds";
import { normalizeAnimalType } from "@/components/clients/animal-type-data";
import { cn } from "@/lib/utils";

interface ClientOption {
  id: number;
  fullName: string;
  phone: string;
}

export interface PetFormInitial {
  id: number;
  alias: string;
  type: string;
  breed: string;
  sex: string;
  birthday: string | null;
  weight: number | null;
  color: string;
  chipNumber: string;
  reproductiveStatus?: string;
  passportNumber?: string;
  clientId?: number;
  clientName?: string;
}

const speciesOptions = [
  { value: "dog", label: "Собака" },
  { value: "cat", label: "Кошка" },
  { value: "bird", label: "Птица" },
  { value: "reptile", label: "Рептилия" },
  { value: "other", label: "Другой" },
  { value: "unknown", label: "Не указан" },
];

const sexOptions = [
  { value: "unknown", label: "Не указан" },
  { value: "male", label: "Самец" },
  { value: "female", label: "Самка" },
];

const reproductiveOptions = [
  { value: "unknown", label: "Не указано" },
  { value: "intact", label: "Интактный" },
  { value: "neutered", label: "Кастрирован" },
  { value: "sterilized", label: "Стерилизована" },
];

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Не удалось выполнить запрос");
  return data;
}

export function PetFormDrawer({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: PetFormInitial | null;
  onSaved: (petId?: number) => void;
}) {
  const isEdit = Boolean(initial?.id);
  const [ownerMode, setOwnerMode] = useState<"existing" | "new">("existing");
  const [clientSearch, setClientSearch] = useState("");
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [newOwnerName, setNewOwnerName] = useState("");
  const [newOwnerPhone, setNewOwnerPhone] = useState("");

  const [alias, setAlias] = useState("");
  const [type, setType] = useState("dog");
  const [breed, setBreed] = useState("");
  const [sex, setSex] = useState("unknown");
  const [reproductiveStatus, setReproductiveStatus] = useState("unknown");
  const [birthday, setBirthday] = useState("");
  const [weight, setWeight] = useState("");
  const [color, setColor] = useState("");
  const [chipNumber, setChipNumber] = useState("");
  const [passportNumber, setPassportNumber] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initial) {
      setAlias(initial.alias || "");
      setType(normalizeAnimalType(initial.type) || "dog");
      setBreed(initial.breed || "");
      setSex(initial.sex || "unknown");
      setReproductiveStatus(initial.reproductiveStatus || "unknown");
      setBirthday(initial.birthday ? String(initial.birthday).slice(0, 10) : "");
      setWeight(initial.weight != null ? String(initial.weight) : "");
      setColor(initial.color || "");
      setChipNumber(initial.chipNumber || "");
      setPassportNumber(initial.passportNumber || "");
      setSelectedClientId(initial.clientId || null);
    } else {
      setOwnerMode("existing");
      setClientSearch("");
      setSelectedClientId(null);
      setNewOwnerName("");
      setNewOwnerPhone("");
      setAlias("");
      setType("dog");
      setBreed("");
      setSex("unknown");
      setReproductiveStatus("unknown");
      setBirthday("");
      setWeight("");
      setColor("");
      setChipNumber("");
      setPassportNumber("");
    }
  }, [open, initial]);

  useEffect(() => {
    if (!open || isEdit || ownerMode !== "existing") return;
    const timer = setTimeout(() => {
      setClientsLoading(true);
      const params = new URLSearchParams({ limit: "30", status: "active" });
      if (clientSearch.trim()) params.set("search", clientSearch.trim());
      api<{ items: ClientOption[] }>(`/api/clients?${params}`)
        .then((res) => setClients(res.items || []))
        .catch(() => setClients([]))
        .finally(() => setClientsLoading(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [open, isEdit, ownerMode, clientSearch]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const breedSuggestions = useMemo(
    () => breedsByAnimalType[normalizeAnimalType(type)] || [],
    [type],
  );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!alias.trim()) {
      toast.error("Укажите кличку питомца");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        alias: alias.trim(),
        type,
        breed: breed.trim(),
        sex,
        reproductiveStatus,
        birthday: birthday || null,
        weight: weight === "" ? null : Number(weight),
        color: color.trim(),
        chipNumber: chipNumber.trim(),
        passportNumber: passportNumber.trim(),
      };

      if (isEdit && initial) {
        await api(`/api/pets/${initial.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        toast.success("Карточка питомца обновлена");
        onOpenChange(false);
        onSaved(initial.id);
        return;
      }

      let targetClientId = selectedClientId;
      if (ownerMode === "new") {
        if (!newOwnerName.trim() || !newOwnerPhone.trim()) {
          toast.error("Укажите ФИО и телефон нового владельца");
          setSaving(false);
          return;
        }
        const createdClient = await api<{ id: number }>("/api/clients", {
          method: "POST",
          body: JSON.stringify({
            fullName: newOwnerName.trim(),
            phone: newOwnerPhone.trim(),
          }),
        });
        targetClientId = createdClient.id;
      }

      if (!targetClientId) {
        toast.error("Выберите владельца или создайте нового");
        setSaving(false);
        return;
      }

      const createdPet = await api<{ id: number }>(`/api/clients/${targetClientId}/pets`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      toast.success(`Питомец «${alias.trim()}» добавлен`);
      onOpenChange(false);
      onSaved(createdPet.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить питомца");
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/30"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pet-form-drawer-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false);
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="flex h-dvh max-h-dvh w-full max-w-[480px] flex-col border-l border-[#E4E7EC] bg-white"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-[#EEF0F3] px-6 py-4">
          <div className="min-w-0">
            <h2
              id="pet-form-drawer-title"
              className="text-[17px] font-semibold tracking-[-0.02em] text-[#111318]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {isEdit ? "Редактировать питомца" : "Новый питомец"}
            </h2>
            <p className="mt-0.5 text-xs text-[#525866]">
              {isEdit
                ? "Основные сведения и идентификация пациента"
                : "Выберите владельца или создайте нового, затем заполните карту питомца"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Закрыть панель"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-[#525866] transition-colors hover:bg-[#F2F4F7] hover:text-[#111318]"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {!isEdit && (
            <section className="space-y-3 rounded-[10px] border border-[#E4E7EC] bg-[#FAFBFB] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#868C98]">
                  Владелец *
                </span>
                <div className="flex rounded-lg bg-[#ECEEF2] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setOwnerMode("existing")}
                    className={cn(
                      "flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors",
                      ownerMode === "existing" ? "bg-white text-[#111318]" : "text-[#525866]",
                    )}
                  >
                    <Users className="size-3.5" />
                    Выбрать
                  </button>
                  <button
                    type="button"
                    onClick={() => setOwnerMode("new")}
                    className={cn(
                      "flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors",
                      ownerMode === "new" ? "bg-white text-[#111318]" : "text-[#525866]",
                    )}
                  >
                    <UserPlus className="size-3.5" />
                    Новый
                  </button>
                </div>
              </div>

              {ownerMode === "existing" ? (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 size-4 text-[#868C98]" />
                    <Input
                      value={clientSearch}
                      onChange={(e) => setClientSearch(e.target.value)}
                      placeholder="Поиск владельца по ФИО или телефону…"
                      className="bg-white pl-9"
                    />
                  </div>
                  <div className="max-h-40 overflow-y-auto rounded-lg border border-[#E4E7EC] bg-white divide-y divide-[#EEF0F3]">
                    {clientsLoading ? (
                      <div className="flex items-center justify-center gap-2 py-4 text-xs text-[#868C98]">
                        <Loader2 className="size-3.5 animate-spin" />
                        Загрузка…
                      </div>
                    ) : clients.length ? (
                      clients.map((c) => {
                        const active = selectedClientId === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSelectedClientId(c.id)}
                            className={cn(
                              "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] transition-colors",
                              active ? "bg-[#E6F4F2] font-medium text-[#0F766E]" : "hover:bg-[#F9FAFB] text-[#111318]",
                            )}
                          >
                            <span className="truncate">{c.fullName}</span>
                            <span className="shrink-0 text-xs text-[#525866] tabular-nums">
                              {c.phone || "—"}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <div className="py-4 text-center text-xs text-[#868C98]">
                        Владельцы не найдены
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-owner-name">ФИО владельца *</Label>
                    <Input
                      id="new-owner-name"
                      value={newOwnerName}
                      onChange={(e) => setNewOwnerName(e.target.value)}
                      placeholder="Иванов Иван"
                      className="bg-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-owner-phone">Телефон *</Label>
                    <Input
                      id="new-owner-phone"
                      value={newOwnerPhone}
                      onChange={(e) => setNewOwnerPhone(e.target.value)}
                      placeholder="+7 999 000-00-00"
                      className="bg-white tabular-nums"
                    />
                  </div>
                </div>
              )}
            </section>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pet-alias">Кличка *</Label>
              <Input
                id="pet-alias"
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                placeholder="Например, Барсик"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label>Вид</Label>
              <Select value={type} onValueChange={(v) => v && setType(v)}>
                <SelectTrigger className="w-full">
                  <SelectValue>{speciesOptions.find((o) => o.value === type)?.label || "Выберите вид"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {speciesOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pet-breed">Порода</Label>
              <Input
                id="pet-breed"
                list="pet-breed-suggestions"
                value={breed}
                onChange={(e) => setBreed(e.target.value)}
                placeholder="Например, Британская"
              />
              <datalist id="pet-breed-suggestions">
                {breedSuggestions.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1.5">
              <Label>Пол</Label>
              <Select value={sex} onValueChange={(v) => v && setSex(v)}>
                <SelectTrigger className="w-full">
                  <SelectValue>{sexOptions.find((o) => o.value === sex)?.label || "Не указан"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {sexOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Репродуктивный статус</Label>
              <Select value={reproductiveStatus} onValueChange={(v) => v && setReproductiveStatus(v)}>
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {reproductiveOptions.find((o) => o.value === reproductiveStatus)?.label || "Не указано"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {reproductiveOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pet-birthday">Дата рождения</Label>
              <Input
                id="pet-birthday"
                type="date"
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pet-weight">Вес, кг</Label>
              <Input
                id="pet-weight"
                type="number"
                step="0.01"
                min="0"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                placeholder="4.2"
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pet-color">Окрас</Label>
              <Input
                id="pet-color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="Рыжий"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pet-chip">Номер чипа</Label>
              <Input
                id="pet-chip"
                value={chipNumber}
                onChange={(e) => setChipNumber(e.target.value)}
                placeholder="643098100000000"
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pet-passport">Ветеринарный паспорт</Label>
              <Input
                id="pet-passport"
                value={passportNumber}
                onChange={(e) => setPassportNumber(e.target.value)}
                placeholder="Серия и номер паспорта"
              />
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[#EEF0F3] bg-[#FAFBFB] px-6 py-3.5">
          <Button
            type="button"
            variant="outline"
            className="h-9 border-[#E4E7EC] bg-white text-[13px]"
            onClick={() => onOpenChange(false)}
          >
            Отмена
          </Button>
          <Button
            type="submit"
            disabled={saving}
            className="h-9 bg-[#111318] text-[13px] text-white hover:bg-[#232732]"
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            {isEdit ? "Сохранить изменения" : "Создать питомца"}
          </Button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}
