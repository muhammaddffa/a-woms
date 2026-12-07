import { GARAGE_PERMISSIONS } from '../src/common/constants/garage-permissions.js';

/**
 * Seed modul garasi (idempoten). Panggil dari berkas seed yang sudah ada:
 *   await seedGarage(prisma, { grantToRoleCodes: ['DIRECTOR'] });
 *
 * - membuat permission garasi
 * - membuat satu gudang utama dan komponen kendaraan awal
 * - (opsional) memberikan SEMUA permission garasi ke role yang disebut; role lain diatur admin lewat UI
 */
const DEFAULT_COMPONENTS = [
  ['BAN', 'Ban'],
  ['REM', 'Rem'],
  ['BODI', 'Bodi / Kerangka'],
  ['KELISTRIKAN', 'Kelistrikan / Lampu'],
  ['SUSPENSI', 'Suspensi / Per'],
  ['MESIN', 'Mesin'],
  ['TRANSMISI', 'Transmisi / Kopling'],
  ['TWISTLOCK', 'Twist Lock / Kunci Kontainer'],
  ['LAINNYA', 'Lainnya'],
] as const;

export async function seedGarage(prisma: any, opts: { grantToRoleCodes?: string[] } = {}) {
  for (const p of GARAGE_PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: p.code },
      create: { code: p.code, module: p.module, description: p.description },
      update: { module: p.module, description: p.description },
    });
  }

  await prisma.warehouse.upsert({
    where: { code: 'GUDANG-UTAMA' },
    create: { code: 'GUDANG-UTAMA', name: 'Gudang Utama' },
    update: {},
  });

  let order = 0;
  for (const [code, name] of DEFAULT_COMPONENTS) {
    await prisma.vehicleComponent.upsert({
      where: { code },
      create: { code, name, sortOrder: order },
      update: {},
    });
    order += 10;
  }

  for (const roleCode of opts.grantToRoleCodes ?? []) {
    const role = await prisma.role.findUnique({ where: { code: roleCode } });
    if (!role) continue;
    const perms = await prisma.permission.findMany({
      where: { code: { in: GARAGE_PERMISSIONS.map((p) => p.code) } },
      select: { id: true },
    });
    await prisma.rolePermission.createMany({
      data: perms.map((pm: { id: string }) => ({ roleId: role.id, permissionId: pm.id })),
      skipDuplicates: true,
    });
  }
}
