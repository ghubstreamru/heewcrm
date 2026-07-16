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
  return <div className={compact ? "mx-auto w-[390px] max-w-full" : "w-full"}>
    <div className="flex gap-1 overflow-x-auto border-b">{layout.tabs.map((item) => <button key={item.code} type="button" onClick={() => setActive(item.code)} className={`shrink-0 border-b-2 px-3 py-2 text-sm ${item.code === tab?.code ? "border-foreground font-medium" : "border-transparent text-muted-foreground"}`}>{item.label}</button>)}</div>
    <div className={compact ? "grid gap-3 p-3" : "grid gap-3 p-4 md:grid-cols-2"}>{tab?.widgets.map((widget) => <section key={widget.code} className="min-h-28 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{widget.title}</h3>{widget.isProtected && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">Защищён</span>}</div>
      <p className="mt-2 text-xs text-muted-foreground">{metadataLabel(WIDGET_TYPE_LABELS, widget.type)} · {widget.fieldCodes.length ? widget.fieldCodes.map((code) => fieldLabels[code] || code).join(", ") : "системный блок"}</p>
    </section>)}</div>
  </div>;
}
