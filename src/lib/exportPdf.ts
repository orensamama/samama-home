import { formatGeneratedAt, formatShekel, typeLabel, type ReportData, type ReportParts } from "@/lib/reportData";
import { formatIsoDate } from "@/lib/budgetFilters";

/** Loads one of the bundled TTF files (the browser fetches /fonts/<file>; tests read it from disk). */
export type FontLoader = (file: string) => Promise<ArrayBuffer>;

export const browserFontLoader: FontLoader = async (file) => {
  const response = await fetch(`/fonts/${file}`);
  if (!response.ok) throw new Error(`לא ניתן לטעון את הגופן (${response.status})`);
  return response.arrayBuffer();
};

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - MARGIN * 2;
const RIGHT = PAGE_W - MARGIN;
const BOTTOM = PAGE_H - 16;

type Column = { title: string; width: number; align: "right" | "center" };
type Rgb = [number, number, number];

/**
 * A real PDF, right-to-left, drawn directly (no screenshotting of the page, so it can't hang the
 * screen). The Heebo font is embedded so Hebrew prints correctly, the text is reordered for display
 * with the Unicode bidi algorithm, and the shekel sign is spelled "ש״ח" (it is missing from many fonts).
 */
export async function buildPdf(report: ReportData, parts: ReportParts, loadFont: FontLoader = browserFontLoader): Promise<ArrayBuffer> {
  const [{ jsPDF }, bidiModule, regular, bold] = await Promise.all([
    import("jspdf"),
    import("bidi-js"),
    loadFont("Heebo_400Regular.ttf"),
    loadFont("Heebo_700Bold.ttf"),
  ]);
  const bidi = bidiModule.default();

  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  doc.addFileToVFS("Heebo-Regular.ttf", toBase64(regular));
  doc.addFont("Heebo-Regular.ttf", "Heebo", "normal");
  doc.addFileToVFS("Heebo-Bold.ttf", toBase64(bold));
  doc.addFont("Heebo-Bold.ttf", "Heebo", "bold");
  doc.setProperties({ title: `${report.title} - ${report.period}`, creator: "פיננסממה" });

  /** Logical text -> the order its glyphs must be drawn left to right (right-to-left paragraph). */
  function visual(input: string): string {
    const text = input.replace(/[\r\n\t]+/g, " ").replace(/[\u{10000}-\u{10FFFF}]/gu, "");
    if (!text) return "";
    const levels = bidi.getEmbeddingLevels(text, "rtl");
    const chars = text.split("");
    // (the mirrored-characters helper takes the per-character levels array, not the whole result)
    bidi.getMirroredCharactersMap(text, levels.levels).forEach((mirrored: string, index: number) => {
      chars[index] = mirrored;
    });
    for (const [start, end] of bidi.getReorderSegments(text, levels)) {
      for (let i = start, j = end; i < j; i++, j--) [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join("");
  }

  function font(style: "normal" | "bold", size: number, color: Rgb = [41, 37, 36]) {
    doc.setFont("Heebo", style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  }

  // jsPDF runs its own (legacy) bidi pass on every string unless told the input is already in visual
  // order and the output should stay visual too -- that combination makes it leave our reordering alone.
  const asIs = { isInputVisual: true, isOutputVisual: true, isInputRtl: false, isOutputRtl: false } as const;

  /** Draws one line, its right edge at x. */
  function drawRight(text: string, x: number, y: number) {
    doc.text(visual(text), x, y, { align: "right", ...asIs });
  }
  function drawCenter(text: string, x: number, y: number) {
    doc.text(visual(text), x, y, { align: "center", ...asIs });
  }

  /** Wraps logical text to a width (current font), hard-cutting anything that still doesn't fit. */
  function wrap(text: string, width: number, maxLines = 99): string[] {
    const clean = text.replace(/[\r\n\t]+/g, " ").trim();
    if (!clean) return [""];
    const raw = doc.splitTextToSize(clean, width) as string[];
    const lines = raw.map((line) => {
      let current = line;
      while (current.length > 1 && doc.getTextWidth(visual(current)) > width) current = current.slice(0, -1);
      return current;
    });
    if (lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      kept[maxLines - 1] = `${kept[maxLines - 1].replace(/\s+\S*$/, "")}...`;
      return kept;
    }
    return lines;
  }

  let y = MARGIN;
  function ensure(height: number, redrawHeader?: () => void) {
    if (y + height <= BOTTOM) return;
    doc.addPage();
    y = MARGIN;
    redrawHeader?.();
  }

  // --- Title block ---------------------------------------------------------------------
  font("bold", 20, [180, 83, 9]);
  drawRight(report.title, RIGHT, y + 6);
  y += 12;
  font("bold", 12);
  drawRight(`תקופה: ${report.period}`, RIGHT, y);
  y += 6;
  font("normal", 9, [87, 83, 78]);
  for (const line of report.filterLines) {
    for (const wrapped of wrap(line, CONTENT_W)) {
      drawRight(wrapped, RIGHT, y);
      y += 4.6;
    }
  }
  font("normal", 8, [120, 113, 108]);
  drawRight(`הופק: ${formatGeneratedAt(report.generatedAt)}`, RIGHT, y);
  y += 3;
  doc.setDrawColor(245, 158, 11);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, y, RIGHT, y);
  y += 8;

  // --- Summary cards -------------------------------------------------------------------
  if (parts.summary) {
    const { summary } = report;
    const gap = 4;
    const cardW = (CONTENT_W - gap * 3) / 4;
    const cards: { label: string; value: string; color: Rgb }[] = [
      { label: "הכנסות", value: formatShekel(summary.income), color: [4, 120, 87] },
      { label: "הוצאות קבועות", value: formatShekel(summary.fixed), color: [41, 37, 36] },
      { label: "הוצאות משתנות", value: formatShekel(summary.variable), color: [41, 37, 36] },
      { label: "יתרה", value: formatShekel(summary.balance), color: summary.balance < 0 ? [190, 18, 60] : [4, 120, 87] },
    ];
    cards.forEach((card, index) => {
      const right = RIGHT - index * (cardW + gap);
      doc.setFillColor(255, 251, 235);
      doc.setDrawColor(253, 230, 138);
      doc.setLineWidth(0.3);
      doc.roundedRect(right - cardW, y, cardW, 17, 2, 2, "FD");
      font("normal", 8, [120, 113, 108]);
      drawRight(card.label, right - 3, y + 6);
      font("bold", 11, card.color);
      drawRight(card.value, right - 3, y + 13);
    });
    y += 17 + 4;
    font("normal", 8.5, [87, 83, 78]);
    drawRight(`סה״כ הוצאות: ${formatShekel(summary.spent)} · ${summary.count} תנועות`, RIGHT, y + 2);
    y += 10;
  }

  // --- Generic table ------------------------------------------------------------------
  function drawTable(columns: Column[], body: string[][], options: { emphasizeLast?: number; maxNoteLines?: number } = {}) {
    const lineH = 4.4;
    const padY = 1.8;
    const padX = 2;

    function columnRight(index: number): number {
      let x = RIGHT;
      for (let i = 0; i < index; i++) x -= columns[i].width;
      return x;
    }

    function header() {
      doc.setFillColor(245, 158, 11);
      doc.rect(MARGIN, y, CONTENT_W, 7.5, "F");
      font("bold", 9, [255, 255, 255]);
      columns.forEach((column, index) => {
        const right = columnRight(index);
        if (column.align === "center") drawCenter(column.title, right - column.width / 2, y + 5.1);
        else drawRight(column.title, right - padX, y + 5.1);
      });
      y += 7.5;
    }

    ensure(7.5 + 8);
    header();
    body.forEach((cells, rowIndex) => {
      const emphasized = options.emphasizeLast !== undefined && rowIndex >= body.length - options.emphasizeLast;
      font(emphasized ? "bold" : "normal", 9);
      const wrapped = cells.map((text, index) =>
        wrap(text, columns[index].width - padX * 2, index === columns.length - 1 ? (options.maxNoteLines ?? 3) : 2)
      );
      const lines = Math.max(...wrapped.map((cellLines) => cellLines.length));
      const height = lines * lineH + padY * 2;
      ensure(height, header);
      if (emphasized) {
        doc.setFillColor(254, 243, 199);
        doc.rect(MARGIN, y, CONTENT_W, height, "F");
      } else if (rowIndex % 2 === 1) {
        doc.setFillColor(250, 247, 242);
        doc.rect(MARGIN, y, CONTENT_W, height, "F");
      }
      font(emphasized ? "bold" : "normal", 9);
      wrapped.forEach((cellLines, index) => {
        const right = columnRight(index);
        cellLines.forEach((line, lineIndex) => {
          const baseline = y + padY + lineH * (lineIndex + 1) - 1.1;
          if (columns[index].align === "center") drawCenter(line, right - columns[index].width / 2, baseline);
          else drawRight(line, right - padX, baseline);
        });
      });
      y += height;
      doc.setDrawColor(231, 229, 228);
      doc.setLineWidth(0.1);
      doc.line(MARGIN, y, RIGHT, y);
    });
    y += 6;
  }

  function sectionTitle(text: string) {
    ensure(16);
    font("bold", 13, [68, 64, 60]);
    drawRight(text, RIGHT, y + 4);
    y += 8;
  }

  // --- Categories ----------------------------------------------------------------------
  if (parts.summary) {
    sectionTitle("סיכום לפי קטגוריות");
    const rows = report.categories.map((row) => [row.name, row.isIncome ? "הכנסה" : "הוצאה", String(row.count), formatShekel(row.total)]);
    drawTable(
      [
        { title: "קטגוריה", width: 84, align: "right" },
        { title: "סוג", width: 30, align: "center" },
        { title: "תנועות", width: 24, align: "center" },
        { title: "סכום", width: 44, align: "right" },
      ],
      rows.length > 0 ? rows : [["אין נתונים", "", "", ""]]
    );
  }

  // --- Transactions --------------------------------------------------------------------
  if (parts.details) {
    sectionTitle(`פירוט תנועות (${report.rows.length})`);
    const columns: Column[] = parts.notes
      ? [
          { title: "תאריך", width: 22, align: "center" },
          { title: "חנות / בית עסק", width: 38, align: "right" },
          { title: "קטגוריה", width: 30, align: "right" },
          { title: "סוג", width: 25, align: "right" },
          { title: "סכום", width: 28, align: "right" },
          { title: "הערות", width: 39, align: "right" },
        ]
      : [
          { title: "תאריך", width: 26, align: "center" },
          { title: "חנות / בית עסק", width: 56, align: "right" },
          { title: "קטגוריה", width: 44, align: "right" },
          { title: "סוג", width: 28, align: "right" },
          { title: "סכום", width: 28, align: "right" },
        ];
    const rows = report.rows.map((row) => [
      formatIsoDate(row.date),
      row.store,
      row.category,
      typeLabel(row.type),
      row.pending ? "בבירור" : `${row.type === "income" ? "+" : ""}${formatShekel(row.amount)}`,
      ...(parts.notes ? [row.notes] : []),
    ]);
    drawTable(columns, rows.length > 0 ? rows : [["אין תנועות", ...columns.slice(1).map(() => "")]]);
  }

  // --- Footer on every page ------------------------------------------------------------
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    font("normal", 8, [120, 113, 108]);
    drawCenter(`עמוד ${page} מתוך ${pages}`, PAGE_W / 2, PAGE_H - 8);
  }

  return doc.output("arraybuffer");
}
