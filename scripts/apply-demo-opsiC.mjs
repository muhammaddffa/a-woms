// Menyesuaikan demo 7d dan 7e untuk opsi C (Kepala Garasi penyetuju murni; pemisahan tugas diuji dengan admin).
// Pemakaian (dari akar repo BE; folder scripts/opsiC-demo/ harus ikut disalin):
//   node scripts/apply-demo-opsiC.mjs --dry   lalu   node scripts/apply-demo-opsiC.mjs
// Setiap potongan lama harus ditemukan tepat satu kali; bila ada yang tidak cocok, tidak ada berkas yang diubah.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dry = process.argv.includes('--dry')
const dir = join(dirname(fileURLToPath(import.meta.url)), 'opsiC-demo')
const rd = (n) => readFileSync(join(dir, n), 'utf8')
const targets = [
  { file: 'scripts/demo-step7d.sh', marker: 'ADMIN_USER', keys: ['7d-1', '7d-2', '7d-3'] },
  { file: 'scripts/demo-step7e.sh', marker: 'TA=$(login admin)', keys: ['7e-1', '7e-2', '7e-3', '7e-4', '7e-5', '7e-6'] },
]
const plan = []
let failed = false
for (const t of targets) {
  let text = readFileSync(t.file, 'utf8')
  if (text.includes(t.marker)) { console.log(`= ${t.file}: sudah diterapkan, dilewati`); continue }
  for (const k of t.keys) {
    const o = rd(`${k}.old`), n = rd(`${k}.new`)
    const got = text.split(o).length - 1
    if (got !== 1) { console.error(`! ${t.file} [${k}]: ditemukan ${got} kali (harus 1): ${o.split('\n')[0].slice(0, 100)}`); failed = true; continue }
    text = text.split(o).join(n)
  }
  plan.push([t.file, text])
}
if (failed) { console.error('Dibatalkan: tidak ada berkas yang diubah.'); process.exit(1) }
if (dry) { console.log(`Dry run: ${plan.length} berkas akan diubah, semua potongan cocok.`); process.exit(0) }
for (const [f, text] of plan) { writeFileSync(f, text); console.log(`+ ${f}`) }
console.log('Selesai.')
