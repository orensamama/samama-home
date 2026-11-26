"use client";

import { useState } from "react";
import { Check, ClipboardCopy, Database, Loader2 } from "lucide-react";
import { SETUP_SQL } from "@/lib/generated/setupSql";

type RunState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "done"; message: string }
  | { status: "error"; message: string; detail?: string };

/**
 * Fixes a database that is missing something (a table, a column, the shared-report functions).
 * "הרץ עכשיו" applies the app's bundled idempotent setup SQL in one tap through /api/maintenance/migrate;
 * if that isn't connected yet it explains the one-time step, and "העתק SQL" stays as the manual fallback
 * (paste into Supabase's SQL Editor). Falls back to showing the text when the clipboard isn't available.
 */
export default function SetupSqlButton({ className = "", onApplied }: { className?: string; onApplied?: () => void }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  const [run, setRun] = useState<RunState>({ status: "idle" });

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(SETUP_SQL);
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2500);
    } catch {
      setCopyState("manual");
    }
  }

  async function handleRun() {
    setRun({ status: "running" });
    try {
      const response = await fetch("/api/maintenance/migrate", { method: "POST" });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; detail?: string } | null;
      if (response.ok && body?.ok) {
        setRun({ status: "done", message: body.message ?? "מסד הנתונים עודכן." });
        onApplied?.();
        return;
      }
      setRun({ status: "error", message: body?.message ?? "ההרצה נכשלה.", detail: body?.detail });
    } catch {
      setRun({ status: "error", message: "אין חיבור לשרת. נסו שוב." });
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={run.status === "running"}
          className={`flex w-fit items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-amber-600 disabled:opacity-60 ${className}`}
        >
          {run.status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : run.status === "done" ? <Check className="h-4 w-4" /> : <Database className="h-4 w-4" />}
          {run.status === "running" ? "מעדכן..." : run.status === "done" ? "עודכן!" : "עדכון אוטומטי של מסד הנתונים"}
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="flex w-fit items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-700 transition-colors hover:bg-amber-50 dark:border-amber-800 dark:bg-stone-900 dark:text-amber-400 dark:hover:bg-stone-800"
        >
          {copyState === "copied" ? <Check className="h-4 w-4" /> : <ClipboardCopy className="h-4 w-4" />}
          {copyState === "copied" ? "הועתק!" : "העתק SQL ידני"}
        </button>
      </div>

      {run.status === "done" && (
        <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
          {run.message}
        </p>
      )}
      {run.status === "error" && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
          <p>{run.message}</p>
          {run.detail && (
            <p dir="ltr" className="mt-1 break-all font-mono text-[10px] opacity-80">
              {run.detail}
            </p>
          )}
          <p className="mt-1 text-stone-500 dark:text-stone-400">אפשר גם ללחוץ &quot;העתק SQL ידני&quot; ולהריץ ב-Supabase (SQL Editor).</p>
        </div>
      )}
      {copyState === "manual" && (
        <textarea
          readOnly
          value={SETUP_SQL}
          onFocus={(event) => event.currentTarget.select()}
          rows={8}
          dir="ltr"
          className="w-full rounded-xl border border-amber-200 bg-white p-2 font-mono text-[11px] text-stone-700 dark:border-amber-900/50 dark:bg-stone-950 dark:text-stone-200"
        />
      )}
    </div>
  );
}
