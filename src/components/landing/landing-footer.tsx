import React from "react";

export const LandingFooter: React.FC = () => {
  return (
    <footer className="border-t border-black/[0.06] dark:border-white/[0.06] bg-white dark:bg-zinc-950 text-zinc-600 dark:text-zinc-400 pt-12 pb-6 lg:pt-16 lg:pb-8">
      <div className="mx-auto w-[95%] max-w-[1800px] px-2 sm:px-4 lg:px-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 lg:gap-12 mb-12">
          {/* Колонка 1: Бренд */}
          <div className="md:col-span-1">
            <div className="flex items-center gap-2 mb-3">
              <img src="/favicon.svg" alt="Heew" className="size-6 object-contain" />
              <span className="text-base font-bold text-zinc-900 dark:text-white">
                Heew CRM
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Современная ветеринарная CRM с защищенным клиническим ядром, партионным
              складом и заботливым личным кабинетом владельца.
            </p>
          </div>

          {/* Колонка 2: Платформа */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-white mb-3">
              Подсистемы
            </h4>
            <ul className="space-y-2 text-xs">
              <li>
                <a href="#features" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Клинический протокол SOAP
                </a>
              </li>
              <li>
                <a href="#features" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Партионный склад FEFO
                </a>
              </li>
              <li>
                <a href="#features" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Касса 54-ФЗ и СБП QR
                </a>
              </li>
              <li>
                <a href="#features" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Кабинет владельца
                </a>
              </li>
              <li>
                <a href="#features" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Лабораторный обмен и API
                </a>
              </li>
            </ul>
          </div>

          {/* Колонка 3: Клиникам */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-white mb-3">
              Клиникам
            </h4>
            <ul className="space-y-2 text-xs">
              <li>
                <a href="#roles" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Ролевые сценарии
                </a>
              </li>
              <li>
                <a href="#pricing" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Тарифы и планы
                </a>
              </li>
              <li>
                <a href="#metrics" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                  Безопасность и изоляция данных
                </a>
              </li>
            </ul>
          </div>

          {/* Колонка 4: Защита и владение данными */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-white mb-3">
              Владение данными
            </h4>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed mb-3">
              Вся база данных клиники на 100% принадлежит вам. Полная изоляция контуров,
              регулярные шифрованные резервные копии и экспорт архива в 1 клик.
            </p>
            <a
              href="https://status.heew.ru"
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 border border-black/[0.04] dark:border-white/[0.06] transition-colors hover:bg-zinc-200 dark:hover:bg-zinc-800"
            >
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span>Все сервисы активны</span>
            </a>
          </div>
        </div>

        <div className="pt-8 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-400">
          <p>© 2026 Heew CRM. Все права защищены.</p>
          <p>Разработано для практикующих ветеринарных врачей.</p>
        </div>
      </div>
    </footer>
  );
};
