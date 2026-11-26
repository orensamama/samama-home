import { SETUP_SQL } from "@/lib/generated/setupSql";

// One-tap database maintenance: runs the app's bundled, idempotent setup SQL (the "safety net"
// migrations, including the shared-report tables) against the live Supabase project, so nobody has to
// open the SQL Editor.
//
//   POST /api/maintenance/migrate
//
// It talks to Supabase's Management API over HTTPS (no database password, no IPv6/pooler trouble) and
// needs ONE server-side environment variable, set once in the Vercel project settings:
//
//   SUPABASE_ACCESS_TOKEN   a personal access token from https://supabase.com/dashboard/account/tokens
//
// The project reference is read from NEXT_PUBLIC_SUPABASE_URL (https://<ref>.supabase.co).
//
// Safety: the request can only ever run the fixed SQL that ships inside the app (never anything the
// caller sends), that SQL is idempotent, calls must come from this site, and runs are rate limited.
// Without the token the route stays closed (503).

export const maxDuration = 60;

const COOLDOWN_MS = 15 * 1000;
let lastRunAt = 0;
let running = false;

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function projectRef(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    const ref = host.split(".")[0];
    return host.endsWith(".supabase.co") && /^[a-z0-9]{10,40}$/.test(ref) ? ref : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin) {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      /* falls through to the refusal below */
    }
    if (!host || originHost !== host) return json({ ok: false, error: "forbidden", message: "הבקשה נדחתה (מקור לא מוכר)." }, 403);
  }

  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) {
    return json(
      {
        ok: false,
        error: "not_configured",
        message:
          "ההרצה האוטומטית עוד לא מחוברת. חיבור חד-פעמי: ב-Vercel (Settings > Environment Variables) מוסיפים SUPABASE_ACCESS_TOKEN עם טוקן אישי מ-supabase.com/dashboard/account/tokens, ואז Redeploy.",
      },
      503
    );
  }
  const ref = projectRef();
  if (!ref) {
    return json({ ok: false, error: "no_project", message: "לא ניתן לזהות את פרויקט ה-Supabase מתוך NEXT_PUBLIC_SUPABASE_URL." }, 500);
  }

  const now = Date.now();
  if (running || now - lastRunAt < COOLDOWN_MS) {
    return json({ ok: false, error: "busy", message: "ההרצה כבר בעיצומה או רצה הרגע. נסו שוב בעוד כמה שניות." }, 429);
  }
  running = true;
  lastRunAt = now;

  try {
    const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: SETUP_SQL }),
      signal: AbortSignal.timeout(50_000),
    });
    if (response.ok) return json({ ok: true, message: "מסד הנתונים עודכן. אפשר להמשיך." });

    const detail = (await response.text().catch(() => "")).slice(0, 400);
    if (response.status === 401 || response.status === 403) {
      return json({ ok: false, error: "bad_token", message: "הטוקן של Supabase לא התקבל. יש ליצור טוקן אישי חדש ולעדכן את SUPABASE_ACCESS_TOKEN ב-Vercel.", detail }, 502);
    }
    if (response.status === 404) {
      return json({ ok: false, error: "no_project", message: "הפרויקט לא נמצא בחשבון של הטוקן. יש לוודא שהטוקן שייך לאותו חשבון Supabase.", detail }, 502);
    }
    return json({ ok: false, error: "sql_failed", message: "Supabase דחה את ההרצה.", detail }, 502);
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return json(
      { ok: false, error: timedOut ? "timeout" : "network", message: timedOut ? "ההרצה לקחה יותר מדי זמן. נסו שוב." : "לא הצלחנו להתחבר ל-Supabase." },
      504
    );
  } finally {
    running = false;
  }
}
