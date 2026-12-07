/**
 * Permission modul garasi (Step 7a dan 7b). Digabung ke PERMISSION_LIST di
 * `permission.constant.ts`, lalu di-seed (lihat `seedGarage` di prisma/seed-garage.ts).
 */
export const GARAGE_PERMISSIONS = [
  {
    code: 'warehouse:read',
    module: 'garage',
    description: 'Melihat daftar gudang',
  },
  {
    code: 'warehouse:manage',
    module: 'garage',
    description: 'Mengelola gudang',
  },
  {
    code: 'vehicle_component:read',
    module: 'garage',
    description: 'Melihat master komponen kendaraan',
  },
  {
    code: 'vehicle_component:manage',
    module: 'garage',
    description: 'Mengelola master komponen kendaraan',
  },
  { code: 'part:read', module: 'garage', description: 'Melihat master part' },
  {
    code: 'part:manage',
    module: 'garage',
    description: 'Mengelola master part dan part alternatif',
  },
  {
    code: 'part_cost:read',
    module: 'garage',
    description: 'Melihat harga/biaya part (khusus keuangan dan direktur)',
  },
  {
    code: 'stock:read',
    module: 'garage',
    description: 'Melihat saldo dan riwayat stok',
  },
  {
    code: 'stock:adjust',
    module: 'garage',
    description: 'Saldo awal dan penyesuaian stok manual',
  },
  {
    code: 'stock_snapshot:close',
    module: 'garage',
    description: 'Menutup periode stok bulanan',
  },
  // Step 7b
  {
    code: 'vehicle:read',
    module: 'master',
    description: 'Melihat daftar kendaraan',
  },
  {
    code: 'driver:read',
    module: 'master',
    description: 'Melihat daftar driver',
  },
  {
    code: 'damage_report:create',
    module: 'garage',
    description:
      'Membuat, mengubah, mengajukan, dan membatalkan laporan kerusakan milik sendiri',
  },
  {
    code: 'damage_report:read_own',
    module: 'garage',
    description: 'Melihat laporan kerusakan milik sendiri',
  },
  {
    code: 'damage_report:read',
    module: 'garage',
    description: 'Melihat seluruh laporan kerusakan',
  },
  {
    code: 'damage_report:inspect',
    module: 'garage',
    description: 'Memeriksa laporan kerusakan (garasi)',
  },
  {
    code: 'damage_assessment:create',
    module: 'garage',
    description: 'Mengisi dan menyelesaikan analisis kerusakan',
  },
  {
    code: 'repair_order:issue',
    module: 'garage',
    description: 'Menerbitkan Perintah Perbaikan dan mereservasi stok',
  },
  {
    code: 'repair_order:execute',
    module: 'garage',
    description:
      'Memulai, mencatat pemakaian part, dan menyelesaikan Perintah Perbaikan',
  },
  {
    code: 'purchase_request:create',
    module: 'garage',
    description: 'Membuat, mengubah, mengajukan Permintaan Pembelian part',
  },
  {
    code: 'purchase_request:read',
    module: 'garage',
    description: 'Melihat Permintaan Pembelian dan saran kebutuhan part',
  },
  {
    code: 'purchase_request:price',
    module: 'garage',
    description: 'Mengisi estimasi harga Permintaan Pembelian (keuangan)',
  },
  {
    code: 'purchase_request:advance',
    module: 'garage',
    description:
      'Membuat dan membatalkan cashbon pembelian part dari Permintaan Pembelian',
  },
  {
    code: 'purchase_receipt:confirm',
    module: 'garage',
    description: 'Mengonfirmasi penerimaan fisik barang pembelian part',
  },
  {
    code: 'garage_report:read',
    module: 'garage',
    description:
      'Melihat laporan pengeluaran, mutasi, dan stok garasi (direktur)',
  },
] as const;

export type GaragePermissionCode = (typeof GARAGE_PERMISSIONS)[number]['code'];
