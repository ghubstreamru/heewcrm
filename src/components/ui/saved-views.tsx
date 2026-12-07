import { useCallback, useEffect, useState } from "react";
import { Bookmark, BookmarkCheck, ChevronDown, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface SavedView {
  id: number;
  page_key: string;
  name: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  filters: { [key: string]: any };
  columns_list: string[];
  sort_field: string;
  sort_direction: string;
  is_default: number;
}

interface SavedViewsProps {
  pageKey: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  currentFilters: { [key: string]: any };
  currentColumns: string[];
  currentSortField: string;
  currentSortDirection: string;
  onApply: (view: SavedView) => void;
  align?: "start" | "end";
  triggerClassName?: string;
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "same-origin", headers: { "Content-Type": "application/json", ...options?.headers }, ...options });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}

function isDefaultView(filters: Record<string, unknown>, columns: string[], sortField: string, sortDirection: string) {
  return Object.keys(filters).length === 0 && columns.length === 0 && !sortField && sortDirection === "asc";
}

export function SavedViews({ pageKey, currentFilters, currentColumns, currentSortField, currentSortDirection, onApply, align = "end", triggerClassName }: SavedViewsProps) {
  const [views, setViews] = useState<SavedView[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [listOpen, setListOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ items: SavedView[] }>(`/api/table-preferences?page=${pageKey}`);
      setViews(data.items);
    } catch { /* ignore */ }
  }, [pageKey]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!views.length) return;
    const defaultView = views.find(v => v.is_default);
    if (defaultView) onApply(defaultView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [views.length]);

  const save = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await api("/api/table-preferences", {
        method: "POST",
        body: JSON.stringify({
          page: pageKey,
          name: name.trim(),
          filters: currentFilters,
          columns: currentColumns,
          sortField: currentSortField,
          sortDirection: currentSortDirection,
          isDefault,
        }),
      });
      toast.success("Набор сохранён");
      setOpen(false);
      setName("");
      setIsDefault(false);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: number) => {
    try {
      await api(`/api/table-preferences/${id}`, { method: "DELETE" });
      toast.success("Набор удалён");
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка удаления");
    }
  };

  const setDefault = async (view: SavedView) => {
    try {
      await api(`/api/table-preferences/${view.id}`, {
        method: "PUT",
        body: JSON.stringify({ isDefault: true }),
      });
      toast.success(`«${view.name}» — набор по умолчанию`);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ошибка");
    }
  };

  const isCurrentDefault = isDefaultView(currentFilters, currentColumns, currentSortField, currentSortDirection);

  return (
    <>
      <Popover open={listOpen} onOpenChange={setListOpen}>
        <PopoverTrigger render={<Button type="button" variant="outline" className={triggerClassName} />}>
          <span className="inline-flex items-center gap-2">
            <BookmarkCheck className="size-4" />
            {views.length ? `${views.length} набор${views.length === 1 ? "" : "ов"}` : "Наборы"}
          </span>
          <ChevronDown className={cn("size-3 transition-transform", listOpen && "rotate-180")} />
        </PopoverTrigger>
        <PopoverContent align={align} side="bottom" className="max-h-[min(24rem,calc(100vh-1rem))] w-[min(16rem,calc(100vw-1rem))] gap-0 overflow-y-auto p-1">
          {views.map(view => (
            <div key={view.id} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
              <button
                className="flex min-w-0 flex-1 items-center gap-2"
                onClick={() => { onApply(view); setListOpen(false); }}
              >
                {view.is_default ? <BookmarkCheck className="size-3.5 shrink-0 text-primary" /> : <Bookmark className="size-3.5 shrink-0 text-muted-foreground" />}
                <span className="truncate">{view.name}</span>
              </button>
              <button
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
                title={view.is_default ? "Убрать из по умолчанию" : "Сделать по умолчанию"}
                onClick={() => setDefault(view)}
              >
                <BookmarkCheck className={cn("size-3.5", view.is_default && "text-primary")} />
              </button>
              <button
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-destructive"
                onClick={() => remove(view.id)}
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
          {!views.length && <div className="px-2 py-2 text-xs text-muted-foreground">Нет сохранённых наборов</div>}
          {!isCurrentDefault && (
            <button
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted"
              onClick={() => { setListOpen(false); setOpen(true); }}
            >
              <Plus className="size-3.5" />Сохранить текущие
            </button>
          )}
        </PopoverContent>
      </Popover>

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setName(""); setIsDefault(false); } }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Сохранить набор фильтров</DialogTitle>
            <DialogDescription>Текущие фильтры, колонки и сортировка будут сохранены.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Название</Label>
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="Мой набор" autoFocus onKeyDown={e => e.key === "Enter" && save()} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={isDefault} onChange={e => setIsDefault(e.target.checked)} className="rounded" />
              Применять по умолчанию
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Отмена</Button>
            <Button disabled={saving || !name.trim()} onClick={save}>{saving ? "Сохранение…" : "Сохранить"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
