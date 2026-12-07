# KONTEKS PROYEK: Web ERP Logistik (WO → Costing Ops → Cashbon/Uang Jalan → LPJ → Pengembalian → Tagihan → Posisi Container & Laporan)

> Tempel dokumen ini di awal chat baru. Versi: Step 5 dan Step 6 (6a posisi kontainer, 6b laporan Excel) teruji end-to-end di proyek pengguna (5 Nov 2026). Menggantikan semua versi sebelumnya.
> Bahasa diskusi: Indonesia, formal, ringkas. Jangan kirim data customer asli; struktur dan contoh saja.
> Setiap ada penambahan atau perubahan, Claude wajib membuat ulang dokumen ini (lihat bagian 13).

## 1. Tujuan dan cara kerja

- Membangun **web app baru dari nol** pengganti aplikasi desktop lama (Delphi + Firebird). **Tidak ada migrasi data** sekarang (dibahas belakangan). Kueri SQL lama dipakai sebagai acuan fungsional.
- Tujuan dekat: **demo alur kerja untuk direksi**. Strategi: *vertical slice*, backend nyata untuk jalur demo, lalu layar React untuk jalur yang sama.
- Cara kerja: **per step, progres cepat, perhatikan keamanan**. Setiap step diuji dengan PostgreSQL sungguhan sebelum diserahkan. Tandai jelas mana fakta dan mana asumsi; jangan menebak logika finance, tanyakan. Jangan mengubah fakta tentang sistem tanpa konfirmasi. Jangan menebak path atau nama file: minta `grep` atau file aslinya.
- Penamaan tabel: Inggris, jamak, snake_case (bukan singkatan lama seperti `ppj_wodtl`).
- Pengguna akan melaporkan hasil ke atasan: penjelasan dasar teori dan teknis perlu disertakan bila diminta (referensi format IEEE).

## 2. Stack dan lingkungan

- Backend: **NestJS (ESM, impor memakai `.js`) + Prisma 7 (teruji 7.10.1) + PostgreSQL**. Frontend: **React JS** (belum dimulai). Node 24, TypeScript 6.
- Validasi input: **Zod** (`ZodValidationPipe`). Hash password: `bcryptjs`. Auth: `@nestjs/jwt` langsung (tanpa passport), `@nestjs/throttler`, `helmet`. Unggah file: `@nestjs/platform-express` (multer). **Ekspor Excel: `exceljs`** (baru, Step 6b).
- Prisma 7: URL koneksi di `prisma.config.ts`, client memakai adapter `@prisma/adapter-pg`. Output client: `src/generated/prisma` (masuk `.gitignore`). Paket `prisma` dan `@prisma/client` harus versi sama (7.x).
- `.env`: `DATABASE_URL`, `JWT_SECRET` (≥ 32 karakter), `JWT_EXPIRES_IN_SECONDS` (900), `CORS_ORIGIN`, `PORT`, opsional `SEED_PASSWORD`, `SEED_RESET_PASSWORDS`, `UPLOAD_DIR` (default `./uploads`, masuk `.gitignore`), **`REPORT_LOGO_PATH`** (opsional; bawaan `./assets/aretelogo.png`).
- Lingkungan uji Claude: PostgreSQL 16 dipasang lewat apt. **Engine migrasi Prisma tidak bisa diunduh** (domain `binaries.prisma.sh` diblokir), jadi tabel uji dibentuk dari DDL manual dan skema uji adalah versi ringkas; `prisma migrate` dari `schema.prisma` lengkap belum pernah dicoba Claude.

## 3. Bisnis

Perusahaan **trucking + PPJK/EMKL kontainer** (FCL/LCL, export/import). Uang berputar per **Work Order (WO)**.

**Pabrik (customer) tidak memberi dana apa pun, hanya DO.** Perusahaan menalangi seluruh biaya, lalu menagihkannya ke pabrik. Jadi cashbon dan uang jalan pada dasarnya adalah piutang perusahaan ke pabrik.

Alur: WO dibuat → rencana biaya + tarif tagih → biaya dicek (Checker) dan disetujui (Direktur) → pengajuan dana (uang jalan per truk atau cashbon biaya ops) → dicek, disetujui, **Keuangan mencairkan dengan bukti transfer** → **Checker memverifikasi transfer** → staf operasional boleh membuat **LPJ** (hanya bila semua dokumen/bon terkumpul) → LPJ diperiksa Checker, disetujui Direktur → tagihan ke pabrik terbentuk dari realisasi → selisih dana diselesaikan dengan bukti → profit per WO. (Invoice, trucking/komisi supir, akuntansi: modul berikutnya.) Paralel dengan itu, **staf operasional memperbarui posisi tiap kontainer dan mengirim laporan posisi container ke pabrik** (Step 6).

