// Pemakaian (dari akar repo BE a-woms):
//   node scripts/apply-7f3.mjs --dry   periksa saja
//   node scripts/apply-7f3.mjs         terapkan
// Setiap potongan lama harus ditemukan TEPAT sesuai jumlah yang diharapkan; bila ada yang tidak cocok,
// tidak ada berkas yang diubah. Idempoten (berkas yang sudah memuat penanda dilewati).
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dry = process.argv.includes('--dry')
const here = dirname(fileURLToPath(import.meta.url))
const snip = (n) => readFileSync(join(here, 'step7f3', n), 'utf8').replace(/\n$/, '')

const targets = [
  {
    file: 'prisma/schema.prisma',
    marker: 'model PurchaseReceipt ',
    edits: [
      { old: '@@map("cash_advances")', neu: 'purchaseReceipt PurchaseReceipt?\n  @@map("cash_advances")' },
      { old: '@@unique([cashAdvanceId, purchaseRequestItemId])', neu: 'receiptItem PurchaseReceiptItem?\n  @@unique([cashAdvanceId, purchaseRequestItemId])' },
      { old: '@@map("users")', neu: 'confirmedPurchaseReceipts PurchaseReceipt[] @relation("PurchaseReceiptConfirmedBy")\n  @@map("users")' },
      { old: '@@map("warehouses")', neu: 'purchaseReceipts PurchaseReceipt[]\n  @@map("warehouses")' },
    ],
    append: () => '\n' + snip('schema-models.prisma') + '\n',
  },
  {
    file: 'src/cash-advance/cash-advance-report.service.ts',
    marker: 'postReceiptStock',
    edits: [
      { old: "import { CashAdvanceService } from './cash-advance.service.js';", neu: "import { CashAdvanceService } from './cash-advance.service.js';\nimport { round4 } from '../stock/stock.math.js';\nimport { StockService } from '../stock/stock.service.js';" },
      { old: 'private readonly attachments: AttachmentService,', neu: 'private readonly attachments: AttachmentService,\n    private readonly stock: StockService,' },
      { old: '// LPJ hanya dapat diajukan bila seluruh dokumen sudah terkumpul.', neu: 'await this.assertReceiptReady(ca.advanceType, id);\n    // LPJ hanya dapat diajukan bila seluruh dokumen sudah terkumpul.' },
      { old: 'if (ca.workOrderId) await this.syncBillableCharges(tx, ca.workOrderId);', neu: "if (ca.workOrderId) await this.syncBillableCharges(tx, ca.workOrderId);\n        if (ca.advanceType === 'PART_PURCHASE') await this.postReceiptStock(tx, ca.id);" },
      { old: 'private async loadExtra(cashAdvanceId: string, extraId: string) {', neu: () => snip('report-methods.txt') },
    ],
  },
  {
    file: 'src/Purchase/purchase-request.service.ts',
    marker: 'postedReceipts',
    edits: [{ old: () => snip('suggest-old.txt'), neu: () => snip('suggest-new.txt') }],
  },
  {
    file: 'src/common/constants/garage-permissions.ts',
    marker: 'purchase_receipt:confirm',
    edits: [
      {
        old: "{ code: 'purchase_request:advance', module: 'garage', description: 'Membuat dan membatalkan cashbon pembelian part dari Permintaan Pembelian' },",
        neu: "{ code: 'purchase_request:advance', module: 'garage', description: 'Membuat dan membatalkan cashbon pembelian part dari Permintaan Pembelian' },\n  { code: 'purchase_receipt:confirm', module: 'garage', description: 'Mengonfirmasi penerimaan fisik barang cashbon pembelian part' },",
      },
    ],
  },
  {
    file: 'prisma/seed.ts',
    marker: 'purchase_receipt:confirm',
    edits: [
      { old: "'purchase_request:advance',", neu: "'purchase_request:advance',\n        'purchase_receipt:confirm',", count: 2 },
    ],
  },
]

const val = (v) => (typeof v === 'function' ? v() : v)
const plan = []
let failed = false
for (const t of targets) {
  let text = readFileSync(t.file, 'utf8')
  if (text.includes(t.marker)) { console.log(`= ${t.file}: sudah diterapkan, dilewati`); continue }
  for (const e of t.edits) {
    const o = val(e.old)
    const want = e.count ?? 1
    const got = text.split(o).length - 1
    if (got !== want) { console.error(`! ${t.file}: potongan ditemukan ${got} kali (harus ${want}):\n${o.slice(0, 120)}`); failed = true; continue }
    text = text.split(o).join(val(e.neu))
  }
  if (t.append) text += t.append()
  plan.push([t.file, text])
}
if (failed) { console.error('Dibatalkan: tidak ada berkas yang diubah.'); process.exit(1) }
if (dry) { console.log(`Dry run: ${plan.length} berkas akan diubah, semua potongan cocok.`); process.exit(0) }
for (const [f, text] of plan) { writeFileSync(f, text); console.log(`+ ${f}`) }
console.log('Selesai.')
