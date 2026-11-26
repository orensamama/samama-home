import { formatGeneratedAt, typeLabel, type ReportData, type ReportParts } from "@/lib/reportData";
import { formatIsoDate } from "@/lib/budgetFilters";

/**
 * A real .xlsx workbook, right-to-left, with up to two sheets:
 *  1. "סיכום לפי קטגוריות" -- the categories and live SUMIF totals,
 *  2. "פירוט תנועות מלא"   -- every transaction (optionally with the notes column) and live SUMIF totals.
 * exceljs is loaded on demand: it is large and only needed when someone exports.
 */
export async function buildXlsx(report: ReportData, parts: ReportParts): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "פיננסממה";
  workbook.created = new Date(report.generatedAt);

  const headerFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF59E0B" } } as const;
  const totalFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } } as const;
  const money = "#,##0.00";

  function intro(sheet: import("exceljs").Worksheet, columns: number): number {
    const lines = [report.title, `תקופה: ${report.period}`, ...report.filterLines, `הופק: ${formatGeneratedAt(report.generatedAt)}`];
    lines.forEach((line, index) => {
      const row = sheet.getRow(index + 1);
      row.getCell(1).value = line;
      row.getCell(1).font = index === 0 ? { bold: true, size: 14 } : { size: 10, color: { argb: "FF57534E" } };
      sheet.mergeCells(index + 1, 1, index + 1, columns);
    });
    return lines.length + 2; // one blank row, then the table header
  }

  function styleHeader(row: import("exceljs").Row, columns: number) {
    for (let col = 1; col <= columns; col++) {
      const cell = row.getCell(col);
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = headerFill;
      cell.alignment = { horizontal: "center", vertical: "middle" };
    }
  }

  function styleTotal(row: import("exceljs").Row, columns: number) {
    for (let col = 1; col <= columns; col++) {
      const cell = row.getCell(col);
      cell.font = { bold: true };
      cell.fill = totalFill;
    }
  }

  // --- Sheet 1: summary by category -------------------------------------------------------
  if (parts.summary) {
    const sheet = workbook.addWorksheet("סיכום לפי קטגוריות", { views: [{ rightToLeft: true }] });
    sheet.columns = [{ width: 28 }, { width: 14 }, { width: 12 }, { width: 16 }];
    const headerRowNumber = intro(sheet, 4);
    const header = sheet.getRow(headerRowNumber);
    ["קטגוריה", "סוג", "תנועות", "סכום (ש״ח)"].forEach((label, index) => (header.getCell(index + 1).value = label));
    styleHeader(header, 4);

    const first = headerRowNumber + 1;
    report.categories.forEach((category, index) => {
      const row = sheet.getRow(first + index);
      row.getCell(1).value = category.name;
      row.getCell(2).value = category.isIncome ? "הכנסה" : "הוצאה";
      row.getCell(3).value = category.count;
      row.getCell(4).value = category.total;
      row.getCell(4).numFmt = money;
    });
    const last = Math.max(first, first + report.categories.length - 1);
    const range = (column: string) => `${column}${first}:${column}${last}`;
    const incomeTotal = report.categories.filter((row) => row.isIncome).reduce((sum, row) => sum + row.total, 0);
    const expenseTotal = report.categories.filter((row) => !row.isIncome).reduce((sum, row) => sum + row.total, 0);

    const totals = [
      { label: "סה״כ הכנסות", formula: `SUMIF(${range("B")},"הכנסה",${range("D")})`, result: incomeTotal },
      { label: "סה״כ הוצאות", formula: `SUMIF(${range("B")},"הוצאה",${range("D")})`, result: expenseTotal },
    ];
    totals.forEach((total, index) => {
      const row = sheet.getRow(last + 2 + index);
      row.getCell(1).value = total.label;
      row.getCell(4).value = { formula: total.formula, result: total.result };
      row.getCell(4).numFmt = money;
      styleTotal(row, 4);
    });
    const balanceRow = sheet.getRow(last + 4);
    balanceRow.getCell(1).value = "יתרה (הכנסות פחות הוצאות)";
    balanceRow.getCell(4).value = { formula: `D${last + 2}-D${last + 3}`, result: incomeTotal - expenseTotal };
    balanceRow.getCell(4).numFmt = money;
    styleTotal(balanceRow, 4);
    sheet.views = [{ rightToLeft: true, state: "frozen", ySplit: headerRowNumber }];
  }

  // --- Sheet 2: every transaction ---------------------------------------------------------
  if (parts.details) {
    const sheet = workbook.addWorksheet("פירוט תנועות מלא", { views: [{ rightToLeft: true }] });
    const labels = ["תאריך", "חנות / בית עסק", "קטגוריה", "סוג", "סכום (ש״ח)"];
    const widths = [13, 30, 22, 16, 15];
    if (parts.notes) {
      labels.push("הערות");
      widths.push(40);
    }
    const columns = labels.length;
    sheet.columns = widths.map((width) => ({ width }));
    const headerRowNumber = intro(sheet, columns);
    const header = sheet.getRow(headerRowNumber);
    labels.forEach((label, index) => (header.getCell(index + 1).value = label));
    styleHeader(header, columns);

    const first = headerRowNumber + 1;
    report.rows.forEach((item, index) => {
      const row = sheet.getRow(first + index);
      const [year, month, day] = item.date.split("-").map(Number);
      row.getCell(1).value = year ? new Date(Date.UTC(year, month - 1, day, 12)) : formatIsoDate(item.date);
      row.getCell(1).numFmt = "dd/mm/yyyy";
      row.getCell(2).value = item.store;
      row.getCell(3).value = item.category;
      row.getCell(4).value = typeLabel(item.type);
      if (item.pending) {
        row.getCell(5).value = "בבירור";
      } else {
        row.getCell(5).value = item.amount;
        row.getCell(5).numFmt = money;
      }
      if (parts.notes) {
        row.getCell(6).value = item.notes;
        row.getCell(6).alignment = { wrapText: true, vertical: "top" };
      }
    });
    const last = Math.max(first, first + report.rows.length - 1);
    const typeRange = `D${first}:D${last}`;
    const amountRange = `E${first}:E${last}`;
    const incomeTotal = report.rows.filter((row) => row.type === "income").reduce((sum, row) => sum + row.amount, 0);
    const expenseTotal = report.rows.filter((row) => row.type !== "income").reduce((sum, row) => sum + row.amount, 0);

    const totals = [
      { label: "סה״כ הכנסות", formula: `SUMIF(${typeRange},"הכנסה",${amountRange})`, result: incomeTotal },
      { label: "סה״כ הוצאות", formula: `SUMIF(${typeRange},"הוצאה*",${amountRange})`, result: expenseTotal },
    ];
    totals.forEach((total, index) => {
      const row = sheet.getRow(last + 2 + index);
      row.getCell(1).value = total.label;
      row.getCell(5).value = { formula: total.formula, result: total.result };
      row.getCell(5).numFmt = money;
      styleTotal(row, columns);
    });
    const balanceRow = sheet.getRow(last + 4);
    balanceRow.getCell(1).value = "יתרה";
    balanceRow.getCell(5).value = { formula: `E${last + 2}-E${last + 3}`, result: incomeTotal - expenseTotal };
    balanceRow.getCell(5).numFmt = money;
    styleTotal(balanceRow, columns);
    sheet.views = [{ rightToLeft: true, state: "frozen", ySplit: headerRowNumber }];
  }

  const buffer = await workbook.xlsx.writeBuffer();
  // exceljs hands back a Buffer in Node and an ArrayBuffer in the browser; normalise to a plain ArrayBuffer.
  const bytes = new Uint8Array(buffer as ArrayBuffer);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
