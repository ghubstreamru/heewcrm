import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import {
  FileText,
  Search,
  RefreshCw,
  Code,
} from 'lucide-react';

interface AuditLogItem {
  id: number;
  clinicId: number | null;
  clinicName: string;
  subdomain: string | null;
  actor: {
    id: number | null;
    membershipId: number | null;
    name: string;
    email: string | null;
    username: string | null;
    role: string | null;
  };
  action: string;
  entityType: string;
  entityId: number | null;
  payload: any;
  createdAt: string;
}

export const PlatformAuditTab: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');

  // Модальное окно просмотра payload
  const [selectedPayloadLog, setSelectedPayloadLog] = useState<AuditLogItem | null>(null);

  const fetchLogs = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (actionFilter !== 'all') params.set('action', actionFilter);
      if (entityFilter !== 'all') params.set('entityType', entityFilter);
      params.set('limit', '50');

      const res = await fetch(`/api/admin/audit-logs?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        setLogs(data.items || []);
        setTotal(data.total || 0);
      } else {
        toast.error('Не удалось загрузить журнал аудита');
      }
    } catch {
      toast.error('Ошибка сети при загрузке аудита');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLogs();
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, actionFilter, entityFilter]);

  const getActionBadge = (action: string) => {
    const act = action.toLowerCase();
    if (act.includes('create') || act.includes('register') || act.includes('insert')) {
      return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-mono">{action}</span>;
    }
    if (act.includes('delete') || act.includes('destroy') || act.includes('ban')) {
      return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 font-mono">{action}</span>;
    }
    if (act.includes('impersonate') || act.includes('login') || act.includes('auth')) {
      return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 font-mono">{action}</span>;
    }
    return <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 font-mono">{action}</span>;
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <Card className="border-border/80 shadow-xs bg-card rounded overflow-hidden">
        <CardHeader className="pb-3 border-b border-border/60">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2 text-foreground">
                <FileText className="h-3.5 w-3.5 text-primary" />
                Журнал аудита действий (Audit Trail)
              </CardTitle>
              <CardDescription className="text-xs">
                Все события создания, изменения, удаления записей, смены Feature Flags и входа под чужими учетными записями.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-mono">
                Записей: <strong className="text-foreground">{total}</strong>
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchLogs}
                disabled={isLoading}
                className="h-8 gap-1.5 text-xs rounded"
              >
                <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
                Обновить
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Поиск по актору, клинике, действию..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 bg-background h-8 text-xs rounded"
              />
            </div>

            <Select value={actionFilter} onValueChange={(val) => setActionFilter(val || 'all')}>
              <SelectTrigger className="h-8 rounded bg-background text-xs">
                <SelectValue placeholder="Действие" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Все действия</SelectItem>
                <SelectItem value="create">Создание (create)</SelectItem>
                <SelectItem value="update">Изменение (update)</SelectItem>
                <SelectItem value="delete">Удаление (delete)</SelectItem>
                <SelectItem value="impersonate">Имперсонация</SelectItem>
                <SelectItem value="feature_flag_change">Смена Feature Flags</SelectItem>
              </SelectContent>
            </Select>

            <Select value={entityFilter} onValueChange={(val) => setEntityFilter(val || 'all')}>
              <SelectTrigger className="h-8 rounded bg-background text-xs">
                <SelectValue placeholder="Тип сущности" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Все сущности</SelectItem>
                <SelectItem value="client">Клиенты (client)</SelectItem>
                <SelectItem value="pet">Питомцы (pet)</SelectItem>
                <SelectItem value="appointment">Приемы (appointment)</SelectItem>
                <SelectItem value="medical_record">Медкарты (medical_record)</SelectItem>
                <SelectItem value="invoice">Счета (invoice)</SelectItem>
                <SelectItem value="clinic">Клиники (clinic)</SelectItem>
                <SelectItem value="user">Пользователи (user)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center items-center py-16">
              <RefreshCw className="h-8 w-8 animate-spin text-primary opacity-60" />
            </div>
          ) : logs.length === 0 ? (
            <div className="text-center py-12 text-sm text-muted-foreground">
              Записи аудита не найдены
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/40 border-b border-border/50">
                  <TableRow>
                    <TableHead className="font-bold py-3 text-foreground">Время (UTC)</TableHead>
                    <TableHead className="font-bold py-3 text-foreground">Клиника</TableHead>
                    <TableHead className="font-bold py-3 text-foreground">Актор</TableHead>
                    <TableHead className="font-bold py-3 text-foreground">Действие / Объект</TableHead>
                    <TableHead className="font-bold py-3 text-right text-foreground">Payload</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((item) => (
                    <TableRow key={item.id} className="hover:bg-muted/40 transition-colors text-xs">
                      <TableCell className="py-3 whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                        {item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}
                      </TableCell>

                      <TableCell className="py-3">
                        {item.subdomain ? (
                          <div className="space-y-0.5">
                            <span className="font-semibold text-foreground">{item.clinicName}</span>
                            <code className="block text-[10px] text-primary font-mono font-bold">
                              {item.subdomain}
                            </code>
                          </div>
                        ) : (
                          <span className="text-muted-foreground italic">Платформа</span>
                        )}
                      </TableCell>

                      <TableCell className="py-3">
                        <div className="space-y-0.5">
                          <p className="font-bold text-foreground">{item.actor.name}</p>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            {item.actor.email || (item.actor.username ? `@${item.actor.username}` : 'система')}
                          </p>
                        </div>
                      </TableCell>

                      <TableCell className="py-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {getActionBadge(item.action)}
                            <span className="font-mono text-[11px] font-bold text-foreground">
                              {item.entityType} {item.entityId ? `#${item.entityId}` : ''}
                            </span>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="py-3 text-right">
                        {item.payload && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedPayloadLog(item)}
                            className="h-7 text-xs font-semibold gap-1 text-primary hover:bg-primary/10"
                          >
                            <Code className="h-3.5 w-3.5" />
                            JSON
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Модальное окно просмотра Payload */}
      <Dialog open={!!selectedPayloadLog} onOpenChange={(open) => !open && setSelectedPayloadLog(null)}>
        <DialogContent className="sm:max-w-[650px] max-h-[85vh] overflow-y-auto rounded">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Code className="h-4 w-4 text-primary" />
              Детали события аудита #{selectedPayloadLog?.id}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Действие: <strong>{selectedPayloadLog?.action}</strong> · Сущность:{' '}
              <strong>{selectedPayloadLog?.entityType} #{selectedPayloadLog?.entityId}</strong>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="grid grid-cols-2 gap-2 p-2.5 rounded bg-muted/30 border border-border/60 font-mono text-[11px]">
              <div>
                <span className="text-muted-foreground">Клиника:</span>{' '}
                <span className="text-foreground font-semibold">{selectedPayloadLog?.clinicName}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Актор:</span>{' '}
                <span className="text-foreground font-semibold">{selectedPayloadLog?.actor.name}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Роль:</span>{' '}
                <span className="text-foreground font-semibold">{selectedPayloadLog?.actor.role || '—'}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Время:</span>{' '}
                <span className="text-foreground font-semibold">
                  {selectedPayloadLog?.createdAt ? new Date(selectedPayloadLog.createdAt).toLocaleString() : '—'}
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <span className="font-bold text-[11px] uppercase tracking-wider text-muted-foreground">
                Payload (JSON):
              </span>
              <pre className="p-3 rounded bg-muted/40 border border-border/60 overflow-x-auto text-[11px] font-mono text-foreground max-h-72">
                {JSON.stringify(selectedPayloadLog?.payload, null, 2)}
              </pre>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
