import type { Metadata } from "next";
import { connection } from "next/server";
import { createClient } from "@supabase/supabase-js";
import SharedReportView from "@/components/SharedReportView";
import type { ShareSnapshot } from "@/lib/sharedReports";

// A private, read-only view of one shared report (see supabase/migrations/0027_shared_reports.sql).
// The only thing this page can read is the snapshot behind the token in the URL; there is no other
// data access and no navigation into the rest of the app.

export const metadata: Metadata = {
  title: "דוח משותף",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

type Loaded = { snapshot: ShareSnapshot; expiresAt: string | null };

async function loadSharedReport(token: string): Promise<Loaded | null> {
  // Tokens are 64 hex characters; anything else can't exist, so don't even ask the database.
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;

  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc("get_shared_report", { p_token: token });
  if (error) {
    console.error("get_shared_report failed", error.code, error.message);
    return null;
  }
  const row = data as { payload?: ShareSnapshot; expires_at?: string | null } | null;
  if (!row?.payload || row.payload.v !== 1) return null;
  return { snapshot: row.payload, expiresAt: row.expires_at ?? null };
}

export default async function SharedReportPage({ params }: { params: Promise<{ token: string }> }) {
  await connection(); // always read the live row, so a revoked link stops working at once
  const { token } = await params;
  const loaded = await loadSharedReport(token);

  if (!loaded) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="text-xl font-bold text-stone-800 dark:text-stone-100">הקישור לא זמין</h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">הקישור בוטל, פג תוקפו או שאינו נכון. אפשר לבקש מהשולח קישור חדש.</p>
      </div>
    );
  }
  return <SharedReportView snapshot={loaded.snapshot} expiresAt={loaded.expiresAt} />;
}
