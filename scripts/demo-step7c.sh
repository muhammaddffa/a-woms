#!/usr/bin/env bash
# Demo Step 7c: pemeriksaan lapangan atas Laporan Kerusakan (P2).
# Prasyarat: server berjalan, migration 7c diterapkan, `npx prisma db seed` sudah dijalankan
# (role GARAGE memuat damage_report:inspect), dan demo 7b sudah lolos.
#
# Pakai:
#   BASE_URL=http://localhost:3000/api bash scripts/demo-step7c.sh
# Variabel (opsional): ADMIN_USER, DRV1_USER, DRV2_USER, GAR_USER, OPS_USER, DEMO_PASS,
#                      LOGIN_PATH (bawaan /auth/login), TOKEN_JQ (bawaan .accessToken),
#                      LOGIN_RETRY_SECONDS (bawaan 62; jeda bila login terkena batas laju)
#
# Catatan: laporan tidak dapat dihapus (sengaja), jadi setiap eksekusi menambah laporan demo.
# Skrip memakai 5 login; bila terkena batas laju (5 per menit per IP) ia menunggu otomatis.
# Admin (SUPER_ADMIN) dipakai sebagai pemeriksa kedua dan sebagai pelapor pada uji pemisahan tugas.
set -u

BASE_URL="${BASE_URL:-http://localhost:3000/api}"
PASS="${DEMO_PASS:-password123}"
ADMIN_USER="${ADMIN_USER:-admin}"
DRV1_USER="${DRV1_USER:-supir1}"
DRV2_USER="${DRV2_USER:-supir2}"
GAR_USER="${GAR_USER:-garasi}"
OPS_USER="${OPS_USER:-operasional}"
LOGIN_PATH="${LOGIN_PATH:-/auth/login}"
TOKEN_JQ="${TOKEN_JQ:-.accessToken}"
LOGIN_RETRY_SECONDS="${LOGIN_RETRY_SECONDS:-62}"

