import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CustomSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  dot?: string;
}

interface PopupPosition {
  top: number;
  left: number;
  width: number;
  openUpward: boolean;
  maxHeight: number;
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
  className,
  triggerClassName,
  ariaLabel,
  size = "default",
}: {
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  ariaLabel?: string;
  size?: "sm" | "default";
}) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [pos, setPos] = useState<PopupPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);

  const allOptions = useMemo<CustomSelectOption[]>(
    () => (placeholder !== undefined ? [{ value: "", label: placeholder }, ...options] : options),
    [placeholder, options],
  );

  const selected = allOptions.find((opt) => opt.value === value);
  const displayLabel = selected ? selected.label : placeholder ?? "";
  const isPlaceholder = !value && placeholder !== undefined;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const spaceBelow = viewportHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const desiredHeight = Math.min(264, Math.max(44, allOptions.length * 34 + 10));
    const openUpward = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(264, openUpward ? spaceAbove : spaceBelow));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8));

    setPos({
      top: openUpward ? rect.top - 4 : rect.bottom + 4,
      left,
      width: rect.width,
      openUpward,
      maxHeight,
    });
  }, [allOptions.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const currentIdx = allOptions.findIndex((o) => o.value === value);
    setHighlightedIndex(currentIdx >= 0 ? currentIdx : 0);

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popupRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setHighlightedIndex((prev) => {
          for (let i = 1; i <= allOptions.length; i += 1) {
            const next = (prev + i) % allOptions.length;
            if (!allOptions[next]?.disabled) return next;
          }
          return prev;
        });
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setHighlightedIndex((prev) => {
          for (let i = 1; i <= allOptions.length; i += 1) {
            const next = (prev - i + allOptions.length) % allOptions.length;
            if (!allOptions[next]?.disabled) return next;
          }
          return prev;
        });
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        const active = allOptions[highlightedIndex];
        if (active && !active.disabled) {
          event.preventDefault();
          onChange(active.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    const onScrollOrResize = () => updatePosition();

    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, allOptions, value, highlightedIndex, onChange, updatePosition]);

  return (
    <div className={cn("relative inline-flex w-full items-center", className)}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={cn(
          "flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#E4E7EC] bg-white px-3 text-left text-[13px] text-[#111318] transition-colors outline-none hover:border-[#CFD5DF] focus-visible:border-[#111318] focus-visible:ring-2 focus-visible:ring-[#111318]/10 disabled:cursor-not-allowed disabled:bg-[#F9FAFB] disabled:text-[#868C98]",
          size === "sm" ? "h-8 text-[12.5px]" : "h-[34px]",
          open && "border-[#111318] ring-2 ring-[#111318]/10",
          triggerClassName,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {selected?.dot && (
            <span className={cn("size-1.5 shrink-0 rounded-full", selected.dot)} />
          )}
          <span className={cn("truncate", isPlaceholder && "text-[#868C98]")}>
            {displayLabel}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-[#868C98] transition-transform duration-150",
            open && "rotate-180 text-[#111318]",
          )}
        />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={popupRef}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: "fixed",
              top: pos.openUpward ? undefined : pos.top,
              bottom: pos.openUpward ? window.innerHeight - pos.top : undefined,
              left: pos.left,
              minWidth: pos.width,
              maxWidth: Math.min(440, window.innerWidth - 16),
              maxHeight: pos.maxHeight,
            }}
            className="z-[120] overflow-y-auto rounded-[10px] border border-[#E4E7EC] bg-white p-1 text-[#111318] shadow-[0_8px_24px_-4px_rgba(17,19,24,0.12)]"
          >
            {allOptions.length === 0 ? (
              <div className="px-2.5 py-2 text-[12.5px] text-[#868C98]">
                Нет доступных вариантов
              </div>
            ) : (
              allOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => {
                      if (opt.disabled) return;
                      onChange(opt.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors outline-none disabled:cursor-not-allowed disabled:opacity-45",
                      isSelected
                        ? "bg-[#E6F4F2]/70 font-medium text-[#0F766E]"
                        : isHighlighted
                          ? "bg-[#F6F7F8] text-[#111318]"
                          : "text-[#111318] hover:bg-[#F6F7F8]",
                      opt.value === "" && !isSelected && "text-[#868C98]",
                    )}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      {opt.dot && (
                        <span className={cn("size-1.5 shrink-0 rounded-full", opt.dot)} />
                      )}
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {isSelected && (
                      <Check className="size-3.5 shrink-0 text-[#0F766E]" />
                    )}
                  </button>
                );
              })
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
