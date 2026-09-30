import React, { useEffect } from 'react';
import dogImage from '@/assets/404.png';
import { LandingNavbar } from '@/components/landing/landing-navbar';
import { LandingFooter } from '@/components/landing/landing-footer';

interface NotFoundPageProps {
  onGoHome?: () => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onGoHome }) => {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = '404 — Страница не найдена | Heew';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const handleHomeClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onGoHome) {
      e.preventDefault();
      onGoHome();
    }
  };

  return (
    <div className="min-h-screen bg-white text-zinc-900 flex flex-col antialiased selection:bg-teal-500/20">
      {/* Верхний навбар */}
      <LandingNavbar
        onLoginClick={() => {
          window.location.href = '/login';
        }}
        onRegisterClick={() => {
          window.location.href = '/login?register=true';
        }}
      />

      {/* Основной контент страницы 404 */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-4 sm:py-6 md:py-8 text-center select-none relative overflow-hidden">
        <div className="w-full max-w-2xl mx-auto flex flex-col items-center">
          {/* Блок с фоновыми цифрами 404 и собакой по центру */}
          <div className="relative flex items-center justify-center w-full max-w-[540px] h-[220px] sm:h-[260px] md:h-[290px] mb-3 sm:mb-4">
            {/* Большие цифры 404 на заднем плане за собакой */}
            <span
              className="absolute inset-0 flex items-center justify-center font-black tracking-tight select-none pointer-events-none text-zinc-200/80 text-[150px] sm:text-[210px] md:text-[260px] lg:text-[290px] leading-none z-0"
              aria-hidden="true"
            >
              404
            </span>

            {/* Собака по центру на переднем плане с плавным растворением нижнего края */}
            <img
              src={dogImage}
              alt="Страница не найдена"
              className="relative z-10 w-52 sm:w-64 md:w-72 lg:w-76 max-w-full h-auto object-contain pointer-events-none"
              style={{
                maskImage: 'linear-gradient(to bottom, black 70%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(to bottom, black 70%, transparent 100%)',
              }}
              loading="eager"
            />
          </div>

          {/* Текст под собакой */}
          <p className="text-zinc-600 text-sm sm:text-base leading-relaxed max-w-lg mb-4 sm:mb-5 px-4 font-normal">
            Данной страницы не существует. Если вы уверены что она должна быть, создайте обращение в техническую поддержку.
          </p>

          {/* Синяя кнопка «Вернуться на главную» */}
          <a
            href="/"
            onClick={handleHomeClick}
            className="inline-flex items-center justify-center px-8 sm:px-9 py-3 sm:py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-semibold text-sm sm:text-base shadow-md hover:shadow-lg transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            Вернуться на главную
          </a>
        </div>
      </main>

      {/* Подвал страницы */}
      <LandingFooter />
    </div>
  );
};

export default NotFoundPage;