### Aturan bisnis yang berlaku
1. **Penagihan:** biaya lapangan (THC, lift on/off, BBM, tol, retribusi, dan sejenisnya) ditagih **sesuai realisasi LPJ yang disetujui dan bukti** (`billing_mode = AT_COST`). **Trucking** ditagih per ritase dengan harga kesepakatan dengan pabrik (`FIXED`, dari `billable_charges`). Tidak ada markup.
2. **Biaya efektif** (profit): jenis biaya `useActualCost = true` memakai realisasi LPJ; selain itu biaya rencana. Hanya komponen yang `bearer = COMPANY` masuk biaya efektif.
3. **Selisih dana** = dana diberikan − realisasi − biaya di luar rencana. Selisih nol: tidak ada pengembalian (langsung SETTLED). Sisa positif: staf **mengembalikan** ke perusahaan. Kekurangan: perusahaan **mengganti** ke staf. Keduanya wajib **bukti transfer**; bon/bukti apa pun wajib untuk setiap realisasi.
4. Pola cek → setujui → bayar → LPJ berulang (mekanisme generik: `approval_history`).
5. Tarif **sembunyi** hanya terlihat pemegang `charge:view_hidden`; jenis biaya sembunyi tidak bisa di-cashbon.
6. **Truk vendor:** perusahaan tetap untung (contoh: tarif pabrik 100, harga vendor hasil tawar 80-90, laba 10-20 persen). Harga vendor hanya biaya jasa vendor. **Vendor juga mendapat uang jalan.** Siapa yang menanggung tol dan uang jalan **belum baku, tergantung kesepakatan per vendor**. Karena itu dimodelkan sebagai `planned_costs.bearer`: `COMPANY` (ditanggung perusahaan, masuk biaya WO), `VENDOR` (ditanggung vendor, tidak boleh di-cashbon), `DEDUCT_FROM_VENDOR` (ditalangi lalu dipotong dari pembayaran vendor; bukan biaya WO, tidak ditagihkan).
7. Pajak invoice (nanti): PPN hanya untuk jenis biaya terdaftar per customer; PPh fee hanya untuk jenis terdaftar; di sistem lama kolom `pph` invoice sebenarnya berisi PPN; `disc` hanya mengurangi dasar PPN sedangkan potongan nominal ada di `discwo` (perlu konfirmasi Keuangan). PPh trucking lama hard-code 2% (harus jadi tarif berlaku-tanggal).
8. **RC** = komponen biaya yang dipantau untuk profit; rumus ada di prosedur lama `GET_RC*`, `GET_COSTNONRC*`, `DAT_PROFITINV`, `GET_DPINV` (isinya belum dikirim).
9. Komisi supir (nanti): fallback 4 tingkat (realisasi → per driver per tanggal → per customer+ukuran kontainer → default). Truk vendor dibayar lewat DP/pelunasan vendor (`trc_paydp`), modul trucking.
10. Uang jalan: satu item WO hanya boleh punya satu uang jalan aktif; satu pengajuan terikat satu WO; komponen BBM/tol/retribusi/konsumsi adalah jenis biaya terpisah (kategori `UANG_JALAN`).
11. **Data kontainer diisi bertahap (dikonfirmasi pengguna):** nomor booking/BL, nomor kontainer, seal, tare, dan posisi sering belum ada saat WO dibuat karena **DO dari pabrik datang belakangan**. Semua field itu opsional; laporan tetap bisa dikirim dengan kolom kosong.
12. **Stuffing** = kontainer kosong dibawa ke pabrik tujuan (atau gudang) untuk diisi barang. Lokasi stuffing **tidak selalu sama dengan customer** (bisa pabrik, bisa gudang). Setelah stuffing ada tiga kemungkinan: langsung bongkar di pelabuhan, dititipkan di penitipan container, atau bongkar di gudang pihak ketiga dari pelabuhan.
13. **FEET** = ukuran menurut DO; **FEET ACTUAL** = ukuran yang tertera pada nomor kontainer (bisa berbeda). Satu WO/DO bisa berisi 1 sampai banyak kontainer (satu baris `work_order_items` per kontainer).
14. Jalur posisi kontainer **bercabang dan daftarnya masih bergantung pada keputusan pabrik**, sehingga perpindahan posisi tidak dipaksa berurutan.

### Masalah sistem lama yang dihindari
Logika tersebar di query/prosedur; profit didefinisikan tiga cara berbeda; double count karena join ke tabel cashbon; status dihitung ulang; piutang hanya binary; referensi polimorfik; foto/PDF sebagai BLOB; flag per-WO bukan per-baris; nilai hard-code (customer `TKG`, `CSI KRW`, `feeid` tertentu).

## 4. Keputusan desain (final)

