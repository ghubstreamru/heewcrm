import { FileText, Printer } from "lucide-react";
import { shortDate, type DocumentItem } from "../../portal-types";

export function PetDocumentsView({
  documents,
  loading,
  error,
}: {
  documents: DocumentItem[];
  loading: boolean;
  error: string;
}) {
  if (loading) {
    return (
      <div className="space-y-3 py-2">
        {[1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-2xl bg-black/[0.04]" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-red-200/70 bg-red-50/60 p-5 text-sm text-red-700">
        {error}
      </div>
    );
  }

  if (!documents || documents.length === 0) {
    return (
      <div className="rounded-[28px] bg-white p-8 text-center shadow-xs">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#f8f7f4] text-muted-foreground">
          <FileText className="size-6" />
        </div>
        <h3 className="mt-3.5 text-base font-semibold text-[#202326]">Нет выданных документов</h3>
        <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed max-w-sm mx-auto">
          Официальные справки, заключения и выписки появятся здесь после оформления врачом.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {documents.map((doc) => (
        <div
          key={doc.id}
          className="flex items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-xs transition-colors hover:bg-black/[0.01]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <FileText className="size-5" />
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-semibold text-[#202326] truncate">{doc.title}</h4>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Выдан: {shortDate(doc.issuedAt)}{doc.doctorName ? ` · ${doc.doctorName}` : ""}
              </p>
            </div>
          </div>

          <a
            href={`/api/portal/documents/${doc.id}?view=html`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#202326] shadow-xs transition-colors hover:bg-black/[0.04]"
          >
            <Printer className="size-3.5" />
            <span>Печать</span>
          </a>
        </div>
      ))}
    </div>
  );
}
