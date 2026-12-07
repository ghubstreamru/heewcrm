import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface RecordAction {
  id: string;
  label: string;
  destructive?: boolean;
  onSelect: () => void;
}

export function RecordActionsMenu({
  actions,
  compact = false,
  label = "Действия",
  className,
}: {
  actions: RecordAction[];
  compact?: boolean;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!actions.length) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant={compact ? "ghost" : "outline"}
            size={compact ? "icon-sm" : "sm"}
            className={className}
            aria-label={compact ? label : undefined}
            onClick={(event) => event.stopPropagation()}
          />
        }
      >
        <MoreHorizontal className="size-4" />
        {!compact && label}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 gap-0.5 p-1">
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className={cn(
              "flex min-h-8 w-full cursor-pointer items-center rounded-md px-2.5 text-left text-[13px] text-[#111318] transition-colors hover:bg-[#F6F7F8]",
              action.destructive && "text-[#B42318] hover:bg-[#FEF3F2]",
            )}
            onClick={(event) => {
              event.stopPropagation();
              setOpen(false);
              action.onSelect();
            }}
          >
            {action.label}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
