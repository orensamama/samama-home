import type { BudgetCategory, BudgetExpense } from "@/lib/budgetData";
import {
  MOVEMENT_LABEL,
  describeFilters,
  expenseName,
  formatIsoDate,
  movementType,
  periodLabel,
  summarizeExpenses,
  type MovementType,
  type TxFilters,
} from "@/lib/budgetFilters";

/**
 * One report, built once from the filtered movements and rendered by every output: Excel, PDF, Word,
 * the clipboard text and the shareable snapshot. Money is plain numbers; texts are Hebrew.
 */

export type ReportRow = {
  /** ISO date */
  date: string;
  store: string;
  category: string;
  type: MovementType;
  amount: number;
  notes: string;
  pending: boolean;
};

export type ReportCategory = { name: string; total: number; count: number; isIncome: boolean };

export type ReportData = {
  title: string;
  /** "אוקטובר 2026" / "01/10/2026 – 31/10/2026" / "כל התקופות" */
  period: string;
  /** The active narrowing filters, one per line (empty when nothing but the period is set). */
  filterLines: string[];
  generatedAt: string;
  summary: { income: number; fixed: number; variable: number; spent: number; balance: number; count: number };
  categories: ReportCategory[];
  rows: ReportRow[];
};

/** What an export (or a shared link) may contain. */
export type ReportParts = {
  /** The summary by category (and the summary cards). */
  summary: boolean;
  /** The full transaction rows. */
  details: boolean;
  /** The notes column / lines. */
  notes: boolean;
};

export const REPORT_TITLE = "דוח פיננסממה";

export function buildReport(args: {
  expenses: BudgetExpense[];
  categoryById: Map<string, BudgetCategory>;
  filters: TxFilters;
  monthKey: string;
  storeNameByKey: Map<string, string>;
  now?: Date;
}): ReportData {
  const { expenses, categoryById, filters, monthKey, storeNameByKey } = args;
  const summary = summarizeExpenses(expenses, categoryById);
  const rows: ReportRow[] = expenses
    .map((expense) => {
      const category = expense.category_id ? categoryById.get(expense.category_id) : undefined;
      return {
        date: expense.date,
        store: expenseName(expense) || "ללא שם",
        category: category?.name ?? "ללא קטגוריה",
        type: movementType(expense, category),
        amount: expense.amount_pending ? 0 : Number(expense.amount) || 0,
        notes: (expense.notes ?? "").trim(),
        pending: Boolean(expense.amount_pending),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.store.localeCompare(b.store, "he"));

  return {
    title: REPORT_TITLE,
    period: periodLabel(filters, monthKey),
    filterLines: describeFilters(filters, categoryById, storeNameByKey),
    generatedAt: (args.now ?? new Date()).toISOString(),
    summary: {
      income: summary.income,
      fixed: summary.fixed,
      variable: summary.variable,
      spent: summary.spent,
      balance: summary.balance,
      count: summary.count,
    },
    categories: summary.byCategory.map((row) => ({ name: row.name, total: row.total, count: row.count, isIncome: row.isIncome })),
    rows,
  };
}

/** Plain-ASCII-safe money for files and text: "1,234.50 ש״ח" (the ₪ glyph is missing from many fonts). */
export function formatShekel(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const text = new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(rounded);
  return `${text} ש״ח`;
}

/** "26/11/2026 09:14" in Israel time. */
export function formatGeneratedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("he-IL", {
    timeZone: "Asia/Jerusalem",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function typeLabel(type: MovementType): string {
  return MOVEMENT_LABEL[type];
}

/** A clean text summary for WhatsApp / e-mail. */
export function reportToText(report: ReportData, parts: ReportParts): string {
  const lines: string[] = [report.title, `תקופה: ${report.period}`];
  for (const line of report.filterLines) lines.push(line);
  lines.push("");

  if (parts.summary) {
    const { summary } = report;
    lines.push("סיכום");
    lines.push(`הכנסות: ${formatShekel(summary.income)}`);
    lines.push(`הוצאות קבועות: ${formatShekel(summary.fixed)}`);
    lines.push(`הוצאות משתנות: ${formatShekel(summary.variable)}`);
    lines.push(`סה״כ הוצאות: ${formatShekel(summary.spent)}`);
    lines.push(`יתרה: ${formatShekel(summary.balance)}`);
    lines.push("");
    const categories = report.categories.filter((row) => row.total !== 0 || row.count > 0);
    if (categories.length > 0) {
      lines.push("לפי קטגוריות");
      for (const row of categories) lines.push(`• ${row.name}: ${formatShekel(row.total)}${row.isIncome ? " (הכנסה)" : ""}`);
      lines.push("");
    }
  }

  if (parts.details) {
    lines.push(`תנועות (${report.rows.length})`);
    for (const row of report.rows) {
      const amount = row.pending ? "בבירור" : `${row.type === "income" ? "+" : ""}${formatShekel(row.amount)}`;
      const note = parts.notes && row.notes ? ` - ${row.notes.split("\n")[0]}` : "";
      lines.push(`${formatIsoDate(row.date)} · ${row.store} · ${row.category} · ${amount}${note}`);
    }
    lines.push("");
  }

  lines.push(`הופק: ${formatGeneratedAt(report.generatedAt)}`);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** A file-name-safe stem: "פיננסממה-אוקטובר-2026". */
export function reportFileStem(report: ReportData): string {
  const period = report.period
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `פיננסממה-${period || "דוח"}`;
}
