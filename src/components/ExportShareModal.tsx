"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  ClipboardCopy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FileType2,
  Link2,
  Loader2,
  MessageCircle,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import SetupSqlButton from "@/components/SetupSqlButton";
import { MIME, copyText, downloadBytes } from "@/lib/download";
import { reportFileStem, reportToText, type ReportData, type ReportParts } from "@/lib/reportData";
import {
  createShareLink,
  isMissingSharingSetup,
  readLocalLinks,
  refreshLinks,
  revokeShareLink,
  shareUrl,
  type LocalShareLink,
  type ShareOptions,
} from "@/lib/sharedReports";
import { friendlyErrorMessage } from "@/lib/supabaseErrors";

type Tab = "export" | "share";
type ExportKind = "xlsx" | "pdf" | "docx";
type Message = { kind: "ok" | "error"; text: string } | null;

const rowButton =
  "flex min-h-[48px] w-full items-center gap-3 rounded-xl border border-amber-100 bg-white px-4 py-2.5 text-right text-sm font-semibold text-stone-800 transition-colors hover:bg-amber-50 active:scale-[0.99] disabled:opacity-50 dark:border-amber-950/30 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800";

function formatDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("he-IL", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

/**
 * "ייצוא ושיתוף": takes the report built from what the filters currently show and turns it into an
 * Excel / PDF / Word file, a clean text for the clipboard, or a private read-only link.
 */
export default function ExportShareModal({ report, onClose }: { report: ReportData; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("export");
  const [parts, setParts] = useState<ReportParts>({ summary: true, details: true, notes: true });
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [manualText, setManualText] = useState<string | null>(null);

  const [options, setOptions] = useState<ShareOptions>({ showIncome: true, showBalance: true, showNotes: false, expiresInDays: 7 });
  const [creating, setCreating] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [newLink, setNewLink] = useState<LocalShareLink | null>(null);
  const [links, setLinks] = useState<LocalShareLink[]>([]);
  const [armed, setArmed] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);

  const nothingSelected = !parts.summary && !parts.details;
  const activeParts: ReportParts = { ...parts, notes: parts.details && parts.notes };

  // This device's links: show what we have at once, then drop the ones that were revoked or expired.
  // (The first read happens in the effect, not during render, so the server and client markup agree.)
  const reloadLinks = useCallback(async () => {
    const { links: fresh, error } = await refreshLinks();
    setLinks(fresh);
    if (isMissingSharingSetup(error)) setNeedsSetup(true);
  }, []);
  useEffect(() => {
    if (tab !== "share") return;
    const timer = setTimeout(() => {
      setLinks(readLocalLinks());
      void reloadLinks();
    }, 0);
    return () => clearTimeout(timer);
  }, [tab, reloadLinks]);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(null), 3500);
    return () => clearTimeout(timer);
  }, [armed]);

  async function exportAs(kind: ExportKind) {
    if (nothingSelected) return;
    setBusy(kind);
    setMessage(null);
    try {
      const stem = reportFileStem(report);
      if (kind === "xlsx") {
        const { buildXlsx } = await import("@/lib/exportXlsx");
        downloadBytes(await buildXlsx(report, activeParts), `${stem}.xlsx`, MIME.xlsx);
      } else if (kind === "docx") {
        const { buildDocx } = await import("@/lib/exportDocx");
        downloadBytes(await buildDocx(report, activeParts), `${stem}.docx`, MIME.docx);
      } else {
        const { buildPdf } = await import("@/lib/exportPdf");
        downloadBytes(await buildPdf(report, activeParts), `${stem}.pdf`, MIME.pdf);
      }
      setMessage({ kind: "ok", text: "הקובץ מוכן ונשמר במכשיר." });
    } catch (error) {
      console.error("export failed", error);
      setMessage({ kind: "error", text: "לא הצלחנו להפיק את הקובץ. נסו שוב, ואם זה חוזר - רעננו את העמוד." });
    } finally {
      setBusy(null);
    }
  }

  async function copySummary() {
    if (nothingSelected) return;
    const text = reportToText(report, activeParts);
    if (await copyText(text)) {
      setCopiedText(true);
      setManualText(null);
      setTimeout(() => setCopiedText(false), 2500);
    } else {
      setManualText(text);
    }
  }

  async function create() {
    setCreating(true);
    setShareError(null);
    setNewLink(null);
    const { link, error } = await createShareLink(report, options);
    setCreating(false);
    if (error || !link) {
      if (isMissingSharingSetup(error)) setNeedsSetup(true);
      else setShareError(error ? friendlyErrorMessage(error) : "לא הצלחנו ליצור קישור.");
      return;
    }
    setNeedsSetup(false);
    setNewLink(link);
    setLinks(readLocalLinks());
  }

  async function revoke(token: string) {
    setArmed(null);
    const { links: remaining, error } = await revokeShareLink(token);
    setLinks(remaining);
    if (error) setShareError(friendlyErrorMessage(error));
    else if (newLink?.token === token) setNewLink(null);
  }

  async function copyLink(token: string) {
    if (await copyText(shareUrl(token))) {
      setCopiedLink(token);
      setTimeout(() => setCopiedLink((current) => (current === token ? null : current)), 2500);
    }
  }

  const whatsappHref = (link: LocalShareLink) =>
    `https://wa.me/?text=${encodeURIComponent(`${link.title} - ${link.period}\n${shareUrl(link.token)}`)}`;

  const expiryLabel = (link: LocalShareLink) => (link.expiresAt ? `בתוקף עד ${formatDay(link.expiresAt)}` : "ללא הגבלת זמן");

  const check = (label: string, checked: boolean, onChange: (value: boolean) => void, hint?: string, disabled = false) => (
    <label className={`flex items-start gap-2 text-sm ${disabled ? "opacity-50" : ""}`}>
      <input type="checkbox" className="mt-1" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>
        <span className="text-stone-800 dark:text-stone-100">{label}</span>
        {hint && <span className="block text-[11px] text-stone-400 dark:text-stone-500">{hint}</span>}
      </span>
    </label>
  );

  const linkRow = (link: LocalShareLink) => (
    <li key={link.token} className="flex flex-col gap-1.5 rounded-xl border border-amber-100 bg-white p-2.5 dark:border-amber-950/30 dark:bg-stone-900">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate font-semibold text-stone-800 dark:text-stone-100">{link.period}</span>
        <span className="shrink-0 text-[11px] text-stone-400">{expiryLabel(link)}</span>
      </div>
      <p dir="ltr" className="truncate text-left text-[11px] text-stone-400">
        {shareUrl(link.token)}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => void copyLink(link.token)} className="flex items-center gap-1 rounded-lg border border-amber-200 px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-50 dark:border-amber-900/50 dark:text-amber-400 dark:hover:bg-stone-800">
          {copiedLink === link.token ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
          {copiedLink === link.token ? "הועתק!" : "העתק קישור"}
        </button>
        <a href={whatsappHref(link)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 rounded-lg border border-emerald-200 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/50 dark:text-emerald-400 dark:hover:bg-stone-800">
          <MessageCircle className="h-3.5 w-3.5" />
          שלח בוואטסאפ
        </a>
        <a href={shareUrl(link.token)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800">
          <ExternalLink className="h-3.5 w-3.5" />
          פתיחה
        </a>
        {armed === link.token ? (
          <button type="button" onClick={() => void revoke(link.token)} className="ms-auto flex items-center gap-1 rounded-lg bg-red-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-600">
            <Trash2 className="h-3.5 w-3.5" />
            בטוח? בטל שיתוף
          </button>
        ) : (
          <button type="button" onClick={() => setArmed(link.token)} className="ms-auto flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30">
            <Trash2 className="h-3.5 w-3.5" />
            בטל שיתוף
          </button>
        )}
      </div>
    </li>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label="ייצוא ושיתוף">
      <div className="flex max-h-[90dvh] w-full flex-col gap-3 overflow-y-auto rounded-t-3xl bg-[#fdf8f1] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-lg sm:max-w-md sm:rounded-3xl dark:bg-stone-950">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-bold text-stone-800 dark:text-stone-100">
            <Share2 className="h-5 w-5 text-amber-500" />
            ייצוא ושיתוף
          </h2>
          <button type="button" onClick={onClose} aria-label="סגירה" className="rounded-full p-1.5 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-stone-600 dark:bg-amber-950/20 dark:text-stone-300">
          {report.period} · {report.rows.length} תנועות
          {report.filterLines.length > 0 && <span className="block text-stone-500 dark:text-stone-400">{report.filterLines.join(" · ")}</span>}
        </p>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 dark:bg-stone-800" role="tablist">
          {(
            [
              ["export", "ייצוא קובץ"],
              ["share", "שתף קישור צפייה"],
            ] as [Tab, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                tab === value ? "bg-white text-amber-700 shadow-sm dark:bg-stone-900 dark:text-amber-400" : "text-stone-500 dark:text-stone-400"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "export" && (
          <div className="flex flex-col gap-3">
            <fieldset className="flex flex-col gap-2 rounded-xl border border-amber-100 bg-white p-3 dark:border-amber-950/30 dark:bg-stone-900">
              <legend className="px-1 text-xs font-bold text-stone-500 dark:text-stone-400">מה לכלול</legend>
              {check("סיכום לפי קטגוריות", parts.summary, (summary) => setParts({ ...parts, summary }))}
              {check("פירוט שורות מלא", parts.details, (details) => setParts({ ...parts, details }))}
              {check("עמודת הערות", parts.notes, (notes) => setParts({ ...parts, notes }), undefined, !parts.details)}
              {nothingSelected && <p className="text-[11px] text-rose-600">יש לבחור לפחות סיכום או פירוט.</p>}
            </fieldset>

            <button type="button" className={rowButton} disabled={nothingSelected || busy !== null} onClick={() => void exportAs("xlsx")}>
              {busy === "xlsx" ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-emerald-600" /> : <FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-600" />}
              <span className="flex-1">Excel (‎.xlsx)</span>
              <span className="text-[11px] font-normal text-stone-400">2 לשוניות + נוסחאות</span>
            </button>
            <button type="button" className={rowButton} disabled={nothingSelected || busy !== null} onClick={() => void exportAs("pdf")}>
              {busy === "pdf" ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-rose-500" /> : <FileText className="h-5 w-5 shrink-0 text-rose-500" />}
              <span className="flex-1">PDF</span>
              <span className="text-[11px] font-normal text-stone-400">להדפסה ולשליחה</span>
            </button>
            <button type="button" className={rowButton} disabled={nothingSelected || busy !== null} onClick={() => void exportAs("docx")}>
              {busy === "docx" ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-sky-600" /> : <FileType2 className="h-5 w-5 shrink-0 text-sky-600" />}
              <span className="flex-1">Word (‎.docx)</span>
              <span className="text-[11px] font-normal text-stone-400">מסמך לעריכה</span>
            </button>
            <button type="button" className={rowButton} disabled={nothingSelected || busy !== null} onClick={() => void copySummary()}>
              {copiedText ? <Check className="h-5 w-5 shrink-0 text-emerald-500" /> : <ClipboardCopy className="h-5 w-5 shrink-0 text-amber-500" />}
              <span className="flex-1">{copiedText ? "הועתק!" : "העתקת סיכום (לוואטסאפ / מייל)"}</span>
            </button>

            {manualText && (
              <textarea
                readOnly
                value={manualText}
                rows={8}
                onFocus={(event) => event.currentTarget.select()}
                className="w-full resize-none rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-stone-600 outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300"
              />
            )}
            {message && (
              <p role={message.kind === "error" ? "alert" : "status"} className={`text-xs ${message.kind === "error" ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400"}`}>
                {message.text}
              </p>
            )}
          </div>
        )}

        {tab === "share" && (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-stone-500 dark:text-stone-400">
              נוצר קישור פרטי לתצוגה בלבד: מי שמקבל אותו רואה רק את הנתונים המסוננים שמוצגים כאן, בלי גישה לשאר האפליקציה. הקישור הוא תמונת מצב ולא מתעדכן.
            </p>

            <fieldset className="flex flex-col gap-2 rounded-xl border border-amber-100 bg-white p-3 dark:border-amber-950/30 dark:bg-stone-900">
              <legend className="px-1 text-xs font-bold text-stone-500 dark:text-stone-400">מה לחשוף</legend>
              {check("סיכום הכנסות", options.showIncome, (showIncome) => setOptions({ ...options, showIncome }), "כשכבוי, גם שורות ההכנסה לא נשמרות בקישור")}
              {check("יתרה סופית", options.showBalance, (showBalance) => setOptions({ ...options, showBalance }), !options.showIncome && options.showBalance ? "שימו לב: היתרה חושפת גם את סך ההכנסות" : undefined)}
              {check("הערות אישיות", options.showNotes, (showNotes) => setOptions({ ...options, showNotes }), "כבוי כברירת מחדל")}
              <label className="flex items-center justify-between gap-2 pt-1 text-sm text-stone-800 dark:text-stone-100">
                תוקף הקישור
                <select
                  value={options.expiresInDays === null ? "none" : String(options.expiresInDays)}
                  onChange={(event) => setOptions({ ...options, expiresInDays: event.target.value === "none" ? null : Number(event.target.value) })}
                  className="rounded-lg border border-amber-200 bg-white px-2 py-1.5 text-sm dark:border-amber-900/50 dark:bg-stone-950"
                >
                  <option value="7">7 ימים</option>
                  <option value="none">ללא הגבלת זמן</option>
                </select>
              </label>
            </fieldset>

            <button
              type="button"
              onClick={() => void create()}
              disabled={creating || needsSetup}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition active:scale-95 hover:bg-amber-600 disabled:opacity-60"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
              {creating ? "יוצר קישור..." : "צור קישור לשיתוף"}
            </button>

            {needsSetup && (
              <div role="alert" className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                <p>כדי לשתף קישורים צריך לעדכן פעם אחת את מסד הנתונים (טבלת shared_reports). זה לוקח כמה שניות:</p>
                <SetupSqlButton onApplied={() => { setNeedsSetup(false); void reloadLinks(); }} />
              </div>
            )}
            {shareError && (
              <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                {shareError}
              </p>
            )}

            {newLink && (
              <div className="flex flex-col gap-1.5">
                <p className="flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" />
                  הקישור נוצר
                </p>
                <ul>{linkRow(newLink)}</ul>
              </div>
            )}

            {links.filter((link) => link.token !== newLink?.token).length > 0 && (
              <div className="flex flex-col gap-1.5">
                <h3 className="text-xs font-bold text-stone-500 dark:text-stone-400">קישורים פעילים</h3>
                <ul className="flex flex-col gap-2">{links.filter((link) => link.token !== newLink?.token).map(linkRow)}</ul>
              </div>
            )}
            <p className="text-[11px] text-stone-400 dark:text-stone-500">רשימת הקישורים נשמרת במכשיר הזה. ביטול שיתוף מוחק את הקישור מיידית.</p>
          </div>
        )}
      </div>
    </div>
  );
}
