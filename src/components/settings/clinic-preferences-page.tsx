import React, { useEffect, useState, useRef } from "react";
import {
  ArchiveRestore,
  Building2,
  CalendarDays,
  Clock3,
  Copy,
  Globe,
  ImageIcon,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { setClinicTimezone } from "@/lib/clinic-time";
import { cn } from "@/lib/utils";

type Branch = {
  id: number;
  name: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  workingHours?: string;
  isPrimary?: boolean;
  resourceCount?: number;
  status: "active" | "deactivated";
};

const emptyBranchForm = {
  name: "",
  city: "",
  address: "",
  phone: "",
  email: "",
  workingHours: "",
  isPrimary: false,
};

const zones: [string, string, string][] = [
  ["Europe/Kaliningrad", "Калининград", "UTC+2"],
  ["Europe/Moscow", "Москва", "UTC+3"],
  ["Europe/Samara", "Самара", "UTC+4"],
  ["Asia/Yekaterinburg", "Екатеринбург", "UTC+5"],
  ["Asia/Omsk", "Омск", "UTC+6"],
  ["Asia/Krasnoyarsk", "Красноярск", "UTC+7"],
  ["Asia/Irkutsk", "Иркутск", "UTC+8"],
  ["Asia/Yakutsk", "Якутск", "UTC+9"],
  ["Asia/Vladivostok", "Владивосток", "UTC+10"],
  ["Asia/Magadan", "Магадан", "UTC+11"],
  ["Asia/Kamchatka", "Камчатка", "UTC+12"],
];

interface ClinicProfileData {
  clinicName: string;
  city: string;
  address: string;
  subdomain: string;
  phone: string;
  email: string;
  website: string;
  legalName: string;
  inn: string;
  kpp: string;
  ogrn: string;
  logoDataUrl: string;
  timezone: string;
  autoCancel: boolean;
  showIndicators: boolean;
  colorByReason: boolean;
}

const defaultProfile: ClinicProfileData = {
  clinicName: "",
  city: "",
  address: "",
  subdomain: "",
  phone: "",
  email: "",
  website: "",
  legalName: "",
  inn: "",
  kpp: "",
  ogrn: "",
  logoDataUrl: "",
  timezone: "Europe/Moscow",
  autoCancel: false,
  showIndicators: true,
  colorByReason: false,
};

export function ClinicPreferencesPage() {
  const [profile, setProfile] = useState<ClinicProfileData>(defaultProfile);
  const [savedProfile, setSavedProfile] = useState<ClinicProfileData>(defaultProfile);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  // Live Clock
  const [currentTime, setCurrentTime] = useState("");
  const [currentDate, setCurrentDate] = useState("");

  // Branches
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [branchDialogOpen, setBranchDialogOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [branchForm, setBranchForm] = useState(emptyBranchForm);
  const [branchBusy, setBranchBusy] = useState(false);
  const [deactivatingBranch, setDeactivatingBranch] = useState<Branch | null>(null);
  const [deactivationReason, setDeactivationReason] = useState("");

  // Active Tab: 'organization' | 'branches' | 'schedule'
  const [activeTab, setActiveTab] = useState<"organization" | "branches" | "schedule">("organization");

  // Branches Search & Filter
  const [branchSearch, setBranchSearch] = useState("");
  const [branchFilter, setBranchFilter] = useState<"all" | "active" | "deactivated">("active");

  const logoInputRef = useRef<HTMLInputElement>(null);

  // Загрузка настроек клиники
  useEffect(() => {
    fetch("/api/clinic/preferences", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((d) => {
        const next: ClinicProfileData = {
          clinicName: d.clinicName || "",
          city: d.city || "",
          address: d.address || "",
          subdomain: d.subdomain || "",
          phone: d.phone || "",
          email: d.email || "",
          website: d.website || "",
          legalName: d.legalName || d.clinicName || "",
          inn: d.inn || "",
          kpp: d.kpp || "",
          ogrn: d.ogrn || "",
          logoDataUrl: d.logoDataUrl || "",
          timezone: d.timezone || "Europe/Moscow",
          autoCancel: Boolean(d.auto_cancel_on_decline),
          showIndicators: d.show_confirmation_indicators ?? true,
          colorByReason: Boolean(d.color_by_reason),
        };
        setProfile(next);
        setSavedProfile(next);
        setClinicTimezone(next.timezone);
        setLoaded(true);
      })
      .catch((err) => {
        toast.error("Не удалось загрузить параметры клиники");
        console.error(err);
      });
  }, []);

  // Живые часы клиники
  useEffect(() => {
    const updateClock = () => {
      try {
        const now = new Date();
        const time = now.toLocaleTimeString("ru-RU", {
          timeZone: profile.timezone,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
        const date = now.toLocaleDateString("ru-RU", {
          timeZone: profile.timezone,
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        });
        setCurrentTime(time);
        setCurrentDate(date.charAt(0).toUpperCase() + date.slice(1));
      } catch {
        setCurrentTime("--:--:--");
        setCurrentDate("");
      }
    };

    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, [profile.timezone]);

  // Загрузка филиалов
  const loadBranches = async () => {
    setBranchesLoading(true);
    try {
      const response = await fetch("/api/branches?includeDeactivated=true", {
        credentials: "same-origin",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось загрузить филиалы");
      setBranches(Array.isArray(data.items) ? data.items : []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось загрузить филиалы");
    } finally {
      setBranchesLoading(false);
    }
  };

  useEffect(() => {
    void loadBranches();
  }, []);

  // Изменение логотипа
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      toast.error("Размер файла не должен превышать 2 МБ");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setProfile((prev) => ({ ...prev, logoDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const removeLogo = () => {
    setProfile((prev) => ({ ...prev, logoDataUrl: "" }));
    if (logoInputRef.current) logoInputRef.current.value = "";
  };

  // Проверка изменений (Dirty Check)
  const isDirty =
    loaded &&
    (profile.clinicName !== savedProfile.clinicName ||
      profile.city !== savedProfile.city ||
      profile.address !== savedProfile.address ||
      profile.phone !== savedProfile.phone ||
      profile.email !== savedProfile.email ||
      profile.website !== savedProfile.website ||
      profile.legalName !== savedProfile.legalName ||
      profile.inn !== savedProfile.inn ||
      profile.kpp !== savedProfile.kpp ||
      profile.ogrn !== savedProfile.ogrn ||
      profile.logoDataUrl !== savedProfile.logoDataUrl ||
      profile.timezone !== savedProfile.timezone ||
      profile.autoCancel !== savedProfile.autoCancel ||
      profile.showIndicators !== savedProfile.showIndicators ||
      profile.colorByReason !== savedProfile.colorByReason);

  // Сохранение основных настроек клиники
  const saveClinicSettings = async () => {
    setSaving(true);
    try {
      const response = await fetch("/api/clinic/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          clinicName: profile.clinicName,
          city: profile.city,
          address: profile.address,
          phone: profile.phone,
          email: profile.email,
          website: profile.website,
          legalName: profile.legalName,
          inn: profile.inn,
          kpp: profile.kpp,
          ogrn: profile.ogrn,
          logoDataUrl: profile.logoDataUrl,
          timezone: profile.timezone,
          auto_cancel_on_decline: profile.autoCancel,
          show_confirmation_indicators: profile.showIndicators,
          color_by_reason: profile.colorByReason,
        }),
      });

      const d = await response.json();
      if (!response.ok) throw new Error(d.error || "Не удалось сохранить настройки");

      setClinicTimezone(profile.timezone);
      setSavedProfile({ ...profile });
      toast.success("Настройки клиники успешно сохранены");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка при сохранении");
    } finally {
      setSaving(false);
    }
  };

  const resetChanges = () => {
    setProfile({ ...savedProfile });
    setClinicTimezone(savedProfile.timezone);
    toast.info("Изменения отменены");
  };

  // Управление филиалами
  const openBranchDialog = (branch?: Branch) => {
    setEditingBranch(branch || null);
    setBranchForm(
      branch
        ? {
            name: branch.name,
            city: branch.city,
            address: branch.address,
            phone: branch.phone,
            email: branch.email,
            workingHours: branch.workingHours || "",
            isPrimary: Boolean(branch.isPrimary),
          }
        : emptyBranchForm,
    );
    setBranchDialogOpen(true);
  };

  const saveBranch = async () => {
    setBranchBusy(true);
    try {
      const response = await fetch(
        editingBranch ? `/api/branches/${editingBranch.id}` : "/api/branches",
        {
          method: editingBranch ? "PATCH" : "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(branchForm),
        },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось сохранить филиал");
      toast.success(editingBranch ? "Филиал обновлён" : "Филиал успешно добавлен");
      setBranchDialogOpen(false);
      await loadBranches();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить филиал");
    } finally {
      setBranchBusy(false);
    }
  };

  const updateBranchStatus = async (
    branch: Branch,
    status: "active" | "deactivated",
    reason = "",
  ) => {
    setBranchBusy(true);
    try {
      const response = await fetch(`/api/branches/${branch.id}/status`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, reason }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось изменить статус филиала");
      toast.success(status === "active" ? "Филиал восстановлен" : "Филиал деактивирован");
      setDeactivatingBranch(null);
      setDeactivationReason("");
      await loadBranches();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось изменить статус филиала");
    } finally {
      setBranchBusy(false);
    }
  };

  const currentZoneMeta = zones.find(([id]) => id === profile.timezone);

  const activeBranchesCount = branches.filter((b) => b.status === "active").length;
  const archivedBranchesCount = branches.filter((b) => b.status === "deactivated").length;

  const filteredBranches = branches.filter((b) => {
    const matchesFilter =
      branchFilter === "all" ||
      (branchFilter === "active" && b.status === "active") ||
      (branchFilter === "deactivated" && b.status === "deactivated");
    const matchesSearch =
      !branchSearch ||
      b.name.toLowerCase().includes(branchSearch.toLowerCase()) ||
      b.city.toLowerCase().includes(branchSearch.toLowerCase()) ||
      b.address.toLowerCase().includes(branchSearch.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const copyRequisites = () => {
    const text = [
      profile.legalName || profile.clinicName,
      profile.inn ? `ИНН: ${profile.inn}` : "",
      profile.kpp ? `КПП: ${profile.kpp}` : "",
      profile.ogrn ? `ОГРН: ${profile.ogrn}` : "",
      profile.city && profile.address ? `Адрес: ${profile.city}, ${profile.address}` : "",
      profile.phone ? `Тел: ${profile.phone}` : "",
      profile.email ? `Email: ${profile.email}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    if (!text) return;
    navigator.clipboard.writeText(text);
    toast.success("Реквизиты клиники скопированы в буфер обмена");
  };

  return (
    <div className="space-y-6 pb-6">
      {/* Верхняя навигация по табам */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/70 pb-3">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-muted/50 border border-border/60 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("organization")}
            className={cn(
              "flex items-center gap-2 px-3.5 py-1.5 rounded-lg transition-all",
              activeTab === "organization"
                ? "bg-background shadow-xs text-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Building2 className="size-4" />
            <span>Организация и реквизиты</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("branches")}
            className={cn(
              "flex items-center gap-2 px-3.5 py-1.5 rounded-lg transition-all",
              activeTab === "branches"
                ? "bg-background shadow-xs text-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <MapPin className="size-4" />
            <span>Филиалы клиники</span>
            <span className="rounded-full bg-primary/10 text-primary font-bold px-1.5 py-0.2 text-[10px]">
              {activeBranchesCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("schedule")}
            className={cn(
              "flex items-center gap-2 px-3.5 py-1.5 rounded-lg transition-all",
              activeTab === "schedule"
                ? "bg-background shadow-xs text-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <CalendarDays className="size-4" />
            <span>Расписание и время</span>
          </button>
        </div>

        {profile.subdomain && (
          <div className="inline-flex items-center gap-2 rounded-full bg-primary/10 border border-primary/20 px-3 py-1 text-xs font-medium text-primary self-start sm:self-auto">
            <span className="size-1.5 rounded-full bg-primary animate-pulse" />
            <span className="font-mono">{profile.subdomain}.heew.ru</span>
          </div>
        )}
      </div>

      {/* 1. ВКЛАДКА: ОРГАНИЗАЦИЯ И РЕКВИЗИТЫ */}
      {activeTab === "organization" && (
        <div className="space-y-6">
          {/* Карточка логотипа */}
          <Card className="border-border/60 shadow-xs">
            <CardHeader className="pb-4">
              <CardTitle className="text-base font-semibold">Фирменный логотип</CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                Логотип отображается в левом меню CRM, шапках печатных бланков, договорах, чеках и уведомлениях для клиентов.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col sm:flex-row items-start gap-6 p-4 rounded-xl bg-muted/20 border border-border/60">
                <div className="relative group size-28 rounded-2xl border-2 border-dashed border-border/80 bg-background hover:bg-muted/40 flex flex-col items-center justify-center overflow-hidden transition-all shadow-xs shrink-0 self-center sm:self-start">
                  {profile.logoDataUrl ? (
                    <img
                      src={profile.logoDataUrl}
                      alt="Логотип клиники"
                      className="size-full object-contain p-2"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-muted-foreground text-center p-2">
                      <ImageIcon className="size-8 stroke-[1.5] mb-1 text-muted-foreground/60" />
                      <span className="text-[10px] font-semibold tracking-wider uppercase text-muted-foreground">
                        Нет логотипа
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    aria-label="Загрузить логотип"
                    className="absolute inset-0 bg-background/85 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center transition-opacity text-xs font-semibold text-foreground cursor-pointer backdrop-blur-xs"
                  >
                    <UploadCloud className="size-5 mb-1 text-primary" />
                    <span>{profile.logoDataUrl ? "Заменить" : "Загрузить"}</span>
                  </button>
                </div>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleLogoUpload}
                />

                <div className="flex-1 space-y-2.5">
                  <div className="space-y-1">
                    <h4 className="text-sm font-semibold text-foreground">Требования к изображению</h4>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Рекомендуем векторный формат <strong>SVG</strong> или растровый <strong>PNG с прозрачным фоном</strong>.
                      Разрешение не менее 512×512 px, максимальный размер файла до 2 МБ.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => logoInputRef.current?.click()}
                      className="h-8 text-xs gap-1.5 shadow-xs"
                    >
                      <UploadCloud className="size-3.5" />
                      {profile.logoDataUrl ? "Выбрать другое изображение" : "Загрузить файл"}
                    </Button>

                    {profile.logoDataUrl && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={removeLogo}
                        className="h-8 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/20"
                      >
                        <Trash2 className="size-3.5 mr-1" /> Удалить логотип
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/60 shadow-xs">
            <CardHeader className="pb-4">
              <CardTitle className="text-base font-semibold">Профиль и контакты</CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                Публичные контактные данные и название клиники, отображаемые в шапке CRM, документах и карточках клиентов.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="clinic-name" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Название клиники
                  </Label>
                  <Input
                    id="clinic-name"
                    placeholder="Ветеринарная клиника «Биоконтроль»"
                    value={profile.clinicName}
                    onChange={(e) => setProfile({ ...profile, clinicName: e.target.value })}
                    className="font-medium"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="clinic-phone" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Публичный телефон
                  </Label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                    <Input
                      id="clinic-phone"
                      placeholder="+7 (999) 000-00-00"
                      value={profile.phone}
                      onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                      className="pl-9"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="clinic-email" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Email для связи
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                    <Input
                      id="clinic-email"
                      type="email"
                      placeholder="info@clinic.ru"
                      value={profile.email}
                      onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                      className="pl-9"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="clinic-city" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Город
                  </Label>
                  <Input
                    id="clinic-city"
                    placeholder="Москва"
                    value={profile.city}
                    onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="clinic-website" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Веб-сайт
                  </Label>
                  <div className="relative">
                    <Globe className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                    <Input
                      id="clinic-website"
                      placeholder="https://clinic.ru"
                      value={profile.website}
                      onChange={(e) => setProfile({ ...profile, website: e.target.value })}
                      className="pl-9"
                    />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Карточка юридических реквизитов */}
          <Card className="border-border/60 shadow-xs">
            <CardHeader className="pb-4">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <ShieldCheck className="size-4.5 text-primary" />
                    <span>Юридические реквизиты</span>
                  </CardTitle>
                  <CardDescription className="text-xs sm:text-sm">
                    Официальные реквизиты юридического лица или ИП для формирования счетов, актов и договоров.
                  </CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={copyRequisites}
                  className="h-8 text-xs gap-1.5 shadow-xs"
                  title="Скопировать реквизиты организации"
                >
                  <Copy className="size-3.5" /> Скопировать
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-3 space-y-1.5">
                  <Label htmlFor="legal-name" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Юридическое наименование (ООО / ИП)
                  </Label>
                  <Input
                    id="legal-name"
                    placeholder="ООО «Ветеринарный Центр Биоконтроль»"
                    value={profile.legalName}
                    onChange={(e) => setProfile({ ...profile, legalName: e.target.value })}
                    className="font-medium"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inn" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    ИНН
                  </Label>
                  <Input
                    id="inn"
                    placeholder="7700000000"
                    value={profile.inn}
                    onChange={(e) => setProfile({ ...profile, inn: e.target.value })}
                    className="font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="kpp" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    КПП
                  </Label>
                  <Input
                    id="kpp"
                    placeholder="770101001"
                    value={profile.kpp}
                    onChange={(e) => setProfile({ ...profile, kpp: e.target.value })}
                    className="font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ogrn" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    ОГРН / ОГРНИП
                  </Label>
                  <Input
                    id="ogrn"
                    placeholder="1027700000000"
                    value={profile.ogrn}
                    onChange={(e) => setProfile({ ...profile, ogrn: e.target.value })}
                    className="font-mono text-xs"
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 2. ВКЛАДКА: СЕТЬ ФИЛИАЛОВ */}
      {activeTab === "branches" && (
        <Card className="border-border/60 shadow-xs">
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold">Сеть филиалов клиники</CardTitle>
                <CardDescription className="text-xs sm:text-sm">
                  Физические адреса, кабинеты, часы работы и контактные телефоны отделений.
                </CardDescription>
              </div>
              <Button onClick={() => openBranchDialog()} size="sm" className="gap-1.5 self-start sm:self-auto shadow-xs">
                <Plus className="size-4" /> Добавить филиал
              </Button>
            </div>

            {/* Фильтры и поиск по филиалам */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-border/60">
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                <Input
                  placeholder="Поиск по названию или адресу..."
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                  className="h-8 pl-8 text-xs"
                />
              </div>

              <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-lg border border-border/60 text-xs self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setBranchFilter("active")}
                  className={cn(
                    "px-2.5 py-1 rounded-md transition-colors font-medium",
                    branchFilter === "active"
                      ? "bg-background text-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Активные ({activeBranchesCount})
                </button>
                <button
                  type="button"
                  onClick={() => setBranchFilter("deactivated")}
                  className={cn(
                    "px-2.5 py-1 rounded-md transition-colors font-medium",
                    branchFilter === "deactivated"
                      ? "bg-background text-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  В архиве ({archivedBranchesCount})
                </button>
                <button
                  type="button"
                  onClick={() => setBranchFilter("all")}
                  className={cn(
                    "px-2.5 py-1 rounded-md transition-colors font-medium",
                    branchFilter === "all"
                      ? "bg-background text-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Все ({branches.length})
                </button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {branchesLoading ? (
              <div className="grid min-h-32 place-items-center rounded-xl border border-dashed text-sm text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" />
                  Загружаем филиалы…
                </div>
              </div>
            ) : filteredBranches.length === 0 ? (
              <div className="grid min-h-32 place-items-center rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                {branches.length === 0
                  ? "Филиалы пока не настроены. Добавьте первый филиал клиники для открытия расписания."
                  : "По заданным условиям поиска филиалы не найдены."}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredBranches.map((branch) => {
                  const isActive = branch.status === "active";
                  return (
                    <div
                      key={branch.id}
                      className={cn(
                        "flex flex-col justify-between rounded-xl border p-4.5 transition-all shadow-xs",
                        isActive
                          ? "border-border/70 bg-card hover:border-primary/40 hover:shadow-sm"
                          : "border-border/40 bg-muted/20 opacity-75",
                      )}
                    >
                      <div>
                        {/* Шапка карточки филиала */}
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={cn(
                                "grid size-9 shrink-0 place-items-center rounded-lg font-medium",
                                isActive
                                  ? "bg-primary/10 text-primary"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              <Building2 className="size-5" />
                            </div>
                            <div>
                              <h4 className="font-semibold text-foreground text-sm leading-tight">
                                {branch.name}
                              </h4>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                {branch.isPrimary && (
                                  <span className="rounded-md bg-primary/10 border border-primary/20 px-2 py-0.5 text-[10px] font-semibold text-primary tracking-wide">
                                    Основной филиал
                                  </span>
                                )}
                                <span
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium tracking-wide",
                                    isActive
                                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20"
                                      : "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border border-zinc-500/20",
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "size-1.5 rounded-full",
                                      isActive ? "bg-emerald-500" : "bg-zinc-400",
                                    )}
                                  />
                                  {isActive ? "Работает" : "В архиве"}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Кнопки действий */}
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openBranchDialog(branch)}
                              className="size-8 p-0 text-muted-foreground hover:text-foreground"
                              title="Изменить реквизиты филиала"
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            {isActive ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setDeactivationReason("");
                                  setDeactivatingBranch(branch);
                                }}
                                className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                              >
                                В архив
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={branchBusy}
                                onClick={() => void updateBranchStatus(branch, "active")}
                                className="h-8 px-2 text-xs text-emerald-700 dark:text-emerald-400"
                              >
                                <ArchiveRestore className="size-3.5 mr-1" /> Восстановить
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* Адрес и контакты */}
                        <div className="space-y-1.5 text-xs text-muted-foreground my-3">
                          <div className="flex items-start gap-1.5 text-foreground/85">
                            <MapPin className="size-3.5 shrink-0 mt-0.5 text-muted-foreground" />
                            <span>
                              {[branch.city, branch.address].filter(Boolean).join(", ") ||
                                "Адрес не указан"}
                            </span>
                          </div>

                          {branch.workingHours && (
                            <div className="flex items-center gap-1.5">
                              <Clock3 className="size-3.5 shrink-0 text-muted-foreground" />
                              <span>{branch.workingHours}</span>
                            </div>
                          )}

                          {(branch.phone || branch.email) && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-muted-foreground">
                              {branch.phone && (
                                <span className="inline-flex items-center gap-1">
                                  <Phone className="size-3" /> {branch.phone}
                                </span>
                              )}
                              {branch.email && (
                                <span className="inline-flex items-center gap-1">
                                  <Mail className="size-3" /> {branch.email}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Подвал карточки: счетчик кабинетов */}
                      <div className="border-t border-border/50 pt-2.5 mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>Прикреплённые кабинеты:</span>
                        <span className="font-semibold text-foreground">
                          {branch.resourceCount ?? 0} ресурсов
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 4. ВКЛАДКА: РАСПИСАНИЕ И ВРЕМЯ */}
      {activeTab === "schedule" && (
        <div className="space-y-6">
          <Card className="border-border/60 shadow-xs">
            <CardHeader className="pb-4">
              <CardTitle className="text-base font-semibold">Региональный часовой пояс</CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                Часовой пояс определяет точное время визитов в расписании, электронных медкартах и кассовых сменах.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-muted/20 border border-border/60">
                <div className="space-y-1.5 flex-1 max-w-md">
                  <Label htmlFor="clinic-timezone" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                    Часовой пояс РФ
                  </Label>
                  <Select
                    value={profile.timezone}
                    onValueChange={(v) => v && setProfile({ ...profile, timezone: v })}
                  >
                    <SelectTrigger id="clinic-timezone" className="w-full font-medium bg-background">
                      <SelectValue>
                        {currentZoneMeta ? `${currentZoneMeta[1]} (${currentZoneMeta[2]})` : profile.timezone}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {zones.map(([id, label, offset]) => (
                        <SelectItem key={id} value={id}>
                          <div className="flex items-center justify-between gap-4 w-full">
                            <span>{label}</span>
                            <span className="text-xs font-mono text-muted-foreground">{offset}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center gap-3 px-4 py-2.5 rounded-lg bg-background border border-border/70 shadow-xs self-start sm:self-end">
                  <div className="relative flex size-2 shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                    <span className="relative inline-flex rounded-full size-2 bg-emerald-500" />
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-base font-bold text-foreground tracking-tight">
                        {currentTime || "--:--:--"}
                      </span>
                      <span className="text-[10px] font-mono font-medium text-muted-foreground">
                        {currentZoneMeta ? currentZoneMeta[2] : "UTC"}
                      </span>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {currentDate || "Синхронизация..."}
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Параметры календаря */}
          <Card className="border-border/60 shadow-xs">
            <CardHeader className="pb-4">
              <CardTitle className="text-base font-semibold">Поведение сетки календаря</CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                Автоматическое освобождение слотов и визуальная индикация карточек записей.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="divide-y divide-border/60 rounded-xl border border-border/60 bg-card overflow-hidden">
                {/* Переключатель 1 */}
                <div className="flex items-center justify-between p-4 gap-4 hover:bg-muted/20 transition-colors">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="auto-cancel-switch"
                      className="cursor-pointer text-sm font-medium text-foreground block"
                    >
                      Автоматическая отмена при отказе
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Предлагать отменить приём и освободить слот врача, если статус звонка/подтверждения изменён на «Отказ».
                    </p>
                  </div>
                  <Switch
                    id="auto-cancel-switch"
                    checked={profile.autoCancel}
                    onCheckedChange={(v) => setProfile({ ...profile, autoCancel: v })}
                  />
                </div>

                {/* Переключатель 2 */}
                <div className="flex items-center justify-between p-4 gap-4 hover:bg-muted/20 transition-colors">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="indicators-switch"
                      className="cursor-pointer text-sm font-medium text-foreground block"
                    >
                      Индикаторы подтверждения связи
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Отображать аккуратные маркеры статуса подтверждения визита на карточках в сетке расписания.
                    </p>
                  </div>
                  <Switch
                    id="indicators-switch"
                    checked={profile.showIndicators}
                    onCheckedChange={(v) => setProfile({ ...profile, showIndicators: v })}
                  />
                </div>

                {/* Переключатель 3 */}
                <div className="flex items-center justify-between p-4 gap-4 hover:bg-muted/20 transition-colors">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="color-by-reason-switch"
                      className="cursor-pointer text-sm font-medium text-foreground block"
                    >
                      Раскрашивать записи по цвету причины
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Применять пастельный акцентный цвет причины приёма к карточке записи в сетке расписания.
                    </p>
                  </div>
                  <Switch
                    id="color-by-reason-switch"
                    checked={profile.colorByReason}
                    onCheckedChange={(v) => setProfile({ ...profile, colorByReason: v })}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ПЛАВАЮЩАЯ ПАНЕЛЬ СОХРАНЕНИЯ (Floating Save Bar) */}
      {isDirty && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-2xl rounded-2xl border border-border/80 bg-background/95 p-3.5 shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <div className="flex items-center gap-2 min-w-0">
            <span className="size-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
            <span className="text-xs sm:text-sm font-medium text-foreground truncate">
              Есть несохранённые параметры клиники
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={resetChanges}
              disabled={saving}
              className="h-8 px-3 text-xs"
            >
              <RotateCcw className="size-3.5 mr-1" /> Сбросить
            </Button>
            <Button
              size="sm"
              onClick={saveClinicSettings}
              disabled={saving}
              className="h-8 px-4 text-xs font-semibold shadow-xs"
            >
              {saving ? (
                <>
                  <Loader2 className="size-3.5 mr-1 animate-spin" /> Сохраняем...
                </>
              ) : (
                <>
                  <Save className="size-3.5 mr-1" /> Сохранить
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* МОДАЛЬНОЕ ОКНО: ФИЛИАЛ */}
      <Dialog open={branchDialogOpen} onOpenChange={setBranchDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingBranch ? "Изменить параметры филиала" : "Новый филиал клиники"}
            </DialogTitle>
            <DialogDescription>
              Филиал используется в расписании врачей, складе медикаментов, стационаре и печатных счетах.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3.5 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="branch-name" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Название филиала *
              </Label>
              <Input
                id="branch-name"
                value={branchForm.name}
                onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                placeholder="Центральный филиал"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="branch-city" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Город
                </Label>
                <Input
                  id="branch-city"
                  value={branchForm.city}
                  onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })}
                  placeholder="Москва"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="branch-hours" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Часы работы
                </Label>
                <Input
                  id="branch-hours"
                  value={branchForm.workingHours}
                  onChange={(e) => setBranchForm({ ...branchForm, workingHours: e.target.value })}
                  placeholder="09:00 – 21:00 / Круглосуточно"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="branch-address" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Фактический адрес
              </Label>
              <Input
                id="branch-address"
                value={branchForm.address}
                onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                placeholder="ул. Ленина, д. 24, корп. 1"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="branch-phone" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Телефон филиала
                </Label>
                <Input
                  id="branch-phone"
                  value={branchForm.phone}
                  onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })}
                  placeholder="+7 (495) 123-45-67"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="branch-email" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Email филиала
                </Label>
                <Input
                  id="branch-email"
                  type="email"
                  value={branchForm.email}
                  onChange={(e) => setBranchForm({ ...branchForm, email: e.target.value })}
                  placeholder="branch@clinic.ru"
                />
              </div>
            </div>

            <div className="rounded-lg border p-3 flex items-center justify-between gap-3 bg-muted/20">
              <div className="space-y-0.5">
                <Label htmlFor="branch-primary" className="text-xs font-medium cursor-pointer">
                  Основной филиал клиники
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Предлагается первым по умолчанию при создании записей и смен.
                </p>
              </div>
              <Switch
                id="branch-primary"
                checked={branchForm.isPrimary}
                onCheckedChange={(v) => setBranchForm({ ...branchForm, isPrimary: v })}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBranchDialogOpen(false)}
              disabled={branchBusy}
            >
              Отмена
            </Button>
            <Button type="button" onClick={saveBranch} disabled={branchBusy}>
              {branchBusy ? <Loader2 className="size-4 animate-spin mr-1" /> : null}
              {editingBranch ? "Сохранить изменения" : "Добавить филиал"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ДИАЛОГ ДЕАКТИВАЦИИ ФИЛИАЛА */}
      <Dialog
        open={Boolean(deactivatingBranch)}
        onOpenChange={(open) => !open && setDeactivatingBranch(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Деактивировать филиал {deactivatingBranch?.name}?</DialogTitle>
            <DialogDescription>
              Филиал будет скрыт из создания новых приемов и смен. Исторические документы, медицинские карты и чеки останутся в базе данных.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="deactivation-reason" className="text-xs font-medium text-foreground">
              Причина архивирования (необязательно)
            </Label>
            <Textarea
              id="deactivation-reason"
              value={deactivationReason}
              onChange={(e) => setDeactivationReason(e.target.value)}
              placeholder="Ремонт помещения, закрытие локации..."
              rows={3}
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setDeactivatingBranch(null)}
              disabled={branchBusy}
            >
              Отмена
            </Button>
            <Button
              variant="destructive"
              disabled={branchBusy}
              onClick={() =>
                deactivatingBranch &&
                void updateBranchStatus(deactivatingBranch, "deactivated", deactivationReason)
              }
            >
              {branchBusy ? <Loader2 className="size-4 animate-spin mr-1" /> : null}
              Подтвердить архивирование
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
