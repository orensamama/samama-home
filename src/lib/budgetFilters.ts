import {
  flowOf,
  formatMonthKey,
  normalizeStoreKey,
  type BudgetCategory,
  type BudgetExpense,
  type BudgetKind,
} from "@/lib/budgetData";

/**
 * The data-viewing filters of the budget screen ("הצג נתונים / סיכום חודשי"). One state object drives
 * the summary cards, the category / store breakdowns, the transaction list and every export, so they
 * always agree with each other.
 */

/** Which dates are in scope: the month being viewed, a custom from-to range, or everything. */
export type DateScope = "month" | "range" | "all";

/** What kind of movement: money in, recurring spending, or variable / one-off spending. */
export type TypeFilter = "all" | "income" | "fixed" | "variable";

export type TxFilters = {
  scope: DateScope;
  /** ISO dates; only used when scope is "range" (either end may be empty = open-ended). */
  from: string;
  to: string;
  /** Category ids (empty = all). */
  categories: string[];
  /** Normalized store keys (empty = all). */
  stores: string[];
  type: TypeFilter;
  /** Free text: matched against the shop / title and the notes. */
  text: string;
};

export const EMPTY_FILTERS: TxFilters = {
  scope: "month",
  from: "",
  to: "",
  categories: [],
  stores: [],
  type: "all",
  text: "",
};

export const TYPE_FILTER_LABEL: Record<TypeFilter, string> = {
  all: "הכל",
  income: "הכנסות",
  fixed: "הוצאות קבועות",
  variable: "הוצאות משתנות",
};

/** What a single movement is, for the type filter and the exports. */
export type MovementType = "income" | "fixed" | "variable";

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  income: "הכנסה",
  fixed: "הוצאה קבועה",
  variable: "הוצאה משתנה",
};

export function movementType(expense: Pick<BudgetExpense, "flow">, category: BudgetCategory | undefined): MovementType {
  if (category?.kind === "income") return "income";
  return flowOf(expense, category);
}

/** Anything beyond "the viewed month, everything" -- used to show the "clear" button. */
export function hasActiveFilters(filters: TxFilters): boolean {
  return (
    filters.scope !== "month" ||
    filters.categories.length > 0 ||
    filters.stores.length > 0 ||
    filters.type !== "all" ||
    filters.text.trim() !== ""
  );
}

/** Inclusive ISO bounds of the date scope (null = open on that side). */
export function dateBounds(filters: TxFilters, monthKey: string): { from: string | null; to: string | null } {
  if (filters.scope === "all") return { from: null, to: null };
  if (filters.scope === "month") return { from: `${monthKey}-01`, to: `${monthKey}-31` };
  let from = filters.from || null;
  let to = filters.to || null;
  if (from && to && from > to) [from, to] = [to, from]; // a swapped range still means "between these two"
  return { from, to };
}

/** The name a movement is shown and searched under. */
export function expenseName(expense: Pick<BudgetExpense, "store" | "title">): string {
  return (expense.store || expense.title || "").trim();
}

export function filterExpenses(
  expenses: BudgetExpense[],
  categoryById: Map<string, BudgetCategory>,
  filters: TxFilters,
  monthKey: string,
  options: { ignoreDate?: boolean } = {}
): BudgetExpense[] {
  const { from, to } = options.ignoreDate ? { from: null, to: null } : dateBounds(filters, monthKey);
  const text = filters.text.trim().toLowerCase();
  const categories = filters.categories.length > 0 ? new Set(filters.categories) : null;
  const stores = filters.stores.length > 0 ? new Set(filters.stores) : null;

  return expenses.filter((expense) => {
    if (from && expense.date < from) return false;
    if (to && expense.date > to) return false;
    if (categories && !(expense.category_id && categories.has(expense.category_id))) return false;
    const name = expenseName(expense);
    if (stores && !stores.has(normalizeStoreKey(name))) return false;
    if (filters.type !== "all") {
      const category = expense.category_id ? categoryById.get(expense.category_id) : undefined;
      if (movementType(expense, category) !== filters.type) return false;
    }
    if (text) {
      const haystack = `${name} ${expense.notes ?? ""}`.toLowerCase();
      if (!haystack.includes(text)) return false;
    }
    return true;
  });
}

export type BreakdownCategory = {
  id: string | null;
  name: string;
  kind: BudgetKind | null;
  isIncome: boolean;
  total: number;
  count: number;
};