- **ID = UUID v7** di semua tabel. UUID tidak ditampilkan ke pengguna; layar memakai nomor dokumen. Parameter URL divalidasi `ParseIdPipe`, ID di body/query oleh skema UUID (`idSchema` / `uuidSchema` di `common/dto/uuid.dto.ts`). ID tidak valid selalu 400.
- **Uang di API = angka biasa**: `DecimalSerializerInterceptor` global. Hitungan di server memakai Decimal (setengah ke atas, 2 desimal). Input: uang maks < 1 triliun, 2 desimal; kuantitas 4 desimal. Tare disimpan `Decimal(10,2)` dalam kilogram.
- **RBAC dinamis**: `users`–`user_roles`–`roles`–`role_permissions`–`permissions`. Daftar permission dibuat developer (`common/constants/permission.constant.ts`, **29 permission** setelah Step 6, disemai lewat seed); admin mengatur role dari UI. Hak akses dibaca dari database **di setiap request**.
- Semua endpoint **wajib login** kecuali `@Public()` (hanya login). Pembatasan lewat `@Permissions(PERMISSIONS.X.code)` (logika AND; kondisi OR dicek di service).
- Prisma tidak mengurus trigger/view/CHECK: semua aturan (batas cashbon, state machine, total) di **service layer**. Saldo dan profit lewat query agregasi.
- Penomoran: `WO/YYMM/NNNN`, **`CB/YYMM/NNNN`** (cashbon), **`UJ/YYMM/NNNN`** (uang jalan), **`RT/YYMM/NNNN`** (pengembalian/penggantian); aman paralel (advisory lock + unique).
- **Pemisahan tugas** berlaku untuk semua, termasuk Super Admin.
- **Konfigurasi dinamis, inti tetap di kode:** hanya langkah pengecekan (`CHECK`, `VERIFY_TRANSFER`, `REPORT_CHECK`) yang bisa diaktifkan/dinonaktifkan dan diberi batas nominal (`min_amount`: langkah berlaku bila total pengajuan ≥ batas). Langkah inti (setujui, bayar, ajukan LPJ, setujui LPJ) tidak bisa dimatikan. Daftar langkah yang berlaku disalin ke `cash_advances.required_steps` dan **dibekukan saat dokumen keluar dari DRAFT**.
- Perpindahan status memakai pembaruan bersyarat pada status lama (satu dari dua permintaan bersamaan menang); batas biaya rencana dan selisih dijaga dengan `SELECT … FOR UPDATE`.
- **Posisi kontainer = tabel master** (`container_positions`), bukan enum, karena daftar posisi sering berubah. Posisi nonaktif tidak dihapus agar riwayat tetap valid. Perubahan posisi **tidak dibatasi urutan** dan **tidak bergantung pada status biaya WO**; hanya ditolak bila WO `CLOSED`/`CANCELLED` atau item `CANCELLED`. Setiap perubahan dicatat di `container_position_logs` dalam satu transaksi. Posisi hanya bisa diubah lewat endpoint posisi, bukan lewat `PATCH` item.
- **Laporan untuk pabrik tidak memuat biaya/tarif sama sekali** dan wajib difilter per customer.

## 5. Status progres

### Selesai dan teruji di proyek pengguna (backend)
- **Auth, User/Role/Permission, data master (baca-saja), Work Order + item, rencana biaya, tarif tagih, alur biaya WO** (`OPEN → COST_CHECKED → COST_APPROVED`, reject, revert, pemisahan tugas).
- **Step 5**: cash-advance (buat/ubah/batalkan, cek, setujui, tolak, cairkan dengan bukti transfer, verifikasi transfer, realisasi LPJ, biaya di luar rencana, ajukan/periksa/kembalikan/setujui LPJ), advance-return (dua arah), attachment (magic bytes, maks 5 MB, maks 10 per dokumen), workflow-setting.
- **Bukti uji Step 5 di proyek pengguna (4 Nov 2026):** `scripts/demo-step5.sh` lulus satu kali jalan penuh langkah 1-11: pengajuan `UJ/…` → CHECKED → APPROVED → PAID → TRANSFER_VERIFIED → LPJ (REPORT_SUBMITTED → REPORT_CHECKED → REPORT_APPROVED, selisih 55.000 `RETURN_TO_COMPANY`) → tagihan terbentuk (MEALS 95.000 = realisasi 80.000 + biaya tambahan 15.000) → pengembalian `RT/…` RECEIVED → pengajuan SETTLED; riwayat 8 langkah oleh 4 pelaku berbeda. Arah `REIMBURSE_STAFF` tidak diuji oleh demo ini (hanya oleh 16 skenario integrasi Step 5 versi lama).
- **Perubahan skrip demo:** `demo-step5.sh` kini punya blok **2b** yang menyetujui biaya WO otomatis (check oleh `checker`, approve oleh `direktur`) bila status WO masih `OPEN`/`COST_CHECKED`. Tidak perlu lagi `fix-wo.sh` terpisah. Tetap **sekali jalan per database**.
- Pengujian lama (170 skenario integrasi + `scripts/smoke-test.mjs` 24 pemeriksaan) **perlu dijalankan ulang setelah perubahan skema Step 5 dan Step 6**.
- **Seed**: 27 permission (kini 29 setelah Step 6), 7 role, 7 user demo, 7 jenis biaya, 2 rekening, 3 customer, 3 truk (1 vendor), 2 supir, 1 WO demo (`WO-DEMO-001`, 2 item, rencana biaya + tarif), 3 pengaturan alur. Aman dijalankan berulang. **Seed ulang tidak mereset status WO**; hanya reset total yang mengembalikan `WO-DEMO-001` ke `OPEN`.

