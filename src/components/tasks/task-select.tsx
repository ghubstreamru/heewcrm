import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TaskSelectOption {
  value: string;
  label: string;
  dot?: string;
}

export function TaskSelect({
  ariaLabel,
  value,
  onChange,
  options,
  placeholder = "Выберите...",
  size = "md",
  className,
  align = "left",
}: {
  ariaLabel?: string;
  value: string;
  onChange: (next: string) => void;
  options: TaskSelectOption[];
  placeholder?: string;
  size?: "xs" | "sm" | "md";
  className?: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const triggerHeight =
    size === "xs"
      ? "h-7 px-2.5 text-xs"
      : size === "sm"
        ? "h-8 px-2.5 text-[13px]"
        : "h-9 px-3 text-sm";

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-lg border border-[#E4E7EC] bg-white text-left text-[#111318] transition-colors hover:border-[#CFD5DF] focus:border-[#111318] focus:outline-none",
          triggerHeight,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected?.dot ? (
            <span className={cn("size-1.5 shrink-0 rounded-full", selected.dot)} />
          ) : null}
          <span className={cn("truncate", !selected && "text-[#868C98]")}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-[#868C98] transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          className={cn(
            "absolute top-[calc(100%+4px)] z-[120] max-h-60 min-w-full overflow-y-auto rounded-[10px] border border-[#E4E7EC] bg-white p-1 shadow-[0_8px_24px_-4px_rgba(17,19,24,0.12)]",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-[#F6F7F8]",
                  isSelected
                    ? "bg-[#E6F4F2]/70 font-medium text-[#0F766E]"
                    : "text-[#111318]",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {opt.dot ? (
                    <span className={cn("size-1.5 shrink-0 rounded-full", opt.dot)} />
                  ) : null}
                  <span className="truncate">{opt.label}</span>
                </span>
                {isSelected ? <Check className="size-3.5 shrink-0 text-[#0F766E]" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
