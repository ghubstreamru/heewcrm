import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileCheck2,
  Loader2,
  Printer,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface PrintTemplateOption {
  id: number;
  name: string;
  formType: string;
  isSystem: number;
  approvalStatus: string;
  version: number;
}

export function InvoicePrintModal({
  invoiceId,
  onClose,
}: {
  invoiceId: number | null;
  onClose: () => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [templates, setTemplates] = useState<PrintTemplateOption[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number>(0);
  const [showStamp, setShowStamp] = useState(true);
  const [html, setHtml] = useState("");
  const [title, setTitle] = useState("");
  const [fileName, setFileName] = useState("invoice.html");
  const [loading, setLoading] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [issuedHash, setIssuedHash] = useState("");

  useEffect(() => {
    if (!invoiceId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [invoiceId, onClose]);

  useEffect(() => {
    if (!invoiceId) return;
    let cancelled = false;
    setIssuedHash("");
    setLoading(true);
    fetch(`/api/billing/invoices/${invoiceId}/print-templates`, {
      credentials: "same-origin",
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const list: PrintTemplateOption[] = data.items || [];
        setTemplates(list);
        setShowStamp(data.defaults?.showStamp !== false);
        setSelectedTemplateId(list[0]?.id || 0);
      })
      .catch(() => {
        if (!cancelled) toast.error("Не удалось загрузить шаблоны печати");
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceId]);

  const fetchPreview = useCallback(async () => {
    if (!invoiceId) return;
    setLoading(true);
    try {
      const response = await fetch(
        `/api/billing/invoices/${invoiceId}/print-preview`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            templateId: selectedTemplateId || undefined,
            showStamp,
          }),
        },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Не удалось сформировать документ");
      }
      setHtml(data.html || "");
      setTitle(data.title || `Счёт №${invoiceId}`);
      setFileName(data.fileName || `invoice_${invoiceId}.html`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Ошибка формирования документа",
      );
    } finally {
      setLoading(false);
    }
  }, [invoiceId, selectedTemplateId, showStamp]);

  useEffect(() => {
    if (!invoiceId || (!selectedTemplateId && templates.length > 0)) return;
    fetchPreview().catch(() => {});
  }, [invoiceId, selectedTemplateId, templates.length, showStamp, fetchPreview]);

  const handlePrint = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) {
      toast.error("Документ ещё загружается");
      return;
    }
    win.focus();
    win.print();
  };

  const handleDownloadHtml = () => {
    if (!html) return;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleIssue = async () => {
    if (!invoiceId) return;
    setIssuing(true);
    try {
      const response = await fetch(
        `/api/billing/invoices/${invoiceId}/print-issue`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            templateId: selectedTemplateId || undefined,
            showStamp,
          }),
        },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Не удалось сохранить документ");
      }
      setIssuedHash(data.document?.contentHash || "saved");
      toast.success("Документ зафиксирован в истории клиента");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка сохранения");
    } finally {
      setIssuing(false);
    }
  };

  if (!invoiceId) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#111318]/40 p-3 backdrop-blur-[1px] sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title || `Печать счёта №${invoiceId}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[92dvh] max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white">
        {/* Top Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F3] bg-white px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="shrink-0 font-heading text-[15.5px] font-semibold tracking-[-0.015em] text-[#111318]">
              Печать счёта №{invoiceId}
            </h2>
            {templates.length > 0 && (
              <div className="relative inline-flex items-center">
                <select
                  aria-label="Шаблон документа"
                  value={selectedTemplateId ? String(selectedTemplateId) : ""}
                  onChange={(e) => {
                    setIssuedHash("");
                    setSelectedTemplateId(Number(e.target.value));
                  }}
                  style={{
                    appearance: "none",
                    WebkitAppearance: "none",
                    MozAppearance: "none",
                    backgroundImage: "none",
                  }}
                  className="h-[34px] max-w-[260px] truncate appearance-none rounded-lg border border-[#E4E7EC] bg-white py-0 pr-8 pl-3 text-[13px] whitespace-nowrap text-[#111318] outline-none focus:border-[#111318]"
                >
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 size-4 text-[#868C98]" />
              </div>
            )}
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAFBFB] px-2.5 py-1.5 text-[12.5px] text-[#525866] select-none hover:text-[#111318]">
              <input
                type="checkbox"
                checked={showStamp}
                onChange={(e) => setShowStamp(e.target.checked)}
                className="size-3.5 accent-[#111318]"
              />
              Печать и подпись
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleIssue}
              disabled={issuing || loading || !html}
              className={cn(
                "inline-flex h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-medium transition-colors disabled:opacity-45",
                issuedHash
                  ? "border-[#0F766E]/30 bg-[#E6F4F2] text-[#0F766E]"
                  : "border-[#E4E7EC] bg-white text-[#111318] hover:bg-[#F9FAFB]",
              )}
            >
              {issuedHash ? (
                <CheckCircle2 className="size-3.5" />
              ) : (
                <FileCheck2 className="size-3.5" />
              )}
              {issuedHash ? "Сохранено в истории" : "В историю"}
            </button>
            <button
              type="button"
              onClick={handleDownloadHtml}
              disabled={loading || !html}
              className="inline-flex h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 text-[12.5px] font-medium text-[#111318] transition-colors hover:bg-[#F9FAFB] disabled:opacity-45"
            >
              <Download className="size-3.5" />
              HTML
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={loading || !html}
              className="inline-flex h-[34px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#111318] px-3.5 text-[12.5px] font-medium text-white transition-colors hover:bg-[#232732] disabled:opacity-45"
            >
              <Printer className="size-3.5" />
              Печать / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть окно печати"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-[#525866] hover:bg-[#F2F4F7] hover:text-[#111318]"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Paper Preview Canvas */}
        <div className="relative min-h-0 flex-1 overflow-y-auto bg-[#ECEEF2] p-4 sm:p-6">
          {loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#ECEEF2]/70">
              <Loader2 className="size-5 animate-spin text-[#525866]" />
            </div>
          )}
          <div className="mx-auto w-full max-w-[820px] overflow-hidden rounded-[6px] border border-[#D4D7DE] bg-white shadow-[0_8px_24px_rgba(16,24,40,0.08)]">
            <iframe
              ref={iframeRef}
              title={title || "Предпросмотр документа"}
              srcDoc={html}
              className="block h-[1060px] w-full bg-white"
            />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