### Step 6a dan 6b: teruji di proyek pengguna (5 Nov 2026)
- **Step 6a** (`step6-container-position.zip`, petunjuk di `PATCHES.md`): `drivers.phone`; kolom baru `work_order_items`: `tare`, `actual_container_size`, `stuffing_location`, `current_position_id`, `position_note`, `position_updated_at`; tabel `container_positions` dan `container_position_logs`; permission `container_position:update` (role Operasional); modul `container-position` (3 endpoint); seed 11 posisi. Uji: 28 pemeriksaan lulus di PostgreSQL 16 (service + DTO).
- **Step 6b** (`step6b-report.zip`, petunjuk di `PATCHES.md`): modul `report` dengan laporan posisi container (JSON dan Excel), template Excel berlogo, permission `report:view`. Uji: 32 pemeriksaan lulus (service, isi Excel dibaca ulang, unduhan HTTP lewat controller asli, render visual lewat LibreOffice). Berkas contoh: `contoh-laporan-posisi-container.xlsx`.
- Di lingkungan uji Claude, semua file baru juga lolos `tsc --noEmit` (strict) dengan stub milik Claude.
- **Bukti uji di proyek pengguna:** `scripts/demo-step6.sh` lulus penuh (dijalankan beberapa kali; skrip bisa diulang karena melewati posisi yang sudah sama). Terbukti: data kontainer tersimpan lewat `PATCH` item; posisi berpindah tidak berurutan dengan catatan; riwayat tercatat per perubahan; `checker` ditolak 403; posisi sama dua kali ditolak 409; laporan JSON menampilkan 2 baris, menyembunyikan kontainer `DONE` (1 baris) dan menampilkannya dengan `includeDone=true` (2 baris); unduhan xlsx 200, berkas valid (awalan `PK`, 108.127 byte), nama `posisi-container-CUST-A-05Nov2026.xlsx`. Migrasi, seed, dan registrasi modul berjalan di proyek pengguna.
- **Masih belum terverifikasi:** tampilan berkas Excel di aplikasi pengguna (Excel/LibreOffice) belum dikonfirmasi pengguna; NO HP supir kosong sampai diisi manual lewat Prisma Studio (master masih baca-saja); `smoke-test.mjs` dan 170 skenario integrasi belum dijalankan ulang; PDF laporan belum ada.

### Belum dikerjakan
- **Lampiran untuk `WORK_ORDER_ITEM`** (bukti WO/costing ops), **PDF voucher/cetak** (WO, costing ops, cashbon, LPJ, pengembalian/penggantian; bon digabung dalam satu PDF), **ekspor Excel** selain laporan posisi, PDF laporan posisi.
- `report` lain: saldo dana per staf, profit per WO, dashboard direksi. Kartu kesiapan trip.
- Mengubah `bearer` lewat API (butuh `planned-cost.dto.ts`), **template ketentuan per vendor** (berlaku-tanggal), tarif kesepakatan pabrik berlaku-tanggal.
- Tingkat persetujuan tambahan berdasarkan nominal (butuh status baru). Batas waktu LPJ (rencana: hanya tampilkan umur hari).
- Object storage untuk produksi; CRUD data master (`master:manage`, termasuk CRUD posisi kontainer); refresh token + logout; penguncian akun setelah gagal login; audit log umum.
- Kolom item WO dari sistem lama yang belum ada: `trip` (ritase), `jarak`, `docno/tgldoc`, `vessel/voyage`, `etd`, `sjags/sjcst`, `sealno2`, `forwarderid/depoid`, `gudang2`, `consigneeid`, `invcst`, `dokpenyerahan`; header WO: `cargo`, `kontrak`, `nonritase`, `allin`, `woarete`. (`tare` sudah ada di Step 6a.)
- Modul lanjutan: invoice + pembayaran (parsial), trucking (komisi supir, inap, DP/utang vendor, sewa kontainer), akuntansi (jurnal), RC.
- **Frontend React** (login, layar per peran, kartu kesiapan trip, dashboard, layar posisi kontainer, tombol "masuk sebagai" untuk demo).

## 6. Skema (sumber kebenaran: `prisma/schema.prisma`, 24 tabel + 2 dari Step 6a = 26)

Akses: `users, roles, permissions, role_permissions, user_roles`.
Master: `customers, charge_types (+billing_mode), vehicles, drivers (+phone, Step 6a), cash_accounts`, **`container_positions` (Step 6a)**.
Order: `work_orders` (`OPEN|COST_CHECKED|COST_APPROVED|CLOSED|CANCELLED`), `work_order_items` (`DRAFT|ACTIVE|CANCELLED`; Step 6a menambah `tare`, `actual_container_size`, `stuffing_location`, `current_position_id`, `position_note`, `position_updated_at`).
Biaya: `planned_costs` (+`bearer`, `bearer_note`), `billable_charges` (`invoice_id` null = belum ditagih).
Dana: `cash_advances` (+`required_steps`), `cash_advance_items` (`advance_amount`, `actual_amount`), `cash_advance_extra_costs` (+`charge_type_id` wajib, `billable`).
Pengembalian: `advance_returns` (+`direction`, `note`), `advance_return_items`.
Jejak: `approval_history`, `attachments` (+`mime_type`, `size_bytes`), `accounting_events` (belum dipakai), **`container_position_logs` (Step 6a)**.
Pengaturan alur: `workflow_settings` (unik per `doc_type`+`step`), `workflow_setting_logs`.

