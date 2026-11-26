"use client";

import { useState } from "react";
import { formatCurrency } from "@/lib/familyData";
import type { FilteredSummary as Summary } from "@/lib/budgetFilters";

type Tab = "categories" | "stores";
const COLLAPSED_ROWS = 6;

/**
 * Live totals and breakdowns of exactly the movements that pass the filters: income, recurring and
 * variable spending, the balance, and the same money split by category and by shop.
 */
export default function FilteredSummary({ summary, periodLabel }: { summary: Summary; periodLabel: string }) {
  const [tab, setTab] = useState<Tab>("categories");
  const [expanded, setExpanded] = useState(false);

  const negative = summary.balance < 0;
  const card = (label: string, value: string, tone: string) => (
    <div className="rounded-xl border border-amber-100 bg-amber-50/60 px-2.5 py-2 dark:border-amber-950/30 dark:bg-amber-950/10">
      <p className="text-[11px] text-stone-500 dark:text-stone-400">{label}</p>
      <p className={`text-base font-bold tabular-nums ${tone}`}>{value}</p>
    </div>
  );

  const expenseCategoryTotal = summary.byCategory.filter((row) => !row.isIncome).reduce((sum, row) => sum + row.total, 0);
  const categoryRows = summary.byCategory;
  const storeRows = summary.byStore;
  const rows = tab === "categories" ? categoryRows : storeRows;
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);

  return (
    <section aria-label="סיכום לפי הסינון" className="flex flex-col gap-2 rounded-2xl border border-amber-100 bg-white p-3 dark:border-amber-950/30 dark:bg-stone-900">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-stone-700 dark:text-stone-200">סיכום · {periodLabel}</h3>
        <span className="text-[11px] text-stone-400 dark:text-stone-500">
          {summary.count} תנועות{summary.pendingCount > 0 ? ` (${summary.pendingCount} בבירור)` : ""}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {card("הכנסות", formatCurrency(summary.income), "text-emerald-700 dark:text-emerald-400")}
        {card("הוצאות קבועות", formatCurrency(summary.fixed), "text-stone-800 dark:text-stone-100")}
        {card("הוצאות משתנות", formatCurrency(summary.variable), "text-stone-800 dark:text-stone-100")}
        {card("יתרה", formatCurrency(summary.balance), negative ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400")}
      </div>
      <p className="text-center text-xs text-stone-500 dark:text-stone-400">
        סה״כ הוצאות <strong className="tabular-nums text-stone-800 dark:text-stone-100">{formatCurrency(summary.spent)}</strong>
      </p>

      {summary.count > 0 && (
        <>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 dark:bg-stone-800" role="tablist">
            {(
              [
                ["categories", "לפי קטגוריות"],
                ["stores", "לפי חנויות"],
              ] as [Tab, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => {
                  setTab(value);
                  setExpanded(false);
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                  tab === value ? "bg-white text-amber-700 shadow-sm dark:bg-stone-900 dark:text-amber-400" : "text-stone-500 dark:text-stone-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <ul className="flex flex-col gap-2">
            {tab === "categories"
              ? shown.map((row) => {
                  const category = row as (typeof categoryRows)[number];
                  const share = category.isIncome ? 0 : expenseCategoryTotal > 0 ? category.total / expenseCategoryTotal : 0;
                  return (
                    <li key={category.id ?? "none"} className="flex flex-col gap-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="min-w-0 truncate text-stone-800 dark:text-stone-100">
                          {category.name}
                          {category.isIncome && <span className="ms-1 text-[10px] text-emerald-600 dark:text-emerald-400">הכנסה</span>}
                          <span className="ms-1 text-[10px] text-stone-400">({category.count})</span>
                        </span>
                        <span className={`shrink-0 font-semibold tabular-nums ${category.isIncome ? "text-emerald-700 dark:text-emerald-400" : ""}`}>
                          {formatCurrency(category.total)}
                        </span>
                      </div>
                      {!category.isIncome && (
                        <span className="block h-1.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                          <span className="block h-full rounded-full bg-amber-400" style={{ width: `${Math.round(share * 100)}%` }} />
                        </span>
                      )}
                    </li>
                  );
                })
              : shown.map((row) => {
                  const store = row as (typeof storeRows)[number];
                  return (
                    <li key={store.key} className="flex flex-col gap-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="min-w-0 truncate text-stone-800 dark:text-stone-100">
                          {store.name}
                          <span className="ms-1 text-[10px] text-stone-400">({store.count})</span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {formatCurrency(store.total)}
                          <span className="ms-1.5 text-[10px] font-normal text-stone-400">{Math.round(store.share * 100)}%</span>
                        </span>
                      </div>
                      <span className="block h-1.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                        <span className="block h-full rounded-full bg-amber-400" style={{ width: `${Math.round(store.share * 100)}%` }} />
                      </span>
                    </li>
                  );
                })}
            {rows.length === 0 && <li className="py-2 text-center text-xs text-stone-400">אין הוצאות בסינון הזה</li>}
          </ul>
          {rows.length > COLLAPSED_ROWS && (
            <button type="button" onClick={() => setExpanded((value) => !value)} className="self-center text-xs font-medium text-amber-600 hover:underline dark:text-amber-400">
              {expanded ? "הצג פחות" : `הצג את כל ${rows.length}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
