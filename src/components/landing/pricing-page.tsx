import React, { useState, useEffect } from "react";
import { Check, Sparkles, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { LandingNavbar } from "@/components/landing/landing-navbar";
import { LandingFooter } from "@/components/landing/landing-footer";

interface PricingPageProps {
  onLoginClick?: () => void;
  onRegisterClick: () => void;
  onDemoLoginClick?: () => void;
}

interface DynamicPlan {
  id: string;
  code: string;
  name: string;
  description: string;
  priceMonthlyRub: number;
  priceYearlyRub: number;
  monthlyEquivalentYearly: number;
  limits?: {
    max_active_doctors?: number;
    max_branches?: number;
    max_storage_mb?: number;
    max_ai_requests_per_month?: number;
    has_inpatient?: number | boolean;
    has_payroll?: number | boolean;
    has_service_recipes?: number | boolean;
    has_branded_portal?: number | boolean;
    has_support_priority?: number | boolean;
  };
  features?: Record<string, boolean>;
  trialDays?: number;
  trial_days?: number;
}

function formatTrialDays(days: number): string {
  if (days <= 0) return "";
  const mod10 = days % 10;
  const mod100 = days % 100;
  if (mod100 >= 11 && mod100 <= 19) {
    return `${days} дней`;
  }
  if (mod10 === 1) {
    return `${days} день`;
  }
  if (mod10 >= 2 && mod10 <= 4) {
    return `${days} дня`;
  }
  return `${days} дней`;
}

const STATIC_FALLBACK_PLANS = [
  {
    id: "solo",
    code: "solo",
    name: "Кабинет",
    target: "Для частнопрактикующих врачей и процедурных кабинетов",
    monthlyPrice: 1490,
    yearlyPrice: 1110,
    badge: null,
    features: [
      "До 2 ветеринарных врачей",
      "Бесплатные ассистенты и администраторы",
      "Электронная медкарта и шаблоны приёмов",
      "Расписание приемов и онлайн-запись",
      "Картотека пациентов и история вакцинаций",
      "Базовая касса и выписка счетов",
    ],
    popular: false,
  },
  {
    id: "clinic",
    code: "clinic",
    name: "Клиника",
    target: "Флагманский тариф для стандартной ветеринарной клиники",
    monthlyPrice: 3990,
    yearlyPrice: 2990,
    badge: "Выбор клиник",
    features: [
      "До 6 ветеринарных врачей, 2 филиала",
      "Бесплатные ассистенты и администраторы",
      "Складской учёт и контролируемые списания",
      "Счета, оплаты и кассовые смены",
      "Личный кабинет владельца питомца",
      "Расчёт сдельной зарплаты врачей (ФОТ)",
      "Управление расписанием и повторными визитами",
    ],
    popular: true,
  },
  {
    id: "hospital",
    code: "hospital",
    name: "Госпиталь",
    target: "Для стационаров, хирургических центров и клиник 24/7",
    monthlyPrice: 7990,
    yearlyPrice: 5990,
    badge: null,
    features: [
      "До 15 ветеринарных врачей, 5 филиалов",
      "Бесплатные ассистенты и администраторы",
      "Круглосуточный стационар и листы назначений",
      "Хирургический блок и анестезиологическая карта",
      "Лабораторные направления и результаты исследований",
      "Расширенная финансовая аналитика и ФОТ",
      "Приоритетная линия технической поддержки",
    ],
    popular: false,
  },
  {
    id: "network",
    code: "network",
    name: "Сеть клиник",
    target: "Для сетевых ветеринарных холдингов с централизованным складом",
    monthlyPrice: 14900,
    yearlyPrice: 11170,
    badge: null,
    features: [
      "Неограниченно врачей и филиалов",
      "Единый централизованный склад и перемещения",
      "Круглосуточный стационар и хирургический блок",
      "Централизованное управление сетью клиник",
      "Приоритетная техническая поддержка",
      "Единые процессы и аналитика по филиалам",
    ],
    popular: false,
  },
];

export const PricingPage: React.FC<PricingPageProps> = ({
  onLoginClick = () => { window.location.href = "/login"; },
  onRegisterClick,
  onDemoLoginClick,
}) => {
  const [isYearly, setIsYearly] = useState<boolean>(true);
  const [dynamicPlans, setDynamicPlans] = useState<DynamicPlan[]>([]);

  useEffect(() => {
    let isMounted = true;
    fetch("/api/platform/plans")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (isMounted && data?.plans && Array.isArray(data.plans) && data.plans.length > 0) {
          setDynamicPlans(data.plans);
        }
      })
      .catch(() => {
        // Fallback остаётся активным
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const plansToRender = (dynamicPlans.length > 0
    ? dynamicPlans.map((dp) => {
        const fallback = STATIC_FALLBACK_PLANS.find((f) => f.code === dp.code);
        const docsLimit = dp.limits?.max_active_doctors;
        const branchesLimit = dp.limits?.max_branches;
        const storageGb = dp.limits?.max_storage_mb ? Math.round(dp.limits.max_storage_mb / 1024) : 10;
        const aiRequests = dp.limits?.max_ai_requests_per_month;

        const dynamicFeaturesList: string[] = [];

        if (docsLimit && docsLimit > 0) {
          dynamicFeaturesList.push(`До ${docsLimit} практикующих врачей`);
        } else if (docsLimit === -1) {
          dynamicFeaturesList.push("Неограниченно практикующих врачей");
        }

        dynamicFeaturesList.push("Бесплатные ассистенты и администраторы");

        if (branchesLimit && branchesLimit > 1) {
          dynamicFeaturesList.push(`До ${branchesLimit} филиалов клиники`);
        } else if (branchesLimit === -1) {
          dynamicFeaturesList.push("Неограниченно филиалов и баз");
        } else {
          dynamicFeaturesList.push("1 филиал клиники");
        }

        if (dp.features?.inpatient) {
          dynamicFeaturesList.push("Круглосуточный стационар и назначения");
        }
        if (dp.features?.payroll) {
          dynamicFeaturesList.push("Расчёт сдельной зарплаты врачей (ФОТ)");
        }
        if (dp.features?.service_recipes) {
          dynamicFeaturesList.push("Складской учёт и контролируемые списания");
        }
        if (dp.features?.owner_portal) {
          dynamicFeaturesList.push("Личный кабинет владельца питомца");
        }
        if (dp.features?.ai_copilot) {
          dynamicFeaturesList.push(
            aiRequests && aiRequests > 0
              ? `AI-помощник врачей (${aiRequests.toLocaleString("ru-RU")} зап./мес.)`
              : "AI-помощник заполнения медкарты"
          );
        }
        if (dp.features?.telephony) {
          dynamicFeaturesList.push("Интеграция IP-телефонии");
        }
        if (dp.features?.external_labs) {
          dynamicFeaturesList.push("Внутренний лабораторный контур");
        }

        dynamicFeaturesList.push(`Хранилище снимков и файлов: ${storageGb} ГБ`);

        const planTrialDays = dp.trialDays !== undefined ? dp.trialDays : (dp.trial_days !== undefined ? dp.trial_days : 60);

        return {
          id: dp.code || dp.id,
          name: dp.name,
          target: dp.description || fallback?.target || "",
          monthlyPrice: dp.priceMonthlyRub,
          yearlyPrice: dp.monthlyEquivalentYearly || Math.round(dp.priceYearlyRub / 12),
          yearlyTotal: dp.priceYearlyRub,
          badge: fallback?.badge || (dp.code === "clinic" ? "Выбор клиник" : null),
          features: dynamicFeaturesList,
          popular: fallback?.popular || dp.code === "clinic",
          trialDays: planTrialDays,
        };
      })
    : STATIC_FALLBACK_PLANS.map((p) => ({
        ...p,
        yearlyTotal: p.yearlyPrice * 12,
        trialDays: 60,
      }))
  );

  const maxTrialDays = plansToRender.reduce((max, p) => Math.max(max, p.trialDays ?? 0), 0);
  const trialDaysText = maxTrialDays > 0 ? formatTrialDays(maxTrialDays) : "";

  return (
    <div className="min-h-screen bg-white text-zinc-900 flex flex-col antialiased selection:bg-indigo-500/20">
      <LandingNavbar
        onLoginClick={onLoginClick}
        onRegisterClick={onRegisterClick}
        onDemoLoginClick={onDemoLoginClick}
      />

      <main className="flex-1 py-16 sm:py-24 bg-white">
        <div className="public-container">
          <div className="mx-auto max-w-3xl text-center mb-12">
            <p className="text-xs font-semibold text-zinc-500 mb-3">
              Честная стоимость
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-zinc-900 sm:text-5xl">
              Прозрачные тарифы без скрытых доплат
            </h1>
            <p className="mt-4 text-base sm:text-lg text-zinc-600">
              Никакой подушной платы за ассистентов или администраторов.
              {maxTrialDays > 0
                ? ` Тестируйте любой тариф ${trialDaysText} бесплатно без привязки банковской карты.`
                : " Подключайте клинику без скрытых платежей и переплат за персонал."}
            </p>

            {/* Переключатель Месяц / Год */}
            <div className="mt-8 inline-flex items-center gap-3 p-1.5 rounded-2xl bg-zinc-100 border border-black/[0.04]">
              <button
                type="button"
                onClick={() => setIsYearly(false)}
                className={cn(
                  "rounded-xl px-4 py-2 text-xs sm:text-sm font-medium transition-all cursor-pointer",
                  !isYearly
                    ? "bg-white text-zinc-900 shadow-xs font-semibold"
                    : "text-zinc-600 hover:text-zinc-900",
                )}
              >
                Ежемесячно
              </button>
              <button
                type="button"
                onClick={() => setIsYearly(true)}
                className={cn(
                  "flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs sm:text-sm font-medium transition-all cursor-pointer",
                  isYearly
                    ? "bg-white text-zinc-900 shadow-xs font-semibold"
                    : "text-zinc-600 hover:text-zinc-900",
                )}
              >
                <span>За год</span>
                <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  -25%
                </span>
              </button>
            </div>
          </div>

          {/* Сетка тарифов */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch">
            {plansToRender.map((plan) => {
              const price = isYearly ? plan.yearlyPrice : plan.monthlyPrice;
              const buttonText = (plan.trialDays ?? 0) > 0
                ? `Попробовать ${formatTrialDays(plan.trialDays!)}`
                : "Выбрать тариф";

              return (
                <div
                  key={plan.id}
                  className={cn(
                    "relative rounded-3xl p-6 sm:p-8 flex flex-col justify-between transition-all",
                    plan.popular
                      ? "bg-white border-2 border-zinc-900 shadow-xl lg:-translate-y-2"
                      : "bg-white border border-black/[0.08] shadow-xs hover:border-black/20",
                  )}
                >
                  {plan.badge && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 text-white px-3.5 py-1 text-xs font-bold shadow-md">
                        <Sparkles className="size-3.5 text-amber-400" />
                        {plan.badge}
                      </span>
                    </div>
                  )}

                  <div>
                    <h3 className="text-xl font-bold text-zinc-900">
                      {plan.name}
                    </h3>
                    <p className="mt-1 text-xs text-zinc-500 min-h-[32px]">
                      {plan.target}
                    </p>

                    <div className="mt-6 flex items-baseline gap-1">
                      <span className="text-4xl font-extrabold text-zinc-900 tabular-nums tracking-tight">
                        {price.toLocaleString("ru-RU")} ₽
                      </span>
                      <span className="text-xs font-semibold text-zinc-400">
                        / месяц
                      </span>
                    </div>
                    {isYearly && (
                      <p className="text-[11px] text-emerald-600 font-medium mt-1">
                        Оплата за год: {plan.yearlyTotal.toLocaleString("ru-RU")} ₽
                      </p>
                    )}

                    <div className="mt-8 pt-6 border-t border-black/[0.06] space-y-3">
                      <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                        В тариф включено:
                      </p>
                      {plan.features.map((feature, idx) => (
                        <div key={idx} className="flex items-start gap-2.5 text-xs text-zinc-700 font-medium">
                          <Check className="size-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{feature}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-8 pt-6">
                    <Button
                      onClick={onRegisterClick}
                      className={cn(
                        "w-full h-11 rounded-xl text-xs sm:text-sm font-medium gap-1.5 cursor-pointer",
                        plan.popular
                          ? "bg-zinc-900 text-white hover:bg-zinc-800 shadow-md"
                          : "bg-zinc-100 text-zinc-900 hover:bg-zinc-200",
                      )}
                    >
                      {buttonText}
                      <ArrowRight className="size-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
};
