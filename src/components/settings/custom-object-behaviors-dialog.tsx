import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Calculator, CheckCircle2, DatabaseZap, Loader2, Play, Plus, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DATA_TYPE_LABELS, metadataLabel } from "@/lib/metadata-labels";

type Expression = Record<string, unknown>;
interface Behavior {
  visibilityExpression: Expression | null; requiredExpression: Expression | null;
  defaultConfig: { kind: string; value?: unknown; relationCode?: string; fieldCode?: string };
  optionFilterExpression: Expression | null; formulaExpression: Expression | null;
  rollupConfig: { relationCode: string; direction: string; aggregate: string; targetFieldCode?: string } | null;
  isIndexed: boolean;
}
interface Field { id: string; code: string; label: string; dataType: string; valueSource: string; isProtected: boolean; validation?: { options?: Array<{ code: string; label: string }> }; behavior: Behavior }
interface Relation { id: string; code: string; direction: string; sourceLabel: string; targetLabel: string; targetFields: Array<{ code: string; label: string; dataType: string }> }
interface Configuration { object: { code: string; pluralLabel: string }; fields: Field[]; relations: Relation[] }

const fieldNode = (code: string) => ({ kind: "field", code });
const literalNode = (value: unknown) => ({ kind: "literal", value });
const opNode = (operator: string, ...args: Expression[]) => ({ kind: "op", operator, args });

function readCondition(expression: Expression | null) {
  const args = Array.isArray(expression?.args) ? expression.args as Expression[] : [];
  const left = args[0]; const right = args[1];
  if (expression?.kind !== "op" || left?.kind !== "field" || right?.kind !== "literal") return null;
  return { source: String(left.code || ""), operator: String(expression.operator || "eq"), value: String(right.value ?? "") };
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", headers: { "Content-Type": "application/json", ...options?.headers }, ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Не удалось выполнить запрос");
  return body;
}

