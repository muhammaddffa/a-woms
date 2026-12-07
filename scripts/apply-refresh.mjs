#!/usr/bin/env node
// Memasang perubahan refresh token pada prisma/schema.prisma dan src/main.ts.
// Jalankan dari root proyek a-woms:
//   node scripts/apply-refresh.mjs --dry    (hanya memeriksa, tidak mengubah berkas)
//   node scripts/apply-refresh.mjs          (menerapkan)
// Setiap potongan lama harus ditemukan TEPAT SATU kali; bila tidak, tidak ada berkas yang diubah.
// Idempoten: potongan yang sudah terpasang dilewati.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const DRY = process.argv.includes('--dry');

const MODEL = `
model RefreshToken {
  id                String    @id @default(uuid(7)) @db.Uuid
  userId            String    @map("user_id") @db.Uuid
  familyId          String    @map("family_id") @db.Uuid
  tokenHash         String    @unique @map("token_hash")
  expiresAt         DateTime  @map("expires_at") @db.Timestamptz(6)
  absoluteExpiresAt DateTime  @map("absolute_expires_at") @db.Timestamptz(6)
  revokedAt         DateTime? @map("revoked_at") @db.Timestamptz(6)
  replacedById      String?   @map("replaced_by") @db.Uuid
  ip                String?
  userAgent         String?   @map("user_agent")
  createdAt         DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, revokedAt])
  @@index([familyId])
  @@map("refresh_tokens")
}
`;

const edits = [
  {
    file: 'prisma/schema.prisma',
    name: 'relasi User.refreshTokens',
    done: /refreshTokens\s+RefreshToken\[\]/, // Prisma meluruskan spasi antarkolom
    old: '  roles UserRole[]\n',
    neu: '  roles UserRole[]\n  refreshTokens RefreshToken[]\n',
  },
  {
    file: 'prisma/schema.prisma',
    name: 'model RefreshToken',
    done: /model\s+RefreshToken\s*\{/,
    append: MODEL,
  },
  {
    file: 'src/main.ts',
    name: 'CORS: header X-Requested-With dan credentials',
    done: 'credentials: true',
    old: "allowedHeaders: ['Content-Type', 'Authorization'],",
    neu: "allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],\n    credentials: true,",
  },
];

const files = new Map();
let problems = 0;
for (const e of edits) {
  if (!existsSync(e.file)) {
    console.error(`GAGAL  ${e.file} tidak ditemukan (jalankan dari root a-woms).`);
    process.exit(1);
  }
  if (!files.has(e.file)) files.set(e.file, readFileSync(e.file, 'utf8'));
}

const results = [];
for (const e of edits) {
  let text = files.get(e.file);
  const already = e.done instanceof RegExp ? e.done.test(text) : text.includes(e.done);
  if (already) {
    results.push(`LEWAT  ${e.file}: ${e.name} (sudah terpasang)`);
    continue;
  }
  if (e.append !== undefined) {
    text = text.replace(/\s*$/, '\n') + e.append;
  } else {
    const n = text.split(e.old).length - 1;
    if (n !== 1) {
      results.push(`GAGAL  ${e.file}: ${e.name} (potongan lama ditemukan ${n}x, seharusnya 1x)`);
      problems++;
      continue;
    }
    text = text.replace(e.old, e.neu);
  }
  files.set(e.file, text);
  results.push(`${DRY ? 'AKAN ' : 'OK    '} ${e.file}: ${e.name}`);
}

console.log(results.join('\n'));
if (problems > 0) {
  console.error(`\n${problems} potongan tidak cocok. Tidak ada berkas yang diubah.`);
  process.exit(1);
}
if (!DRY) {
  for (const [file, text] of files) writeFileSync(file, text);
  console.log('\nSelesai. Periksa dengan: git diff --stat');
} else {
  console.log('\n(--dry) Tidak ada berkas yang diubah.');
}