export type BreakdownStore = { key: string; name: string; total: number; count: number; share: number };

export type FilteredSummary = {
  count: number;
  /** Movements whose amount is still "being checked" -- listed, but not summed. */
  pendingCount: number;
  income: number;
  fixed: number;
  variable: number;
  /** fixed + variable (income is never counted as spending). */
  spent: number;
  /** income - spent */
  balance: number;
  byCategory: BreakdownCategory[];
  byStore: BreakdownStore[];
};

const amountOf = (expense: BudgetExpense) => (expense.amount_pending ? 0 : Number(expense.amount) || 0);

/** Totals and breakdowns of exactly the movements that passed the filters. */
export function summarizeExpenses(expenses: BudgetExpense[], categoryById: Map<string, BudgetCategory>): FilteredSummary {
  let income = 0;
  let fixed = 0;
  let variable = 0;
  let pendingCount = 0;
  const byCategory = new Map<string, BreakdownCategory>();
  const byStore = new Map<string, { name: string; total: number; count: number }>();
  let storeTotal = 0;

  for (const expense of expenses) {
    const category = expense.category_id ? categoryById.get(expense.category_id) : undefined;
    const type = movementType(expense, category);
    const amount = amountOf(expense);
    if (expense.amount_pending) pendingCount += 1;
    if (type === "income") income += amount;
    else if (type === "fixed") fixed += amount;
    else variable += amount;

    const categoryKey = category?.id ?? "none";
    const row = byCategory.get(categoryKey) ?? {
      id: category?.id ?? null,
      name: category?.name ?? "ללא קטגוריה",
      kind: category?.kind ?? null,
      isIncome: type === "income",
      total: 0,
      count: 0,
    };
    row.total += amount;
    row.count += 1;
    byCategory.set(categoryKey, row);

    if (type !== "income" && amount > 0) {
      const name = expenseName(expense) || "ללא שם";
      const key = normalizeStoreKey(name) || "unknown";
      const entry = byStore.get(key) ?? { name, total: 0, count: 0 };
      entry.total += amount;
      entry.count += 1;
      byStore.set(key, entry);
      storeTotal += amount;
    }
  }

  const spent = fixed + variable;
  return {
    count: expenses.length,
    pendingCount,
    income,
    fixed,
    variable,
    spent,
    balance: income - spent,
    byCategory: Array.from(byCategory.values()).sort(
      (a, b) => Number(a.isIncome) - Number(b.isIncome) || b.total - a.total || a.name.localeCompare(b.name, "he")
    ),
    byStore: Array.from(byStore, ([key, entry]) => ({ key, ...entry, share: storeTotal > 0 ? entry.total / storeTotal : 0 })).sort(
      (a, b) => b.total - a.total
    ),
  };
}

/** "22/10/2026" from "2026-10-22". */
export function formatIsoDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return year && month && day ? `${day}/${month}/${year}` : iso;
}

/** The period, in words ("אוקטובר 2026", "01/10/2026 – 31/10/2026", "כל התקופות"). */
export function periodLabel(filters: TxFilters, monthKey: string): string {
  if (filters.scope === "all") return "כל התקופות";
  if (filters.scope === "month") return formatMonthKey(monthKey);
  const { from, to } = dateBounds(filters, monthKey);
  if (from && to) return `${formatIsoDate(from)} – ${formatIsoDate(to)}`;
  if (from) return `מ-${formatIsoDate(from)}`;
  if (to) return `עד ${formatIsoDate(to)}`;
  return "כל התקופות";
}

/** The active filters as short lines, printed on exports ("קטגוריות: מזון, פארם"). */
export function describeFilters(
  filters: TxFilters,
  categoryById: Map<string, BudgetCategory>,
  storeNameByKey: Map<string, string>
): string[] {
  const lines: string[] = [];
  if (filters.categories.length > 0) {
    lines.push(`קטגוריות: ${filters.categories.map((id) => categoryById.get(id)?.name ?? "קטגוריה").join(", ")}`);
  }
  if (filters.stores.length > 0) {
    lines.push(`חנויות: ${filters.stores.map((key) => storeNameByKey.get(key) ?? key).join(", ")}`);
  }
  if (filters.type !== "all") lines.push(`סוג: ${TYPE_FILTER_LABEL[filters.type]}`);
  if (filters.text.trim()) lines.push(`חיפוש: ${filters.text.trim()}`);
  return lines;
}
