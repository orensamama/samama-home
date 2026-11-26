import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabaseClient";
import type { MovementType } from "@/lib/budgetFilters";
import type { ReportData } from "@/lib/reportData";

/**
 * Shareable report links. A link is a frozen snapshot of the filtered figures (table shared_reports,
 * migration 0027), readable only through its random token at /share/<token>. The browser can create,
 * check and revoke links but cannot list or read any other row: every door is a SECURITY DEFINER
 * function that needs the token (see the migration).
 */

export type ShareOptions = {
  showIncome: boolean;
  showBalance: boolean;
  showNotes: boolean;
  /** null = no expiry */
  expiresInDays: number | null;
};

export type SnapshotRow = {
  date: string;
  store: string;
  category: string;
  type: MovementType;
  amount: number;
  notes?: string;
  pending: boolean;
};

/** What is stored for a link. Anything the sharer switched off is simply not in here. */
export type ShareSnapshot = {
  v: 1;
  title: string;
  period: string;
  filterLines: string[];
  generatedAt: string;
  summary: { income?: number; fixed: number; variable: number; spent: number; balance?: number; count: number };
  categories: { name: string; total: number; count: number; isIncome: boolean }[];
  rows: SnapshotRow[];
  show: { income: boolean; balance: boolean; notes: boolean };
};

export function buildSnapshot(report: ReportData, options: ShareOptions): ShareSnapshot {
  const rows = report.rows
    .filter((row) => options.showIncome || row.type !== "income")
    .map<SnapshotRow>((row) => ({
      date: row.date,
      store: row.store,
      category: row.category,
      type: row.type,
      amount: row.amount,
      pending: row.pending,
      ...(options.showNotes && row.notes ? { notes: row.notes } : {}),
    }));
  const { summary } = report;
  return {
    v: 1,
    title: report.title,
    period: report.period,
    filterLines: report.filterLines,
    generatedAt: report.generatedAt,
    summary: {
      fixed: summary.fixed,
      variable: summary.variable,
      spent: summary.spent,
      count: rows.length,
      ...(options.showIncome ? { income: summary.income } : {}),
      ...(options.showBalance ? { balance: summary.balance } : {}),
    },
    categories: report.categories.filter((row) => options.showIncome || !row.isIncome),
    rows,
    show: { income: options.showIncome, balance: options.showBalance, notes: options.showNotes },
  };
}

// ---------------------------------------------------------------------------
// This device's list of links (the table can't be listed on purpose)
// ---------------------------------------------------------------------------

export type LocalShareLink = {
  token: string;
  title: string;
  period: string;
  createdAt: string;
  expiresAt: string | null;
};

const STORAGE_KEY = "samama-home:shared-links";

export function readLocalLinks(): LocalShareLink[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as LocalShareLink[]).filter((link) => typeof link?.token === "string") : [];
  } catch {
    return [];
  }
}

function writeLocalLinks(links: LocalShareLink[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(links.slice(0, 50)));
  } catch {
    /* private mode / full storage: the link still works, it just isn't listed here */
  }
}

export function shareUrl(token: string): string {
  return `${window.location.origin}/share/${token}`;
}

/** True when the failure means the 0027 migration hasn't been applied to the database yet. */
export function isMissingSharingSetup(error: PostgrestError | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST202" || // function not found in the schema cache
    error.code === "42883" || // undefined function
    error.code === "42P01" || // undefined table
    error.code === "PGRST205"
  );
}

export type CreateResult = { link: LocalShareLink | null; error: PostgrestError | null };

export async function createShareLink(report: ReportData, options: ShareOptions): Promise<CreateResult> {
  const snapshot = buildSnapshot(report, options);
  const expiresAt = options.expiresInDays ? new Date(Date.now() + options.expiresInDays * 86_400_000).toISOString() : null;
  const { data, error } = await supabase.rpc("create_shared_report", {
    p_title: `${report.title} - ${report.period}`,
    p_payload: snapshot,
    p_options: { showIncome: options.showIncome, showBalance: options.showBalance, showNotes: options.showNotes },
    p_expires_at: expiresAt,
  });
  if (error || typeof data !== "string") return { link: null, error };
  const link: LocalShareLink = {
    token: data,
    title: report.title,
    period: report.period,
    createdAt: new Date().toISOString(),
    expiresAt,
  };
  writeLocalLinks([link, ...readLocalLinks().filter((existing) => existing.token !== link.token)]);
  return { link, error: null };
}

/** This device's links that are still live on the server (revoked or expired ones are dropped from the list). */
export async function refreshLinks(): Promise<{ links: LocalShareLink[]; error: PostgrestError | null }> {
  const local = readLocalLinks();
  if (local.length === 0) return { links: [], error: null };
  const { data, error } = await supabase.rpc("shared_report_statuses", { p_tokens: local.map((link) => link.token) });
  if (error) return { links: local, error };
  const live = new Map((data as { token: string; expires_at: string | null }[]).map((row) => [row.token, row]));
  const links = local
    .filter((link) => live.has(link.token))
    .map((link) => ({ ...link, expiresAt: live.get(link.token)?.expires_at ?? null }));
  writeLocalLinks(links);
  return { links, error: null };
}

export async function revokeShareLink(token: string): Promise<{ links: LocalShareLink[]; error: PostgrestError | null }> {
  const { error } = await supabase.rpc("revoke_shared_report", { p_token: token });
  if (error) return { links: readLocalLinks(), error };
  const links = readLocalLinks().filter((link) => link.token !== token);
  writeLocalLinks(links);
  return { links, error: null };
}
