// Opsi B: Kepala Garasi (GARAGE_HEAD) tidak lagi membuat Permintaan Pembelian, cashbon, LPJ, maupun pengembalian dana.
// Pemakaian (dari akar repo BE):  node scripts/apply-opsiB.mjs --dry   lalu   node scripts/apply-opsiB.mjs
// Hanya mengubah blok role GARAGE_HEAD di prisma/seed.ts; setiap potongan harus ditemukan tepat satu kali.
import { readFileSync, writeFileSync } from 'node:fs'

const file = 'prisma/seed.ts'
const dry = process.argv.includes('--dry')
const text = readFileSync(file, 'utf8')
const start = text.indexOf("code: 'GARAGE_HEAD'")
if (start < 0) { console.error("Blok role GARAGE_HEAD tidak ditemukan."); process.exit(1) }
const end = text.indexOf('];', start)
let seg = text.slice(start, end)

const edits = [
  [/P\.CASH_ADVANCE_SUBMIT_REPORT,\s*/, ''],
  [/,\s*P\.ADVANCE_RETURN_CREATE/, ''],
  [/\n\s*'purchase_request:create',/, ''],
  [/\n\s*'purchase_request:advance',/, ''],
]
const todo = edits.filter(([re]) => re.test(seg))
if (todo.length === 0) { console.log('Sudah diterapkan (blok GARAGE_HEAD tidak memuat izin itu).'); process.exit(0) }
if (todo.length !== edits.length) { console.error(`Hanya ${todo.length} dari ${edits.length} potongan ditemukan; kirim blok GARAGE_HEAD agar saya sesuaikan.`); process.exit(1) }
for (const [re] of edits) {
  if ((seg.match(new RegExp(re.source, 'g')) || []).length !== 1) { console.error(`Potongan ditemukan lebih dari sekali: ${re}`); process.exit(1) }
}
for (const [re, neu] of edits) seg = seg.replace(re, neu)
if (dry) { console.log('Dry run: 4 potongan cocok.'); process.exit(0) }
writeFileSync(file, text.slice(0, start) + seg + text.slice(end))
console.log('Selesai. Lanjutkan dengan SQL pada cabut-izin-kepala-garasi.sql untuk database yang sudah berjalan.')
