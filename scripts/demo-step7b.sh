#!/usr/bin/env bash
# Demo Step 7b: Laporan Kerusakan (driver), tautan driver-user, dan batas hak akses.
# Prasyarat: server berjalan, migration 7b diterapkan, `npx prisma db seed` sudah dijalankan.
#
# Pakai:
#   BASE_URL=http://localhost:3000/api bash scripts/demo-step7b.sh
# Variabel (opsional): ADMIN_USER, DRV1_USER, DRV2_USER, GAR_USER, FIN_USER, OPS_USER, DEMO_PASS,
#                      LOGIN_PATH (bawaan /auth/login), TOKEN_JQ (bawaan .accessToken),
#                      LOGIN_RETRY_SECONDS (bawaan 62; jeda bila login terkena batas laju)
#
# Catatan: laporan kerusakan tidak dapat dihapus (sengaja), jadi setiap eksekusi menambah
# beberapa laporan demo. Pembersihan hanya lewat reset database di development.
set -u

BASE_URL="${BASE_URL:-http://localhost:3000/api}"
PASS="${DEMO_PASS:-password123}"
ADMIN_USER="${ADMIN_USER:-admin}"
DRV1_USER="${DRV1_USER:-supir1}"
DRV2_USER="${DRV2_USER:-supir2}"
GAR_USER="${GAR_USER:-garasi}"
FIN_USER="${FIN_USER:-keuangan}"
OPS_USER="${OPS_USER:-operasional}"
LOGIN_PATH="${LOGIN_PATH:-/auth/login}"
TOKEN_JQ="${TOKEN_JQ:-.accessToken}"
LOGIN_RETRY_SECONDS="${LOGIN_RETRY_SECONDS:-62}"

