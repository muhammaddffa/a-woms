// Menerapkan perubahan kecil 7f-2 pada kode cashbon yang sudah ada.
// Aman: setiap potongan teks lama harus ditemukan TEPAT SATU KALI; bila ada yang tidak cocok, tidak ada
// berkas yang diubah dan skrip menjelaskan potongan mana. Idempoten: potongan yang sudah diterapkan dilewati.
// Jalankan dari akar repo:  node scripts/apply-7f2.mjs [--dry]
import { readFileSync, writeFileSync } from 'node:fs';

const dry = process.argv.includes('--dry');
const L = (...lines) => lines.join('\n');

const edits = [
  // ---- cash-advance.helpers.ts: baris cashbon pembelian part tidak memiliki biaya rencana
  {
    file: 'src/cash-advance/cash-advance.helpers.ts',
    from: '    plannedCost: { chargeType: { code: string }; workOrderItem: { lineNo: number } };',
    to: L(
      '    plannedCost: { chargeType: { code: string }; workOrderItem: { lineNo: number } } | null;',
      '    purchaseRequestItem?: { part: { code: string } } | null;',
    ),
  },
  {
    file: 'src/cash-advance/cash-advance.helpers.ts',
    from: "    const label = `Item ${item.plannedCost.workOrderItem.lineNo} (${item.plannedCost.chargeType.code})`;",
    to: L(
      '    const label = item.plannedCost',
      '      ? `Item ${item.plannedCost.workOrderItem.lineNo} (${item.plannedCost.chargeType.code})`',
      "      : `Part ${item.purchaseRequestItem?.part.code ?? '-'}`;",
    ),
  },
  // ---- cash-advance.service.ts
  {
    file: 'src/cash-advance/cash-advance.service.ts',
    from: L('            actualAmount: true,', '            note: true,', '            plannedCost: {'),
    to: L(
      '            actualAmount: true,',
      '            note: true,',
      '            purchaseRequestItem: {',
      '              select: {',
      '                id: true,',
      '                purchaseRequestId: true,',
      '                part: { select: { id: true, code: true, name: true, unit: true } },',
      '              },',
      '            },',
      '            plannedCost: {',
    ),
  },
  {
    file: 'src/cash-advance/cash-advance.service.ts',
    from: '    const ca = await this.loadDraft(actor, id);',
    to: L(
      '    const ca = await this.loadDraft(actor, id);',
      "    if (ca.advanceType === 'PART_PURCHASE' && dto.items) {",
      "      throw new BadRequestException('Baris cashbon pembelian part tidak dapat diubah. Batalkan lalu buat ulang');",
      '    }',
    ),
  },
  {
    file: 'src/cash-advance/cash-advance.service.ts',
    from: '          workOrderId: ca.workOrderId,',
    to: '          workOrderId: ca.workOrderId!,',
  },
  // ---- cash-advance-report.service.ts
  {
    file: 'src/cash-advance/cash-advance-report.service.ts',
    from: '  private async assertExtraRefs(ca: AdvanceCore, workOrderItemId: string, chargeTypeId: string) {',
    to: L(
      '  private async assertExtraRefs(ca: AdvanceCore, workOrderItemId: string, chargeTypeId: string) {',
      '    if (!ca.workOrderId) {',
      "      throw new BadRequestException('Cashbon pembelian part tidak memiliki biaya di luar rencana');",
      '    }',
    ),
  },
  {
    file: 'src/cash-advance/cash-advance-report.service.ts',
    from: '        await this.syncBillableCharges(tx, ca.workOrderId);',
    to: '        if (ca.workOrderId) await this.syncBillableCharges(tx, ca.workOrderId);',
  },
  // ---- cash-advance.module.ts
  {
    file: 'src/cash-advance/cash-advance.module.ts',
    from: "import { CashAdvanceService } from './cash-advance.service.js';",
    to: L(
      "import { CashAdvanceService } from './cash-advance.service.js';",
      "import { PartPurchaseController } from './part-purchase.controller.js';",
      "import { PartPurchaseService } from './part-purchase.service.js';",
    ),
  },
  {
    file: 'src/cash-advance/cash-advance.module.ts',
    from: '  controllers: [CashAdvanceController],',
    to: '  controllers: [CashAdvanceController, PartPurchaseController],',
  },
  {
    file: 'src/cash-advance/cash-advance.module.ts',
    from: '  providers: [CashAdvanceService, CashAdvanceReportService],',
    to: '  providers: [CashAdvanceService, CashAdvanceReportService, PartPurchaseService],',
  },
];

const count = (text, sub) => (sub ? text.split(sub).length - 1 : 0);
const files = new Map();
const read = (f) => {
  if (!files.has(f)) files.set(f, readFileSync(f, 'utf8'));
  return files.get(f);
};

const problems = [];
let applied = 0;
let skipped = 0;
for (const [i, e] of edits.entries()) {
  let text;
  try {
    text = read(e.file);
  } catch {
    problems.push(`#${i + 1} ${e.file}: berkas tidak ditemukan`);
    continue;
  }
  const n = count(text, e.from);
  if (text.includes(e.to)) {
    skipped++;
  } else if (n === 1) {
    files.set(e.file, text.replace(e.from, () => e.to));
    applied++;
  } else {
    problems.push(`#${i + 1} ${e.file}: potongan lama ditemukan ${n} kali (seharusnya 1):\n    ${e.from.split('\n')[0]}`);
  }
}

if (problems.length) {
  console.error('GAGAL. Tidak ada berkas yang diubah:\n' + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
}
if (!dry) for (const [f, t] of files) writeFileSync(f, t);
console.log(`${dry ? '[DRY] ' : ''}Selesai: ${applied} potongan diterapkan, ${skipped} sudah terpasang.`);
