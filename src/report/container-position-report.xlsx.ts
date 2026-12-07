import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import type { ContainerPositionReport } from './container-position-report.service.js';
import { REPORT_COMPANY } from './report.constants.js';

const COLUMNS: { header: string; width: number }[] = [
  { header: 'STUFFING', width: 16 },
  { header: 'NO', width: 5 },
  { header: 'NO. POL', width: 14 },
  { header: 'DRIVER', width: 20 },
  { header: 'NO HP', width: 16 },
  { header: 'CONTAINER', width: 15 },
  { header: 'SEAL', width: 13 },
  { header: 'TARE', width: 11 },
  { header: 'FEET', width: 9 },
  { header: 'No Booking / No BL', width: 17 },
  { header: 'TUJUAN', width: 17 },
  { header: 'POSISI', width: 20 },
  { header: 'FEET ACTUAL', width: 14 },
  { header: 'NO.INVOICE', width: 17 },
];
const LAST_COL = COLUMNS.length; // 14
const border = { style: 'thin' as const };
const allBorders = { top: border, left: border, bottom: border, right: border };

// Logo dibaca dari berkas; bila tidak ada, laporan tetap dibuat tanpa logo.
async function loadLogo(): Promise<Buffer | null> {
  const path = process.env.REPORT_LOGO_PATH || join(process.cwd(), 'assets', 'aretelogo.png');
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

export async function buildContainerPositionWorkbook(report: ContainerPositionReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = REPORT_COMPANY.name;
  wb.created = new Date();
  const ws = wb.addWorksheet('Posisi Container', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });
  COLUMNS.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));

  // --- Kop surat: logo di kiri, teks di kanan logo (kolom D sampai akhir) ---
  const logo = await loadLogo();
  if (logo) {
    const id = wb.addImage({ buffer: logo as unknown as ExcelJS.Buffer, extension: 'png' });
    ws.addImage(id, { tl: { col: 0.1, row: 0.1 }, ext: { width: 170, height: 95 } });
  }
  const headLines: { text: string; size: number; bold?: boolean }[] = [
    { text: REPORT_COMPANY.name, size: 16, bold: true },
    ...REPORT_COMPANY.tagline.map((t) => ({ text: t, size: 9 })),
    { text: REPORT_COMPANY.address, size: 8 },
    ...REPORT_COMPANY.contact.map((t) => ({ text: t, size: 8 })),
  ];
  headLines.forEach((l, i) => {
    const r = i + 1;
    ws.mergeCells(r, 4, r, LAST_COL);
    const cell = ws.getCell(r, 4);
    cell.value = l.text;
    cell.font = { name: 'Arial', size: l.size, bold: l.bold ?? false };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(r).height = l.size >= 16 ? 26 : 15;
  });

  // --- Judul dan tanggal ---
  const titleRow = 8;
  ws.mergeCells(titleRow, 1, titleRow, LAST_COL);
  const title = ws.getCell(titleRow, 1);
  title.value = 'LAPORAN PERKEMBANGAN POSISI CONTAINER';
  title.font = { name: 'Arial', size: 12, bold: true };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(titleRow).height = 22;

  const dateRow = 9;
  ws.mergeCells(dateRow, 1, dateRow, LAST_COL);
  const date = ws.getCell(dateRow, 1);
  date.value = `Per hari ini Tanggal: ${report.reportDate}`;
  date.font = { name: 'Arial', size: 10 };
  date.alignment = { horizontal: 'center', vertical: 'middle' };
  date.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFCC' } };
  ws.getRow(dateRow).height = 18;

  // --- Tabel ---
  const headerRow = 11;
  COLUMNS.forEach((c, i) => {
    const cell = ws.getCell(headerRow, i + 1);
    cell.value = c.header;
    cell.font = { name: 'Arial', size: 9, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
    cell.border = allBorders;
  });
  ws.getRow(headerRow).height = 28;

  if (report.rows.length === 0) {
    const r = headerRow + 1;
    ws.mergeCells(r, 1, r, LAST_COL);
    const cell = ws.getCell(r, 1);
    cell.value = 'Tidak ada data untuk ditampilkan';
    cell.font = { name: 'Arial', size: 9, italic: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let c = 1; c <= LAST_COL; c++) ws.getCell(r, c).border = allBorders;
    ws.getRow(r).height = 24;
  }

  report.rows.forEach((row, i) => {
    const r = headerRow + 1 + i;
    const values: (string | number | null)[] = [
      row.stuffing,
      row.no,
      row.plateNo,
      row.driverName,
      row.driverPhone,
      row.containerNo,
      row.sealNo,
      row.tare,
      row.feet,
      row.bookingNo,
      row.destination,
      row.position,
      row.feetActual,
      row.invoiceNo,
    ];
    values.forEach((v, c) => {
      const cell = ws.getCell(r, c + 1);
      cell.value = v === '' ? null : v;
      cell.font = { name: 'Arial', size: 9 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = allBorders;
    });
    // Nomor HP tetap teks agar angka 0 di depan tidak hilang; TARE angka dengan satuan Kg.
    ws.getCell(r, 5).numFmt = '@';
    if (row.tare !== null) {
      ws.getCell(r, 8).numFmt = Number.isInteger(row.tare) ? '#,##0" Kg"' : '#,##0.00" Kg"';
    }
    ws.getRow(r).height = 30;
  });

  ws.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