**Status cashbon/uang jalan:** `DRAFT → CHECKED → APPROVED → PAID → TRANSFER_VERIFIED → REPORT_SUBMITTED → REPORT_CHECKED → REPORT_APPROVED → SETTLED` (+ `REJECTED`, `CANCELLED`). `CHECKED`, `TRANSFER_VERIFIED`, `REPORT_CHECKED` dapat dilewati bila langkahnya dinonaktifkan/di bawah batas nominal. LPJ terbuka di `TRANSFER_VERIFIED` (atau `PAID` bila verifikasi transfer tidak berlaku).
**Langkah (`ApprovalStep`):** `CHECK, APPROVE, PAY, VERIFY_TRANSFER, REPORT_SUBMIT, REPORT_CHECK, REPORT_APPROVE, RECEIVE`. Aksi: `DONE, REJECT, REVERT` (pembatalan dicatat sebagai `APPROVE`+`REVERT`; LPJ dikembalikan sebagai `REJECT`).
**Lampiran:** pemilik `CASH_ADVANCE, CASH_ADVANCE_ITEM, CASH_ADVANCE_EXTRA_COST, ADVANCE_RETURN` (`WORK_ORDER_ITEM` ada di enum tetapi belum didukung); jenis `RECEIPT, PHOTO, PDF, TRANSFER_PROOF`.

**Posisi kontainer (11 nilai awal di seed; urutan = urutan tampil, bukan urutan wajib):** `AT_DEPOT` di depo · `TO_FACTORY` menuju pabrik · `AT_FACTORY` di pabrik · `STUFFED` sudah stuffing · `IN_CUSTODY` dititipkan di penitipan container · `AT_THIRD_PARTY_WAREHOUSE` di gudang pihak ketiga · `WAITING_VESSEL` menunggu kapal · `AT_PORT` di pelabuhan · `HELD_BY_CUSTOMS` ditahan bea cukai · `RETURNED_TO_DEPOT` kembali ke depo setelah bongkar · `DONE` selesai. Kode `DONE` dipakai di kode laporan (`POSITION_DONE_CODE`).

## 7. Endpoint (79 setelah Step 6), semua diawali `/api`

Endpoint lama (44): Auth, User, Role, Permission, master baca-saja, Work Order + item + biaya + tarif + alur biaya, riwayat `GET /approvals/:docType/:docId`.
**Alur biaya WO (terverifikasi dari kode):** `POST /work-orders/:id/cost/check` · `/approve` (body opsional `{note}`), `/reject` · `/revert` (wajib `{reason}` min 3 karakter), `GET /work-orders/:id/cost/history`. `check` hanya dari `OPEN`, `approve` hanya dari `COST_CHECKED`, `reject` dari `COST_CHECKED`, `revert` dari `COST_APPROVED` (tidak boleh bila ada pengajuan dana aktif). Pemeriksa/penyetuju tidak boleh pembuat WO atau penyusun rencana biaya; penyetuju ≠ pemeriksa.
**Item WO:** `POST /work-orders/:workOrderId/items`, `PATCH|DELETE .../items/:itemId`, permission `work_order:update`; dapat diubah selama WO bukan `CLOSED`/`CANCELLED` (tidak bergantung status biaya).

Endpoint Step 5 (31):

| Area | Endpoint | Permission |
|---|---|---|
| Cash advance | `GET /cash-advances` (filter `search, workOrderId, status, advanceType, holderId, page, limit`), `GET /cash-advances/:id` (memuat `settlement` dan `missingDocuments`), `GET /cash-advances/:id/history` | `cash_advance:view` |
| | `POST /cash-advances`, `PATCH /cash-advances/:id` (DRAFT, pembuat), `POST /:id/cancel` (sebelum dicairkan, pembuat) | `cash_advance:create` |
| | `POST /:id/check` · `/approve` · `/pay` · `/verify-transfer` | `cash_advance:check` · `:approve` · `:pay` · `:verify_transfer` |
| | `POST /:id/reject` (izin check ATAU approve, dicek di service) | — |
| LPJ | `PUT /:id/report/actuals`, `POST/PATCH/DELETE /:id/extra-costs[/:extraId]`, `POST /:id/report/submit` | `cash_advance:submit_report` (hanya pemegang dana) |
| | `POST /:id/report/check` · `/report/approve` | `cash_advance:check_report` · `:approve_report` |
| | `POST /:id/report/return` (check_report ATAU approve_report, dicek di service) | — |
| Pengembalian | `GET /advance-returns`, `GET /:id`, `GET /:id/history` | `cash_advance:view` |
| | `POST /advance-returns` (RETURN: `advance_return:create`; REIMBURSE: `cash_advance:pay`), `POST /:id/receive` (RETURN: `advance_return:receive`; REIMBURSE: `cash_advance:verify_transfer`), `POST /:id/cancel` (pembuat) | dicek di service |
| Lampiran | `POST /attachments` (multipart: `file`, `ownerType`, `ownerId`, `kind`), `DELETE /attachments/:id` | `attachment:upload` |
| | `GET /attachments?ownerType&ownerId`, `GET /attachments/:id/file` | `cash_advance:view` |
| Pengaturan alur | `GET /workflow-settings`, `PUT /workflow-settings/:docType/:step` | `workflow:manage` |

