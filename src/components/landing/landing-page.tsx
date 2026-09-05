import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ArrowRight,
  Boxes,
  Calculator,
  Check,
  Clock,
  CreditCard,
  Download,
  HeartHandshake,
  HelpCircle,
  PawPrint,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
} from "lucide-react";

interface LandingPageProps {
  onLoginClick: () => void;
  onRegisterClick: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onLoginClick, onRegisterClick }) => {
  // Калькулятор экономии
  const [doctorsCount, setDoctorsCount] = useState<number>(4);
  const [assistantsCount, setAssistantsCount] = useState<number>(3);
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "yearly">("yearly");

  // Расчет тарифа Heew по числу врачей
  const recommendedPlan = useMemo(() => {
    if (doctorsCount <= 2) {
      return {
        code: "solo",
        name: "Кабинет / Соло",
        monthly: 1490,
        yearlyMonthly: 1110,
        maxDoctors: 2,
      };
    }
    if (doctorsCount <= 6) {
      return {
        code: "clinic",
        name: "Клиника",
        monthly: 3990,
        yearlyMonthly: 2990,
        maxDoctors: 6,
      };
    }
    if (doctorsCount <= 15) {
      return {
        code: "hospital",
        name: "Госпиталь",
        monthly: 7990,
        yearlyMonthly: 5990,
        maxDoctors: 15,
      };
    }
    return {
      code: "network",
      name: "Сеть клиник",
      monthly: 14900,
      yearlyMonthly: 11170,
      maxDoctors: "Безлимит",
    };
  }, [doctorsCount]);

  // Расчет стоимости конкурентов (в среднем 750 руб./место за каждого сотрудника)
  const totalStaff = doctorsCount + assistantsCount;
  const competitorMonthlyCost = totalStaff * 750;
  const heewMonthlyCost = billingPeriod === "yearly" ? recommendedPlan.yearlyMonthly : recommendedPlan.monthly;
  const monthlySavings = Math.max(0, competitorMonthlyCost - heewMonthlyCost);
  const yearlySavings = monthlySavings * 12;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col selection:bg-primary/20">
      {/* 1. ВЕРХНЯЯ ПАНЕЛЬ НАВИГАЦИИ */}
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="container mx-auto flex h-16 items-center justify-between px-4 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <PawPrint className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-lg leading-tight tracking-tight">Heew CRM</span>
              <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono">Veterinary Platform</span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-muted-foreground">
            <a href="#features" className="hover:text-foreground transition-colors">Возможности</a>
            <a href="#calculator" className="hover:text-foreground transition-colors">Калькулятор выгоды</a>
            <a href="#plans" className="hover:text-foreground transition-colors">Тарифы</a>
            <a href="#guarantees" className="hover:text-foreground transition-colors">Гарантии</a>
            <a href="#faq" className="hover:text-foreground transition-colors">FAQ</a>
          </nav>

          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={onLoginClick} className="font-medium text-xs sm:text-sm">
              Вход для клиник
            </Button>
            <Button size="sm" onClick={onRegisterClick} className="font-medium text-xs sm:text-sm shadow-sm">
              Попробовать 60 дней
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </header>

      {/* 2. HERO СЕКЦИЯ */}
      <section className="relative overflow-hidden pt-12 pb-20 md:pt-20 md:pb-28 border-b bg-gradient-to-b from-muted/40 to-background">
        <div className="container mx-auto px-4 sm:px-8 text-center max-w-4xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border bg-background/80 text-xs font-semibold text-muted-foreground mb-6 shadow-sm">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            <span>60 дней полного доступа бесплатно</span>
            <span className="text-muted-foreground/40">•</span>
            <span>Без привязки карты</span>
          </div>

          <h1 className="text-3xl sm:text-5xl md:text-6xl font-extrabold tracking-tight leading-[1.15] mb-6">
            Специализированная ветеринарная CRM <br className="hidden sm:inline" />
            <span className="text-primary underline decoration-primary/30 decoration-wavy underline-offset-8">
              без налога на ассистентов
            </span>
          </h1>

          <p className="text-base sm:text-xl text-muted-foreground max-w-2xl mx-auto mb-10 leading-relaxed">
            В 5 раз быстрее устаревших программ. Протоколы SOAP, партионный учет FEFO, 54-ФЗ,
            личный кабинет владельца с дневником питомца и AI-ассистент врача.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-12">
            <Button size="lg" onClick={onRegisterClick} className="w-full sm:w-auto h-12 px-8 text-base font-bold shadow-md">
              Начать бесплатный тест (60 дней)
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <Button size="lg" variant="outline" asChild className="w-full sm:w-auto h-12 px-6 text-base font-medium">
              <a href="#calculator">
                <Calculator className="mr-2 h-4 w-4 text-primary" />
                Рассчитать экономию
              </a>
            </Button>
          </div>

          {/* Быстрые факты */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-left border rounded-xl p-4 bg-background/50 shadow-sm max-w-3xl mx-auto">
            <div className="border-r last:border-r-0 pr-3">
              <div className="text-xs text-muted-foreground font-medium">Прием в ЭМК</div>
              <div className="text-lg font-bold text-foreground mt-0.5">90 секунд</div>
            </div>
            <div className="border-r last:border-r-0 pr-3">
              <div className="text-xs text-muted-foreground font-medium">Ассистенты / Админы</div>
              <div className="text-lg font-bold text-primary mt-0.5">0 руб. всегда</div>
            </div>
            <div className="border-r last:border-r-0 pr-3">
              <div className="text-xs text-muted-foreground font-medium">Перенос базы</div>
              <div className="text-lg font-bold text-foreground mt-0.5">За 24 часа</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-medium">Вендор-лок</div>
              <div className="text-lg font-bold text-foreground mt-0.5">0% (Архив в 1 клик)</div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. ИНТЕРАКТИВНЫЙ КАЛЬКУЛЯТОР ВЫГОДЫ */}
      <section id="calculator" className="py-16 md:py-24 border-b bg-muted/20">
        <div className="container mx-auto px-4 sm:px-8 max-w-5xl">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-3">
              Калькулятор экономии: Сколько вы переплачиваете?
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground">
              В классических ветеринарных CRM вы платите за каждое рабочее место (включая ассистентов и санитаров).
              В Heew CRM тарифицируются только практикующие врачи.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Ползунки */}
            <Card className="lg:col-span-7 flex flex-col justify-between shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg font-bold flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-primary" />
                  Параметры вашей клиники
                </CardTitle>
                <CardDescription>
                  Укажите число врачей на смене и вспомогательного персонала
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Врачи */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-sm font-semibold flex items-center gap-1.5">
                      <Stethoscope className="h-4 w-4 text-primary" />
                      Врачи на приеме (ведут пациентов):
                    </label>
                    <span className="font-mono font-bold text-base px-2.5 py-0.5 rounded bg-muted">
                      {doctorsCount} {doctorsCount === 1 ? "врач" : doctorsCount < 5 ? "врача" : "врачей"}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="25"
                    value={doctorsCount}
                    onChange={(e) => setDoctorsCount(Number(e.target.value))}
                    className="w-full h-2 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                  />
                  <div className="flex justify-between text-[11px] text-muted-foreground font-mono">
                    <span>1 врач</span>
                    <span>10 врачей</span>
                    <span>25 врачей</span>
                  </div>
                </div>

                {/* Вспомогательный персонал */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-sm font-semibold flex items-center gap-1.5">
                      <Users className="h-4 w-4 text-muted-foreground" />
                      Ассистенты, регистраторы, санитары:
                    </label>
                    <span className="font-mono font-bold text-base px-2.5 py-0.5 rounded bg-muted">
                      {assistantsCount} чел.
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="30"
                    value={assistantsCount}
                    onChange={(e) => setAssistantsCount(Number(e.target.value))}
                    className="w-full h-2 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                  />
                  <div className="flex justify-between text-[11px] text-muted-foreground font-mono">
                    <span>0 чел.</span>
                    <span>15 чел.</span>
                    <span>30 чел.</span>
                  </div>
                  <p className="text-xs text-primary font-medium mt-1">
                    [INFO] В Heew эти сотрудники работают абсолютно бесплатно без ограничений по количеству.
                  </p>
                </div>

                {/* Переключатель периода */}
                <div className="pt-2 border-t">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Период подписки:
                    </span>
                    <div className="inline-flex rounded-lg border bg-muted p-0.5 text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => setBillingPeriod("monthly")}
                        className={`px-3 py-1 rounded-md transition-all ${
                          billingPeriod === "monthly" ? "bg-background text-foreground shadow-sm font-bold" : "text-muted-foreground"
                        }`}
                      >
                        Помесячно
                      </button>
                      <button
                        type="button"
                        onClick={() => setBillingPeriod("yearly")}
                        className={`px-3 py-1 rounded-md transition-all ${
                          billingPeriod === "yearly" ? "bg-background text-primary shadow-sm font-bold" : "text-muted-foreground"
                        }`}
                      >
                        За год (-25%)
                      </button>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Итоговый результат сравнения */}
            <Card className="lg:col-span-5 flex flex-col justify-between border-primary/40 bg-gradient-to-br from-primary/5 via-background to-primary/10 shadow-sm">
              <CardHeader>
                <div className="text-xs font-bold uppercase tracking-wider text-primary font-mono">
                  Результат сравнения
                </div>
                <CardTitle className="text-xl font-bold">
                  Подходящий тариф: {recommendedPlan.name}
                </CardTitle>
                <CardDescription>
                  Включает до {recommendedPlan.maxDoctors} врачей и безлимит персонала
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="flex justify-between items-center py-2 border-b">
                  <span className="text-sm text-muted-foreground">В других CRM (за {totalStaff} мест):</span>
                  <span className="text-base font-bold text-destructive font-mono">
                    ~{competitorMonthlyCost.toLocaleString("ru-RU")} ₽/мес.
                  </span>
                </div>

                <div className="flex justify-between items-center py-2 border-b">
                  <span className="text-sm font-semibold">В Heew CRM:</span>
                  <span className="text-xl font-extrabold text-primary font-mono">
                    {heewMonthlyCost.toLocaleString("ru-RU")} ₽/мес.
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-primary/10 border border-primary/20 text-center">
                  <div className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">
                    Чистая экономия вашей клиники:
                  </div>
                  <div className="text-3xl font-black text-primary font-mono mt-1">
                    +{yearlySavings.toLocaleString("ru-RU")} ₽
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">в год чистой выгоды</div>
                </div>
              </CardContent>

              <CardFooter>
                <Button className="w-full font-bold h-11 shadow-sm" onClick={onRegisterClick}>
                  Зафиксировать выгоду на 60 дней
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </CardFooter>
            </Card>
          </div>
        </div>
      </section>

      {/* 4. КЛЮЧЕВЫЕ ВОЗМОЖНОСТИ (6 СТОЛПОВ) */}
      <section id="features" className="py-16 md:py-24 border-b">
        <div className="container mx-auto px-4 sm:px-8 max-w-6xl">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-3">
              Все, что нужно современной ветеринарной клинике
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground">
              Каждый модуль спроектирован по стандартам доказательной ветеринарной медицины и проверен на практике.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {/* 1. ЭМК и SOAP */}
            <Card className="hover:border-primary/50 transition-colors shadow-sm">
              <CardHeader>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary mb-2">
                  <Stethoscope className="h-5 w-5" />
                </div>
                <CardTitle className="text-base font-bold">SOAP-прием за 90 секунд</CardTitle>
                <CardDescription>
                  Международный стандарт структурирования истории болезни (Субъективно, Объективно, Диагноз, План).
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1.5">
                <div>• Автоконтроль витальных норм (Т, ЧСС, ЧДД) для кошек и собак.</div>
                <div>• Встроенный классификатор диагнозов и шаблоны осмотров.</div>
                <div>• Печать листа назначений владельцу в 1 клик.</div>
              </CardContent>
            </Card>

            {/* 2. Склад FEFO */}
            <Card className="hover:border-primary/50 transition-colors shadow-sm">
              <CardHeader>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary mb-2">
                  <Boxes className="h-5 w-5" />
                </div>
                <CardTitle className="text-base font-bold">Склад FEFO и автосписания</CardTitle>
                <CardDescription>
                  Партионный учет с контролем серий, закупочных цен и сроков годности.
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1.5">
                <div>• Коэффициенты пересчета (флакон 100 мл → списание в 1 мл).</div>
                <div>• Технологические карты (Service Recipes): списание шприцев и вакцин при закрытии приема.</div>
                <div>• Слепая инвентаризация и сличительная ведомость.</div>
              </CardContent>
            </Card>

            {/* 3. Финансы 54-ФЗ */}
            <Card className="hover:border-primary/50 transition-colors shadow-sm">
              <CardHeader>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary mb-2">
                  <CreditCard className="h-5 w-5" />
                </div>
                <CardTitle className="text-base font-bold">Касса 54-ФЗ и фискализация</CardTitle>
                <CardDescription>
                  Полное соответствие закону о применении ККТ и фискальным форматам ФФД 1.2.
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1.5">
                <div>• Кассовые смены, X- и Z-отчеты с защитой от смен длиннее 24 часов.</div>
                <div>• Сплит-оплата: нал + карта + СБП + депозит клиента.</div>
                <div>• Частичные возвраты по чеку и неизменяемый регистр операций.</div>
              </CardContent>
            </Card>

            {/* 4. Личный кабинет B2C */}
            <Card className="hover:border-primary/50 transition-colors shadow-sm">
              <CardHeader>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary mb-2">
                  <PawPrint className="h-5 w-5" />
                </div>
                <CardTitle className="text-base font-bold">Портал клиента & Дневник</CardTitle>
                <CardDescription>
                  Современный B2C-кабинет для владельцев животных с онлайн-записью.
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1.5">
                <div>• Дневник здоровья: владелец отмечает температуру и симптомы дома.</div>
                <div>• Фотодинамика швов и высыпаний в реальном времени лечащему врачу.</div>
                <div>• Цифровой ветеринарный паспорт и выписки по приёмам.</div>
              </CardContent>
            </Card>

            {/* 5. AI Copilot */}
            <Card className="hover:border-primary/50 transition-colors shadow-sm">
              <CardHeader>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary mb-2">
                  <Sparkles className="h-5 w-5" />
                </div>
                <CardTitle className="text-base font-bold">AI Copilot врача</CardTitle>
                <CardDescription>
                  Клинический ассистент с обязательным правилом Human Approval Gate.
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1.5">
                <div>• Преобразование сырого текста жалоб в академический SOAP.</div>
                <div>• Проверка фармакологической совместимости препаратов.</div>
                <div>• ИИ не может сохранить запись без личной подписи врача.</div>
              </CardContent>
            </Card>

            {/* 6. Нет вендор-лока */}
            <Card className="hover:border-primary/50 transition-colors shadow-sm">
              <CardHeader>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary mb-2">
                  <Download className="h-5 w-5" />
                </div>
                <CardTitle className="text-base font-bold">100% Владение данными</CardTitle>
                <CardDescription>
                  Никаких скрытых блокировок. Ваши данные принадлежат только вашей клинике.
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1.5">
                <div>• Скачивание полного архива клиники (БД + снимки) в 1 клик.</div>
                <div>• Шифрованные резервные копии HEEW_BAK_V1 каждые несколько часов.</div>
                <div>• Соответствие 152-ФЗ и Приказу РКН № 179. Серверы в РФ.</div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* 5. ТАРИФНАЯ СЕТКА */}
      <section id="plans" className="py-16 md:py-24 border-b bg-muted/20">
        <div className="container mx-auto px-4 sm:px-8 max-w-6xl">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-3">
              Прозрачные тарифы без скрытых доплат
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground">
              Все тарифы включают 60 дней бесплатного пробного периода. Персонал без ограничений.
            </p>

            <div className="inline-flex rounded-lg border bg-muted p-1 text-xs font-medium mt-6">
              <button
                type="button"
                onClick={() => setBillingPeriod("monthly")}
                className={`px-4 py-1.5 rounded-md transition-all ${
                  billingPeriod === "monthly" ? "bg-background text-foreground shadow-sm font-bold" : "text-muted-foreground"
                }`}
              >
                Оплата помесячно
              </button>
              <button
                type="button"
                onClick={() => setBillingPeriod("yearly")}
                className={`px-4 py-1.5 rounded-md transition-all flex items-center gap-1.5 ${
                  billingPeriod === "yearly" ? "bg-background text-primary shadow-sm font-bold" : "text-muted-foreground"
                }`}
              >
                Оплата за год
                <span className="rounded bg-primary/20 text-primary px-1.5 py-0.5 text-[10px] font-bold">
                  Скидка 25%
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* Тариф Соло */}
            <Card className="flex flex-col justify-between shadow-sm">
              <CardHeader>
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground font-mono">
                  Для частной практики
                </div>
                <CardTitle className="text-lg font-bold">Кабинет / Соло</CardTitle>
                <div className="mt-3">
                  <span className="text-2xl font-black font-mono">
                    {billingPeriod === "yearly" ? "1 110" : "1 490"} ₽
                  </span>
                  <span className="text-xs text-muted-foreground"> / месяц</span>
                </div>
                <CardDescription className="text-xs mt-1">
                  {billingPeriod === "yearly" ? "13 320 ₽ при оплате за год" : "Оплата каждый месяц"}
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs space-y-2 border-t pt-4">
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span><strong>До 2 врачей</strong> на приеме</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>1 филиал</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Безлимит ассистентов</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>ЭМК и протокол SOAP</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Касса 54-ФЗ и чеки</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>5 ГБ хранилище снимков</span>
                </div>
              </CardContent>
              <CardFooter className="pt-2">
                <Button variant="outline" className="w-full text-xs font-semibold" onClick={onRegisterClick}>
                  Выбрать Кабинет
                </Button>
              </CardFooter>
            </Card>

            {/* Тариф Клиника (Флагман) */}
            <Card className="flex flex-col justify-between border-primary shadow-md relative bg-background">
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground text-[10px] font-bold uppercase tracking-wider px-3 py-0.5 rounded-full shadow-sm">
                Популярный выбор
              </div>
              <CardHeader>
                <div className="text-xs font-bold uppercase tracking-wider text-primary font-mono">
                  Стандартная клиника
                </div>
                <CardTitle className="text-lg font-bold">Клиника</CardTitle>
                <div className="mt-3">
                  <span className="text-3xl font-black text-primary font-mono">
                    {billingPeriod === "yearly" ? "2 990" : "3 990"} ₽
                  </span>
                  <span className="text-xs text-muted-foreground"> / месяц</span>
                </div>
                <CardDescription className="text-xs mt-1">
                  {billingPeriod === "yearly" ? "35 880 ₽ при оплате за год" : "Оплата каждый месяц"}
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs space-y-2 border-t pt-4">
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span><strong>До 6 врачей</strong> на приеме</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>До 2 филиалов</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Безлимит ассистентов/админов</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Склад FEFO + автосписания</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Расчет сдельной зарплаты (ФОТ)</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Портал клиента с дневником</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>30 ГБ хранилище снимков</span>
                </div>
              </CardContent>
              <CardFooter className="pt-2">
                <Button className="w-full text-xs font-bold shadow-sm" onClick={onRegisterClick}>
                  Тестировать 60 дней
                </Button>
              </CardFooter>
            </Card>

            {/* Тариф Госпиталь */}
            <Card className="flex flex-col justify-between shadow-sm">
              <CardHeader>
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground font-mono">
                  Многопрофильный центр
                </div>
                <CardTitle className="text-lg font-bold">Госпиталь</CardTitle>
                <div className="mt-3">
                  <span className="text-2xl font-black font-mono">
                    {billingPeriod === "yearly" ? "5 990" : "7 990"} ₽
                  </span>
                  <span className="text-xs text-muted-foreground"> / месяц</span>
                </div>
                <CardDescription className="text-xs mt-1">
                  {billingPeriod === "yearly" ? "71 880 ₽ при оплате за год" : "Оплата каждый месяц"}
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs space-y-2 border-t pt-4">
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span><strong>До 15 врачей</strong> на приеме</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>До 5 филиалов</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Стационар, ОРИТ, хирургия</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Сплит-ФОТ за операции</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>AI Copilot (2 000 запр./мес)</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>150 ГБ хранилище снимков</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Приоритетная линия SRE 24/7</span>
                </div>
              </CardContent>
              <CardFooter className="pt-2">
                <Button variant="outline" className="w-full text-xs font-semibold" onClick={onRegisterClick}>
                  Выбрать Госпиталь
                </Button>
              </CardFooter>
            </Card>

            {/* Тариф Сеть */}
            <Card className="flex flex-col justify-between shadow-sm">
              <CardHeader>
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground font-mono">
                  Филиальные сети
                </div>
                <CardTitle className="text-lg font-bold">Сеть клиник</CardTitle>
                <div className="mt-3">
                  <span className="text-2xl font-black font-mono">
                    {billingPeriod === "yearly" ? "11 170" : "14 900"} ₽
                  </span>
                  <span className="text-xs text-muted-foreground"> / месяц</span>
                </div>
                <CardDescription className="text-xs mt-1">
                  {billingPeriod === "yearly" ? "134 040 ₽ при оплате за год" : "Оплата каждый месяц"}
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs space-y-2 border-t pt-4">
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span><strong>Неограниченно врачей</strong></span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Неограниченно филиалов</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Централизованный склад сети</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Консолидированная отчетность</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>500+ ГБ хранилище снимков</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>Выделенный SLA 99.9%</span>
                </div>
              </CardContent>
              <CardFooter className="pt-2">
                <Button variant="outline" className="w-full text-xs font-semibold" onClick={onRegisterClick}>
                  Выбрать Сеть
                </Button>
              </CardFooter>
            </Card>
          </div>
        </div>
      </section>

      {/* 6. ПЯТЬ ГАРАНТИЙ ДОВЕРИЯ */}
      <section id="guarantees" className="py-16 md:py-24 border-b">
        <div className="container mx-auto px-4 sm:px-8 max-w-5xl">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-3">
              Почему переходить в Heew безопасно
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground">
              Мы понимаем, что вы дорожите базой пациентов и боитесь простоев. Мы зафиксировали 5 юридических гарантий.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-xl border bg-background shadow-sm flex gap-4 items-start">
              <div className="p-2.5 rounded-lg bg-primary/10 text-primary shrink-0 mt-0.5">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm mb-1">60 дней честного триала без карты</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Не 14 дней, а полноценные 2 месяца. Вы успеете спокойно перенести данные, провести сотни приемов и обучить врачей без стресса.
                </p>
              </div>
            </div>

            <div className="p-5 rounded-xl border bg-background shadow-sm flex gap-4 items-start">
              <div className="p-2.5 rounded-lg bg-primary/10 text-primary shrink-0 mt-0.5">
                <RefreshCw className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm mb-1">Бесплатный перенос базы за 24 часа</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Наш инженер бесплатно выгрузит и сопоставит ваших клиентов, питомцев, услуги и остатки из Vetmanager или Excel без остановки работы клиники.
                </p>
              </div>
            </div>

            <div className="p-5 rounded-xl border bg-background shadow-sm flex gap-4 items-start">
              <div className="p-2.5 rounded-lg bg-primary/10 text-primary shrink-0 mt-0.5">
                <HeartHandshake className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm mb-1">100% Возврат средств в первые 90 дней</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Если после оплаты вы решите, что программа вам не подходит — мы вернем 100% денег по первому запросу без скрытых удержаний.
                </p>
              </div>
            </div>

            <div className="p-5 rounded-xl border bg-background shadow-sm flex gap-4 items-start">
              <div className="p-2.5 rounded-lg bg-primary/10 text-primary shrink-0 mt-0.5">
                <Download className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm mb-1">Никакого вендор-лока (Portable Data)</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Вы в любой момент можете выгрузить полную структуру базы данных (JSON, SQLite, PDF-протоколы) одной кнопкой в настройках клиники.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. FAQ */}
      <section id="faq" className="py-16 md:py-24 border-b bg-muted/20">
        <div className="container mx-auto px-4 sm:px-8 max-w-3xl">
          <div className="text-center mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-3">
              Часто задаваемые вопросы
            </h2>
          </div>

          <div className="space-y-4 text-left">
            <div className="p-4 rounded-xl border bg-background shadow-sm">
              <h3 className="font-bold text-sm mb-1.5 flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-primary" />
                Как устроен перенос из Vetmanager или 1С?
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Вы делаете стандартную выгрузку базы (Excel / CSV) либо передаете дамп нашему инженеру. Мы проверяем целостность связей «Клиент — Питомец», загружаем номенклатуру и справочник услуг. Перенос обычно занимает от 2 до 24 часов.
              </p>
            </div>

            <div className="p-4 rounded-xl border bg-background shadow-sm">
              <h3 className="font-bold text-sm mb-1.5 flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-primary" />
                Действительно ли ассистенты и администраторы бесплатны?
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Да. В тарифных лимитах учитываются только сотрудники, ведущие врачебный клинический прием. Регистраторы, ассистенты, санитары, лаборанты и бухгалтеры подключаются бесплатно и без ограничений.
              </p>
            </div>

            <div className="p-4 rounded-xl border bg-background shadow-sm">
              <h3 className="font-bold text-sm mb-1.5 flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-primary" />
                Что произойдет по истечении 60 дней пробного периода?
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Система уведомит вас за 7 дней. Если вы не захотите продлевать подписку, ваши данные никуда не пропадут: вы сможете скачать полный архив базы. Мы никогда не блокируем доступ без предупреждения.
              </p>
            </div>

            <div className="p-4 rounded-xl border bg-background shadow-sm">
              <h3 className="font-bold text-sm mb-1.5 flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-primary" />
                Где физически хранятся данные клиники?
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Серверы и базы данных размещены в защищенных дата-центрах на территории Российской Федерации в строгом соответствии с Федеральным законом № 152-ФЗ «О персональных данных».
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 8. ФИНАЛЬНЫЙ CTA БЛОК */}
      <section className="py-16 md:py-20 bg-primary text-primary-foreground text-center">
        <div className="container mx-auto px-4 sm:px-8 max-w-3xl">
          <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight mb-4">
            Готовы ускорить работу клиники в 5 раз?
          </h2>
          <p className="text-sm sm:text-base opacity-90 mb-8 max-w-xl mx-auto">
            Подключите 60 дней полного доступа прямо сейчас. Регистрация занимает ровно 1 минуту.
          </p>
          <Button
            size="lg"
            variant="secondary"
            onClick={onRegisterClick}
            className="h-12 px-8 text-base font-bold shadow-lg text-primary bg-background hover:bg-background/90"
          >
            Создать клинику бесплатно (60 дней)
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </section>

      {/* 9. ПОДВАЛ */}
      <footer className="border-t py-8 bg-background text-xs text-muted-foreground">
        <div className="container mx-auto px-4 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <PawPrint className="h-4 w-4 text-primary" />
            <span className="font-bold text-foreground">Heew CRM</span>
            <span>© 2026. Платформа автоматизации ветеринарных клиник.</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="/offer" className="hover:text-foreground">Публичная оферта</a>
            <a href="/privacy" className="hover:text-foreground">Политика 152-ФЗ</a>
            <button type="button" onClick={onLoginClick} className="hover:text-foreground font-semibold">
              Вход в кабинет
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
