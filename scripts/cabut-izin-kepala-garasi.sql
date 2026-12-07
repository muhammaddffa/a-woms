-- Mencabut izin pembelian dari role Kepala Garasi pada database yang sudah berjalan (seed tidak pernah mencabut).
-- Jalankan:  psql "${DATABASE_URL%%\?*}" -f cabut-izin-kepala-garasi.sql
BEGIN;
DELETE FROM role_permissions rp
USING roles r, permissions p
WHERE rp.role_id = r.id AND rp.permission_id = p.id
  AND r.code = 'GARAGE_HEAD'
  AND p.code IN ('purchase_request:create', 'purchase_request:advance', 'cash_advance:submit_report', 'advance_return:create');
-- Periksa: izin yang tersisa pada GARAGE_HEAD (harus tanpa keempat kode di atas, dengan purchase_receipt:confirm tetap ada).
SELECT p.code FROM role_permissions rp
JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
WHERE r.code = 'GARAGE_HEAD' ORDER BY p.code;
COMMIT;