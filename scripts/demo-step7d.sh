#!/usr/bin/env bash
# Demo Step 7d: analisis kerusakan, cek stok, reservasi, dan penerbitan Perintah Perbaikan (P3).
# Prasyarat: server berjalan, migration 7d diterapkan, `npx prisma db seed` sudah dijalankan
# (role GARAGE_HEAD dan user kepalagarasi, permission damage_assessment:create dan repair_order:issue),
# serta demo 7c sudah lolos.
#
# Pakai:
#   BASE_URL=http://localhost:3000/api bash scripts/demo-step7d.sh
# Variabel (opsional): DRV1_USER, GAR_USER, HEAD_USER, FIN_USER, DIR_USER, DEMO_PASS,
#                      LOGIN_PATH (bawaan /auth/login), TOKEN_JQ (bawaan .accessToken),
#                      LOGIN_RETRY_SECONDS (bawaan 62; jeda bila login terkena batas laju)
#
# Catatan: laporan tidak dapat dihapus dan buku stok append-only, jadi setiap eksekusi menambah
# laporan, part demo (kode DEMO7D-*), dan movement. Pembersihan hanya lewat reset database di development.
# Skrip memakai 5 login; bila terkena batas laju (5 per menit per IP) ia menunggu otomatis.
set -u

BASE_URL="${BASE_URL:-http://localhost:3000/api}"
PASS="${DEMO_PASS:-password123}"
DRV1_USER="${DRV1_USER:-supir1}"
GAR_USER="${GAR_USER:-garasi}"
HEAD_USER="${HEAD_USER:-kepalagarasi}"
FIN_USER="${FIN_USER:-keuangan}"
DIR_USER="${DIR_USER:-direktur}"
ADMIN_USER="${ADMIN_USER:-admin}"
LOGIN_PATH="${LOGIN_PATH:-/auth/login}"
TOKEN_JQ="${TOKEN_JQ:-.accessToken}"
LOGIN_RETRY_SECONDS="${LOGIN_RETRY_SECONDS:-62}"
SUF="$(date +%H%M%S)"