Endpoint baru Step 6 (4; teruji di proyek pengguna lewat `demo-step6.sh`):

| Area | Endpoint | Permission |
|---|---|---|
| Posisi | `GET /container-positions` (posisi aktif, urut `sortOrder`) | `work_order:view` |
| | `POST /work-orders/:workOrderId/items/:itemId/position` body `{positionId, note?}` | `container_position:update` |
| | `GET /work-orders/:workOrderId/items/:itemId/position-history` (terbaru dulu) | `work_order:view` |
| Laporan | `GET /reports/container-positions?customerId&workOrderId?&includeDone?&format=json\|xlsx` | `report:view` |

**Laporan posisi container:** `customerId` wajib; bawaan = item `ACTIVE` dari WO customer itu yang bukan `CANCELLED`, tanpa kontainer berposisi `DONE` (kecuali `includeDone=true`; bila `workOrderId` diisi, semua item aktif WO itu ikut). Satu baris per kontainer, urut nomor WO lalu `line_no`. 14 kolom: STUFFING (`stuffing_location`), NO, NO. POL, DRIVER, NO HP, CONTAINER, SEAL, TARE (kg, tampil "3,700 Kg"), FEET (`container_size`), No Booking / No BL (`reference_no`), TUJUAN (`destination`), POSISI, FEET ACTUAL, NO.INVOICE (kosong sampai modul invoice ada). Tanggal laporan menurut WIB, format `04 Nov 2026`. Template Excel: kop berlogo (alamat/kontak di `report.constants.ts`, **disalin dari gambar laporan lama; perlu dicek**), judul, nama customer + total kontainer, ringkasan per posisi, header navy, baris selang-seling, status posisi berwarna (selesai hijau, bea cukai merah, pelabuhan/kapal biru, lainnya kuning), filter header, footer cetak berisi nomor halaman. Nama berkas: `posisi-container-<kode customer>-<ddMonyyyy>.xlsx`.

**Pemisahan tugas Step 5** (pelaku harus berbeda dari): check → pembuat, pemegang dana · approve → pembuat, pemegang dana, pemeriksa · pay → pembuat, pemegang dana, pemeriksa, penyetuju · verify-transfer → pembuat, pemegang dana, pembayar · isi/ajukan LPJ → hanya pemegang dana · periksa LPJ → pembuat, pemegang dana · setujui LPJ → pembuat, pemegang dana, pemeriksa LPJ · konfirmasi pengembalian → pembuat dokumen pengembalian.
**Aturan lampiran:** bukti transfer pengajuan: status `APPROVED`/`PAID`, oleh pemegang `cash_advance:pay`; bon realisasi/biaya tambahan: hanya pemegang dana saat LPJ terbuka; bukti pengembalian: DRAFT oleh pembuat.
**Aturan pengajuan:** WO harus `COST_APPROVED`; total pengajuan aktif per biaya rencana ≤ total biaya rencana (kumulatif; pengajuan yang belum `SETTLED` tetap dihitung aktif); uang jalan hanya untuk kategori `UANG_JALAN`, cashbon operasional untuk kategori lain; `bearer VENDOR` dan tarif sembunyi tidak bisa diajukan.
**Tagihan saat LPJ disetujui:** per (item, jenis biaya) `AT_COST` + `bearer COMPANY`, `billable_charges` dibuat/diperbarui = Σ realisasi + biaya tambahan `billable` dari semua LPJ yang disetujui; baris yang sudah ber-`invoice_id` dengan nilai berbeda membuat persetujuan LPJ ditolak utuh.

## 8. Struktur folder backend

```
prisma/ schema.prisma, seed.ts      prisma.config.ts (root)       scripts/smoke-test.mjs, demo-step5.sh, demo-step6.sh
assets/ aretelogo.png               (logo laporan, Step 6b)
test/ step5.integration.spec.ts
src/ app.module.ts, main.ts
  generated/prisma/  prisma/  config/env.config.ts
  common/ constants (permission, role) · dto (id, lookup-query, uuid) · pipes · interceptors · utils (number-generator, decimal)
  auth/  user/  role/  permission/  customer/ charge-type/ vehicle/ driver/ cash-account/
  work-order/ (service, cost.service, cost.controller, state, dto/)  work-order-item/ (service, controller, dto/)
  planned-cost/  billable-charge/  approval/
  cash-advance/ (service, report.service, helpers, controller, dto/)     advance-return/
  attachment/ (service, storage.service, controller, dto/)               workflow-setting/
  container-position/ (service, controller, module, dto/)                 [Step 6a]
  report/ (controller, module, container-position-report.service, container-position-report.xlsx, report.constants, dto/)   [Step 6b]
```
Belum ada: `pdf/`.

