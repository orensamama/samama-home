"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";

export type StoreOption = { key: string; name: string; count: number };

/**
 * Pick any number of shops / businesses with checkboxes. Collapsed it's a single button showing the
 * selection; opened it lists the shops seen in the current period (most used first), with a search box
 * once the list is long.
 */
export default function StoreMultiSelect({
  options,
  selected,
  onChange,
  className = "",
}: {
  options: StoreOption[];
  /** Normalized store keys. */
  selected: string[];
  onChange: (keys: string[]) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  // A selected shop that has no movements in the current period still shows up, so it can be unticked.
  const all = useMemo(() => {
    const known = new Set(options.map((option) => option.key));
    return [...options, ...selected.filter((key) => !known.has(key)).map((key) => ({ key, name: key, count: 0 }))];
  }, [options, selected]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? all.filter((option) => option.name.toLowerCase().includes(needle)) : all;
  }, [all, query]);

  const label =
    selected.length === 0
      ? "כל החנויות"
      : selected.length === 1
        ? (all.find((option) => option.key === selected[0])?.name ?? "חנות אחת")
        : `${selected.length} חנויות`;

  function toggle(key: string) {
    onChange(selected.includes(key) ? selected.filter((value) => value !== key) : [...selected, key]);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label="סינון לפי חנויות (בחירה מרובה)"
        className={`flex items-center justify-between gap-1 text-right ${className}`}
      >
        <span className={`min-w-0 flex-1 truncate ${selected.length > 0 ? "font-semibold text-amber-700 dark:text-amber-400" : ""}`}>{label}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-stone-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="max-h-64 overflow-y-auto rounded-xl border border-amber-200 bg-white p-2 dark:border-amber-900/50 dark:bg-stone-950">
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="text-stone-400">אפשר לסמן כמה חנויות יחד</span>
            {selected.length > 0 && (
              <button type="button" onClick={() => onChange([])} className="font-medium text-amber-600 hover:underline dark:text-amber-400">
                נקה בחירה
              </button>
            )}
          </div>
          {all.length > 8 && (
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="חיפוש חנות..."
              aria-label="חיפוש ברשימת החנויות"
              className="mb-1.5 w-full rounded-lg border border-amber-200 bg-white px-2 py-1.5 text-xs text-stone-700 outline-none focus:border-amber-400 dark:border-amber-900/50 dark:bg-stone-900 dark:text-stone-200"
            />
          )}
          {visible.length === 0 ? (
            <p className="px-1 py-2 text-center text-xs text-stone-400">לא נמצאו חנויות</p>
          ) : (
            <div className="grid grid-cols-1 gap-x-2 sm:grid-cols-2">
              {visible.map((option) => (
                <label
                  key={option.key}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-1 py-1 text-xs text-stone-700 hover:bg-amber-50 dark:text-stone-200 dark:hover:bg-stone-800"
                >
                  <input type="checkbox" checked={selected.includes(option.key)} onChange={() => toggle(option.key)} />
                  <span className="min-w-0 flex-1 truncate">{option.name}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-stone-400">{option.count}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
