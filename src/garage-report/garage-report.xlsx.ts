import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { REPORT_COMPANY } from '../report/report.constants.js';
import type {
  GarageReportService,
  TransactionRow,
} from './garage-report.service.js';

type Totals = Awaited<ReturnType<GarageReportService['periodTotals']>>;

/** Seluruh isi berkas mengikuti filter di UI: tanggal, jenis, dan sumber. */
export interface GarageWorkbookInput {
  rows: TransactionRow[];
  totalRows: number;
  truncated: boolean;
  totals: Totals;
  from: string;
  to: string;
  type?: string;
  source?: string;
}

const TYPE_LABEL: Record<string, string> = {
  IN: 'Masuk',
  OUT: 'Keluar',
  ADJUST: 'Penyesuaian',
};
const TITLE: Record<string, string> = {
  IN: 'LAPORAN STOK MASUK GARASI',
  OUT: 'LAPORAN STOK KELUAR GARASI',
  ADJUST: 'LAPORAN PENYESUAIAN STOK GARASI',
};
const SRC_LABEL: Record<string, string> = {
  OPENING_BALANCE: 'Saldo awal',
  PURCHASE_RECEIPT: 'Penerimaan pembelian',
  REPAIR_ORDER: 'Perintah perbaikan',
  STOCK_OPNAME: 'Stock opname',
  MANUAL_ADJUSTMENT: 'Penyesuaian manual',
};

const border = { style: 'thin' as const };
const box = { top: border, left: border, bottom: border, right: border };
const MONEY = '#,##0;[Red]-#,##0';
const LOGO_H = 130; // setinggi blok teks kop (6 baris)
const LOGO_W = Math.round((LOGO_H * 408) / 229); // rasio asli 408x229

const longDate = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

async function loadLogo(): Promise<Buffer | null> {
  const path =
    process.env.REPORT_LOGO_PATH ||
    join(process.cwd(), 'assets', 'aretelogo.png');
  try {
    return await readFile(path);
  } catch {
    return null; // tanpa logo, laporan tetap dibuat
  }
}

/** Kop surat. textCol = kolom awal teks (kolom sebelumnya cukup lebar untuk logo). */
async function kop(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  textCol: number,
  endCol: number,
): Promise<number> {
  const logo = await loadLogo();
  if (logo) {
    const id = wb.addImage({
      buffer: logo as unknown as ExcelJS.Buffer,
      extension: 'png',
    });
    ws.addImage(id, {
      tl: { col: 0.05, row: 0.1 },
      ext: { width: LOGO_W, height: LOGO_H },
    });
  }
  const lines: { text: string; size: number; bold?: boolean }[] = [
    { text: REPORT_COMPANY.name, size: 14, bold: true },
    ...REPORT_COMPANY.tagline.map((t: string) => ({ text: t, size: 9 })),
    { text: REPORT_COMPANY.address, size: 8 },
    ...REPORT_COMPANY.contact.map((t: string) => ({ text: t, size: 8 })),
  ];
  lines.forEach((l, i) => {
    const r = i + 1;
    ws.mergeCells(r, textCol, r, endCol);
    const c = ws.getCell(r, textCol);
    c.value = l.text;
    c.font = { name: 'Arial', size: l.size, bold: l.bold ?? false };
    c.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(r).height = l.size >= 14 ? 24 : 15;
  });
  return Math.max(lines.length, 7) + 2;
}

const centered = (
  ws: ExcelJS.Worksheet,
  r: number,
  lastCol: number,
  text: string,
  size: number,
  bold: boolean,
) => {
  ws.mergeCells(r, 1, r, lastCol);
  const c = ws.getCell(r, 1);
  c.value = text;
  c.font = { name: 'Arial', size, bold };
  c.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(r).height = size >= 12 ? 22 : 16;
};

const head = (ws: ExcelJS.Worksheet, row: number, cols: string[]) => {
  cols.forEach((h, i) => {
    const c = ws.getCell(row, i + 1);
    c.value = h;
    c.font = { name: 'Arial', size: 9, bold: true };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFD9D9D9' },
    };
    c.border = box;
  });
  ws.getRow(row).height = 26;
};

const body = (
  ws: ExcelJS.Worksheet,
  row: number,
  vals: (string | number)[],
  money: number[] = [],
  bold = false,
) => {
  vals.forEach((v, i) => {
    const c = ws.getCell(row, i + 1);
    c.value = v;
    c.font = { name: 'Arial', size: 9, bold };
    c.border = box;
    if (bold)
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF2F2F2' },
      };
    if (money.includes(i)) c.numFmt = MONEY;
  });
};

const pageSetup = (ws: ExcelJS.Worksheet) => {
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.3,
      right: 0.3,
      top: 0.4,
      bottom: 0.4,
      header: 0.2,
      footer: 0.2,
    },
  };
};

