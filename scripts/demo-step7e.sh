#!/usr/bin/env bash
# Demo Step 7e: pelaksanaan Perintah Perbaikan, pemakaian part, penyelesaian, pembatalan.
# Memerlukan: curl, jq. Variabel: BASE_URL, DEMO_PASS, LOGIN_RETRY_SECONDS. Memakai 5 login.
# Setiap eksekusi menambah part DEMO7E-* dan movement (buku stok append-only: bersihkan lewat reset database).
set -u
BASE_URL="${BASE_URL:-http://localhost:3000/api}"
PASS="${DEMO_PASS:-password123}"
RETRY="${LOGIN_RETRY_SECONDS:-65}"
command -v jq >/dev/null || { echo "jq diperlukan"; exit 1; }
FAILS=0
ok()  { echo "   OK: $1"; }
bad() { echo "   GAGAL: $1"; FAILS=$((FAILS+1)); }
call() { # method path token [body]
  local out
  if [ -n "${4:-}" ]; then
    out=$(curl -s -w '\n%{http_code}' -X "$1" "$BASE_URL$2" -H "Authorization: Bearer $3" -H 'Content-Type: application/json' -d "$4")
  else
    out=$(curl -s -w '\n%{http_code}' -X "$1" "$BASE_URL$2" -H "Authorization: Bearer $3")
  fi
  CODE=${out##*$'\n'}; BODY=${out%$'\n'*}
}
expect() { # deskripsi kode method path token [body]
  local d=$1 e=$2; shift 2; call "$@"
  if [ "$CODE" = "$e" ]; then ok "$d -> $CODE"; else bad "$d: diharapkan $e, dapat $CODE ($BODY)"; fi
}
eq() { if [ "$2" = "$3" ]; then ok "$1 = $3"; else bad "$1: diharapkan '$2', dapat '$3'"; fi; }
login() {
  local r c
  while :; do
    r=$(curl -s -w '\n%{http_code}' -X POST "$BASE_URL/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$1\",\"password\":\"$PASS\"}")
    c=${r##*$'\n'}
    if [ "$c" = 429 ]; then sleep "$RETRY"; continue; fi
    if [ "$c" != 200 ] && [ "$c" != 201 ]; then echo "login $1 gagal ($c)" >&2; exit 1; fi
    echo "${r%$'\n'*}" | jq -r '.accessToken // .access_token // .data.accessToken'; return
  done
}

echo "== 1. Login"
TS=$(login supir1); TG=$(login garasi); TK=$(login kepalagarasi); TF=$(login keuangan); TD=$(login direktur); TA=$(login admin)
echo "   6 login OK"

echo; echo "== 2. Menyiapkan part dan stok"
call GET /vehicles "$TG";            VEH=$(echo "$BODY" | jq -r '(if type=="array" then . else .items end)[0].id')
call GET /vehicle-components "$TG";  COMP=$(echo "$BODY" | jq -r '(if type=="array" then . else .items end)[0].id')
CODE_PART="DEMO7E-$(date +%H%M%S)"
# Payload part disusun dari schema (code, name, unit); sesuaikan bila ditolak 400.
call POST /parts "$TF" "{\"code\":\"$CODE_PART\",\"name\":\"Part uji 7e\",\"unit\":\"PCS\"}"
PART=$(echo "$BODY" | jq -r .id)
if [ "$CODE" = 201 ] && [ "$PART" != null ]; then ok "buat part -> 201"; else bad "buat part ($CODE) $BODY"; exit 1; fi
expect "saldo awal 20 @100000" 201 POST /stock/opening-balance "$TF" "{\"items\":[{\"partId\":\"$PART\",\"quantity\":\"20\",\"unitCost\":\"100000\"}]}"
bal() { call GET "/stock/balances?partId=$PART" "$TG"; echo "$BODY" | jq -r ".items[0].$1"; }

# Membuat laporan sampai Perintah Perbaikan terbit. Argumen: label lalu qty per item (satu item per qty).
prepare() {
  local label=$1; shift
  local items="" i=0 q
  for q in "$@"; do i=$((i+1)); items="$items${items:+,}{\"componentId\":\"$COMP\",\"description\":\"$label komponen $i rusak\"}"; done
  call POST /damage-reports "$TS" "{\"vehicleId\":\"$VEH\",\"urgency\":\"MEDIUM\",\"description\":\"$label\",\"items\":[$items]}"
  REPORT=$(echo "$BODY" | jq -r .id)
  call POST "/damage-reports/$REPORT/submit" "$TS"
  call POST "/damage-reports/$REPORT/inspection/start" "$TG"
  call POST "/damage-reports/$REPORT/inspection/conclude" "$TG" '{"result":"CONFIRMED","findings":"Kerusakan terkonfirmasi di lapangan"}'
  call GET "/damage-reports/$REPORT" "$TG"
  local ids; mapfile -t ids < <(echo "$BODY" | jq -r '.items[].id')
  i=0
  for q in "$@"; do
    call PUT "/damage-reports/$REPORT/assessment/items/${ids[$i]}" "$TG" "{\"decision\":\"GANTI_PART_BARU\",\"reason\":\"Ganti part baru\",\"partId\":\"$PART\",\"quantity\":$q}"
    i=$((i+1))
  done
  expect "$label: selesaikan analisis" 200 POST "/damage-reports/$REPORT/assessment/finalize" "$TG"
  expect "$label: terbitkan" 200 POST "/damage-reports/$REPORT/repair-order/issue" "${ISSUER:-$TK}"
}

echo; echo "== 3. Laporan 1: pelaksanaan penuh (reservasi 4 dan 2)"
prepare "Uji pelaksanaan" 4 2
R1=$REPORT
eq "reserved setelah terbit" 6 "$(bal reserved)"
call GET "/damage-reports/$R1/repair-order" "$TG"
RES4=$(echo "$BODY" | jq -r '.reservations[] | select(.quantity==4) | .id')
RES2=$(echo "$BODY" | jq -r '.reservations[] | select(.quantity==2) | .id')
eq "status Perintah Perbaikan" ISSUED "$(echo "$BODY" | jq -r .status)"

echo; echo "== 4. Hak akses dan status"
expect "driver tidak membaca Perintah Perbaikan" 403 GET "/damage-reports/$R1/repair-order" "$TS"
expect "direktur tanpa repair_order:execute ditolak" 403 POST "/damage-reports/$R1/repair-order/start" "$TD"
expect "pemakaian sebelum dimulai ditolak" 409 POST "/damage-reports/$R1/repair-order/parts" "$TG" "{\"reservationId\":\"$RES4\",\"quantity\":1}"
expect "selesaikan sebelum dimulai ditolak" 409 POST "/damage-reports/$R1/repair-order/complete" "$TG" '{}'
expect "garasi tidak boleh membatalkan (tanpa repair_order:issue)" 403 POST "/damage-reports/$R1/repair-order/cancel" "$TG" '{"reason":"Percobaan tanpa izin"}'
expect "garasi memulai perbaikan" 200 POST "/damage-reports/$R1/repair-order/start" "$TG"
call GET "/damage-reports/$R1" "$TG"; eq "status laporan" IN_REPAIR "$(echo "$BODY" | jq -r .status)"
expect "mulai ulang ditolak" 409 POST "/damage-reports/$R1/repair-order/start" "$TG"
expect "pembatalan setelah dimulai ditolak" 409 POST "/damage-reports/$R1/repair-order/cancel" "$TK" '{"reason":"Terlambat membatalkan"}'

echo; echo "== 5. Pemakaian part"
expect "field tak dikenal (harga) ditolak" 400 POST "/damage-reports/$R1/repair-order/parts" "$TG" "{\"reservationId\":\"$RES4\",\"quantity\":1,\"unitCost\":1}"
expect "jumlah nol ditolak" 400 POST "/damage-reports/$R1/repair-order/parts" "$TG" "{\"reservationId\":\"$RES4\",\"quantity\":0}"
expect "reservasi tidak ada ditolak" 404 POST "/damage-reports/$R1/repair-order/parts" "$TG" '{"reservationId":"00000000-0000-7000-8000-000000000000","quantity":1}'
expect "melebihi reservasi ditolak" 409 POST "/damage-reports/$R1/repair-order/parts" "$TG" "{\"reservationId\":\"$RES4\",\"quantity\":5}"
call POST "/damage-reports/$R1/repair-order/parts" "$TG" "{\"reservationId\":\"$RES4\",\"quantity\":1}"
eq "pakai 1 dari reservasi 4 -> 201" 201 "$CODE"
eq "garasi: respons tanpa harga" false "$(echo "$BODY" | jq 'has("unitCost")')"
eq "stok fisik" 19 "$(bal onHand)"
eq "reserved (6 - 1)" 5 "$(bal reserved)"
expect "pakai 3 (sisa reservasi 4)" 201 POST "/damage-reports/$R1/repair-order/parts" "$TG" "{\"reservationId\":\"$RES4\",\"quantity\":3}"
eq "stok fisik" 16 "$(bal onHand)"
eq "reserved (2 untuk reservasi kedua)" 2 "$(bal reserved)"
expect "reservasi 4 sudah CONSUMED, pemakaian lagi ditolak" 409 POST "/damage-reports/$R1/repair-order/parts" "$TG" "{\"reservationId\":\"$RES4\",\"quantity\":1}"
call GET "/damage-reports/$R1/repair-order" "$TD"
eq "direktur: harga snapshot per unit" 100000 "$(echo "$BODY" | jq -r '.parts[0].unitCost')"
eq "direktur: total biaya part (4 x 100000)" 400000 "$(echo "$BODY" | jq -r '.totalPartCost')"
call GET "/damage-reports/$R1/repair-order" "$TG"
eq "garasi: tanpa totalPartCost" false "$(echo "$BODY" | jq 'has("totalPartCost")')"
eq "garasi: baris pemakaian tanpa harga" false "$(echo "$BODY" | jq '.parts[0] | has("unitCost")')"

echo; echo "== 6. Penyelesaian dan pemisahan tugas"
expect "kepala garasi (penyetuju, tanpa repair_order:execute) tidak boleh menutup" 403 POST "/damage-reports/$R1/repair-order/complete" "$TK" '{}'
expect "garasi menyelesaikan (sisa reservasi 2 dilepas)" 200 POST "/damage-reports/$R1/repair-order/complete" "$TG" '{"note":"Selesai, satu part tidak terpakai"}'
CB="$BODY"
eq "status Perintah Perbaikan" DONE "$(echo "$CB" | jq -r .status)"
eq "reserved setelah selesai" 0 "$(bal reserved)"
eq "stok fisik tetap" 16 "$(bal onHand)"
eq "status reservasi: CONSUMED,RELEASED" "CONSUMED,RELEASED" "$(echo "$CB" | jq -r '[.reservations[].status] | sort | join(",")')"
call GET "/damage-reports/$R1" "$TG"; eq "status laporan" DONE "$(echo "$BODY" | jq -r .status)"
expect "selesaikan ulang ditolak" 409 POST "/damage-reports/$R1/repair-order/complete" "$TG" '{}'
call GET "/approvals/DAMAGE_REPORT/$R1" "$TG"
eq "riwayat" "CHECK/DONE,CHECK/DONE,APPROVE/DONE,START/DONE,COMPLETE/DONE" "$(echo "$BODY" | jq -r '[.[] | "\(.step)/\(.action)"] | join(",")')"
call GET "/stock/movements?partId=$PART&type=OUT" "$TG"
eq "movement OUT dari pemakaian (2 baris)" 2 "$(echo "$BODY" | jq -r '[.items[] | select(.sourceType=="REPAIR_ORDER")] | length')"

echo; echo "== 7. Laporan 2: pembatalan melepas reservasi"
prepare "Uji pembatalan" 3
R2=$REPORT
eq "reserved setelah terbit" 3 "$(bal reserved)"
expect "alasan pendek ditolak" 400 POST "/damage-reports/$R2/repair-order/cancel" "$TK" '{"reason":"x"}'
expect "kepala garasi membatalkan" 200 POST "/damage-reports/$R2/repair-order/cancel" "$TK" '{"reason":"Kendaraan dijual, perbaikan tidak perlu"}'
eq "status Perintah Perbaikan" CANCELLED "$(echo "$BODY" | jq -r .status)"
eq "reserved setelah batal" 0 "$(bal reserved)"
eq "stok fisik tetap" 16 "$(bal onHand)"
call GET "/damage-reports/$R2" "$TG"; eq "status laporan" CANCELLED "$(echo "$BODY" | jq -r .status)"
expect "mulai setelah batal ditolak" 409 POST "/damage-reports/$R2/repair-order/start" "$TG"
expect "batal ulang ditolak" 409 POST "/damage-reports/$R2/repair-order/cancel" "$TK" '{"reason":"Batal untuk kedua kali"}'

echo
echo; echo "== 8. Pemisahan tugas penerbit dan penutup (penerbit = admin)"
ISSUER="$TA" prepare "Uji penerbit" 1
R3=$REPORT
expect "garasi memulai perbaikan" 200 POST "/damage-reports/$R3/repair-order/start" "$TG"
expect "penerbit (admin) tidak boleh menutup (pemisahan tugas)" 403 POST "/damage-reports/$R3/repair-order/complete" "$TA" '{}'
expect "garasi (bukan penerbit) menutup" 200 POST "/damage-reports/$R3/repair-order/complete" "$TG" '{}'
eq "status Perintah Perbaikan" DONE "$(echo "$BODY" | jq -r .status)"

echo
if [ "$FAILS" -eq 0 ]; then echo "Selesai: seluruh alur Step 7e lolos."; else echo "Selesai dengan $FAILS kegagalan."; exit 1; fi
