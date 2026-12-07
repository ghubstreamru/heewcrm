import { ClipboardList, PackageMinus, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  InvEmptyState,
  InvPanel,
  InvStatusDot,
  invDateTime,
  invMoney,
  invQty,
  outlineBtn,
  primaryBtn,
  type ServiceConsumption,
  type ServiceRecipe,
} from "./inventory-shared";

export type RecipeSubTab = "recipes" | "consumptions";

export function InventoryRecipesTab({
  subTab,
  onSubTabChange,
  canViewRecipes,
  canManageRecipes,
  canViewConsumptions,
  canManageConsumptions,
  canReverseConsumption,
  recipes,
  consumptions,
  onNewRecipe,
  onEditRecipe,
  onNewVersionRecipe,
  onRecipeAction,
  onNewConsumption,
  onReverseConsumption,
}: {
  subTab: RecipeSubTab;
  onSubTabChange: (tab: RecipeSubTab) => void;
  canViewRecipes: boolean;
  canManageRecipes: boolean;
  canViewConsumptions: boolean;
  canManageConsumptions: boolean;
  canReverseConsumption: (consumption: ServiceConsumption) => boolean;
  recipes: ServiceRecipe[];
  consumptions: ServiceConsumption[];
  onNewRecipe: () => void;
  onEditRecipe: (recipe: ServiceRecipe) => void;
  onNewVersionRecipe: (recipe: ServiceRecipe) => void;
  onRecipeAction: (recipe: ServiceRecipe, type: "publish" | "deactivate") => void;
  onNewConsumption: () => void;
  onReverseConsumption: (consumption: ServiceConsumption) => void;
}) {
  const effectiveTab: RecipeSubTab =
    subTab === "recipes" && !canViewRecipes
      ? "consumptions"
      : subTab === "consumptions" && !canViewConsumptions
        ? "recipes"
        : subTab;

  return (
    <div className="space-y-4">
      {canViewRecipes && canViewConsumptions && (
        <div className="inline-flex rounded-[10px] border border-[#E4E7EC] bg-[#ECEEF2] p-0.5">
          <button
            type="button"
            onClick={() => onSubTabChange("recipes")}
            className={cn(
              "flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium transition-colors",
              effectiveTab === "recipes"
                ? "bg-white text-[#111318] shadow-xs"
                : "text-[#525866] hover:text-[#111318]",
            )}
          >
            Нормы расхода
            {recipes.filter((r) => r.status === "published").length > 0 && (
              <span className="rounded bg-[#F2F4F7] px-1.5 py-0.5 text-[11px] font-medium text-[#525866] tabular-nums">
                {recipes.filter((r) => r.status === "published").length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange("consumptions")}
            className={cn(
              "flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium transition-colors",
              effectiveTab === "consumptions"
                ? "bg-white text-[#111318] shadow-xs"
                : "text-[#525866] hover:text-[#111318]",
            )}
          >
            Списания по услугам
            {consumptions.length > 0 && (
              <span className="rounded bg-[#F2F4F7] px-1.5 py-0.5 text-[11px] font-medium text-[#525866] tabular-nums">
                {consumptions.length}
              </span>
            )}
          </button>
        </div>
      )}

      {effectiveTab === "recipes" && canViewRecipes && (
        <InvPanel
          title="Нормы расхода по услугам"
          icon={ClipboardList}
          count={recipes.length}
        >
          <div className="divide-y divide-[#EEF0F3]">
            {recipes.map((recipe) => (
              <div key={recipe.id} className="space-y-3 px-4 py-3.5">
                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[14px] font-semibold text-[#111318]">
                        {recipe.serviceName}
                      </span>
                      <span className="rounded-md bg-[#F2F4F7] px-1.5 py-0.5 text-[11.5px] font-medium text-[#525866] tabular-nums">
                        Версия {recipe.version}
                      </span>
                      <InvStatusDot
                        label={
                          recipe.status === "published"
                            ? "Опубликована"
                            : recipe.status === "draft"
                              ? "Черновик"
                              : "В архиве"
                        }
                        tone={recipe.status === "published" ? "positive" : "neutral"}
                      />
                    </div>
                    <div className="mt-1 text-[12px] text-[#868C98]">
                      Создано {invDateTime(recipe.createdAt)}
                      {recipe.createdBy ? ` · ${recipe.createdBy}` : ""}
                      {recipe.publishedAt ? ` · опубликовано ${invDateTime(recipe.publishedAt)}` : ""}
                    </div>
                    {recipe.note && (
                      <p className="mt-1.5 text-[13px] text-[#525866]">{recipe.note}</p>
                    )}
                  </div>
                  {canManageRecipes && (
                    <div className="flex flex-wrap gap-1.5">
                      {recipe.status === "draft" && (
                        <>
                          <button
                            type="button"
                            className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                            onClick={() => onEditRecipe(recipe)}
                          >
                            Редактировать
                          </button>
                          <button
                            type="button"
                            className={cn(primaryBtn, "h-8 px-2.5 text-[12px]")}
                            onClick={() => onRecipeAction(recipe, "publish")}
                          >
                            Опубликовать
                          </button>
                          <button
                            type="button"
                            className={cn(outlineBtn, "h-8 px-2.5 text-[12px] text-[#B42318]")}
                            onClick={() => onRecipeAction(recipe, "deactivate")}
                          >
                            Отбросить
                          </button>
                        </>
                      )}
                      {recipe.status === "published" && (
                        <>
                          <button
                            type="button"
                            className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                            onClick={() => onNewVersionRecipe(recipe)}
                          >
                            Новая версия
                          </button>
                          <button
                            type="button"
                            className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                            onClick={() => onRecipeAction(recipe, "deactivate")}
                          >
                            В архив
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {recipe.lines.map((line) => (
                    <div
                      key={line.id}
                      className="rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] px-3 py-1.5 text-[12.5px]"
                    >
                      <span className="font-medium text-[#111318]">{line.itemName}</span>
                      <span className="ml-2 font-semibold text-[#111318] tabular-nums">
                        {invQty(line.quantity)} {line.unit}
                      </span>
                      <span className="ml-2 text-[11.5px] text-[#868C98]">
                        {line.isRequired ? "обяз." : "опц."}
                        {line.allowSubstitution ? " · замена" : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {!recipes.length && (
              <InvEmptyState
                icon={ClipboardList}
                title="Норм расхода пока нет"
                description="Задайте состав расходников для услуг, чтобы списывать материалы автоматически."
                action={
                  canManageRecipes ? (
                    <button type="button" className={primaryBtn} onClick={onNewRecipe}>
                      Новая норма
                    </button>
                  ) : undefined
                }
              />
            )}
          </div>
        </InvPanel>
      )}

      {effectiveTab === "consumptions" && canViewConsumptions && (
        <InvPanel
          title="Списания по услугам"
          icon={PackageMinus}
          count={consumptions.length}
        >
          <div className="divide-y divide-[#EEF0F3]">
            {consumptions.map((c) => (
              <div key={c.id} className="space-y-3 px-4 py-3.5">
                <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1fr)_270px_auto]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[14px] font-semibold text-[#111318]">
                        {c.sourceLabel}
                      </span>
                      <InvStatusDot
                        label={c.status === "posted" ? "Проведено" : "Отменено"}
                        tone={c.status === "posted" ? "positive" : "neutral"}
                      />
                      <span className="rounded-md bg-[#F2F4F7] px-1.5 py-0.5 text-[11.5px] text-[#525866]">
                        {c.sourceType === "invoice"
                          ? "Счёт"
                          : c.sourceType === "medical_record"
                            ? "Медкарта"
                            : c.sourceType === "inpatient"
                              ? "Стационар"
                              : "Вакцинация"}
                      </span>
                    </div>
                    <div className="mt-1 text-[12px] text-[#868C98]">
                      {c.warehouseName} · {invDateTime(c.createdAt)}
                      {c.createdBy ? ` · ${c.createdBy}` : ""}
                    </div>
                    {c.reversalReason && (
                      <div className="mt-1 text-[12px] text-[#B42318]">
                        Отмена: {c.reversalReason}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-3 text-right text-[12px] tabular-nums">
                    <div>
                      <span className="block text-[#868C98]">Выручка</span>
                      <span className="font-semibold text-[#111318]">{invMoney(c.totalRevenue)}</span>
                    </div>
                    <div>
                      <span className="block text-[#868C98]">Себест.</span>
                      <span className="font-semibold text-[#111318]">{invMoney(c.totalCost)}</span>
                    </div>
                    <div>
                      <span className="block text-[#868C98]">Маржа</span>
                      <span className="font-semibold text-[#0F766E]">{invMoney(c.totalMargin)}</span>
                    </div>
                  </div>

                  <div className="flex md:justify-end">
                    {c.status === "posted" && canReverseConsumption(c) && (
                      <button
                        type="button"
                        className={cn(outlineBtn, "h-8 px-2.5 text-[12px]")}
                        onClick={() => onReverseConsumption(c)}
                      >
                        <RotateCcw className="size-3.5" />
                        Отменить
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {c.occurrences.flatMap((occ) =>
                    occ.lines.map((line) => (
                      <div
                        key={line.id}
                        className="rounded-lg border border-[#EEF0F3] bg-[#FAFBFB] px-3 py-1.5 text-[12px]"
                      >
                        <span className="font-medium text-[#111318]">{line.itemName}</span>
                        <span className="ml-2 text-[#525866] tabular-nums">
                          {invQty(line.consumedQuantity)} {line.unit} · {invMoney(line.cost)}
                        </span>
                      </div>
                    )),
                  )}
                </div>
              </div>
            ))}
            {!consumptions.length && (
              <InvEmptyState
                icon={PackageMinus}
                title="Проведённых списаний пока нет"
                description="Выставление счёта и вакцинация проводят опубликованные нормы автоматически. Также можно провести источник вручную."
                action={
                  canManageConsumptions ? (
                    <button type="button" className={primaryBtn} onClick={onNewConsumption}>
                      Провести списание
                    </button>
                  ) : undefined
                }
              />
            )}
          </div>
        </InvPanel>
      )}
    </div>
  );
}
