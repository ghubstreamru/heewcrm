/* oxlint-disable react/only-export-components -- the hook and preview intentionally share one layout contract */
import { useEffect, useMemo, useState } from "react";
import { WIDGET_TYPE_LABELS, metadataLabel } from "@/lib/metadata-labels";

export interface LayoutWidgetDefinition {
  id: string;
  code: string;
  type: "fields" | "related_records" | "timeline" | "clinical_header" | "financial_summary" | "notes" | "attachments";
  title: string;
  fieldCodes: string[];
  settings: Record<string, unknown>;
  position: number;
  isProtected: boolean;
}

export interface LayoutDefinition {
  id: string;
  objectId: string;
  objectCode: string;
  name: string;
  scope: "global" | "role" | "branch" | "role_branch";
  roleId: number | null;
  branchId: number | null;
  status: "draft" | "published" | "deactivated";
  isSystem: boolean;
  position: number;
  tabs: Array<{ id: string; code: string; label: string; position: number; widgets: LayoutWidgetDefinition[] }>;
}

export function useEffectiveRecordLayout(objectCode: string, branchId?: number | null) {
  const [layout, setLayout] = useState<LayoutDefinition | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const query = branchId ? `?branchId=${branchId}` : "";
    setLoading(true); setError("");
    fetch(`/api/metadata/layouts/effective/${objectCode}${query}`, { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error || "Макет недоступен"); return body.layout as LayoutDefinition; })
      .then(setLayout)
      .catch((reason) => { if (reason.name !== "AbortError") setError(reason instanceof Error ? reason.message : "Макет недоступен"); })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [branchId, objectCode]);
  return useMemo(() => ({ layout, loading, error }), [error, layout, loading]);
}

export function RecordLayoutPreview({ layout, compact = false, fieldLabels = {} }: { layout: LayoutDefinition; compact?: boolean; fieldLabels?: Record<string, string> }) {
  const [active, setActive] = useState(layout.tabs[0]?.code || "");
  useEffect(() => setActive(layout.tabs[0]?.code || ""), [layout]);
  const tab = layout.tabs.find((item) => item.code === active) || layout.tabs[0];

  return (
    <div className={compact ? "mx-auto w-[360px] max-w-full space-y-3" : "w-full space-y-3"}>
      {/* Навигация по вкладкам */}
      <div className="flex gap-1 overflow-x-auto border-b border-border/60 pb-1">
        {layout.tabs.map((item) => (
          <button
            key={item.code}
            type="button"
            onClick={() => setActive(item.code)}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs transition-colors cursor-pointer ${
              item.code === tab?.code
                ? "bg-primary/10 text-primary font-semibold shadow-2xs"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Содержимое вкладки */}
      <div className={compact ? "grid gap-3" : "grid gap-3 sm:grid-cols-2"}>
        {tab?.widgets.map((widget) => (
          <section key={widget.code} className="rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs space-y-2.5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 border-b border-border/40 pb-2">
                <h3 className="text-xs font-bold text-foreground">{widget.title}</h3>
                {widget.isProtected && (
                  <span className="rounded-md bg-zinc-500/10 border border-zinc-500/20 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:text-zinc-400 font-medium">
                    Защищён
                  </span>
                )}
              </div>

              {widget.fieldCodes.length > 0 ? (
                <div className="grid grid-cols-2 gap-2 pt-2">
                  {widget.fieldCodes.map((code) => (
                    <div key={code} className="rounded-lg bg-muted/30 border border-border/30 p-2 space-y-0.5">
                      <span className="text-[10px] text-muted-foreground block truncate font-medium">
                        {fieldLabels[code] || code}
                      </span>
                      <span className="text-xs font-semibold text-foreground/80 block truncate">
                        {code === 'full_name' ? 'Иванов Иван Иванович' :
                         code === 'phone' ? '+7 (999) 000-12-34' :
                         code === 'alias' ? 'Барсик' :
                         code === 'status' ? 'Активен' :
                         code === 'debt' ? '0 ₽' : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="pt-2 text-xs text-muted-foreground">
                  <span className="inline-block rounded-md bg-muted/40 px-2 py-1 text-[11px]">
                    {metadataLabel(WIDGET_TYPE_LABELS, widget.type)}
                  </span>
                </div>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