function ConditionBuilder({ title, enabled, onEnabled, source, onSource, operator, onOperator, value, onValue, fields }: {
  title: string; enabled: boolean; onEnabled: (value: boolean) => void; source: string; onSource: (value: string) => void;
  operator: string; onOperator: (value: string) => void; value: string; onValue: (value: string) => void; fields: Field[];
}) {
  return <div className="rounded-lg border p-3"><div className="flex items-center justify-between gap-3"><Label>{title}</Label><Switch checked={enabled} onCheckedChange={onEnabled} /></div>{enabled && <div className="mt-3 grid gap-2 sm:grid-cols-3"><Select value={source} onValueChange={(next) => onSource(String(next))}><SelectTrigger><SelectValue>{fields.find((field) => field.code === source)?.label || "Поле"}</SelectValue></SelectTrigger><SelectContent>{fields.map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select><Select value={operator} onValueChange={(next) => onOperator(String(next))}><SelectTrigger><SelectValue>{({ eq: "равно", ne: "не равно", gt: "больше", gte: "не меньше", lt: "меньше", lte: "не больше", contains: "содержит" } as Record<string, string>)[operator]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="eq">Равно</SelectItem><SelectItem value="ne">Не равно</SelectItem><SelectItem value="gt">Больше</SelectItem><SelectItem value="gte">Не меньше</SelectItem><SelectItem value="lt">Меньше</SelectItem><SelectItem value="lte">Не больше</SelectItem><SelectItem value="contains">Содержит</SelectItem></SelectContent></Select><Input value={value} onChange={(event) => onValue(event.target.value)} placeholder="Значение" /></div>}</div>;
}

export function CustomObjectBehaviorsDialog({ open, onOpenChange, objectCode, onChanged }: { open: boolean; onOpenChange: (value: boolean) => void; objectCode: string; onChanged: () => void }) {
  const [config, setConfig] = useState<Configuration | null>(null);
  const [selectedCode, setSelectedCode] = useState("");
  const [saving, setSaving] = useState(false);
  const [visibilityEnabled, setVisibilityEnabled] = useState(false);
  const [visibilityField, setVisibilityField] = useState(""); const [visibilityOperator, setVisibilityOperator] = useState("eq"); const [visibilityValue, setVisibilityValue] = useState("");
  const [requiredEnabled, setRequiredEnabled] = useState(false);
  const [requiredField, setRequiredField] = useState(""); const [requiredOperator, setRequiredOperator] = useState("eq"); const [requiredValue, setRequiredValue] = useState("");
  const [defaultKind, setDefaultKind] = useState("none"); const [defaultValue, setDefaultValue] = useState(""); const [defaultRelation, setDefaultRelation] = useState(""); const [defaultRelatedField, setDefaultRelatedField] = useState("");
  const [filterEnabled, setFilterEnabled] = useState(false); const [filterField, setFilterField] = useState(""); const [filterValue, setFilterValue] = useState(""); const [filterOptions, setFilterOptions] = useState<string[]>([]);
  const [isIndexed, setIsIndexed] = useState(false);
  const [computedKind, setComputedKind] = useState<"formula" | "rollup">("formula"); const [computedLabel, setComputedLabel] = useState(""); const [computedCode, setComputedCode] = useState(""); const [computedType, setComputedType] = useState("money");
  const [formulaLeft, setFormulaLeft] = useState(""); const [formulaOperator, setFormulaOperator] = useState("add"); const [formulaRight, setFormulaRight] = useState(""); const [formulaConstant, setFormulaConstant] = useState("");
  const [rollupRelation, setRollupRelation] = useState(""); const [rollupAggregate, setRollupAggregate] = useState("count"); const [rollupField, setRollupField] = useState("");
  const [dryRunLoading, setDryRunLoading] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<{ valid: boolean; sampleCount: number; results: Array<{ recordId: string | number; inputSample: any; outputResult?: any; error?: string; success: boolean }>; dependencies?: string[]; message?: string } | null>(null);

  const load = useCallback(async () => {
    if (!open || !objectCode) return;
    try { const next = await api<Configuration>(`/api/custom-objects/${objectCode}/behaviors`); setConfig(next); setSelectedCode((current) => current || next.fields.find((field) => !field.isProtected)?.code || ""); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось загрузить зависимости"); }
  }, [objectCode, open]);
  useEffect(() => { load(); }, [load]);
  const selected = config?.fields.find((field) => field.code === selectedCode);
  const configurableFields = useMemo(() => config?.fields.filter((field) => !field.isProtected && !["formula", "rollup"].includes(field.valueSource)) || [], [config]);
  const numericFields = useMemo(() => config?.fields.filter((field) => ["number", "money", "percent"].includes(field.dataType)) || [], [config]);

  useEffect(() => {
    if (!selected) return;
    setVisibilityEnabled(Boolean(selected.behavior.visibilityExpression)); setRequiredEnabled(Boolean(selected.behavior.requiredExpression));
    const visibility = readCondition(selected.behavior.visibilityExpression); setVisibilityField(visibility?.source || ""); setVisibilityOperator(visibility?.operator || "eq"); setVisibilityValue(visibility?.value || "");
    const required = readCondition(selected.behavior.requiredExpression); setRequiredField(required?.source || ""); setRequiredOperator(required?.operator || "eq"); setRequiredValue(required?.value || "");
    setDefaultKind(selected.behavior.defaultConfig?.kind || "none"); setDefaultValue(String(selected.behavior.defaultConfig?.value ?? "")); setDefaultRelation(selected.behavior.defaultConfig?.relationCode || ""); setDefaultRelatedField(selected.behavior.defaultConfig?.fieldCode || "");
    setFilterEnabled(Boolean(selected.behavior.optionFilterExpression)); setIsIndexed(selected.behavior.isIndexed);
  }, [selected]);

  const condition = (source: string, operator: string, value: string) => {
    if (!source) return null;
    const sourceField = config?.fields.find((field) => field.code === source);
    const literal = ["number", "money", "percent"].includes(sourceField?.dataType || "") && value !== "" ? Number(value) : value;
    return opNode(operator, fieldNode(source), literalNode(literal));
  };
  const saveBehavior = async () => {
    if (!selected) return; setSaving(true);
    try {
      let optionFilterExpression: Expression | null = selected.behavior.optionFilterExpression;
      if (!filterEnabled) optionFilterExpression = null;
      else if (["select", "multi_select"].includes(selected.dataType) && filterOptions.length) {
        const allowed = opNode("in", { kind: "option", key: "code" }, literalNode(filterOptions));
        optionFilterExpression = filterField ? opNode("and", condition(filterField, "eq", filterValue)!, allowed) : allowed;
      } else if (selected.dataType === "relation" && filterField) optionFilterExpression = opNode("contains", { kind: "targetField", code: filterField }, literalNode(filterValue));
      const defaultConfig = defaultKind === "constant" ? { kind: defaultKind, value: defaultValue } : defaultKind === "relation_field" ? { kind: defaultKind, relationCode: defaultRelation, fieldCode: defaultRelatedField } : { kind: defaultKind };
      await api(`/api/custom-objects/${objectCode}/fields/${selected.code}/behavior`, { method: "PUT", body: JSON.stringify({ ...selected.behavior, visibilityExpression: visibilityEnabled ? condition(visibilityField, visibilityOperator, visibilityValue) || selected.behavior.visibilityExpression : null, requiredExpression: requiredEnabled ? condition(requiredField, requiredOperator, requiredValue) || selected.behavior.requiredExpression : null, defaultConfig, optionFilterExpression, isIndexed, reason: "Настройка условий и вычислений поля" }) });
      toast.success("Зависимости поля сохранены"); await load(); onChanged();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось сохранить зависимости"); }
    finally { setSaving(false); }
  };

  const runDryRun = async () => {
    if (!formulaLeft) return toast.error("Выберите первое поле формулы");
    setDryRunLoading(true);
    try {
      const formulaExpression = opNode(
        formulaOperator,
        fieldNode(formulaLeft),
        formulaRight ? fieldNode(formulaRight) : literalNode(Number(formulaConstant || 0))
      );
      const res = await api<{ valid: boolean; sampleCount: number; results: any[]; dependencies?: string[] }>(
        `/api/custom-objects/${objectCode}/fields/${computedCode || formulaLeft}/dry-run`,
        {
          method: "POST",
          body: JSON.stringify({ formulaExpression }),
        }
      );
      setDryRunResult(res);
      if (res.valid) {
        toast.success(`[DRY-RUN УСПЕШЕН] Проверено на ${res.sampleCount} реальных записях клиники`);
      } else {
        toast.error(`[ОШИБКА РАСЧЕТА] Формула сбоит на реальных данных клиники`);
      }
    } catch (err: any) {
      toast.error(err.message || "Ошибка тестового прогона");
      setDryRunResult({ valid: false, sampleCount: 0, results: [], message: err.message });
    } finally {
      setDryRunLoading(false);
    }
  };

  const addComputed = async () => {
    if (!computedLabel.trim() || !/^[a-z][a-z0-9_]{1,62}$/.test(computedCode)) return toast.error("Укажите название и корректный код вычисляемого поля");
    setSaving(true);
    try {
      const relation = config?.relations.find((item) => item.id === rollupRelation);
      const formulaExpression = computedKind === "formula" ? opNode(formulaOperator, fieldNode(formulaLeft), formulaRight ? fieldNode(formulaRight) : literalNode(Number(formulaConstant || 0))) : null;

      // Автоматический Dry-Run перед сохранением формулы
      if (computedKind === "formula" && formulaExpression) {
        const dryRes = await api<{ valid: boolean; error?: string }>(
          `/api/custom-objects/${objectCode}/fields/${computedCode || formulaLeft}/dry-run`,
          { method: "POST", body: JSON.stringify({ formulaExpression }) }
        );
        if (!dryRes.valid) {
          throw new Error("Формула не прошла предварительную проверку Dry-Run. Сохранение заблокировано.");
        }
      }

      const body = computedKind === "formula" ? {
        code: computedCode, label: computedLabel, dataType: computedType, valueSource: "formula",
        formulaExpression,
      } : {
        code: computedCode, label: computedLabel, dataType: rollupAggregate === "count" ? "number" : computedType, valueSource: "rollup",
        rollupConfig: { relationCode: relation?.code, direction: relation?.direction, aggregate: rollupAggregate, ...(rollupAggregate === "count" ? {} : { targetFieldCode: rollupField }) },
      };
      await api(`/api/custom-objects/${objectCode}/fields`, { method: "POST", body: JSON.stringify({ ...body, reason: computedKind === "formula" ? "Создание formula field" : "Создание rollup field" }) });
      toast.success(computedKind === "formula" ? "Поле-формула создано" : "Rollup-поле создано"); setComputedLabel(""); setComputedCode(""); setDryRunResult(null); await load(); onChanged();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Не удалось создать вычисляемое поле"); }
    finally { setSaving(false); }
  };

  const relationForDefault = config?.relations.find((relation) => relation.code.endsWith(defaultRelation) || relation.code === defaultRelation);
  const relationForRollup = config?.relations.find((relation) => relation.id === rollupRelation);
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl"><DialogHeader><DialogTitle>Условия и вычисления</DialogTitle><DialogDescription>Настройте зависимую форму и показатели без JavaScript и SQL. Все выражения проверяются сервером до сохранения.</DialogDescription></DialogHeader>{!config ? <div className="flex h-40 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" />Загрузка…</div> : <div className="space-y-5">
    <section className="space-y-3 rounded-xl border p-4"><div><h3 className="font-semibold">Поведение поля</h3><p className="text-sm text-muted-foreground">Видимость, обязательность, значение по умолчанию и фильтрация вариантов хранятся отдельно от типа поля.</p></div><Select value={selectedCode} onValueChange={(value) => setSelectedCode(String(value))}><SelectTrigger><SelectValue>{selected?.label || "Выберите поле"}</SelectValue></SelectTrigger><SelectContent>{config.fields.filter((field) => !field.isProtected).map((field) => <SelectItem key={field.code} value={field.code}>{field.label} · {metadataLabel(DATA_TYPE_LABELS, field.dataType)}</SelectItem>)}</SelectContent></Select>{selected && <><div className="grid gap-3 lg:grid-cols-2"><ConditionBuilder title="Показывать поле по условию" enabled={visibilityEnabled} onEnabled={setVisibilityEnabled} source={visibilityField} onSource={setVisibilityField} operator={visibilityOperator} onOperator={setVisibilityOperator} value={visibilityValue} onValue={setVisibilityValue} fields={configurableFields.filter((field) => field.code !== selected.code)} /><ConditionBuilder title="Обязательно по условию" enabled={requiredEnabled} onEnabled={setRequiredEnabled} source={requiredField} onSource={setRequiredField} operator={requiredOperator} onOperator={setRequiredOperator} value={requiredValue} onValue={setRequiredValue} fields={configurableFields.filter((field) => field.code !== selected.code)} /></div><div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3"><div><Label>Значение по умолчанию</Label><Select value={defaultKind} onValueChange={(value) => setDefaultKind(String(value))}><SelectTrigger className="mt-1.5"><SelectValue>{({ none: "Нет", constant: "Константа", current_user: "Текущий пользователь", current_branch: "Текущий филиал", relation_field: "Из связанной записи" } as Record<string, string>)[defaultKind] || "Нет"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="none">Нет</SelectItem><SelectItem value="constant">Константа</SelectItem><SelectItem value="current_user">Текущий пользователь</SelectItem><SelectItem value="current_branch">Текущий филиал</SelectItem><SelectItem value="relation_field">Из связанной записи</SelectItem></SelectContent></Select></div>{defaultKind === "constant" && <div><Label>Значение</Label><Input className="mt-1.5" value={defaultValue} onChange={(event) => setDefaultValue(event.target.value)} /></div>}{defaultKind === "relation_field" && <><div><Label>Связь</Label><Select value={defaultRelation} onValueChange={(value) => setDefaultRelation(String(value))}><SelectTrigger className="mt-1.5"><SelectValue>{config.relations.find((relation) => relation.code === defaultRelation)?.targetLabel || "Выберите"}</SelectValue></SelectTrigger><SelectContent>{config.relations.filter((relation) => relation.direction === "outgoing").map((relation) => <SelectItem key={relation.id} value={relation.code}>{relation.targetLabel}</SelectItem>)}</SelectContent></Select></div><div><Label>Поле связанной записи</Label><Select value={defaultRelatedField} onValueChange={(value) => setDefaultRelatedField(String(value))}><SelectTrigger className="mt-1.5"><SelectValue>{relationForDefault?.targetFields.find((field) => field.code === defaultRelatedField)?.label || "Выберите"}</SelectValue></SelectTrigger><SelectContent>{(relationForDefault?.targetFields || []).map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select></div></>}</div>{["select", "multi_select", "relation"].includes(selected.dataType) && <div className="rounded-lg border p-3"><div className="flex items-center justify-between"><Label>Фильтровать доступные варианты</Label><Switch checked={filterEnabled} onCheckedChange={setFilterEnabled} /></div>{filterEnabled && (["select", "multi_select"].includes(selected.dataType) ? <div className="mt-3 grid gap-2 sm:grid-cols-3"><Select value={filterField} onValueChange={(value) => setFilterField(String(value))}><SelectTrigger><SelectValue>{config.fields.find((field) => field.code === filterField)?.label || "Управляющее поле"}</SelectValue></SelectTrigger><SelectContent>{configurableFields.filter((field) => field.code !== selected.code).map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select><Input value={filterValue} onChange={(event) => setFilterValue(event.target.value)} placeholder="Когда значение равно…" /><div className="flex flex-wrap gap-1">{(selected.validation?.options || []).map((option) => <Button key={option.code} type="button" size="sm" variant={filterOptions.includes(option.code) ? "secondary" : "outline"} onClick={() => setFilterOptions((current) => current.includes(option.code) ? current.filter((code) => code !== option.code) : [...current, option.code])}>{option.label}</Button>)}</div></div> : <div className="mt-3 grid gap-2 sm:grid-cols-2"><Select value={filterField} onValueChange={(value) => setFilterField(String(value))}><SelectTrigger><SelectValue>Поле связанной записи</SelectValue></SelectTrigger><SelectContent>{(config.relations.find((relation) => relation.code.endsWith(selected.code))?.targetFields || []).map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select><Input value={filterValue} onChange={(event) => setFilterValue(event.target.value)} placeholder="Должно содержать…" /></div>)}</div>}<label className="flex items-center gap-2 text-sm"><Switch checked={isIndexed} onCheckedChange={setIsIndexed} />Индексировать поле для фильтров</label><Button onClick={saveBehavior} disabled={saving}><Save />Сохранить поведение</Button></>}</section>
    <section className="space-y-3 rounded-xl border p-4"><div><h3 className="font-semibold">Новое вычисляемое поле</h3><p className="text-sm text-muted-foreground">Formula считает значение из полей записи, rollup агрегирует связанные записи.</p></div><div className="grid gap-2 sm:grid-cols-3"><Select value={computedKind} onValueChange={(value) => setComputedKind(value as "formula" | "rollup")}><SelectTrigger><SelectValue>{computedKind === "formula" ? "Формула" : "Rollup"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="formula">Формула</SelectItem><SelectItem value="rollup">Rollup</SelectItem></SelectContent></Select><Input value={computedLabel} onChange={(event) => setComputedLabel(event.target.value)} placeholder="Название показателя" /><Input className="font-mono" value={computedCode} onChange={(event) => setComputedCode(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} placeholder="metric_code" /><Select value={computedType} onValueChange={(value) => setComputedType(String(value))}><SelectTrigger><SelectValue>{metadataLabel(DATA_TYPE_LABELS, computedType)}</SelectValue></SelectTrigger><SelectContent>{["number", "money", "percent", "date", "datetime"].map((type) => <SelectItem key={type} value={type}>{metadataLabel(DATA_TYPE_LABELS, type)}</SelectItem>)}</SelectContent></Select></div>{computedKind === "formula" ? <div className="space-y-3"><div className="grid gap-2 rounded-lg bg-muted/30 p-3 sm:grid-cols-4"><Select value={formulaLeft} onValueChange={(value) => setFormulaLeft(String(value))}><SelectTrigger><SelectValue>Первое поле</SelectValue></SelectTrigger><SelectContent>{numericFields.map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select><Select value={formulaOperator} onValueChange={(value) => setFormulaOperator(String(value))}><SelectTrigger><SelectValue>{({ add: "+", subtract: "−", multiply: "×", divide: "÷" } as Record<string, string>)[formulaOperator]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="add">Сложить</SelectItem><SelectItem value="subtract">Вычесть</SelectItem><SelectItem value="multiply">Умножить</SelectItem><SelectItem value="divide">Разделить</SelectItem></SelectContent></Select><Select value={formulaRight || "constant"} onValueChange={(value) => setFormulaRight(value === "constant" ? "" : String(value))}><SelectTrigger><SelectValue>{formulaRight ? config.fields.find((field) => field.code === formulaRight)?.label : "Константа"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="constant">Константа</SelectItem>{numericFields.filter((field) => field.code !== formulaLeft).map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select>{!formulaRight && <Input value={formulaConstant} onChange={(event) => setFormulaConstant(event.target.value)} type="number" placeholder="0" />}</div><div className="flex items-center gap-2"><Button type="button" variant="outline" size="sm" onClick={runDryRun} disabled={dryRunLoading || !formulaLeft} className="gap-1.5 text-xs font-semibold">{dryRunLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5 text-primary" />}Протестировать на реальных данных клиники (Dry-Run)</Button></div>{dryRunResult && <div className={`p-3 rounded-lg border text-xs space-y-1.5 ${dryRunResult.valid ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-950 dark:text-emerald-200' : 'bg-destructive/10 border-destructive/30 text-destructive'}`}><div className="flex items-center gap-1.5 font-bold">{dryRunResult.valid ? <CheckCircle2 className="size-4 text-emerald-600" /> : <AlertTriangle className="size-4 text-destructive" />}<span>{dryRunResult.valid ? `[DRY-RUN УСПЕШЕН] Рассчитано ${dryRunResult.sampleCount} записей без ошибок` : `[ОШИБКА DRY-RUN] ${dryRunResult.message || 'Формула вызвала сбой на реальных данных'}`}</span></div>{dryRunResult.results.length > 0 && <div className="mt-1 space-y-1 font-mono text-[11px] opacity-90">{dryRunResult.results.slice(0, 3).map((r, i) => <div key={i} className="flex justify-between border-t border-current/10 pt-0.5"><span>Запись #{r.recordId}:</span><span>{r.success ? `Результат: ${r.outputResult}` : `Ошибка: ${r.error}`}</span></div>)}</div>}</div>}</div> : <div className="grid gap-2 rounded-lg bg-muted/30 p-3 sm:grid-cols-3"><Select value={rollupRelation} onValueChange={(value) => { setRollupRelation(String(value)); setRollupField(""); }}><SelectTrigger><SelectValue>Связь</SelectValue></SelectTrigger><SelectContent>{config.relations.map((relation) => <SelectItem key={relation.id} value={relation.id}>{relation.direction === "incoming" ? "Входящие" : "Исходящие"} · {relation.code}</SelectItem>)}</SelectContent></Select><Select value={rollupAggregate} onValueChange={(value) => setRollupAggregate(String(value))}><SelectTrigger><SelectValue>{({ count: "Количество", sum: "Сумма", min: "Минимум", max: "Максимум" } as Record<string, string>)[rollupAggregate]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="count">Количество</SelectItem><SelectItem value="sum">Сумма</SelectItem><SelectItem value="min">Минимум</SelectItem><SelectItem value="max">Максимум</SelectItem></SelectContent></Select>{rollupAggregate !== "count" && <Select value={rollupField} onValueChange={(value) => setRollupField(String(value))}><SelectTrigger><SelectValue>Поле агрегации</SelectValue></SelectTrigger><SelectContent>{(relationForRollup?.targetFields || []).filter((field) => ["number", "money", "percent", "date", "datetime"].includes(field.dataType)).map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}</SelectContent></Select>}</div>}<Button onClick={addComputed} disabled={saving}><Plus />Добавить {computedKind === "formula" ? "формулу" : "rollup"}</Button><div className="flex gap-4 text-xs text-muted-foreground"><span className="flex items-center gap-1"><ShieldCheck className="size-3.5 text-emerald-600" />Песочница Dry-Run активна</span><span className="flex items-center gap-1"><Calculator className="size-3.5" />Циклы отклоняются</span><span className="flex items-center gap-1"><DatabaseZap className="size-3.5" />Источники индексируются</span></div></section>
  </div>}<DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Закрыть</Button></DialogFooter></DialogContent></Dialog>;
}
