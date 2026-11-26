import { formatCurrency } from "@/lib/familyData";
import { MOVEMENT_LABEL, formatIsoDate } from "@/lib/budgetFilters";
import { formatGeneratedAt } from "@/lib/reportData";
import type { ShareSnapshot } from "@/lib/sharedReports";

const card = (label: string, value: string, tone = "text-stone-800") => (
  <div key={label} className="rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2.5">
    <p className="text-[11px] text-stone-500">{label}</p>
    <p className={`text-lg font-bold tabular-nums ${tone}`}>{value}</p>
  </div>
);

/** The read-only page behind a share link: only what the sharer chose to reveal, nothing else of the app. */
export default function SharedReportView({ snapshot, expiresAt }: { snapshot: ShareSnapshot; expiresAt: string | null }) {
  const { summary, show } = snapshot;
  const cards = [
    show.income && summary.income !== undefined ? card("הכנסות", formatCurrency(summary.income), "text-emerald-700") : null,
    card("הוצאות קבועות", formatCurrency(summary.fixed)),
    card("הוצאות משתנות", formatCurrency(summary.variable)),
    card("סה״כ הוצאות", formatCurrency(summary.spent)),
    show.balance && summary.balance !== undefined
      ? card("יתרה", formatCurrency(summary.balance), summary.balance < 0 ? "text-rose-600" : "text-emerald-700")
      : null,
  ].filter(Boolean);

  return (
    <article className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4 pb-10">
      <header className="flex flex-col gap-1 border-b-2 border-amber-400 pb-3">
        <h1 className="text-2xl font-extrabold text-amber-700">{snapshot.title}</h1>
        <p className="text-base font-semibold text-stone-800">תקופה: {snapshot.period}</p>
        {snapshot.filterLines.map((line) => (
          <p key={line} className="text-xs text-stone-500">
            {line}
          </p>
        ))}
        <p className="text-[11px] text-stone-400">
          תמונת מצב מ-{formatGeneratedAt(snapshot.generatedAt)} · לצפייה בלבד
          {expiresAt ? ` · הקישור בתוקף עד ${formatGeneratedAt(expiresAt).split(",")[0]}` : ""}
        </p>
      </header>

      <section aria-label="סיכום" className="grid grid-cols-2 gap-2 [&>*:last-child:nth-child(odd)]:col-span-2">
        {cards}
      </section>

      {snapshot.categories.length > 0 && (
        <section aria-label="סיכום לפי קטגוריות" className="flex flex-col gap-2">
          <h2 className="text-sm font-bold text-stone-700">סיכום לפי קטגוריות</h2>
          <div className="overflow-hidden rounded-2xl border border-amber-100 bg-white">
            <table className="w-full text-right text-sm">
              <thead className="bg-amber-500 text-xs text-white">
                <tr>
                  <th className="px-3 py-2 font-semibold">קטגוריה</th>
                  <th className="px-3 py-2 font-semibold">תנועות</th>
                  <th className="px-3 py-2 font-semibold">סכום</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {snapshot.categories.map((row) => (
                  <tr key={row.name}>
                    <td className="px-3 py-2 text-stone-800">
                      {row.name}
                      {row.isIncome && <span className="ms-1 text-[10px] text-emerald-600">הכנסה</span>}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-stone-500">{row.count}</td>
                    <td className={`px-3 py-2 font-semibold tabular-nums ${row.isIncome ? "text-emerald-700" : "text-stone-800"}`}>{formatCurrency(row.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section aria-label="פירוט תנועות" className="flex flex-col gap-2">
        <h2 className="text-sm font-bold text-stone-700">פירוט תנועות ({snapshot.rows.length})</h2>
        {snapshot.rows.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-amber-200 p-5 text-center text-sm text-stone-400">אין תנועות</p>
        ) : (
          <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-amber-100 bg-white">
            {snapshot.rows.map((row, index) => (
              <li key={`${row.date}-${index}`} className="flex items-start gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-stone-800">{row.store}</p>
                  <p className="truncate text-[11px] text-stone-400">
                    {row.category} · {formatIsoDate(row.date)} · {MOVEMENT_LABEL[row.type]}
                  </p>
                  {row.notes && <p className="text-[11px] italic text-stone-500">{row.notes.split("\n")[0]}</p>}
                </div>
                <span className={`shrink-0 text-sm font-semibold tabular-nums ${row.type === "income" ? "text-emerald-700" : "text-stone-800"}`}>
                  {row.pending ? "בבירור" : `${row.type === "income" ? "+" : ""}${formatCurrency(row.amount)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
