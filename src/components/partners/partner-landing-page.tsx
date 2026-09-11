import React, { useState } from "react";
import {
  Building2,
  Phone,
  MessageSquare,
  Globe,
  Mail,
  Lock,
  ArrowRight,
  Loader2,
  CheckCircle2,
  Coins,
  Code2,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context";
import { cn } from "@/lib/utils";

interface PartnerLandingPageProps {
  initialMode?: "apply" | "login";
}

export const PartnerLandingPage: React.FC<PartnerLandingPageProps> = ({
  initialMode = "apply",
}) => {
  const { login, refreshSession } = useAuth();
  const [mode, setMode] = useState<"apply" | "login">(initialMode);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Поля формы заявки
  const [companyName, setCompanyName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactMessenger, setContactMessenger] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [integrationGoals, setIntegrationGoals] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Поля формы входа
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();
    const cleanCompanyName = companyName.trim();
    const cleanPhone = contactPhone.trim();
    const cleanMessenger = contactMessenger.trim();
    const cleanWebsite = websiteUrl.trim();
    const cleanGoals = integrationGoals.trim();

    if (!cleanEmail || !cleanEmail.includes("@")) {
      toast.error("Укажите корректный контактный email");
      return;
    }
    if (!cleanPassword || cleanPassword.length < 6) {
      toast.error("Пароль должен содержать не менее 6 символов");
      return;
    }
    if (!cleanCompanyName) {
      toast.error("Укажите название компании или имя разработчика");
      return;
    }
    if (!cleanPhone) {
      toast.error("Укажите контактный номер телефона");
      return;
    }
    if (!cleanMessenger) {
      toast.error("Укажите Telegram или VK для оперативной связи");
      return;
    }
    if (!cleanGoals) {
      toast.error("Опишите планируемые интеграции или сценарии использования API");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/partner/apply-public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPassword,
          companyName: cleanCompanyName,
          contactPhone: cleanPhone,
          contactMessenger: cleanMessenger,
          websiteUrl: cleanWebsite,
          integrationGoals: cleanGoals,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Не удалось отправить заявку");
        setIsSubmitting(false);
        return;
      }

      toast.success("Заявка успешно принята. Открываем партнёрский кабинет...");
      await refreshSession();
    } catch {
      toast.error("Ошибка сети при отправке заявки");
      setIsSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginIdentifier.trim() || !loginPassword.trim()) {
      toast.error("Введите email или телефон и пароль");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await login(loginIdentifier.trim(), loginPassword.trim());
      if (result.status === "failed") {
        setIsSubmitting(false);
      }
    } catch {
      toast.error("Ошибка при выполнении входа");
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fafaf9] dark:bg-zinc-950 text-zinc-900 dark:text-zinc-50 flex flex-col selection:bg-zinc-900 selection:text-white dark:selection:bg-zinc-100 dark:selection:text-zinc-900">
      {/* Строгая, чистая шапка */}
      <header className="border-b border-zinc-200/80 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-sm sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <a href="/" className="flex items-center gap-2">
              <img src="/favicon.svg" alt="Heew" className="size-6" />
              <span className="font-bold text-base tracking-tight text-zinc-900 dark:text-zinc-50">Heew</span>
            </a>
            <span className="h-4 w-px bg-zinc-200 dark:bg-zinc-800" />
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              <span>Партнёрская программа</span>
              <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">
                B2B
              </span>
            </div>
          </div>

          <div>
            {mode === "apply" ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMode("login")}
                className="h-8 text-xs font-medium border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Войти в кабинет
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMode("apply")}
                className="h-8 text-xs font-medium border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Подать заявку
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Единственный содержательный экран */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 py-10 lg:py-14">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
          
          {/* Левая колонка: ясное бизнес-предложение и реальный расчёт вознаграждения */}
          <div className="lg:col-span-6 space-y-6 pt-1">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-zinc-100 dark:bg-zinc-800/90 border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                <span>Для разработчиков, агентств и интеграторов</span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 leading-[1.2]">
                Подключайте ветеринарные клиники и получайте 20% с каждой оплаты
              </h1>

              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Heew — CRM-система для клинического учёта, расписания и финансов ветеринарных клиник. Мы предоставляем открытый API для интеграций и делимся фиксированной долей выручки за каждую привлечённую организацию.
              </p>
            </div>

            {/* Три ключевых условия программы */}
            <div className="space-y-4 pt-2">
              <div className="flex items-start gap-3">
                <Coins className="size-4 text-zinc-700 dark:text-zinc-300 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Бессрочное начисление 20%</div>
                  <div className="text-xs text-zinc-500 mt-0.5 leading-relaxed">Выплаты производятся с каждой регулярной оплаты подписки всё время, пока подключённая клиника пользуется Heew.</div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Code2 className="size-4 text-zinc-700 dark:text-zinc-300 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Открытый API OAuth 2.0</div>
                  <div className="text-xs text-zinc-500 mt-0.5 leading-relaxed">Client Credentials, безопасный доступ к пациентам, записям и выставленным счетам для создания сервисов и чат-ботов.</div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <ShieldCheck className="size-4 text-zinc-700 dark:text-zinc-300 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Прямая модерация за 1–2 дня</div>
                  <div className="text-xs text-zinc-500 mt-0.5 leading-relaxed">Каждая анкета рассматривается администрацией платформы для безопасного допуска к API.</div>
                </div>
              </div>
            </div>
          </div>

          {/* Правая колонка: строгая деловая форма */}
          <div className="lg:col-span-6 w-full max-w-md mx-auto lg:ml-auto">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 sm:p-7 shadow-xs">
              
              {/* Переключатель вкладок формы */}
              <div className="grid grid-cols-2 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-xs font-medium mb-5">
                <button
                  type="button"
                  onClick={() => setMode("apply")}
                  className={cn(
                    "py-1.5 rounded-md transition-all text-center",
                    mode === "apply"
                      ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-2xs font-semibold"
                      : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                  )}
                >
                  Подать заявку
                </button>
                <button
                  type="button"
                  onClick={() => setMode("login")}
                  className={cn(
                    "py-1.5 rounded-md transition-all text-center",
                    mode === "login"
                      ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-2xs font-semibold"
                      : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                  )}
                >
                  Войти в кабинет
                </button>
              </div>

              {mode === "apply" ? (
                <form onSubmit={handleApply} className="space-y-3.5">
                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <Building2 className="size-3 text-zinc-400" />
                      <span>Название компании или имя</span>
                    </Label>
                    <Input
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Например, PetPay или ИП Иванов"
                      required
                      className="h-9 text-xs border-zinc-300 dark:border-zinc-700"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                        <Phone className="size-3 text-zinc-400" />
                        <span>Телефон</span>
                      </Label>
                      <Input
                        type="tel"
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        placeholder="+7 (999) 000-00-00"
                        required
                        className="h-9 text-xs border-zinc-300 dark:border-zinc-700"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                        <MessageSquare className="size-3 text-zinc-400" />
                        <span>Telegram или VK</span>
                      </Label>
                      <Input
                        value={contactMessenger}
                        onChange={(e) => setContactMessenger(e.target.value)}
                        placeholder="@username"
                        required
                        className="h-9 text-xs border-zinc-300 dark:border-zinc-700"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Globe className="size-3 text-zinc-400" />
                        <span>Сайт или портфолио</span>
                      </span>
                      <span className="text-[10px] text-zinc-400 font-normal">необязательно</span>
                    </Label>
                    <Input
                      type="url"
                      value={websiteUrl}
                      onChange={(e) => setWebsiteUrl(e.target.value)}
                      placeholder="https://..."
                      className="h-9 text-xs border-zinc-300 dark:border-zinc-700"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Планируемые интеграции
                    </Label>
                    <Textarea
                      value={integrationGoals}
                      onChange={(e) => setIntegrationGoals(e.target.value)}
                      placeholder="Какие сервисы или сценарии планируете подключить?"
                      required
                      rows={2}
                      className="text-xs resize-none min-h-[58px] border-zinc-300 dark:border-zinc-700"
                    />
                  </div>

                  <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3 space-y-2.5">
                    <div className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
                      Создание учётной записи
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                          <Mail className="size-3 text-zinc-400" />
                          <span>Email</span>
                        </Label>
                        <Input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="partner@example.com"
                          required
                          className="h-9 text-xs border-zinc-300 dark:border-zinc-700"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                          <Lock className="size-3 text-zinc-400" />
                          <span>Пароль</span>
                        </Label>
                        <Input
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Мин. 6 символов"
                          required
                          className="h-9 text-xs border-zinc-300 dark:border-zinc-700"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 space-y-2.5">
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full h-10 text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-900 transition-colors"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                          <span>Отправка заявки...</span>
                        </>
                      ) : (
                        <>
                          <span>Отправить заявку на рассмотрение</span>
                          <ArrowRight className="size-3.5 ml-1.5" />
                        </>
                      )}
                    </Button>
                    <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                      <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Кабинет создаётся сразу для онлайн-проверки статуса.</span>
                    </div>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <Mail className="size-3 text-zinc-400" />
                      <span>Email или телефон</span>
                    </Label>
                    <Input
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      placeholder="partner@example.com"
                      required
                      className="h-9 text-xs border-zinc-300 dark:border-zinc-700"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <Lock className="size-3 text-zinc-400" />
                      <span>Пароль</span>
                    </Label>
                    <Input
                      type="password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Ваш пароль"
                      required
                      className="h-9 text-xs border-zinc-300 dark:border-zinc-700"
                    />
                  </div>

                  <div className="pt-2">
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full h-10 text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-900 transition-colors"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                          <span>Проверяем данные...</span>
                        </>
                      ) : (
                        <span>Войти в партнёрский кабинет</span>
                      )}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
