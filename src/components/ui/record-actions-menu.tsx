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
}: {
  actions: RecordAction[];
  compact?: boolean;
  label?: string;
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
            aria-label={compact ? label : undefined}
            onClick={(event) => event.stopPropagation()}
          />
        }
      >
        <MoreHorizontal className="size-4" />
        {!compact && label}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 gap-1 p-1.5">
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className={cn(
              "flex min-h-9 w-full items-center rounded-md px-2.5 text-left text-sm hover:bg-muted",
              action.destructive && "text-destructive hover:bg-destructive/10",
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
