import { useEffect, useState } from "react";
import { ExternalLink, PhoneIncoming, X } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";

interface ActiveCall {
  id: number;
  status: "ringing" | "connected";
  fromNumber: string;
  clientId: number | null;
  clientName: string;
  petName: string;
  employeeName: string;
}

export function IncomingCallPanel({ navigate }: { navigate: (path: string) => void }) {
  const { user } = useAuth();
  const [calls, setCalls] = useState<ActiveCall[]>([]);
  const [dismissed, setDismissed] = useState<number[]>([]);

  useEffect(() => {
    if (!user?.permissions.includes("telephony.view")) return;
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/telephony/active", { credentials: "same-origin" });
        if (!response.ok) return;
        const data = await response.json();
        if (active) setCalls(Array.isArray(data.items) ? data.items : []);
      } catch { /* следующий poll восстановит состояние */ }
    };
    void load();
    const timer = window.setInterval(load, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [user]);

  const call = calls.find((item) => !dismissed.includes(item.id));
  if (!call) return null;
  return (
    <aside className="fixed bottom-5 right-5 z-50 w-[min(390px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-emerald-200 bg-card shadow-2xl">
      <div className="flex items-center gap-3 bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-3 text-white">
        <div className="grid size-10 place-items-center rounded-full bg-white/15"><PhoneIncoming className="size-5 animate-pulse" /></div>
        <div className="min-w-0 flex-1"><div className="text-xs text-emerald-100">{call.status === "connected" ? "Идёт разговор" : "Входящий звонок"}</div><div className="truncate font-semibold">{call.clientName || call.fromNumber || "Неизвестный номер"}</div></div>
        <button className="grid size-8 place-items-center rounded-full hover:bg-white/15" onClick={() => setDismissed((items) => [...items, call.id])} aria-label="Скрыть карточку звонка"><X className="size-4" /></button>
      </div>
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-2 gap-3 text-sm"><div><div className="text-[11px] text-muted-foreground">Телефон</div><div className="font-medium">{call.fromNumber || "—"}</div></div><div><div className="text-[11px] text-muted-foreground">Принимает</div><div className="truncate font-medium">{call.employeeName || "Группа клиники"}</div></div></div>
        {call.petName && <div className="rounded-lg bg-muted px-3 py-2 text-sm"><span className="text-muted-foreground">Питомец:</span> <strong>{call.petName}</strong></div>}
        <div className="flex gap-2">{call.clientId && <Button className="flex-1" onClick={() => navigate(`/clients/${call.clientId}`)}><ExternalLink />Открыть клиента</Button>}<Button className="flex-1" variant="outline" onClick={() => navigate("/telephony")}>Журнал</Button></div>
      </div>
    </aside>
  );
}
