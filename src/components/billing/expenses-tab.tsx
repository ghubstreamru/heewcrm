import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Building2,
  Calendar,
  CreditCard,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface ExpenseCategory {
  id: string;
  name: string;
  code: string;
  cost_type: "opex" | "cogs" | "capex";
}

interface ExpenseRow {
  id: string;
  branch_id: number | null;
  branch_name: string | null;
  category_id: string;
  category_name: string;
  category_code: string;
  cost_type: "opex" | "cogs" | "capex";
  amount: number;
  expense_date: string;
  period_type: "one_time" | "monthly";
  period_month: string | null;
  payment_source: "bank_account" | "cashbox";
  document_number: string | null;
  comment: string | null;
  created_at: string;
}

interface Branch {
  id: number;
  name: string;
}

interface ExpensesTabProps {
  branches: Branch[];
  canManage: boolean;
}

export function ExpensesTab({ branches, canManage }: ExpensesTabProps) {
  const [loading, setLoading] = useState(true);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [filterBranch, setFilterBranch] = useState<string>("all");
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [filterMonth, setFilterMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });

  // Модалка расхода
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formAmount, setFormAmount] = useState<string>("");
  const [formCategory, setFormCategory] = useState<string>("");
  const [formBranch, setFormBranch] = useState<string>("all");
  const [formPeriodType, setFormPeriodType] = useState<"one_time" | "monthly">("monthly");
  const [formDate, setFormDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [formMonth, setFormMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const [formSource, setFormSource] = useState<"bank_account" | "cashbox">("bank_account");
  const [formDocNumber, setFormDocNumber] = useState<string>("");
  const [formComment, setFormComment] = useState<string>("");

  // Модалка создания категории
  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatType, setNewCatType] = useState<"opex" | "cogs" | "capex">("opex");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [catsRes, expRes] = await Promise.all([
        fetch("/api/billing/expenses/categories", { credentials: "same-origin" }),
        fetch(`/api/billing/expenses?periodMonth=${filterMonth}&branchId=${filterBranch}&categoryId=${filterCategory}`, {
          credentials: "same-origin",
        }),
      ]);

      if (!catsRes.ok || !expRes.ok) {
        throw new Error("Не удалось загрузить журнал расходов");
      }

      const catsData = await catsRes.json();
      const expData = await expRes.json();

      setCategories(catsData.categories || []);
      setExpenses(expData.expenses || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка загрузки расходов";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [filterMonth, filterBranch, filterCategory]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(formAmount.replace(",", "."));
    if (Number.isNaN(amountNum) || amountNum <= 0) {
      toast.error("Укажите корректную положительную сумму расхода");
      return;
    }
    if (!formCategory) {
      toast.error("Выберите статью расхода");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/billing/expenses", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amountNum,
          categoryId: formCategory,
          branchId: formBranch === "all" ? null : Number(formBranch),
          periodType: formPeriodType,
          expenseDate: formDate,
          periodMonth: formPeriodType === "monthly" ? formMonth : null,
          paymentSource: formSource,
          documentNumber: formDocNumber.trim(),
          comment: formComment.trim(),
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || json.error || "Не удалось сохранить расход");
      }

      toast.success("Расход успешно зафиксирован");
      setDialogOpen(false);
      // Сброс формы
      setFormAmount("");
      setFormDocNumber("");
      setFormComment("");
      loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка сохранения";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) {
      toast.error("Введите название статьи");
      return;
    }
    try {
      const res = await fetch("/api/billing/expenses/categories", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newCatName.trim(),
          costType: newCatType,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || json.error || "Не удалось создать статью");
      }
      toast.success("Статья расхода успешно создана");
      setCatDialogOpen(false);
      setNewCatName("");
      loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка";
      toast.error(msg);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    if (!confirm("Вы уверены, что хотите удалить эту запись расхода?")) return;
    try {
      const res = await fetch(`/api/billing/expenses/${id}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || json.error || "Не удалось удалить запись");
      }
      toast.success("Запись расхода удалена");
      setExpenses((prev) => prev.filter((item) => item.id !== id));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Ошибка удаления";
      toast.error(msg);
    }
  };

  // Сводные KPI за выбранный период
  const stats = useMemo(() => {
    let total = 0;
    let rentAndUtilities = 0;
    let payroll = 0;
    let other = 0;

    for (const exp of expenses) {
      const amt = Number(exp.amount) || 0;
      total += amt;
      if (exp.category_code === "rent" || exp.category_code === "utilities") {
        rentAndUtilities += amt;
      } else if (exp.category_code === "payroll_fixed") {
        payroll += amt;
      } else {
        other += amt;
      }
    }

    return {
      total: Math.round(total * 100) / 100,
      rentAndUtilities: Math.round(rentAndUtilities * 100) / 100,
      payroll: Math.round(payroll * 100) / 100,
      other: Math.round(other * 100) / 100,
      count: expenses.length,
    };
  }, [expenses]);

  return (
    <div className="space-y-6">
      {/* Верхняя строка управления */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Расходы клиники</h2>
          <p className="text-sm text-muted-foreground">
            Учёт постоянных и разовых операционных затрат (аренда, коммуналка, биоотходы, оклады)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
            <RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`} />
            Обновить
          </Button>
          {canManage && (
            <Button size="sm" onClick={() => setDialogOpen(true)}>
              <Plus className="mr-2 size-4" />
              Зафиксировать расход
            </Button>
          )}
        </div>
      </div>

      {/* Быстрые фильтры */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3">
        <div className="flex items-center gap-2">
          <Calendar className="size-4 text-muted-foreground" />
          <Label className="text-xs font-medium text-muted-foreground">Месяц:</Label>
          <Input
            type="month"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
            className="h-8 w-40 text-xs"
          />
        </div>

        <div className="flex items-center gap-2">
          <Building2 className="size-4 text-muted-foreground" />
          <Label className="text-xs font-medium text-muted-foreground">Филиал:</Label>
          <Select value={filterBranch} onValueChange={(val) => setFilterBranch(val || "all")}>
            <SelectTrigger className="h-8 w-44 text-xs">
              <SelectValue placeholder="Все филиалы" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все филиалы</SelectItem>
              {branches.map((b) => (
                <SelectItem key={b.id} value={String(b.id)}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2">
          <FileText className="size-4 text-muted-foreground" />
          <Label className="text-xs font-medium text-muted-foreground">Статья:</Label>
          <Select value={filterCategory} onValueChange={(val) => setFilterCategory(val || "all")}>
            <SelectTrigger className="h-8 w-48 text-xs">
              <SelectValue placeholder="Все статьи" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все статьи расхода</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* KPI-карточки */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Всего расходов за месяц
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {stats.total.toLocaleString("ru-RU")} ₽
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Зафиксировано операций: {stats.count}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Аренда и коммунальные услуги
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {stats.rentAndUtilities.toLocaleString("ru-RU")} ₽
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Доля: {stats.total > 0 ? Math.round((stats.rentAndUtilities / stats.total) * 100) : 0}%
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              ФОТ (Оклады персонала)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {stats.payroll.toLocaleString("ru-RU")} ₽
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Администраторы и санитары
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Биоотходы, маркетинг и IT
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {stats.other.toLocaleString("ru-RU")} ₽
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Прочие операционные нужды
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Таблица расходов */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <CardTitle className="text-base font-semibold">Журнал операций</CardTitle>
          {canManage && (
            <Button
              variant="ghost"
              size="sm"
              className="text-xs text-muted-foreground"
              onClick={() => setCatDialogOpen(true)}
            >
              <Plus className="mr-1 size-3.5" />
              Добавить статью расхода
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex h-48 items-center justify-center">
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </div>
          ) : expenses.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center">
              <AlertCircle className="size-10 text-muted-foreground/50 mb-2" />
              <p className="text-sm font-medium text-foreground">В выбранном периоде расходов нет</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                Внесите расходы на аренду, коммунальные услуги или оклады, чтобы финансовый отчёт P&L отображал точную чистую прибыль клиники.
              </p>
              {canManage && (
                <Button size="sm" className="mt-4" onClick={() => setDialogOpen(true)}>
                  <Plus className="mr-2 size-4" />
                  Зафиксировать первый расход
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Дата / Период</th>
                    <th className="py-2.5 px-4 font-medium">Статья расхода</th>
                    <th className="py-2.5 px-4 font-medium">Филиал</th>
                    <th className="py-2.5 px-4 font-medium">Тип списания</th>
                    <th className="py-2.5 px-4 font-medium">Источник</th>
                    <th className="py-2.5 px-4 font-medium">Документ / Комментарий</th>
                    <th className="py-2.5 px-4 font-medium text-right">Сумма</th>
                    {canManage && <th className="py-2.5 px-4 font-medium text-center">Действия</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-2.5 px-4 font-medium text-foreground whitespace-nowrap">
                        {exp.period_type === "monthly" ? (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="size-3 text-muted-foreground" />
                            {exp.period_month || exp.expense_date.slice(0, 7)}
                          </span>
                        ) : (
                          exp.expense_date
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="inline-flex items-center rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-xs font-medium text-foreground">
                          {exp.category_name}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-muted-foreground">
                        {exp.branch_name || "Вся сеть"}
                      </td>
                      <td className="py-2.5 px-4 text-muted-foreground">
                        {exp.period_type === "monthly" ? (
                          <span className="text-sky-600 dark:text-sky-400 font-medium">
                            Месячный (по дням)
                          </span>
                        ) : (
                          "Разовый"
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-muted-foreground">
                        {exp.payment_source === "bank_account" ? (
                          <span className="inline-flex items-center gap-1">
                            <CreditCard className="size-3" /> Р/Счёт
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <Wallet className="size-3" /> Касса
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 max-w-xs truncate text-muted-foreground">
                        {exp.document_number && (
                          <span className="font-medium text-foreground mr-1">
                            №{exp.document_number}:
                          </span>
                        )}
                        {exp.comment || "—"}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-foreground whitespace-nowrap">
                        {exp.amount.toLocaleString("ru-RU")} ₽
                      </td>
                      {canManage && (
                        <td className="py-2.5 px-4 text-center">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 text-muted-foreground hover:text-destructive"
                            onClick={() => handleDeleteExpense(exp.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Диалог добавления расхода */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleCreateExpense}>
            <DialogHeader>
              <DialogTitle>Зафиксировать расход</DialogTitle>
              <DialogDescription>
                Внесение хозяйственных, арендных или административных затрат клиники.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              {/* Сумма */}
              <div>
                <Label htmlFor="expense-amount">Сумма расхода (₽) *</Label>
                <div className="relative mt-1">
                  <Input
                    id="expense-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="250000"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    className="pr-8 text-base font-semibold"
                    required
                  />
                  <span className="absolute right-3 top-2 text-muted-foreground text-sm font-medium">
                    ₽
                  </span>
                </div>
              </div>

              {/* Статья расхода */}
              <div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="expense-category">Статья расхода *</Label>
                  <button
                    type="button"
                    onClick={() => {
                      setDialogOpen(false);
                      setCatDialogOpen(true);
                    }}
                    className="text-xs text-primary hover:underline"
                  >
                    + Новая статья
                  </button>
                </div>
                <Select value={formCategory} onValueChange={(val) => setFormCategory(val || "")}>
                  <SelectTrigger id="expense-category" className="mt-1">
                    <SelectValue placeholder="Выберите статью..." />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Тип списания */}
              <div>
                <Label>Тип списания</Label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <Button
                    type="button"
                    variant={formPeriodType === "monthly" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setFormPeriodType("monthly")}
                  >
                    Ежемесячный
                  </Button>
                  <Button
                    type="button"
                    variant={formPeriodType === "one_time" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setFormPeriodType("one_time")}
                  >
                    Разовый
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground mt-1.5 leading-relaxed">
                  {formPeriodType === "monthly"
                    ? "Сумма будет равномерно распределена по дням месяца для корректного расчёта суточного P&L."
                    : "Сумма спишется разово в выбранный день расхода."}
                </p>
              </div>

              {/* Месяц или дата */}
              {formPeriodType === "monthly" ? (
                <div>
                  <Label htmlFor="expense-month">Месяц начисления</Label>
                  <Input
                    id="expense-month"
                    type="month"
                    value={formMonth}
                    onChange={(e) => setFormMonth(e.target.value)}
                    className="mt-1"
                  />
                </div>
              ) : (
                <div>
                  <Label htmlFor="expense-date">Дата платежа</Label>
                  <Input
                    id="expense-date"
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="mt-1"
                  />
                </div>
              )}

              {/* Филиал */}
              <div>
                <Label htmlFor="expense-branch">Филиал клиники</Label>
                <Select value={formBranch} onValueChange={(val) => setFormBranch(val || "all")}>
                  <SelectTrigger id="expense-branch" className="mt-1">
                    <SelectValue placeholder="На всю сеть" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">На всю сеть (распределяется пропорционально)</SelectItem>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={String(b.id)}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Источник оплаты */}
              <div>
                <Label htmlFor="expense-source">Источник оплаты</Label>
                <Select
                  value={formSource}
                  onValueChange={(val) => setFormSource(val as "bank_account" | "cashbox")}
                >
                  <SelectTrigger id="expense-source" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bank_account">Расчётный счёт в банке</SelectItem>
                    <SelectItem value="cashbox">Касса филиала (наличные)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Документ и комментарий */}
              <div>
                <Label htmlFor="expense-doc">Номер документа / счета</Label>
                <Input
                  id="expense-doc"
                  placeholder="Акт № 104 от 12.05"
                  value={formDocNumber}
                  onChange={(e) => setFormDocNumber(e.target.value)}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="expense-comment">Пояснение / Комментарий</Label>
                <Textarea
                  id="expense-comment"
                  placeholder="Оплата аренды по договору..."
                  value={formComment}
                  onChange={(e) => setFormComment(e.target.value)}
                  className="mt-1 resize-none h-16"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={submitting}
              >
                Отмена
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 size-4 animate-spin" />}
                Сохранить расход
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Диалог создания категории */}
      <Dialog open={catDialogOpen} onOpenChange={setCatDialogOpen}>
        <DialogContent className="max-w-sm">
          <form onSubmit={handleCreateCategory}>
            <DialogHeader>
              <DialogTitle>Новая статья расхода</DialogTitle>
              <DialogDescription>
                Создание пользовательской категории затрат клиники.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3">
              <div>
                <Label htmlFor="cat-name">Название статьи *</Label>
                <Input
                  id="cat-name"
                  placeholder="Например: Дератизация и дезинфекция"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className="mt-1"
                  required
                />
              </div>

              <div>
                <Label htmlFor="cat-type">Тип затрат</Label>
                <Select
                  value={newCatType}
                  onValueChange={(val) => setNewCatType(val as "opex" | "cogs" | "capex")}
                >
                  <SelectTrigger id="cat-type" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="opex">Операционные расходы (OPEX)</SelectItem>
                    <SelectItem value="cogs">Прямая себестоимость (COGS)</SelectItem>
                    <SelectItem value="capex">Капитальные затраты (Оборудование)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCatDialogOpen(false)}>
                Отмена
              </Button>
              <Button type="submit">Создать статью</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
