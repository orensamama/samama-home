import { formatGeneratedAt, formatShekel, typeLabel, type ReportData, type ReportParts } from "@/lib/reportData";
import { formatIsoDate } from "@/lib/budgetFilters";

const FONT = "Arial";
// A4 with 1.8 cm margins leaves roughly 9,700 twips of usable width.
const PAGE_WIDTH = 9700;

/**
 * An editable Word document (right-to-left): the report title, a summary table, the categories table
 * and the transactions table. docx is loaded on demand.
 */
export async function buildDocx(report: ReportData, parts: ReportParts): Promise<ArrayBuffer> {
  const docx = await import("docx");
  const { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, WidthType, AlignmentType, ShadingType, BorderStyle, TableLayoutType } = docx;

  const START = AlignmentType.START; // "right" in a right-to-left paragraph

  function run(text: string, options: { bold?: boolean; size?: number; color?: string } = {}) {
    return new TextRun({ text, font: FONT, rightToLeft: true, bold: options.bold, size: options.size ?? 22, color: options.color });
  }

  function paragraph(text: string, options: { bold?: boolean; size?: number; color?: string; after?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}) {
    return new Paragraph({
      bidirectional: true,
      alignment: options.align ?? START,
      spacing: { after: options.after ?? 80 },
      children: [run(text, options)],
    });
  }

  const border = { style: BorderStyle.SINGLE, size: 4, color: "D6D3D1" } as const;
  const borders = { top: border, bottom: border, left: border, right: border };

  function cell(text: string, width: number, options: { header?: boolean; bold?: boolean; fill?: string; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}) {
    return new TableCell({
      width: { size: width, type: WidthType.DXA },
      borders,
      margins: { top: 50, bottom: 50, left: 90, right: 90 },
      shading: options.header
        ? { type: ShadingType.CLEAR, color: "auto", fill: "F59E0B" }
        : options.fill
          ? { type: ShadingType.CLEAR, color: "auto", fill: options.fill }
          : undefined,
      children: [
        new Paragraph({
          bidirectional: true,
          alignment: options.align ?? START,
          children: [run(text, { bold: options.header || options.bold, size: 20, color: options.header ? "FFFFFF" : undefined })],
        }),
      ],
    });
  }

  function table(widths: number[], header: string[], body: string[][], options: { boldLast?: number; amountColumns?: number[] } = {}) {
    const total = widths.reduce((sum, width) => sum + width, 0);
    const rows = [
      new TableRow({ tableHeader: true, children: header.map((label, index) => cell(label, widths[index], { header: true })) }),
      ...body.map(
        (line, rowIndex) =>
          new TableRow({
            cantSplit: true,
            children: line.map((text, index) =>
              cell(text, widths[index], {
                bold: options.boldLast !== undefined && rowIndex >= body.length - options.boldLast,
                fill: options.boldLast !== undefined && rowIndex >= body.length - options.boldLast ? "FEF3C7" : undefined,
              })
            ),
          })
      ),
    ];
    return new Table({
      width: { size: total, type: WidthType.DXA },
      columnWidths: widths,
      layout: TableLayoutType.FIXED,
      visuallyRightToLeft: true,
      rows,
    });
  }

  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [
    paragraph(report.title, { bold: true, size: 36, after: 120 }),
    paragraph(`תקופה: ${report.period}`, { size: 24 }),
    ...report.filterLines.map((line) => paragraph(line, { size: 20, color: "57534E" })),
    paragraph(`הופק: ${formatGeneratedAt(report.generatedAt)}`, { size: 18, color: "78716C", after: 200 }),
  ];

  if (parts.summary) {
    const { summary } = report;
    children.push(paragraph("סיכום", { bold: true, size: 28, after: 100 }));
    children.push(
      table(
        [PAGE_WIDTH * 0.6, PAGE_WIDTH * 0.4].map(Math.round),
        ["סעיף", "סכום"],
        [
          ["הכנסות", formatShekel(summary.income)],
          ["הוצאות קבועות", formatShekel(summary.fixed)],
          ["הוצאות משתנות", formatShekel(summary.variable)],
          ["סה״כ הוצאות", formatShekel(summary.spent)],
          ["יתרה", formatShekel(summary.balance)],
        ],
        { boldLast: 2 }
      )
    );
    children.push(paragraph("", { after: 200 }));

    children.push(paragraph("סיכום לפי קטגוריות", { bold: true, size: 28, after: 100 }));
    const categoryRows = report.categories.map((row) => [row.name, row.isIncome ? "הכנסה" : "הוצאה", String(row.count), formatShekel(row.total)]);
    children.push(
      table(
        [0.4, 0.2, 0.15, 0.25].map((share) => Math.round(PAGE_WIDTH * share)),
        ["קטגוריה", "סוג", "תנועות", "סכום"],
        categoryRows.length > 0 ? categoryRows : [["אין נתונים", "", "", ""]]
      )
    );
    children.push(paragraph("", { after: 200 }));
  }

  if (parts.details) {
    children.push(paragraph(`פירוט תנועות (${report.rows.length})`, { bold: true, size: 28, after: 100 }));
    const shares = parts.notes ? [0.12, 0.2, 0.17, 0.13, 0.14, 0.24] : [0.15, 0.3, 0.22, 0.16, 0.17];
    const header = ["תאריך", "חנות / בית עסק", "קטגוריה", "סוג", "סכום", ...(parts.notes ? ["הערות"] : [])];
    const body = report.rows.map((row) => [
      formatIsoDate(row.date),
      row.store,
      row.category,
      typeLabel(row.type),
      row.pending ? "בבירור" : formatShekel(row.amount),
      ...(parts.notes ? [row.notes.replace(/\s*\n\s*/g, " · ")] : []),
    ]);
    children.push(
      table(
        shares.map((share) => Math.round(PAGE_WIDTH * share)),
        header,
        body.length > 0 ? body : [["אין תנועות", ...header.slice(1).map(() => "")]]
      )
    );
  }

  const document = new Document({
    creator: "פיננסממה",
    title: `${report.title} - ${report.period}`,
    styles: { default: { document: { run: { font: FONT, rightToLeft: true } } } },
    sections: [
      {
        properties: { page: { margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } },
        children,
      },
    ],
  });
  return Packer.toArrayBuffer(document);
}
