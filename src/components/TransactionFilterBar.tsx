"use client";

import { Search, X } from "lucide-react";
import CategoryMultiSelect from "@/components/CategoryMultiSelect";
import StoreMultiSelect, { type StoreOption } from "@/components/StoreMultiSelect";
import { TYPE_FILTER_LABEL, hasActiveFilters, EMPTY_FILTERS, type DateScope, type TxFilters, type TypeFilter } from "@/lib/budgetFilters";
import type { BudgetCategory } from "@/lib/budgetData";

const TYPE_ORDER: TypeFilter[] = ["all", "income", "fixed", "variable"];

const selectClass =
  "w-full rounded-xl border border-amber-200 bg-white px-2 py-2 text-sm text-stone-700 outline-none focus:border-amber-400 dark:border-amber-900/50 dark:bg-stone-950 dark:text-stone-200";

/** First and last day of a "YYYY-MM" month as ISO dates. */
function monthBounds(monthKey: string): { from: string; to: string } {
  const [year, month] = monthKey.split("-").map(Number);
  const last = new Date(year, month, 0).getDate();
  return { from: `${monthKey}-01`, to: `${monthKey}-${String(last).padStart(2, "0")}` };
}

/**
 * The full data filter of the budget screen: period (the viewed month, a custom from-to range, or
 * everything), movement type, any number of categories and shops, and a free-text search over the
 * shop name and the notes. It only edits the `filters` object; everything else derives from it.
 */
export default function TransactionFilterBar({
  filters,
  onChange,
  monthKey,
  monthLabel,
  categories,
  storeOptions,
}: {
  filters: TxFilters;
  onChange: (next: TxFilters) => void;
  monthKey: string;
  monthLabel: string;
  categories: BudgetCategory[];
  storeOptions: StoreOption[];
}) {
  const categoryName = (id: string) => categories.find((category) => category.id === id)?.name ?? "קטגוריה";
  const storeName = (key: string) => storeOptions.find((option) => option.key === key)?.name ?? key;
  const set = (patch: Partial<TxFilters>) => onChange({ ...filters, ...patch });

  function pickScope(scope: DateScope) {
    if (scope === "range" && !filters.from && !filters.to) {
      // Start the range on the month being viewed so it never opens empty.
      const { from, to } = monthBounds(monthKey);
      set({ scope, from, to });
      return;
    }
    set({ scope });
  }

  const scopes: { value: DateScope; label: string }[] = [
    { value: "month", label: monthLabel },
    { value: "range", label: "טווח תאריכים" },
    { value: "all", label: "כל התקופות" },
  ];

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-amber-100 bg-white p-2.5 dark:border-amber-950/30 dark:bg-stone-900" role="group" aria-label="סינון נתונים">
      {/* Period */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1 dark:bg-stone-800" role="radiogroup" aria-label="תקופה">
        {scopes.map((entry) => (
          <button
            key={entry.value}
            type="button"
            role="radio"
            aria-checked={filters.scope === entry.value}
            onClick={() => pickScope(entry.value)}
            className={`truncate rounded-lg px-1 py-1.5 text-xs font-semibold transition-colors ${
              filters.scope === entry.value ? "bg-white text-amber-700 shadow-sm dark:bg-stone-900 dark:text-amber-400" : "text-stone-500 dark:text-stone-400"
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {filters.scope === "range" && (
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-0.5 text-[11px] text-stone-500 dark:text-stone-400">
            מתאריך
            <input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => set({ from: event.target.value })} className={selectClass} />
          </label>
          <label className="flex flex-col gap-0.5 text-[11px] text-stone-500 dark:text-stone-400">
            עד תאריך
            <input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => set({ to: event.target.value })} className={selectClass} />
          </label>
        </div>
      )}

      {/* Type */}
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="סוג תנועה">
        {TYPE_ORDER.map((type) => (
          <button
            key={type}
            type="button"
            role="radio"
            aria-checked={filters.type === type}
            onClick={() => set({ type })}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              filters.type === type
                ? "border-amber-500 bg-amber-500 text-white"
                : "border-amber-200 text-stone-600 hover:bg-amber-50 dark:border-amber-900/50 dark:text-stone-300 dark:hover:bg-stone-800"
            }`}
          >
            {TYPE_FILTER_LABEL[type]}
          </button>
        ))}
      </div>

      {/* Free text: shop name and notes */}
      <div className="relative">
        <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
        <input
          type="search"
          value={filters.text}
          onChange={(event) => set({ text: event.target.value })}
          placeholder="חיפוש בשם החנות ובהערות..."
          aria-label="חיפוש חופשי בשם החנות ובהערות"
          className="w-full rounded-xl border border-amber-200 bg-white py-2 pe-3 ps-8 text-sm text-stone-700 outline-none focus:border-amber-400 dark:border-amber-900/50 dark:bg-stone-950 dark:text-stone-200"
        />
      </div>

      {/* Stores and categories (multi-select) */}
      <div className="grid grid-cols-2 items-start gap-2">
        <StoreMultiSelect options={storeOptions} selected={filters.stores} onChange={(stores) => set({ stores })} className={selectClass} />
        <CategoryMultiSelect categories={categories} selected={filters.categories} onChange={(next) => set({ categories: next })} className={selectClass} />
      </div>

      {(filters.categories.length > 0 || filters.stores.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {filters.categories.map((id) => (
            <button
              key={`c-${id}`}
              type="button"
              onClick={() => set({ categories: filters.categories.filter((value) => value !== id) })}
              aria-label={`הסרת ${categoryName(id)} מהסינון`}
              className="flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
            >
              {categoryName(id)}
              <X className="h-3 w-3" />
            </button>
          ))}
          {filters.stores.map((key) => (
            <button
              key={`s-${key}`}
              type="button"
              onClick={() => set({ stores: filters.stores.filter((value) => value !== key) })}
              aria-label={`הסרת ${storeName(key)} מהסינון`}
              className="flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
            >
              {storeName(key)}
              <X className="h-3 w-3" />
            </button>
          ))}
        </div>
      )}

      {hasActiveFilters(filters) && (
        <div className="flex justify-end text-xs">
          <button type="button" onClick={() => onChange(EMPTY_FILTERS)} className="flex items-center gap-0.5 font-medium text-amber-600 hover:underline dark:text-amber-400">
            <X className="h-3 w-3" />
            נקה סינון
          </button>
        </div>
      )}
    </div>
  );
}
