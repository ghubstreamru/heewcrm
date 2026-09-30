import React from "react";
import type { LucideIcon } from "lucide-react";
import { LANDING_TOKENS } from "./landing-tokens";

// --------------------------------------------------------------------------
// 1. SectionIntro: иерархия заголовков согласно разделу 14.3
// --------------------------------------------------------------------------

export interface SectionIntroProps {
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "center" | "left";
  className?: string;
  badge?: string;
  action?: React.ReactNode;
}

export const SectionIntro: React.FC<SectionIntroProps> = ({
  eyebrow,
  title,
  description,
  align = "center",
  className = "",
  badge,
  action,
}) => {
  const isCenter = align === "center";

  return (
    <div
      className={`relative ${LANDING_TOKENS.introGap} ${
        isCenter ? "text-center mx-auto max-w-[820px]" : "max-w-[720px]"
      } ${className}`}
    >
      <div className={`flex items-center gap-2.5 ${isCenter ? "justify-center" : "justify-start"} mb-3 sm:mb-4`}>
        {eyebrow && (
          <span className="text-xs sm:text-sm font-semibold tracking-[0.06em] uppercase text-[#5B36E8]">
            {eyebrow}
          </span>
        )}
        {badge && (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#F0EDFF] text-[#5B36E8] border border-[#5B36E8]/15">
            {badge}
          </span>
        )}
      </div>

      <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-bold leading-[1.08] tracking-[-0.035em] text-[#172B4D]">
        {title}
      </h2>

      {description && (
        <p className="mt-4 sm:mt-5 text-base sm:text-lg lg:text-[19px] leading-relaxed text-[#44546F] max-w-[680px] mx-auto">
          {description}
        </p>
      )}

      {action && <div className="mt-6 flex items-center gap-3">{action}</div>}
    </div>
  );
};

// --------------------------------------------------------------------------
// 2. StatusPill: строгий B2B индикатор статуса (Zero-Emoji, чистый текст)
// --------------------------------------------------------------------------

export interface StatusPillProps {
  label: string;
  variant?: "success" | "warning" | "danger" | "info" | "neutral" | "violet";
  icon?: LucideIcon;
  size?: "sm" | "md";
  className?: string;
}

export const StatusPill: React.FC<StatusPillProps> = ({
  label,
  variant = "neutral",
  icon: Icon,
  size = "sm",
  className = "",
}) => {
  const variantStyles = {
    success: "bg-[#E6F8F2] text-[#0D9488] border-[#0D9488]/20",
    warning: "bg-[#FFF6E5] text-[#D97706] border-[#D97706]/25",
    danger: "bg-[#FDECEC] text-[#DC2626] border-[#DC2626]/20",
    info: "bg-[#EBF5FF] text-[#0284C7] border-[#0284C7]/20",
    neutral: "bg-[#F1F2F4] text-[#44546F] border-black/[0.08]",
    violet: "bg-[#F0EDFF] text-[#5B36E8] border-[#5B36E8]/20",
  };

  const dotColors = {
    success: "bg-[#0D9488]",
    warning: "bg-[#D97706]",
    danger: "bg-[#DC2626]",
    info: "bg-[#0284C7]",
    neutral: "bg-[#626F86]",
    violet: "bg-[#5B36E8]",
  };

  const sizeStyles = size === "sm" ? "px-2.5 py-0.5 text-xs" : "px-3 py-1 text-xs sm:text-sm";

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium rounded-full border ${variantStyles[variant]} ${sizeStyles} ${className}`}
    >
      {Icon ? (
        <Icon className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
      ) : (
        <span className={`size-1.5 rounded-full shrink-0 ${dotColors[variant]}`} aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
};

// --------------------------------------------------------------------------
// 3. ProductStage: внешняя сцена-холст для демонстрации продуктов
// --------------------------------------------------------------------------

export interface ProductStageProps {
  children: React.ReactNode;
  theme?: "light" | "muted" | "dark" | "gradient";
  demoMeta?: string;
  className?: string;
  interactiveNote?: string;
}

export const ProductStage: React.FC<ProductStageProps> = ({
  children,
  theme = "muted",
  demoMeta = "Демо-контур Heew · филиал «Центр»",
  className = "",
  interactiveNote,
}) => {
  const themeStyles = {
    light: "bg-white border-black/[0.08]",
    muted: "bg-[#F7F8FA] border-black/[0.06]",
    dark: "bg-[#101318] text-white border-white/[0.08]",
    gradient: "bg-gradient-to-b from-[#F4F5F7] via-[#F8F9FB] to-white border-black/[0.06]",
  };

  return (
    <div
      className={`relative overflow-hidden border ${themeStyles[theme]} ${LANDING_TOKENS.radius.stage} ${LANDING_TOKENS.shadows.stage} ${className}`}
    >
      {/* Мета-строка демо-данных (строго один раз на сцену согласно 14.5) */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-black/[0.05] dark:border-white/[0.06] bg-black/[0.02] dark:bg-white/[0.02] text-xs text-[#626F86] dark:text-zinc-400">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-[#0D9488]" aria-hidden="true" />
          <span className="font-medium">{demoMeta}</span>
        </div>
        {interactiveNote && (
          <span className="hidden sm:inline-block text-[11px] text-[#758195] dark:text-zinc-500">
            {interactiveNote}
          </span>
        )}
      </div>

      {/* Основной холст сцены */}
      <div className="p-4 sm:p-6 lg:p-8">{children}</div>
    </div>
  );
};

// --------------------------------------------------------------------------
// 4. ProductWindow: аккуратное рабочее окно / карточка рабочего места
// --------------------------------------------------------------------------

export interface ProductWindowProps {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  icon?: LucideIcon;
  actions?: React.ReactNode;
  children: React.ReactNode;
  elevation?: "flat" | "elevated" | "floating";
  className?: string;
  headerClassName?: string;
}

export const ProductWindow: React.FC<ProductWindowProps> = ({
  title,
  subtitle,
  badge,
  icon: Icon,
  actions,
  children,
  elevation = "elevated",
  className = "",
  headerClassName = "",
}) => {
  const elevationStyles = {
    flat: "border border-black/[0.08] bg-white",
    elevated: `border border-black/[0.08] bg-white ${LANDING_TOKENS.shadows.panel}`,
    floating: `border border-black/[0.10] bg-white ${LANDING_TOKENS.shadows.floating}`,
  };

  return (
    <div
      className={`overflow-hidden rounded-xl sm:rounded-2xl transition-all duration-200 ${elevationStyles[elevation]} ${className}`}
    >
      {/* Шапка окна рабочего места */}
      <div
        className={`flex items-center justify-between gap-3 px-4 py-3 sm:px-5 sm:py-3.5 border-b border-black/[0.06] bg-[#FAFBFC] ${headerClassName}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {Icon && (
            <div className="flex size-7 items-center justify-center rounded-lg bg-white border border-black/[0.08] text-[#5B36E8] shrink-0">
              <Icon className="size-4" strokeWidth={1.8} aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-xs sm:text-sm font-semibold text-[#172B4D] truncate">{title}</h3>
              {badge}
            </div>
            {subtitle && <p className="text-[11px] sm:text-xs text-[#626F86] truncate">{subtitle}</p>}
          </div>
        </div>

        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>

      {/* Внутреннее содержимое окна */}
      <div className="p-4 sm:p-5 text-sm text-[#172B4D]">{children}</div>
    </div>
  );
};

// --------------------------------------------------------------------------
// 5. ProductCrop: вырезка и контейнер реального фрагмента интерфейса
// --------------------------------------------------------------------------

export interface ProductCropProps {
  src?: string;
  alt?: string;
  children?: React.ReactNode;
  aspect?: "wide" | "video" | "square" | "portrait" | "auto";
  focusArea?: "top" | "center" | "bottom";
  className?: string;
}

export const ProductCrop: React.FC<ProductCropProps> = ({
  src,
  alt = "Фрагмент интерфейса Heew CRM",
  children,
  aspect = "video",
  focusArea = "top",
  className = "",
}) => {
  const aspectStyles = {
    wide: "aspect-[21/9]",
    video: "aspect-[16/10]",
    square: "aspect-square",
    portrait: "aspect-[3/4]",
    auto: "",
  };

  const focusStyles = {
    top: "object-top",
    center: "object-center",
    bottom: "object-bottom",
  };

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-black/[0.08] bg-white ${aspectStyles[aspect]} ${className}`}
    >
      {src ? (
        <img
          src={src}
          alt={alt}
          className={`w-full h-full object-cover ${focusStyles[focusArea]}`}
          loading="lazy"
          decoding="async"
        />
      ) : (
        children
      )}
    </div>
  );
};

// --------------------------------------------------------------------------
// 6. Callout: выноска-пояснение к конкретной детали интерфейса
// --------------------------------------------------------------------------

export interface CalloutProps {
  step?: number | string;
  title: string;
  text: string;
  tone?: "violet" | "teal" | "amber" | "blue";
  className?: string;
}

export const Callout: React.FC<CalloutProps> = ({
  step,
  title,
  text,
  tone = "violet",
  className = "",
}) => {
  const toneStyles = {
    violet: {
      bullet: "bg-[#5B36E8] text-white",
      border: "border-[#5B36E8]/20",
      bg: "bg-[#FBFBFF]",
    },
    teal: {
      bullet: "bg-[#0D9488] text-white",
      border: "border-[#0D9488]/20",
      bg: "bg-[#F8FCFB]",
    },
    amber: {
      bullet: "bg-[#D97706] text-white",
      border: "border-[#D97706]/20",
      bg: "bg-[#FFFDF9]",
    },
    blue: {
      bullet: "bg-[#0284C7] text-white",
      border: "border-[#0284C7]/20",
      bg: "bg-[#F7FAFD]",
    },
  };

  const current = toneStyles[tone];

  return (
    <div
      className={`flex items-start gap-3 p-3.5 sm:p-4 rounded-xl border ${current.border} ${current.bg} ${className}`}
    >
      {step !== undefined && (
        <span
          className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${current.bullet}`}
        >
          {step}
        </span>
      )}
      <div>
        <h4 className="text-xs sm:text-sm font-semibold text-[#172B4D]">{title}</h4>
        <p className="mt-1 text-xs sm:text-[13px] leading-relaxed text-[#44546F]">{text}</p>
      </div>
    </div>
  );
};

