-- Opsi C: mencabut izin pekerjaan mekanik dari role Kepala Garasi pada database yang sudah berjalan.
-- Jalankan (setelah `set -a; source .env; set +a`):
--   psql "${DATABASE_URL%%\?*}" -P pager=off -f scripts/cabut-izin-mekanik-kepala-garasi.sql
BEGIN;
DELETE FROM role_permissions rp
USING roles r, permissions p
WHERE rp.role_id = r.id AND rp.permission_id = p.id
  AND r.code = 'GARAGE_HEAD'
  AND p.code IN ('damage_report:inspect', 'damage_assessment:create', 'repair_order:execute');
SELECT p.code FROM role_permissions rp
JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
WHERE r.code = 'GARAGE_HEAD' ORDER BY p.code;
COMMIT;