## 9. Akun demo dan perintah

Password semua `password123` (atau `SEED_PASSWORD`): `admin` (Super Admin), `komisaris`, `direktur`, `hrd`, `operasional`, `checker`, `keuangan`. Token 15 menit; **login dibatasi 5 kali per menit per IP** (header `X-RateLimit-Limit: 5`). `demo-step5.sh` memakai 4 login, jadi jangan menjalankan skrip lain yang login dalam menit yang sama.
```
npx prisma generate · npx prisma migrate dev --name init · npx prisma db seed · npx prisma studio
npm run start:dev · node scripts/smoke-test.mjs · bash scripts/demo-step5.sh · bash scripts/demo-step6.sh   (butuh curl, jq)
```
Reset total (dev): hapus `prisma/migrations`, `npx prisma migrate reset --force`, `npx prisma migrate dev --name init`, `npx prisma db seed`, lalu `BASE=http://localhost:3000/api bash scripts/demo-step5.sh` (blok 2b menyetujui biaya WO otomatis). Skrip hanya bisa dijalankan sekali per database.
`demo-step6.sh` memakai 2 login (operasional, checker), memakai `WO-DEMO-001`, tidak bergantung status biaya WO, dan bisa diulang. Pemasangan Step 6 (sudah dilakukan): ikuti `PATCHES.md` di tiap zip (6a dulu, lalu 6b; `npm i exceljs`; `npx prisma migrate dev --name container_position`; `npx prisma generate`; `npx prisma db seed`).

### Jebakan yang pernah terjadi
- `JWT_SECRET` kosong → app menolak start (disengaja). `SEED_PASSWORD=` kosong (sudah ditangani). CLI `prisma` 6 + client 7 → "no datasource".
- Error editor "Cannot find module .../enums.js" atau "Property 'workflowSetting' does not exist": `npx prisma generate` lalu restart TS server. Sisa `app.controller.spec.ts` bawaan Nest di root proyek menimbulkan error `tsc` (hapus file itu). Salinan kode yang kehilangan tanda backtick pada template string. Seed lama yang belum diperbarui. Rute 404 bila modul belum terdaftar di `app.module.ts` (pernah terjadi pada `POST /api/advance-returns`; hilang sendiri setelah itu, penyebab pastinya **tidak terverifikasi**, kemungkinan server belum memuat modul).
- **Jangan menempel potongan perintah multi-baris langsung ke terminal**: teks bisa bertabrakan sehingga variabel (`$OPS`, `$FUEL`, `$ACC`) kosong, yang berujung `null`, 401, atau 400. Simpan sebagai file lalu `bash file.sh`. `set -e` pada terminal interaktif dapat menutup terminalnya saat `jq` gagal (`null | tonumber`, exit code 5).
- Setelah kegagalan login atau 401 beruntun, periksa dulu **batas 5 login/menit** sebelum mencurigai akun.
- Pesan `"number": null, "status": null` pada filter `jq` biasanya berarti respons adalah body error (hanya `message`), bukan data.
- Kegagalan `409 "melebihi biaya rencana. Sisa yang dapat diajukan: 0.00"` setelah menjalankan demo sekali = aturan bisnis bekerja (pengajuan sebelumnya belum `SETTLED`/masih aktif), bukan bug.
- Step 6: `404 Cannot GET /api/reports/...` = `ReportModule` belum ada di `imports` `app.module.ts`; `TS2339 Property 'REPORT_VIEW' does not exist` = permission belum ditambahkan di `permission.constant.ts`; 403 pada endpoint posisi/laporan = role belum mendapat `container_position:update`/`report:view` (jalankan `npx prisma db seed`). `409 "Posisi dan catatan sudah sama"` = posisi yang sama dikirim dua kali berturut-turut (aturan, bukan bug). Catatan yang tampak kehilangan spasi di terminal terbukti artefak salin-tempel (data tersimpan benar).

## 10. Hal yang sengaja disederhanakan / asumsi belum final

- Alasan pembatalan WO di `cost_note`. Status item `DRAFT` belum dipakai. Hanya Super Admin yang punya `work_order:cancel` menurut seed. Isi permission per role di seed adalah **usulan**.
- **Asumsi Step 5 yang perlu konfirmasi:** (a) kekurangan dana: Keuangan membuat dokumen penggantian, Checker mengonfirmasi; (b) menolak pengajuan = akhir dokumen, operasional membuat baru; (c) `DEDUCT_FROM_VENDOR` tidak ditagihkan ke pabrik; (d) biaya transfer (`transfer_fee`) tidak masuk hitungan selisih; (e) tarif manual jenis `AT_COST` diganti realisasi saat LPJ disetujui; (f) ambang nominal hanya menentukan berlakunya langkah pengecekan, bukan tingkat persetujuan tambahan.
- **Asumsi Step 6 yang perlu konfirmasi:** (g) laporan posisi menyembunyikan kontainer berposisi `DONE` secara bawaan dan mengecualikan WO yang dibatalkan; (h) `report:view` diberikan ke Operasional dan (usulan) Direktur; (i) tanggal laporan selalu hari ini (belum ada "posisi pada tanggal tertentu" dari log); (j) `actual_container_size` belum otomatis terisi dari `container_size`; (k) posisi awal item dibiarkan kosong (tidak otomatis `AT_DEPOT`); (l) "di depo" dan "kembali ke depo setelah bongkar" dibuat terpisah sesuai daftar pengguna, dapat digabung lewat tabel master; (m) nomor invoice pada contoh laporan (`BF-640AS-1026`) tampak berformat per baris dengan bulan-tahun di akhir, **belum diverifikasi**; (n) nilai "LCL" pada kolom No Booking contoh pertama dianggap kebiasaan data lama untuk muatan LCL.