// --------------------------------------------------------------------------
// 7. FlowConnector: стрелка-связка между этапами сквозного сценария
// --------------------------------------------------------------------------

export interface FlowConnectorProps {
  direction?: "horizontal" | "vertical";
  label?: string;
  className?: string;
}

export const FlowConnector: React.FC<FlowConnectorProps> = ({
  direction = "horizontal",
  label,
  className = "",
}) => {
  if (direction === "vertical") {
    return (
      <div className={`flex flex-col items-center py-2 ${className}`} aria-hidden="true">
        <div className="w-0.5 h-6 bg-[#091E42]/15" />
        {label && <span className="my-1 text-[11px] font-medium text-[#626F86]">{label}</span>}
        <svg className="size-3 text-[#091E42]/40" fill="currentColor" viewBox="0 0 12 12">
          <path d="M6 9L2 5h8z" />
        </svg>
      </div>
    );
  }

  return (
    <div className={`hidden lg:flex items-center gap-1 px-2 ${className}`} aria-hidden="true">
      <div className="h-0.5 w-6 bg-[#091E42]/15" />
      {label && <span className="mx-1 text-[11px] font-medium text-[#626F86] whitespace-nowrap">{label}</span>}
      <svg className="size-3 text-[#091E42]/40 shrink-0" fill="currentColor" viewBox="0 0 12 12">
        <path d="M9 6L5 2v8z" />
      </svg>
    </div>
  );
};
