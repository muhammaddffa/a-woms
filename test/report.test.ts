import 'reflect-metadata';
import http from 'node:http';
import express from 'express';
import ExcelJS from 'exceljs';
import { writeFileSync } from 'node:fs';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ContainerPositionReportService, formatReportDate } from '../src/report/container-position-report.service.js';
import { buildContainerPositionWorkbook } from '../src/report/container-position-report.xlsx.js';
import { ReportController } from '../src/report/report.controller.js';
import { containerPositionReportQuerySchema } from '../src/report/dto/report.dto.js';

const prisma = new PrismaService();
const svc = new ContainerPositionReportService(prisma);
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { c ? pass++ : (fail++, console.log('GAGAL:', m)); };
const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (e: any) { return e.getStatus?.() ?? `ERR ${e.message}`; } };

async function get(port: number, path: string) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    http.get({ port, path }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

async function main() {
  // --- data uji ---
  const user = await prisma.user.create({ data: { username: 'ops', fullName: 'Ops', passwordHash: 'x' } });
  const custA = await prisma.customer.create({ data: { code: 'CUST/A', name: 'Pabrik A' } });
  const custB = await prisma.customer.create({ data: { code: 'CUST-B', name: 'Pabrik B' } });
  const veh = await prisma.vehicle.create({ data: { plateNo: 'B 9031 UWX' } });
  const drv = await prisma.driver.create({ data: { code: 'D1', name: 'SOBIH SUAEDI', phone: '083155360013' } });
  const pos = async (code: string, name: string, n: number) => prisma.containerPosition.create({ data: { code, name, sortOrder: n } });
  const pStuffed = await pos('STUFFED', 'Sudah stuffing', 1);
  const pDone = await pos('DONE', 'Selesai', 2);
  const mkWo = (number: string, customerId: string, status: 'OPEN' | 'CANCELLED' = 'OPEN') =>
    prisma.workOrder.create({ data: { number, orderDate: new Date(), customerId, status } });
  const wo1 = await mkWo('WO/2611/0001', custA.id);
  const wo2 = await mkWo('WO/2611/0002', custA.id);
  const woCancelled = await mkWo('WO/2611/0003', custA.id, 'CANCELLED');
  const woB = await mkWo('WO/2611/0004', custB.id);
  const mkItem = (workOrderId: string, lineNo: number, extra: object = {}) =>
    prisma.workOrderItem.create({ data: { workOrderId, lineNo, status: 'ACTIVE', ...extra } });
  await mkItem(wo1.id, 1, { stuffingLocation: 'LEEA', vehicleId: veh.id, driverId: drv.id, containerNo: 'CMAU8865448', sealNo: 'M2856433', tare: 3700, containerSize: '40 HC', actualContainerSize: '40 HC', referenceNo: 'DJA1551168', destination: 'JEBEL ALI', currentPositionId: pStuffed.id });
  await mkItem(wo1.id, 2, { containerNo: 'CAJU5682676', tare: 3750.5 }); // data minim: tanpa truk, supir, posisi
  await mkItem(wo1.id, 3, { containerNo: 'DONE0000001', currentPositionId: pDone.id });
  await mkItem(wo1.id, 4, { containerNo: 'BATAL0000001' }).then((i) => prisma.workOrderItem.update({ where: { id: i.id }, data: { status: 'CANCELLED' } }));
  await mkItem(wo2.id, 1, { containerNo: 'GAOU7598153' });
  await mkItem(woCancelled.id, 1, { containerNo: 'WOBATAL0001' });
  await mkItem(woB.id, 1, { containerNo: 'PABRIKB0001' });

  // --- service ---
  const q = (o: object) => containerPositionReportQuerySchema.parse({ customerId: custA.id, ...o });
  const r = await svc.build(q({}));
  const codes = r.rows.map((x) => x.containerNo);
  ok(JSON.stringify(codes) === JSON.stringify(['CMAU8865448', 'CAJU5682676', 'GAOU7598153']), `bawaan: tanpa DONE/batal/WO batal/customer lain, berurutan (${codes})`);
  ok(r.rows.map((x) => x.no).join() === '1,2,3', 'nomor urut 1..n');
  const a = r.rows[0];
  ok(a.stuffing === 'LEEA' && a.plateNo === 'B 9031 UWX' && a.driverName === 'SOBIH SUAEDI' && a.driverPhone === '083155360013' && a.tare === 3700 && a.feet === '40 HC' && a.feetActual === '40 HC' && a.bookingNo === 'DJA1551168' && a.destination === 'JEBEL ALI' && a.position === 'Sudah stuffing' && a.invoiceNo === '', 'pemetaan 14 kolom');
  const b = r.rows[1];
  ok(b.plateNo === '' && b.driverName === '' && b.tare === 3750.5 && b.position === '', 'data belum lengkap menjadi kosong, bukan error');
  ok(Object.keys(a).length === 14 && !Object.keys(a).some((k) => /cost|price|amount|biaya|tarif/i.test(k)), 'tidak ada data biaya/tarif di laporan');
  ok((await svc.build(q({ includeDone: 'true' }))).rows.length === 4, 'includeDone menambah kontainer selesai');
  ok((await svc.build(q({ workOrderId: wo1.id }))).rows.length === 3, 'workOrderId: semua item aktif WO itu, termasuk selesai');
  ok((await status(svc.build(q({ workOrderId: woB.id })))) === 404, 'WO milik customer lain 404');
  ok((await status(svc.build(containerPositionReportQuerySchema.parse({ customerId: '01a1a530-06aa-711c-af24-1a549523ccaa' })))) === 404, 'customer tidak ada 404');
  ok(!containerPositionReportQuerySchema.safeParse({}).success && !containerPositionReportQuerySchema.safeParse({ customerId: custA.id, format: 'pdf' }).success, 'validasi query');
  ok(formatReportDate(new Date('2026-10-31T16:59:59Z')) === '31 Oct 2026' && formatReportDate(new Date('2026-10-31T17:00:00Z')) === '01 Nov 2026', 'tanggal laporan menurut WIB');

  // --- Excel ---
  const buf = await buildContainerPositionWorkbook(r);
  writeFileSync('/home/claude/proj/test/sample.xlsx', buf);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as any);
  const ws = wb.getWorksheet('Posisi Container')!;
  ok(ws.getCell('D1').value === 'PT. ARETE LOGISTIK INDONESIA' && ws.getCell('A8').value === 'LAPORAN PERKEMBANGAN POSISI CONTAINER', 'kop dan judul');
  ok(ws.getCell('A9').value === `Per hari ini Tanggal: ${r.reportDate}`, 'baris tanggal');
  const hdr = Array.from({ length: 14 }, (_, i) => String(ws.getCell(11, i + 1).value));
  ok(hdr.join('|') === 'STUFFING|NO|NO. POL|DRIVER|NO HP|CONTAINER|SEAL|TARE|FEET|No Booking / No BL|TUJUAN|POSISI|FEET ACTUAL|NO.INVOICE', `header 14 kolom (${hdr})`);
  ok(ws.getCell('F12').value === 'CMAU8865448' && ws.getCell('E12').value === '083155360013' && ws.getCell('E12').numFmt === '@', 'nomor HP tetap teks (0 depan utuh)');
  ok(ws.getCell('H12').value === 3700 && ws.getCell('H12').numFmt === '#,##0" Kg"' && ws.getCell('H13').numFmt === '#,##0.00" Kg"', 'tare angka berformat Kg');
  ok(ws.getCell('A13').value === null && ws.getCell('B13').value === 2, 'sel kosong tetap kosong');
  ok(ws.getImages().length === 1, 'logo tertanam');
  ok(ws.pageSetup.orientation === 'landscape' && ws.pageSetup.fitToWidth === 1, 'cetak landscape, muat 1 halaman lebar');
  const empty = new ExcelJS.Workbook(); await empty.xlsx.load((await buildContainerPositionWorkbook({ ...r, rows: [] })) as any);
  ok(empty.getWorksheet('Posisi Container')!.getCell('A12').value === 'Tidak ada data untuk ditampilkan', 'laporan kosong tetap valid');

  // --- HTTP lewat controller asli ---
  const ctrl = new ReportController(svc);
  const app = express();
  app.get('/reports/container-positions', async (req, res) => {
    try { await ctrl.containerPositions(containerPositionReportQuerySchema.parse(req.query), res); }
    catch (e: any) { res.status(e.getStatus?.() ?? 400).json({ message: e.message }); }
  });
  const server = app.listen(0); const port = (server.address() as any).port;
  const x = await get(port, `/reports/container-positions?customerId=${custA.id}&format=xlsx`);
  ok(x.status === 200 && x.headers['content-type'] === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'HTTP xlsx 200 + content-type');
  ok(x.headers['content-disposition'] === `attachment; filename="posisi-container-CUST-A-${r.reportDate.replace(/ /g, '')}.xlsx"`, `nama berkas disanitasi (${x.headers['content-disposition']})`);
  ok(x.body.subarray(0, 2).toString() === 'PK' && x.body.length === Number(x.headers['content-length']), 'isi berkas utuh (zip) dan panjang cocok');
  const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(x.body as any);
  ok(wb2.getWorksheet('Posisi Container')!.getCell('F14').value === 'GAOU7598153', 'berkas hasil unduh bisa dibuka dan isinya benar');
  const j = await get(port, `/reports/container-positions?customerId=${custA.id}`);
  ok(j.status === 200 && JSON.parse(j.body.toString()).rows.length === 3, 'HTTP json bawaan');
  const nf = await get(port, `/reports/container-positions?customerId=${custA.id}&workOrderId=${woB.id}`);
  ok(nf.status === 404, 'HTTP 404 WO customer lain');
  server.close();

  console.log(`\nLulus: ${pass}, gagal: ${fail}`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