export async function buildGarageWorkbook(
  d: GarageWorkbookInput,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = REPORT_COMPANY.name;
  wb.created = new Date();

  const title = (d.type && TITLE[d.type]) || 'LAPORAN MUTASI STOK GARASI';
  const periodLine = `Periode: ${longDate(d.from)} s/d ${longDate(d.to)}`;
  const filterLine = [
    `Jenis: ${d.type ? (TYPE_LABEL[d.type] ?? d.type) : 'Semua (Masuk, Keluar, Penyesuaian)'}`,
    `Sumber: ${d.source ? (SRC_LABEL[d.source] ?? d.source) : 'Semua'}`,
  ].join('   |   ');
  const printed = `Dicetak: ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB`;
  const single = d.type === 'IN' || d.type === 'OUT'; // satu arah: total boleh dijumlahkan
  const grandCount = d.totals.reduce((a, t) => a + t.count, 0);
  const grandValue = d.totals.reduce((a, t) => a + Math.abs(t.value), 0);

  // ------------------------------------------------------------ Ringkasan
  const s = wb.addWorksheet('Ringkasan');
  pageSetup(s);
  [16, 22, 22, 22, 24, 12].forEach((w, i) => (s.getColumn(i + 1).width = w));
  let r = await kop(wb, s, 3, 6);
  centered(s, r++, 5, title, 12, true);
  centered(s, r++, 5, periodLine, 10, false);
  centered(s, r++, 5, filterLine, 10, false);
  centered(s, r++, 5, printed, 8, false);
  r++;

  head(s, r++, [
    'Jenis',
    'Sumber',
    'Jumlah transaksi',
    'Nilai (Rp)',
    'Keterangan',
  ]);
  if (d.totals.length === 0) {
    s.mergeCells(r, 1, r, 5);
    s.getCell(r, 1).value = 'Tidak ada transaksi pada periode dan filter ini';
    s.getCell(r, 1).font = { name: 'Arial', size: 9, italic: true };
    s.getCell(r, 1).alignment = { horizontal: 'center' };
    r++;
  }
  for (const t of d.totals) {
    body(
      s,
      r++,
      [
        TYPE_LABEL[t.type] ?? t.type,
        SRC_LABEL[t.source] ?? t.source,
        t.count,
        t.type === 'ADJUST' ? t.value : Math.abs(t.value),
        t.type === 'ADJUST' ? 'Bertanda (+/-)' : '',
      ],
      [3],
    );
  }
  if (single && d.totals.length > 0) {
    body(
      s,
      r++,
      [
        `TOTAL ${TYPE_LABEL[d.type!].toUpperCase()}`,
        '',
        grandCount,
        grandValue,
        '',
      ],
      [3],
      true,
    );
    s.mergeCells(r - 1, 1, r - 1, 2);
  } else if (!d.type) {
    const n = s.getCell(r++, 1);
    n.value =
      'Masuk, keluar, dan penyesuaian tidak dijumlahkan menjadi satu angka. Pilih satu jenis untuk melihat totalnya.';
    n.font = { name: 'Arial', size: 8, italic: true };
  }

  // ------------------------------------------------------------ Transaksi
  const t = wb.addWorksheet('Transaksi');
  pageSetup(t);
  [17, 12, 20, 18, 16, 28, 7, 10, 14, 14, 20, 30].forEach(
    (w, i) => (t.getColumn(i + 1).width = w),
  );
  let tr = await kop(wb, t, 4, 12);
  centered(t, tr++, 12, `RINCIAN ${title.replace('LAPORAN ', '')}`, 12, true);
  centered(t, tr++, 12, periodLine, 10, false);
  centered(t, tr++, 12, filterLine, 10, false);
  if (d.truncated) {
    centered(
      t,
      tr++,
      12,
      `Menampilkan ${d.rows.length} dari ${d.totalRows} baris. Persempit periode untuk melihat semuanya.`,
      9,
      false,
    );
  }
  tr++;
  const headerRow = tr++;
  head(t, headerRow, [
    'Waktu (WIB)',
    'Jenis',
    'Sumber',
    'No. Dokumen',
    'Kode Part',
    'Nama Part',
    'Sat',
    'Qty',
    'Harga Satuan',
    'Total',
    'Pelaku',
    'Catatan',
  ]);
  d.rows.forEach((x) =>
    body(
      t,
      tr++,
      [
        x.at,
        TYPE_LABEL[x.type] ?? x.type,
        SRC_LABEL[x.source] ?? x.source,
        x.documentNo,
        x.partCode,
        x.partName,
        x.unit,
        x.quantity,
        x.unitCost,
        x.type === 'ADJUST' ? x.total : Math.abs(x.total), // masuk/keluar tampil positif
        x.actor,
        x.note,
      ],
      [8, 9],
    ),
  );
  if (single && d.rows.length > 0) {
    body(
      t,
      tr,
      ['', '', '', '', '', '', '', '', 'TOTAL', grandValue, '', ''],
      [9],
      true,
    );
  }
  t.views = [{ state: 'frozen', ySplit: headerRow }];
  t.autoFilter = {
    from: { row: headerRow, column: 1 },
    to: { row: headerRow, column: 12 },
  };
  t.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;

  return Buffer.from(await wb.xlsx.writeBuffer());
}
