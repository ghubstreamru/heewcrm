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
      <Card className="border-border/60 shadow-xl bg-card rounded-2xl overflow-hidden">
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <CardTitle className="text-xl font-bold flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                Глобальный журнал аудита платформы ({total})
              </CardTitle>
              <CardDescription className="text-xs">
                Неизменяемый след всех действий администраторов, врачей и системных процессов.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchLogs}
              disabled={isLoading}
              className="h-9 gap-1.5 text-xs font-semibold shrink-0 rounded-lg"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Обновить
            </Button>
          </div>

          {/* Фильтры и поиск */}
          <div className="pt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Поиск по действию, объекту или актору..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 bg-background/50 h-9 rounded-lg text-xs"
              />
            </div>

            <Select value={actionFilter} onValueChange={(val) => setActionFilter(val || 'all')}>
              <SelectTrigger className="h-9 rounded-lg bg-background/50 text-xs">
                <SelectValue placeholder="Действие">
                  {({
                    all: 'Все действия',
                    create: 'Создание (create)',
                    update: 'Изменение (update)',
                    delete: 'Удаление (delete)',
                    impersonate: 'Имперсонация',
                    feature_flag_change: 'Смена Feature Flags',
                  } as Record<string, string>)[actionFilter] || actionFilter}
                </SelectValue>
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
              <SelectTrigger className="h-9 rounded-lg bg-background/50 text-xs">
                <SelectValue placeholder="Тип сущности">
                  {({
                    all: 'Все сущности',
                    client: 'Клиенты (client)',
                    pet: 'Питомцы (pet)',
                    appointment: 'Приемы (appointment)',
                    medical_record: 'Медкарты (medical_record)',
                    invoice: 'Счета (invoice)',
                    clinic: 'Клиники (clinic)',
                    user: 'Пользователи (user)',
                  } as Record<string, string>)[entityFilter] || entityFilter}
                </SelectValue>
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

      {/* Диалог просмотра Payload */}
      <Dialog open={!!selectedPayloadLog} onOpenChange={(open) => !open && setSelectedPayloadLog(null)}>
        <DialogContent className="sm:max-w-[600px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Code className="h-5 w-5 text-primary" />
              <DialogTitle className="text-base font-bold">Данные события аудита #{selectedPayloadLog?.id}</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              {selectedPayloadLog?.action} на объекте {selectedPayloadLog?.entityType} ({selectedPayloadLog?.createdAt ? new Date(selectedPayloadLog.createdAt).toLocaleString() : ''})
            </DialogDescription>
          </DialogHeader>

          <div className="p-3 bg-muted/60 rounded-xl overflow-x-auto border">
            <pre className="text-xs font-mono text-foreground leading-relaxed whitespace-pre-wrap">
              {JSON.stringify(selectedPayloadLog?.payload, null, 2)}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