## 11. Pertanyaan terbuka (butuh keputusan)

1. Ketentuan vendor (tol, uang jalan): per vendor tetap, atau berubah tiap trip? (rencana: template per vendor berlaku-tanggal, disalin ke `planned_costs.bearer`, bisa diubah per trip dengan alasan.)
2. Konfirmasi asumsi (a)-(n) pada bagian 10.
3. Batas waktu LPJ setelah dana cair (saat ini hanya rencana menampilkan umur hari).
4. Rumus RC dan profit invoice (butuh isi prosedur lama); semantik `disc` vs `discwo`.
5. Satu tarif trucking per ritase: sumber `trip` (default dari customer per FCL/LCL) dan penetapan harga kesepakatan pabrik.
6. Daftar posisi kontainer final (11 nilai saat ini; masih bergantung keputusan pabrik).
7. Apakah satu customer bisa punya beberapa lokasi stuffing yang perlu master tersendiri (saat ini teks bebas per item)?
8. Aturan nomor kontainer/seal untuk LCL (sering baru diketahui belakangan atau milik konsolidator): perlu penanganan khusus di laporan?
9. Alamat dan kontak di kop laporan (`report.constants.ts`) sudah benar?

## 12. Roadmap

1. (selesai) Fondasi akses + WO + costing ops + persetujuan biaya.
2. (selesai, teruji di proyek pengguna) **Step 5**: cashbon/uang jalan + LPJ + pengembalian + lampiran + pengaturan alur.
3. (selesai, teruji di proyek pengguna) **Step 6a** posisi kontainer + **Step 6b** laporan posisi container Excel.
4. Berikutnya (urutan usulan): lampiran untuk WO item → **PDF voucher dan cetak** (cashbon, LPJ + bon, pengembalian, biaya WO) + PDF laporan posisi → ekspor Excel lain → laporan saldo staf dan profit WO → `bearer` lewat API + template vendor → kartu kesiapan trip.
5. Refresh token + logout, audit log, CRUD master (termasuk posisi), object storage.
6. **Frontend React** untuk skenario demo direksi.
7. Invoice + pembayaran, trucking, akuntansi/RC, migrasi data.

Skenario demo (satu cerita): buat WO → isi rencana biaya dan tarif → cek (Checker) dan setujui (Direktur) → ajukan uang jalan → cek dan setujui → Keuangan cairkan + bukti → Checker verifikasi → operasional isi LPJ dengan bon → Checker periksa, Direktur setujui → tagihan terbentuk → sisa dikembalikan dengan bukti → perbarui posisi kontainer → kirim laporan posisi container ke pabrik (Excel) → lihat profit WO.

## 13. Instruksi untuk Claude di chat baru

- Lanjutkan dari status di atas; jangan mengulang analisis sistem lama.
- Setiap step: tulis kode sesuai struktur dan konvensi, **uji dengan PostgreSQL asli**, serahkan file siap salin (disarankan zip dengan struktur folder, dan untuk file yang sudah ada berikan potongan perubahan yang tepat), jelaskan cara pasang dan cara tes singkat, dan sebutkan apa yang **tidak** teruji. Bila lingkungan uji tidak bisa menjalankan `prisma migrate` (engine tidak terunduh), katakan terus terang.
- Jaga konsistensi: UUID, uang sebagai angka, `ParseIdPipe`/skema UUID, `@Permissions(PERMISSIONS.X.code)`, aturan bisnis di service layer, pemisahan tugas, riwayat di `approval_history`, transaksi tunggal untuk perubahan status + riwayat.
- Kode yang sudah dilihat Claude: `work-order.service`, `work-order-cost.service`, `work-order.state`, controller dan DTO WO, `work-order-item` (service, controller, DTO), `permission.constant.ts`, `seed.ts`, skema Prisma, `demo-step5.sh`. **Belum dilihat:** `auth.service`, `user`/`role`/`permission`, `planned-cost.dto.ts`, controller master, `env.config.ts`, `prisma.service.ts`, `DecimalSerializerInterceptor`, `app.module.ts`, kode `cash-advance`/`advance-return`/`attachment` yang tertulis di chat sebelumnya. Minta file yang relevan sebelum menyentuhnya.
- **Setiap ada penambahan atau perubahan, buat ulang dokumen konteks ini secara utuh (menggantikan versi sebelumnya) dan serahkan sebagai file.**