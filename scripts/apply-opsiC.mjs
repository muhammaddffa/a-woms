// Opsi C: Kepala Garasi (GARAGE_HEAD) murni penyetuju: tidak lagi memeriksa, menganalisis, atau mengerjakan perbaikan.
// Pemakaian (dari akar repo BE):  node scripts/apply-opsiC.mjs --dry   lalu   node scripts/apply-opsiC.mjs
// Hanya mengubah blok role GARAGE_HEAD di prisma/seed.ts; setiap potongan harus ditemukan tepat satu kali.
import { readFileSync, writeFileSync } from 'node:fs'

const file = 'prisma/seed.ts'
const dry = process.argv.includes('--dry')
const text = readFileSync(file, 'utf8')
const start = text.indexOf("code: 'GARAGE_HEAD'")
if (start < 0) { console.error('Blok role GARAGE_HEAD tidak ditemukan.'); process.exit(1) }
const end = text.indexOf('];', start)
let seg = text.slice(start, end)

const NEW_DESC = "description: 'Penyetuju garasi: menerbitkan/membatalkan Perintah Perbaikan dan mengonfirmasi penerimaan barang (tanpa pekerjaan mekanik, tanpa harga part)'"
const edits = [
  { re: /\n\s*'damage_report:inspect',/g, neu: '' },
  { re: /\n\s*'damage_assessment:create',/g, neu: '' },
  { re: /\n\s*'repair_order:execute',/g, neu: '' },
  { re: /description: '[^']*'/g, neu: NEW_DESC },
]
const present = edits.filter((e) => new RegExp(e.re.source).test(seg))
const removable = edits.slice(0, 3)
if (!removable.some((e) => new RegExp(e.re.source).test(seg))) {
  console.log('Sudah diterapkan (blok GARAGE_HEAD tidak memuat izin mekanik).'); process.exit(0)
}
for (const e of edits) {
  const n = (seg.match(e.re) || []).length
  if (n !== 1) { console.error(`Potongan ditemukan ${n} kali (harus 1): ${e.re}`); process.exit(1) }
}
for (const e of edits) seg = seg.replace(e.re, e.neu)
if (dry) { console.log('Dry run: 4 potongan cocok.'); process.exit(0) }
writeFileSync(file, text.slice(0, start) + seg + text.slice(end))
console.log('Selesai. Lanjutkan dengan SQL pada cabut-izin-mekanik-kepala-garasi.sql untuk database yang sudah berjalan.')