command -v jq >/dev/null || { echo "jq diperlukan"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
FAILS=0; STATUS=""; BODY=""

# PNG 1x1 valid untuk uji unggah foto
echo 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' | base64 -d > "$TMP/foto.png"

call() { # metode path token [json]
  local m="$1" p="$2" t="$3" d="${4:-}"
  local args=(-s -o "$TMP/body" -w '%{http_code}' -X "$m" "$BASE_URL$p")
  [ -n "$t" ] && args+=(-H "Authorization: Bearer $t")
  [ -n "$d" ] && args+=(-H 'Content-Type: application/json' -d "$d")
  STATUS=$(curl "${args[@]}"); BODY=$(cat "$TMP/body")
}
upload() { # token ownerId
  STATUS=$(curl -s -o "$TMP/body" -w '%{http_code}' -X POST "$BASE_URL/attachments" \
    -H "Authorization: Bearer $1" -F "file=@$TMP/foto.png;type=image/png" \
    -F ownerType=DAMAGE_REPORT -F "ownerId=$2" -F kind=PHOTO)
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
  # Login dibatasi laju (HTTP 429, mis. 5 percobaan per menit per IP). Skrip menunggu lalu mencoba lagi.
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
    if echo "$out" | grep -Eq '"statusCode":[[:space:]]*401'; then echo "   (periksa username/password; jalankan: npx prisma db seed)"; fi
    exit 1
  done
  echo "   login $1 OK"
}
first() { jq -r "(if type==\"array\" then . else .items end) | $1"; }

echo "== 1. Login"
login "$ADMIN_USER" "$PASS"; T_ADM=$TOKEN
login "$DRV1_USER" "$PASS";  T_D1=$TOKEN; U_D1=$USERID
login "$DRV2_USER" "$PASS";  T_D2=$TOKEN; U_D2=$USERID
login "$GAR_USER" "$PASS";   T_GAR=$TOKEN; U_GAR=$USERID
login "$FIN_USER" "$PASS";   T_FIN=$TOKEN
login "$OPS_USER" "$PASS";   T_OPS=$TOKEN

echo; echo "== 2. Hak akses baca kendaraan dan driver"
call GET /vehicles "";          expect "tanpa token ditolak" 401
call GET /vehicles "$T_D1";     expect "driver membaca kendaraan (vehicle:read)" 200
VEH=$(echo "$BODY" | first '.[0].id // empty')
call GET /vehicles "$T_OPS";    expect "operasional tetap membaca kendaraan (work_order:view, regresi WO)" 200
call GET /drivers "$T_OPS";     expect "operasional tetap membaca driver (regresi WO)" 200
call GET /drivers "$T_GAR";     expect "garasi membaca driver (driver:read)" 200
call GET /drivers "$T_D1";      expect "driver tidak boleh membaca daftar driver" 403
call GET /stock/balances "$T_D1"; expect "driver tidak boleh membaca stok" 403
call GET /vehicle-components "$T_D1"; expect "driver membaca master komponen" 200
COMP=$(echo "$BODY" | first 'map(select(.code=="BAN")) | .[0].id // empty')
[ -n "$VEH" ] && [ -n "$COMP" ] || { echo "   GAGAL: kendaraan/komponen BAN tidak ditemukan"; exit 1; }

echo; echo "== 3. Tautan driver ke akun"
call GET "/drivers?search=DRV-01" "$T_ADM"; DRV1_ID=$(echo "$BODY" | first '.[0].id')
eq "DRV-01 tertaut ke supir1 (dari seed)" "$(echo "$BODY" | first '.[0].userId')" "$U_D1"
call GET "/drivers?search=DRV-02" "$T_ADM"; DRV2_ID=$(echo "$BODY" | first '.[0].id')
call PATCH "/drivers/$DRV1_ID/user" "$T_D1" "{\"userId\":\"$U_D1\"}"; expect "driver tidak boleh mengubah tautan" 403
call PATCH "/drivers/$DRV1_ID/user" "$T_GAR" "{\"userId\":\"$U_D1\"}"; expect "garasi tidak boleh mengubah tautan" 403
call PATCH "/drivers/$DRV1_ID/user" "$T_ADM" "{\"userId\":\"$U_GAR\"}"; expect "user tanpa role DRIVER ditolak" 400
call PATCH "/drivers/$DRV1_ID/user" "$T_ADM" "{\"userId\":\"$U_D2\"}"; expect "user yang sudah tertaut ke driver lain ditolak" 409
call PATCH "/drivers/$DRV1_ID/user" "$T_ADM" '{"userId":"bukan-uuid"}'; expect "userId bukan UUID ditolak" 400
call PATCH "/drivers/$DRV1_ID/user" "$T_ADM" "{\"userId\":\"01a1c997-0000-7000-8000-000000000000\"}"; expect "user tidak ada ditolak" 404
call PATCH "/drivers/$DRV1_ID/user" "$T_ADM" '{"userId":null}'; expect "lepas tautan" 200
call PATCH "/drivers/$DRV1_ID/user" "$T_ADM" "{\"userId\":\"$U_D1\"}"; expect "tautkan kembali" 200
eq "userId setelah ditautkan kembali" "$(echo "$BODY" | jq -r .userId)" "$U_D1"

echo; echo "== 4. Buat laporan (driver 1)"
call POST /damage-reports "$T_D1" "{\"vehicleId\":\"$VEH\",\"items\":[]}"; expect "items kosong ditolak" 400
call POST /damage-reports "$T_D1" "{\"vehicleId\":\"$VEH\",\"status\":\"APPROVED\",\"items\":[{\"componentId\":\"$COMP\",\"description\":\"Ban bocor\"}]}"; expect "field status ditolak" 400
call POST /damage-reports "$T_D1" "{\"vehicleId\":\"01a1c997-0000-7000-8000-000000000000\",\"items\":[{\"componentId\":\"$COMP\",\"description\":\"Ban bocor\"}]}"; expect "kendaraan tidak ada ditolak" 400
call POST /damage-reports "$T_D1" "{\"vehicleId\":\"$VEH\",\"items\":[{\"componentId\":\"01a1c997-0000-7000-8000-000000000000\",\"description\":\"Ban bocor\"}]}"; expect "komponen tidak ada ditolak" 400
call POST /damage-reports "$T_D1" "{\"vehicleId\":\"$VEH\",\"urgency\":\"HIGH\",\"odometerKm\":123456,\"location\":\"Tol Cikampek KM 40\",\"description\":\"Ban depan kiri bocor\",\"items\":[{\"componentId\":\"$COMP\",\"description\":\"Ban kiri depan bocor di sidewall\"}]}"
expect "buat laporan" 201
RID=$(echo "$BODY" | jq -r .id)
eq "status awal" "$(echo "$BODY" | jq -r .status)" "DRAFT"
eq "pelapor = driver 1" "$(echo "$BODY" | jq -r .reportedBy.id)" "$U_D1"
eq "driver terhubung = DRV-01" "$(echo "$BODY" | jq -r .driver.code)" "DRV-01"
eq "format nomor" "$(echo "$BODY" | jq -r '.number | test("^DR-[0-9]{8}-[2-9A-HJ-NP-Z]{4}$")')" "true"
call POST /damage-reports "" '{}'; expect "tanpa token ditolak" 401
call POST /damage-reports "$T_GAR" "{\"vehicleId\":\"$VEH\",\"items\":[{\"componentId\":\"$COMP\",\"description\":\"Ban bocor\"}]}"; expect "garasi tidak punya damage_report:create" 403

echo; echo "== 5. Foto laporan"
upload "$T_D1" "$RID"; expect "driver 1 mengunggah foto" 201
AID=$(echo "$BODY" | jq -r .id)
upload "$T_D2" "$RID"; expect "driver lain tidak boleh mengunggah ke laporan ini" 404
upload "$T_GAR" "$RID"; expect "bukan pelapor tidak boleh mengunggah (laporan tampak tidak ada)" 404
call GET "/damage-reports/$RID/attachments" "$T_D1"; expect "pelapor melihat daftar foto" 200
eq "jumlah foto" "$(echo "$BODY" | jq 'length')" "1"
call GET "/damage-reports/$RID/attachments" "$T_D2"; expect "driver lain tidak boleh melihat foto" 404
call GET "/damage-reports/$RID/attachments" "$T_GAR"; expect "garasi melihat foto (damage_report:read)" 200
FILE_RES=$(curl -s -o /dev/null -w '%{http_code} %{content_type}' -H "Authorization: Bearer $T_D1" "$BASE_URL/damage-reports/$RID/attachments/$AID/file")
eq "unduh foto oleh pelapor" "$FILE_RES" "200 image/png"
call GET "/attachments/$AID/file" "$T_FIN"; expect "jalur umum /attachments tidak membuka foto laporan (keuangan)" 404
call GET "/attachments?ownerType=DAMAGE_REPORT&ownerId=$RID" "$T_FIN"; expect "daftar umum /attachments menolak ownerType DAMAGE_REPORT" 400

echo; echo "== 6. Ubah laporan (masih DRAFT)"
call PATCH "/damage-reports/$RID" "$T_D1" '{}'; expect "perubahan kosong ditolak" 400
call PATCH "/damage-reports/$RID" "$T_D1" '{"description":"Ban depan kiri bocor, kendaraan berhenti"}'; expect "ubah deskripsi" 200
call PATCH "/damage-reports/$RID" "$T_D2" '{"description":"disusupi"}'; expect "driver lain tidak boleh mengubah" 404
call PATCH "/damage-reports/$RID" "$T_D1" "{\"items\":[{\"componentId\":\"01a1c997-0000-7000-8000-000000000000\",\"description\":\"Ban bocor\"}]}"; expect "komponen tidak ada ditolak" 400
call PATCH "/damage-reports/$RID" "$T_D1" "{\"items\":[{\"componentId\":\"$COMP\",\"description\":\"Ban kiri depan bocor\"},{\"componentId\":\"$COMP\",\"description\":\"Ban kiri belakang aus parah\"}]}"; expect "ganti daftar item" 200
eq "jumlah item" "$(echo "$BODY" | jq '.items | length')" "2"
eq "urutan lineNo" "$(echo "$BODY" | jq -c '[.items[].lineNo]')" "[1,2]"

echo; echo "== 7. Ajukan laporan"
call POST "/damage-reports/$RID/submit" "$T_D2"; expect "driver lain tidak boleh mengajukan" 404
call POST "/damage-reports/$RID/submit" "$T_D1"; expect "ajukan" 200
eq "status" "$(echo "$BODY" | jq -r .status)" "SUBMITTED"
call POST "/damage-reports/$RID/submit" "$T_D1"; expect "ajukan ulang ditolak" 409
call PATCH "/damage-reports/$RID" "$T_D1" '{"description":"ubah setelah diajukan"}'; expect "ubah setelah diajukan ditolak" 409
upload "$T_D1" "$RID"; expect "tambah foto setelah diajukan ditolak" 409
call DELETE "/attachments/$AID" "$T_D1"; expect "hapus foto setelah diajukan ditolak" 409

echo; echo "== 8. Visibilitas"
call GET /damage-reports "$T_D1"; expect "driver 1 melihat daftar" 200
eq "laporan ada di daftar driver 1" "$(echo "$BODY" | jq --arg id "$RID" '[.items[]|select(.id==$id)]|length')" "1"
call GET /damage-reports "$T_D2"; expect "driver 2 melihat daftar" 200
eq "laporan driver 1 tidak ada di daftar driver 2" "$(echo "$BODY" | jq --arg id "$RID" '[.items[]|select(.id==$id)]|length')" "0"
call GET "/damage-reports/$RID" "$T_D2"; expect "driver 2 membuka laporan driver 1" 404
call GET "/damage-reports/$RID" "$T_D1"; expect "driver 1 membuka laporannya" 200
call GET /damage-reports "$T_GAR"; expect "garasi melihat seluruh laporan" 200
eq "laporan ada di daftar garasi" "$(echo "$BODY" | jq --arg id "$RID" '[.items[]|select(.id==$id)]|length')" "1"
call GET "/damage-reports/$RID" "$T_GAR"; expect "garasi membuka laporan driver" 200
call GET "/damage-reports?status=SUBMITTED&limit=5" "$T_GAR"; expect "filter status" 200
call GET "/damage-reports?limit=1000" "$T_GAR"; expect "limit terlalu besar ditolak" 400
call GET /damage-reports "$T_OPS"; expect "operasional tanpa izin laporan kerusakan" 403
call GET /damage-reports "$T_FIN"; expect "keuangan tanpa izin laporan kerusakan" 403
call GET /damage-reports ""; expect "tanpa token ditolak" 401

echo; echo "== 9. Batalkan laporan"
call POST /damage-reports "$T_D1" "{\"vehicleId\":\"$VEH\",\"items\":[{\"componentId\":\"$COMP\",\"description\":\"Lampu belakang mati\"}]}"; expect "buat laporan kedua" 201
RID2=$(echo "$BODY" | jq -r .id)
call POST "/damage-reports/$RID2/cancel" "$T_D1" '{"reason":"x"}'; expect "alasan terlalu pendek ditolak" 400
call POST "/damage-reports/$RID2/cancel" "$T_D2" '{"reason":"salah kendaraan"}'; expect "driver lain tidak boleh membatalkan" 404
call POST "/damage-reports/$RID2/cancel" "$T_D1" '{"reason":"salah kendaraan"}'; expect "pelapor membatalkan" 200
eq "status" "$(echo "$BODY" | jq -r .status)" "CANCELLED"
call POST "/damage-reports/$RID2/cancel" "$T_D1" '{"reason":"salah kendaraan"}'; expect "batal ulang ditolak" 409
call POST "/damage-reports/$RID2/submit" "$T_D1"; expect "ajukan laporan yang dibatalkan ditolak" 409
call POST "/damage-reports/$RID/cancel" "$T_D1" '{"reason":"salah kendaraan"}'; expect "laporan SUBMITTED masih boleh dibatalkan pelapor" 200

echo
if [ "$FAILS" -eq 0 ]; then echo "Selesai: seluruh alur Step 7b lolos."; exit 0
else
  echo "Selesai dengan $FAILS kegagalan."
  echo "Petunjuk: bila SEMUA endpoint baru bernilai 403, kemungkinan PermissionsGuard menolak rute tanpa"
  echo "@Permissions; kirim src/auth/guards/permissions.guard.ts agar disesuaikan."
  exit 1
fi