command -v jq >/dev/null || { echo "jq diperlukan"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
FAILS=0; STATUS=""; BODY=""; NEW_ID=""; ITEM1=""; ITEM2=""

call() { # metode path token [json]
  local m="$1" p="$2" t="$3" d="${4:-}"
  local args=(-s -o "$TMP/body" -w '%{http_code}' -X "$m" "$BASE_URL$p")
  [ -n "$t" ] && args+=(-H "Authorization: Bearer $t")
  [ -n "$d" ] && args+=(-H 'Content-Type: application/json' -d "$d")
  STATUS=$(curl "${args[@]}"); BODY=$(cat "$TMP/body")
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

# Laporan terkonfirmasi: driver membuat dan mengajukan, garasi memeriksa dan mengonfirmasi.
make_confirmed() { # deskripsi jumlah_item(1|2) -> NEW_ID ITEM1 ITEM2
  local items="{\"componentId\":\"$COMP\",\"description\":\"$1 komponen satu\"}"
  [ "$2" = "2" ] && items="$items,{\"componentId\":\"$COMP2\",\"description\":\"$1 komponen dua\"}"
  call POST /damage-reports "$T_D1" "{\"vehicleId\":\"$VEH\",\"items\":[$items]}"; expect "buat laporan: $1" 201
  NEW_ID=$(echo "$BODY" | jq -r .id)
  ITEM1=$(echo "$BODY" | jq -r '.items[0].id'); ITEM2=$(echo "$BODY" | jq -r '.items[1].id // empty')
  call POST "/damage-reports/$NEW_ID/submit" "$T_D1"; expect "ajukan" 200
  call POST "/damage-reports/$NEW_ID/inspection/start" "$T_GAR"; expect "mulai pemeriksaan" 200
  call POST "/damage-reports/$NEW_ID/inspection/conclude" "$T_GAR" '{"result":"CONFIRMED","findings":"Kerusakan terkonfirmasi di lapangan"}'; expect "simpulkan terkonfirmasi" 200
}
put_item() { # token laporan item json
  call PUT "/damage-reports/$2/assessment/items/$3" "$1" "$4"
}

echo "== 1. Login"
login "$DRV1_USER" "$PASS"; T_D1=$TOKEN
login "$GAR_USER" "$PASS";  T_GAR=$TOKEN; U_GAR=$USERID
login "$HEAD_USER" "$PASS"; T_HEAD=$TOKEN
login "$FIN_USER" "$PASS";  T_FIN=$TOKEN
login "$DIR_USER" "$PASS";  T_DIR=$TOKEN
login "$ADMIN_USER" "$PASS"; T_ADM=$TOKEN

call GET /vehicles "$T_D1"; VEH=$(echo "$BODY" | first '.[0].id // empty')
call GET /vehicle-components "$T_D1"
COMP=$(echo "$BODY" | first 'map(select(.code=="BAN")) | .[0].id // empty')
COMP2=$(echo "$BODY" | first 'map(select(.code=="REM")) | .[0].id // empty')
[ -n "$VEH" ] && [ -n "$COMP" ] && [ -n "$COMP2" ] || { echo "   GAGAL: kendaraan/komponen BAN dan REM tidak ditemukan"; exit 1; }
UNKNOWN_ID="00000000-0000-7000-8000-000000000000"

echo; echo "== 2. Menyiapkan part dan stok (keuangan)"
call POST /parts "$T_FIN" "{\"code\":\"DEMO7D-A-$SUF\",\"name\":\"Ban Demo 7d A\",\"unit\":\"pcs\",\"minStock\":\"0\"}"; expect "buat part A" 201
PA=$(echo "$BODY" | jq -r .id)
call POST /parts "$T_FIN" "{\"code\":\"DEMO7D-B-$SUF\",\"name\":\"Ban Demo 7d B (alternatif)\",\"unit\":\"pcs\",\"minStock\":\"0\"}"; expect "buat part B" 201
PB=$(echo "$BODY" | jq -r .id)
call POST /parts "$T_FIN" "{\"code\":\"DEMO7D-D-$SUF\",\"name\":\"Part Demo 7d D (bukan alternatif)\",\"unit\":\"pcs\",\"minStock\":\"0\"}"; expect "buat part D" 201
PD=$(echo "$BODY" | jq -r .id)
call POST "/parts/$PA/alternatives" "$T_FIN" "{\"alternativePartId\":\"$PB\"}"; expect "B terdaftar sebagai alternatif A" 201
call POST /stock/opening-balance "$T_FIN" "{\"items\":[{\"partId\":\"$PA\",\"quantity\":10,\"unitCost\":100000},{\"partId\":\"$PB\",\"quantity\":5,\"unitCost\":120000}]}"; expect "saldo awal A=10 dan B=5" 201

echo; echo "== 3. Hak akses dan status"
call POST /damage-reports "$T_D1" "{\"vehicleId\":\"$VEH\",\"items\":[{\"componentId\":\"$COMP\",\"description\":\"Laporan hanya diajukan\"}]}"; expect "buat laporan SUBMITTED" 201
R_SUB=$(echo "$BODY" | jq -r .id); SUB_ITEM=$(echo "$BODY" | jq -r '.items[0].id')
call POST "/damage-reports/$R_SUB/submit" "$T_D1"; expect "ajukan" 200
put_item "$T_GAR" "$R_SUB" "$SUB_ITEM" '{"decision":"PERBAIKI","reason":"Perbaikan di bengkel sendiri"}'; expect "analisis sebelum CONFIRMED ditolak" 409

make_confirmed "Uji utama" 2; R1=$NEW_ID; I1=$ITEM1; I2=$ITEM2
call GET "/damage-reports/$R1/assessment" "$T_D1"; expect "driver tidak membaca analisis" 403
call GET "/damage-reports/$R1/assessment" "$T_GAR"; expect "garasi membaca analisis (kosong)" 200
eq "belum ada analisis pada item 1" "$(echo "$BODY" | jq -r '.items[0].assessment')" "null"
put_item "$T_DIR" "$R1" "$I1" '{"decision":"PERBAIKI","reason":"Perbaikan di bengkel sendiri"}'; expect "direktur tanpa damage_assessment:create ditolak" 403
put_item "" "$R1" "$I1" '{"decision":"PERBAIKI","reason":"Perbaikan di bengkel sendiri"}'; expect "tanpa token ditolak" 401

echo; echo "== 4. Validasi analisis"
put_item "$T_GAR" "$R1" "$I1" "{\"decision\":\"GANTI_PART_BARU\",\"reason\":\"Ban sudah tidak layak\"}"; expect "ganti part tanpa part ditolak" 400
put_item "$T_GAR" "$R1" "$I1" "{\"decision\":\"PERBAIKI\",\"reason\":\"Perbaikan di bengkel sendiri\",\"partId\":\"$PA\",\"quantity\":1}"; expect "perbaiki dengan part ditolak" 400
put_item "$T_GAR" "$R1" "$I1" "{\"decision\":\"GANTI_PART_ALTERNATIF\",\"reason\":\"Pakai alternatif\",\"partId\":\"$PB\",\"quantity\":1}"; expect "alternatif tanpa part asal ditolak" 400
put_item "$T_GAR" "$R1" "$I1" "{\"decision\":\"GANTI_PART_ALTERNATIF\",\"reason\":\"Pakai alternatif\",\"originalPartId\":\"$PA\",\"partId\":\"$PD\",\"quantity\":1}"; expect "part yang bukan alternatif terdaftar ditolak" 400
put_item "$T_GAR" "$R1" "$I1" "{\"decision\":\"GANTI_PART_BARU\",\"reason\":\"Ban sudah tidak layak\",\"partId\":\"$PA\",\"quantity\":0}"; expect "jumlah nol ditolak" 400
put_item "$T_GAR" "$R1" "$I1" "{\"decision\":\"GANTI_PART_BARU\",\"reason\":\"Ban sudah tidak layak\",\"partId\":\"$UNKNOWN_ID\",\"quantity\":1}"; expect "part tidak ada ditolak" 400
put_item "$T_GAR" "$R1" "$I1" "{\"decision\":\"GANTI_PART_BARU\",\"reason\":\"x\",\"partId\":\"$PA\",\"quantity\":1}"; expect "alasan terlalu pendek ditolak" 400
put_item "$T_GAR" "$R1" "$I1" "{\"decision\":\"GANTI_PART_BARU\",\"reason\":\"Ban sudah tidak layak\",\"partId\":\"$PA\",\"quantity\":1,\"estimatedPartCost\":1}"; expect "field tak dikenal ditolak (estimasi tidak dikirim klien)" 400
put_item "$T_GAR" "$R1" "$SUB_ITEM" '{"decision":"PERBAIKI","reason":"Perbaikan di bengkel sendiri"}'; expect "item milik laporan lain ditolak" 404
put_item "$T_GAR" "$UNKNOWN_ID" "$I1" '{"decision":"PERBAIKI","reason":"Perbaikan di bengkel sendiri"}'; expect "komponen rusak tidak ditemukan pada laporan yang tidak ada" 404

echo; echo "== 5. Mengisi analisis dan hak melihat harga"
put_item "$T_GAR" "$R1" "$I1" "{\"decision\":\"GANTI_PART_BARU\",\"reason\":\"Ban sudah tidak layak pakai\",\"partId\":\"$PA\",\"quantity\":2}"; expect "item 1: ganti part baru A x2" 200
eq "snapshot stok tersedia saat analisis" "$(echo "$BODY" | jq -r .availableAtAssessment)" "10"
eq "garasi tidak menerima estimasi biaya part" "$(echo "$BODY" | jq -r 'has("estimatedPartCost")')" "false"
call POST "/damage-reports/$R1/assessment/finalize" "$T_GAR"; expect "selesaikan sebelum semua item dianalisis ditolak" 409
put_item "$T_GAR" "$R1" "$I2" "{\"decision\":\"GANTI_PART_ALTERNATIF\",\"reason\":\"Ban A kurang, pakai alternatif\",\"originalPartId\":\"$PA\",\"partId\":\"$PB\",\"quantity\":1}"; expect "item 2: ganti part alternatif B x1" 200
call GET "/damage-reports/$R1/assessment" "$T_GAR"; expect "garasi membaca analisis" 200
eq "garasi: item 1 tanpa estimasi biaya" "$(echo "$BODY" | jq -r '.items[0].assessment | has("estimatedPartCost")')" "false"
call GET "/damage-reports/$R1/assessment" "$T_DIR"; expect "direktur (part_cost:read) membaca analisis" 200
eq "direktur: estimasi biaya item 1 (2 x 100000)" "$(echo "$BODY" | jq -r '.items[0].assessment.estimatedPartCost')" "200000"
eq "direktur: estimasi biaya item 2 (1 x 120000)" "$(echo "$BODY" | jq -r '.items[1].assessment.estimatedPartCost')" "120000"

echo; echo "== 6. Menyelesaikan analisis"
call POST "/damage-reports/$R1/assessment/finalize" "$T_DIR"; expect "direktur tidak boleh menyelesaikan analisis" 403
call POST "/damage-reports/$R1/assessment/finalize" "$T_GAR"; expect "garasi menyelesaikan analisis" 200
eq "status" "$(echo "$BODY" | jq -r .status)" "ASSESSED"
eq "penyelesai analisis = garasi" "$(echo "$BODY" | jq -r .assessedBy.id)" "$U_GAR"
eq "ketersediaan stok terkini: part A cukup" "$(echo "$BODY" | jq -r '[.stock.parts[] | select(.part.id=="'"$PA"'")][0].enough')" "true"
put_item "$T_GAR" "$R1" "$I1" '{"decision":"PERBAIKI","reason":"Mengubah setelah selesai"}'; expect "ubah analisis setelah selesai ditolak" 409
call POST "/damage-reports/$R1/assessment/finalize" "$T_GAR"; expect "selesaikan ulang ditolak" 409

echo; echo "== 7. Penerbitan Perintah Perbaikan (stok cukup)"
call POST "/damage-reports/$R1/repair-order/issue" "$T_GAR"; expect "staf garasi tanpa repair_order:issue ditolak" 403
call POST "/damage-reports/$R1/repair-order/issue" "$T_DIR"; expect "direktur tanpa repair_order:issue ditolak" 403
call POST "/damage-reports/$R1/repair-order/issue" "$T_HEAD"; expect "kepala garasi menerbitkan" 200
eq "hasil" "$(echo "$BODY" | jq -r .outcome)" "ISSUED"
eq "status laporan" "$(echo "$BODY" | jq -r .status)" "APPROVED"
eq "format nomor Perintah Perbaikan" "$(echo "$BODY" | jq -r '.repairOrder.number | test("^RO/[0-9]{4}/[0-9]{4}$")')" "true"
call GET "/stock/balances?partId=$PA" "$T_FIN"
eq "A: stok fisik tidak berubah" "$(echo "$BODY" | jq -r '.items[0].onHand')" "10"
eq "A: dicadangkan" "$(echo "$BODY" | jq -r '.items[0].reserved')" "2"
eq "A: tersedia" "$(echo "$BODY" | jq -r '.items[0].available')" "8"
call GET "/stock/balances?partId=$PB" "$T_FIN"
eq "B: dicadangkan" "$(echo "$BODY" | jq -r '.items[0].reserved')" "1"
call GET "/stock/movements?partId=$PA" "$T_FIN"
eq "reservasi tidak membuat movement (hanya saldo awal)" "$(echo "$BODY" | jq -r '.total')" "1"
call POST "/damage-reports/$R1/repair-order/issue" "$T_HEAD"; expect "terbitkan ulang ditolak" 409
call GET "/approvals/DAMAGE_REPORT/$R1" "$T_GAR"; expect "garasi membaca riwayat" 200
eq "riwayat: CHECK (pemeriksaan), CHECK (analisis), APPROVE (terbit)" "$(echo "$BODY" | jq -r '[.[] | "\(.step)/\(.action)"] | join(",")')" "CHECK/DONE,CHECK/DONE,APPROVE/DONE"

echo; echo "== 8. Stok kurang: tidak ada reservasi, laporan menunggu part"
make_confirmed "Uji stok kurang" 1; R4=$NEW_ID; I4=$ITEM1
put_item "$T_GAR" "$R4" "$I4" "{\"decision\":\"GANTI_PART_BARU\",\"reason\":\"Butuh banyak ban\",\"partId\":\"$PA\",\"quantity\":9}"; expect "analisis: ganti A x9" 200
eq "snapshot tersedia (10 - 2 dicadangkan R1)" "$(echo "$BODY" | jq -r .availableAtAssessment)" "8"
call POST "/damage-reports/$R4/assessment/finalize" "$T_GAR"; expect "selesaikan analisis" 200
call POST "/damage-reports/$R4/repair-order/issue" "$T_HEAD"; expect "penerbitan saat stok kurang" 200
eq "hasil" "$(echo "$BODY" | jq -r .outcome)" "WAITING_PART"
eq "status laporan" "$(echo "$BODY" | jq -r .status)" "WAITING_PART"
eq "kekurangan (9 - 8)" "$(echo "$BODY" | jq -r '.shortages[0].shortage')" "1"
eq "belum ada Perintah Perbaikan" "$(echo "$BODY" | jq -r .repairOrder)" "null"
call GET "/stock/balances?partId=$PA" "$T_FIN"
eq "A: reservasi tidak bertambah" "$(echo "$BODY" | jq -r '.items[0].reserved')" "2"
call POST /stock/adjustments "$T_FIN" "{\"partId\":\"$PA\",\"quantityDelta\":5,\"note\":\"Penambahan stok demo 7d\"}"; expect "keuangan menambah stok A +5" 201
call POST "/damage-reports/$R4/repair-order/issue" "$T_HEAD"; expect "terbitkan ulang dari WAITING_PART" 200
eq "hasil" "$(echo "$BODY" | jq -r .outcome)" "ISSUED"
eq "status laporan" "$(echo "$BODY" | jq -r .status)" "APPROVED"
call GET "/stock/balances?partId=$PA" "$T_FIN"
eq "A: stok fisik" "$(echo "$BODY" | jq -r '.items[0].onHand')" "15"
eq "A: dicadangkan (2 + 9)" "$(echo "$BODY" | jq -r '.items[0].reserved')" "11"
eq "A: tersedia" "$(echo "$BODY" | jq -r '.items[0].available')" "4"

echo; echo "== 9. Aturan tindakan dan pemisahan tugas"
make_confirmed "Uji pemisahan" 1; R3=$NEW_ID; I3=$ITEM1
# Opsi C: Kepala Garasi penyetuju murni (tanpa damage_assessment:create). Pemisahan tugas diuji dengan admin
# (memegang semua izin) sebagai penyelesai analisis sekaligus calon penerbit.
put_item "$T_HEAD" "$R3" "$I3" '{"decision":"PERBAIKI","reason":"Perlu perbaikan di bengkel sendiri"}'; expect "kepala garasi tidak boleh menganalisis (penyetuju murni)" 403
put_item "$T_ADM" "$R3" "$I3" '{"decision":"TIDAK_PERLU_TINDAKAN","reason":"Kerusakan ringan, tidak perlu tindakan"}'; expect "analisis: tidak perlu tindakan" 200
call POST "/damage-reports/$R3/assessment/finalize" "$T_ADM"; expect "seluruh item tanpa tindakan tidak dapat diselesaikan" 409
put_item "$T_ADM" "$R3" "$I3" '{"decision":"PERBAIKI","reason":"Perlu perbaikan di bengkel sendiri"}'; expect "ganti keputusan menjadi perbaiki" 200
call POST "/damage-reports/$R3/assessment/finalize" "$T_ADM"; expect "admin menyelesaikan analisis" 200
call POST "/damage-reports/$R3/repair-order/issue" "$T_ADM"; expect "penerbit tidak boleh penyelesai analisis (pemisahan tugas)" 403
call POST "/damage-reports/$R3/repair-order/issue" "$T_HEAD"; expect "kepala garasi (bukan penyelesai analisis) menerbitkan" 200
eq "hasil" "$(echo "$BODY" | jq -r .outcome)" "ISSUED"

echo
if [ "$FAILS" -eq 0 ]; then echo "Selesai: seluruh alur Step 7d lolos."; exit 0
else
  echo "Selesai dengan $FAILS kegagalan."
  exit 1
fi
