import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface RecordWorkspaceTab {
  id: string;
  label: string;
}

export function RecordWorkspace({
  backLabel,
  onBack,
  actions,
  sidebar,
  tabs,
  activeTab,
  onTabChange,
  children,
}: {
  backLabel: string;
  onBack: () => void;
  actions?: ReactNode;
  sidebar: ReactNode;
  tabs: RecordWorkspaceTab[];
  activeTab: string;
  onTabChange: (tab: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" size="sm" className="w-fit" onClick={onBack}>
          <ArrowLeft className="size-4" />
          {backLabel}
        </Button>
        {actions && <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end [&>button]:w-full sm:[&>button]:w-auto">{actions}</div>}
      </div>

      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
        <aside className="min-w-0 rounded-xl border bg-card p-4 xl:sticky xl:top-16 xl:max-h-[calc(100vh-5rem)] xl:overflow-y-auto">
          {sidebar}
        </aside>

        <section className="min-w-0 overflow-hidden rounded-xl border bg-card">
          <nav className="overflow-x-auto border-b" aria-label="Разделы карточки">
            <div className="flex min-w-max px-2">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={cn(
                    "border-b-2 px-3 py-3 text-sm transition-colors",
                    activeTab === tab.id
                      ? "border-foreground font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </nav>
          <div className="min-w-0 p-4">{children}</div>
        </section>
      </div>
    </div>
  );
}

export function RecordContextSection({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("border-t pt-4", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function RecordFact({ label, value, tone = "default" }: { label: string; value: ReactNode; tone?: "default" | "warning" | "danger" }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("min-w-0 text-right font-medium", tone === "warning" && "text-amber-700", tone === "danger" && "text-red-700")}>{value}</span>
    </div>
  );
}