command -v jq >/dev/null || { echo "jq diperlukan"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
FAILS=0; STATUS=""; BODY=""; NEW_ID=""

# PNG 1x1 valid untuk uji unggah foto
echo 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' | base64 -d > "$TMP/foto.png"

call() { # metode path token [json]
  local m="$1" p="$2" t="$3" d="${4:-}"
  local args=(-s -o "$TMP/body" -w '%{http_code}' -X "$m" "$BASE_URL$p")
  [ -n "$t" ] && args+=(-H "Authorization: Bearer $t")
  [ -n "$d" ] && args+=(-H 'Content-Type: application/json' -d "$d")
  STATUS=$(curl "${args[@]}"); BODY=$(cat "$TMP/body")
}
upload() { # token ownerType ownerId kind
  STATUS=$(curl -s -o "$TMP/body" -w '%{http_code}' -X POST "$BASE_URL/attachments" \
    -H "Authorization: Bearer $1" -F "file=@$TMP/foto.png;type=image/png" \
    -F "ownerType=$2" -F "ownerId=$3" -F "kind=$4")
  BODY=$(cat "$TMP/body")
}
expect() { # deskripsi status_diharapkan
  if [ "$STATUS" = "$2" ]; then echo "   OK: $1 -> $STATUS"
  else echo "   GAGAL: $1 -> $STATUS (diharapkan $2) $BODY"; FAILS=$((FAILS+1)); fi
}
eq() { # deskripsi aktual diharapkan
  if [ "$2" = "$3" ]; then echo "   OK: $1 = $2"
  else echo "   GAGAL: $1 = '$2' (diharapkan '$3')"; FAILS=$((FAILS+1)); fi
}
login() { # user pass
  local out try=0
  while :; do
    out=$(curl -s -X POST "$BASE_URL$LOGIN_PATH" -H 'Content-Type: application/json' \
      -d "$(jq -n --arg u "$1" --arg p "$2" '{username:$u,password:$p}')")
    TOKEN=$(echo "$out" | jq -r "$TOKEN_JQ // empty" 2>/dev/null)
    USERID=$(echo "$out" | jq -r '.user.id // empty' 2>/dev/null)
    [ -n "$TOKEN" ] && break
    if echo "$out" | grep -Eq '"statusCode":[[:space:]]*429' && [ "$try" -lt 3 ]; then
      try=$((try+1))
      echo "   (login dibatasi laju; menunggu ${LOGIN_RETRY_SECONDS}s lalu mencoba lagi, percobaan $try/3)"
      sleep "$LOGIN_RETRY_SECONDS"
      continue
    fi
    echo "   GAGAL login $1: $out"
    exit 1
  done
  echo "   login $1 OK"
}
first() { jq -r "(if type==\"array\" then . else .items end) | $1"; }

new_report() { # token deskripsi -> NEW_ID
  call POST /damage-reports "$1" "{\"vehicleId\":\"$VEH\",\"items\":[{\"componentId\":\"$COMP\",\"description\":\"$2\"}]}"
  expect "buat laporan: $2" 201
  NEW_ID=$(echo "$BODY" | jq -r .id)
}
submit_report() { # token id
  call POST "/damage-reports/$2/submit" "$1"; expect "ajukan laporan" 200
}

echo "== 1. Login"
login "$ADMIN_USER" "$PASS"; T_ADM=$TOKEN; U_ADM=$USERID
login "$DRV1_USER" "$PASS";  T_D1=$TOKEN; U_D1=$USERID
login "$DRV2_USER" "$PASS";  T_D2=$TOKEN
login "$GAR_USER" "$PASS";   T_GAR=$TOKEN; U_GAR=$USERID
login "$OPS_USER" "$PASS";   T_OPS=$TOKEN

call GET /vehicles "$T_D1"; VEH=$(echo "$BODY" | first '.[0].id // empty')
call GET /vehicle-components "$T_D1"; COMP=$(echo "$BODY" | first 'map(select(.code=="BAN")) | .[0].id // empty')
[ -n "$VEH" ] && [ -n "$COMP" ] || { echo "   GAGAL: kendaraan/komponen BAN tidak ditemukan"; exit 1; }

echo; echo "== 2. Menyiapkan laporan"
new_report "$T_D1" "Ban kiri depan bocor, uji pemeriksaan terkonfirmasi"; R1=$NEW_ID
new_report "$T_D1" "Laporan masih DRAFT, belum boleh diperiksa"; R_DRAFT=$NEW_ID
submit_report "$T_D1" "$R1"
new_report "$T_ADM" "Laporan oleh admin, uji pemisahan tugas"; R_ADM=$NEW_ID
submit_report "$T_ADM" "$R_ADM"

echo; echo "== 3. Memulai pemeriksaan"
call POST "/damage-reports/$R1/inspection/start" "$T_D1"; expect "pelapor (driver) tidak punya izin memeriksa" 403
call POST "/damage-reports/$R1/inspection/start" "$T_OPS"; expect "operasional tidak punya izin memeriksa" 403
call POST "/damage-reports/$R1/inspection/start" ""; expect "tanpa token ditolak" 401
call POST "/damage-reports/$R_DRAFT/inspection/start" "$T_GAR"; expect "laporan DRAFT tidak dapat diperiksa" 409
call POST "/damage-reports/$R_ADM/inspection/start" "$T_ADM"; expect "pelapor tidak dapat memeriksa laporannya sendiri (pemisahan tugas)" 403
call POST "/damage-reports/00000000-0000-7000-8000-000000000000/inspection/start" "$T_GAR"; expect "laporan tidak ada" 404
call POST "/damage-reports/$R1/inspection/start" "$T_GAR"; expect "garasi memulai pemeriksaan" 200
eq "status" "$(echo "$BODY" | jq -r .status)" "INSPECTING"
eq "pemeriksa = garasi" "$(echo "$BODY" | jq -r .inspection.inspector.id)" "$U_GAR"
eq "hasil belum ada" "$(echo "$BODY" | jq -r .inspection.result)" "null"
INSP1=$(echo "$BODY" | jq -r .inspection.id)
call POST "/damage-reports/$R1/inspection/start" "$T_ADM"; expect "mulai ulang oleh pemeriksa lain ditolak" 409
call POST "/damage-reports/$R1/cancel" "$T_D1" '{"reason":"coba batalkan saat diperiksa"}'; expect "pelapor tidak dapat membatalkan saat INSPECTING" 409
call GET "/damage-reports/$R1" "$T_D1"; expect "pelapor melihat laporannya" 200
eq "pelapor melihat status INSPECTING" "$(echo "$BODY" | jq -r .status)" "INSPECTING"
call GET "/damage-reports/$R1" "$T_D2"; expect "driver lain tidak dapat melihat" 404

echo; echo "== 4. Foto pemeriksaan"
upload "$T_GAR" DAMAGE_INSPECTION "$INSP1" PHOTO; expect "pemeriksa mengunggah foto" 201
AID=$(echo "$BODY" | jq -r .id)
upload "$T_ADM" DAMAGE_INSPECTION "$INSP1" PHOTO; expect "bukan pemeriksa tidak dapat mengunggah" 404
upload "$T_D1" DAMAGE_INSPECTION "$INSP1" PHOTO; expect "pelapor tidak dapat mengunggah foto pemeriksaan" 404
upload "$T_GAR" DAMAGE_INSPECTION "$INSP1" RECEIPT; expect "jenis selain PHOTO ditolak" 400
call GET "/damage-reports/$R1/inspection/attachments" "$T_GAR"; expect "pemeriksa melihat daftar foto" 200
eq "jumlah foto" "$(echo "$BODY" | jq 'length')" "1"
call GET "/damage-reports/$R1/inspection/attachments" "$T_D1"; expect "pelapor melihat foto pemeriksaan" 200
eq "jumlah foto (pelapor)" "$(echo "$BODY" | jq 'length')" "1"
call GET "/damage-reports/$R1/inspection/attachments" "$T_D2"; expect "driver lain tidak dapat melihat foto" 404
call GET "/damage-reports/$R1/inspection/attachments" "$T_OPS"; expect "operasional tanpa izin laporan kerusakan" 403
FILE_RES=$(curl -s -o /dev/null -w '%{http_code} %{content_type}' -H "Authorization: Bearer $T_GAR" "$BASE_URL/damage-reports/$R1/inspection/attachments/$AID/file")
eq "unduh foto oleh garasi" "$FILE_RES" "200 image/png"
call GET "/attachments/$AID/file" "$T_GAR"; expect "jalur umum /attachments: garasi tanpa cash_advance:view ditolak di guard" 403
call GET "/attachments/$AID/file" "$T_OPS"; expect "jalur umum /attachments tidak membuka foto pemeriksaan (operasional, lolos guard)" 404

echo; echo "== 5. Menyimpulkan pemeriksaan (terkonfirmasi)"
call POST "/damage-reports/$R1/inspection/conclude" "$T_GAR" '{"result":"LAINNYA","findings":"Ban memang bocor di sidewall"}'; expect "hasil tidak valid ditolak" 400
call POST "/damage-reports/$R1/inspection/conclude" "$T_GAR" '{"result":"CONFIRMED","findings":"pendek"}'; expect "temuan terlalu pendek ditolak" 400
call POST "/damage-reports/$R1/inspection/conclude" "$T_GAR" '{"result":"CONFIRMED","findings":"Ban memang bocor di sidewall","status":"DONE"}'; expect "field tak dikenal ditolak" 400
call POST "/damage-reports/$R1/inspection/conclude" "$T_D1" '{"result":"CONFIRMED","findings":"Ban memang bocor di sidewall"}'; expect "driver tidak boleh menyimpulkan" 403
call POST "/damage-reports/$R1/inspection/conclude" "$T_ADM" '{"result":"CONFIRMED","findings":"Ban memang bocor di sidewall"}'; expect "bukan pemeriksa yang memulai tidak dapat menyimpulkan" 403
call POST "/damage-reports/$R_DRAFT/inspection/conclude" "$T_GAR" '{"result":"CONFIRMED","findings":"Ban memang bocor di sidewall"}'; expect "laporan yang tidak diperiksa tidak dapat disimpulkan" 409
call POST "/damage-reports/$R1/inspection/conclude" "$T_GAR" '{"result":"CONFIRMED","findings":"Ban memang bocor di sidewall, perlu diganti"}'; expect "simpulkan: terkonfirmasi" 200
eq "status" "$(echo "$BODY" | jq -r .status)" "CONFIRMED"
eq "hasil" "$(echo "$BODY" | jq -r .inspection.result)" "CONFIRMED"
eq "waktu periksa terisi" "$(echo "$BODY" | jq -r '.inspection.inspectedAt != null')" "true"
call POST "/damage-reports/$R1/inspection/conclude" "$T_GAR" '{"result":"CONFIRMED","findings":"Ban memang bocor di sidewall"}'; expect "simpulkan ulang ditolak" 409
upload "$T_GAR" DAMAGE_INSPECTION "$INSP1" PHOTO; expect "unggah foto setelah disimpulkan ditolak" 409
call GET "/approvals/DAMAGE_REPORT/$R1" "$T_GAR"; expect "garasi melihat riwayat laporan" 200
eq "jumlah entri riwayat" "$(echo "$BODY" | jq 'length')" "1"
eq "langkah dan aksi" "$(echo "$BODY" | jq -r '.[0] | "\(.step)/\(.action)"')" "CHECK/DONE"
call GET "/approvals/DAMAGE_REPORT/$R1" "$T_D1"; expect "driver tidak membaca riwayat lewat jalur umum" 403

echo; echo "== 6. Pemeriksaan tidak terbukti (laporan ditutup)"
new_report "$T_D1" "Lampu belakang mati, uji tidak terbukti"; R2=$NEW_ID
submit_report "$T_D1" "$R2"
call POST "/damage-reports/$R2/inspection/start" "$T_GAR"; expect "garasi memulai pemeriksaan" 200
call POST "/damage-reports/$R2/inspection/conclude" "$T_GAR" '{"result":"NOT_PROVEN","findings":"Lampu menyala normal saat diperiksa di lapangan"}'; expect "simpulkan: tidak terbukti" 200
eq "status" "$(echo "$BODY" | jq -r .status)" "REJECTED"
eq "hasil" "$(echo "$BODY" | jq -r .inspection.result)" "NOT_PROVEN"
call GET "/damage-reports/$R2" "$T_D1"; expect "pelapor melihat laporan yang ditutup" 200
eq "pelapor melihat alasan penutupan" "$(echo "$BODY" | jq -r .inspection.findings)" "Lampu menyala normal saat diperiksa di lapangan"
call POST "/damage-reports/$R2/cancel" "$T_D1" '{"reason":"coba batalkan laporan yang ditutup"}'; expect "laporan yang ditutup tidak dapat dibatalkan" 409
call GET "/approvals/DAMAGE_REPORT/$R2" "$T_GAR"; expect "riwayat laporan ditutup" 200
eq "langkah dan aksi" "$(echo "$BODY" | jq -r '.[0] | "\(.step)/\(.action)"')" "CHECK/REJECT"

echo; echo "== 7. Visibilitas"
call GET "/damage-reports?status=CONFIRMED&limit=100" "$T_GAR"; expect "garasi memfilter status CONFIRMED" 200
eq "R1 ada di daftar CONFIRMED" "$(echo "$BODY" | jq --arg id "$R1" '[.items[]|select(.id==$id)]|length')" "1"
call GET "/damage-reports" "$T_D2"; expect "driver 2 melihat daftar" 200
eq "laporan driver 1 tidak ada di daftar driver 2" "$(echo "$BODY" | jq --arg id "$R1" '[.items[]|select(.id==$id)]|length')" "0"

echo
if [ "$FAILS" -eq 0 ]; then echo "Selesai: seluruh alur Step 7c lolos."; exit 0
else
  echo "Selesai dengan $FAILS kegagalan."
  exit 1
fi
