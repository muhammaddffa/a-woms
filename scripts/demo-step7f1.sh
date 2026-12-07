#!/usr/bin/env bash
# Demo Step 7f-1: Permintaan Pembelian (saran kebutuhan, draf, pengajuan, estimasi harga keuangan, pembatalan).
# Memerlukan: curl, jq. Variabel: BASE_URL, DEMO_PASS, LOGIN_RETRY_SECONDS. Memakai 5 login.
# Setiap eksekusi menambah part DEMO7F-* dan movement (buku stok append-only: bersihkan lewat reset database).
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
expect() { local d=$1 e=$2; shift 2; call "$@"; if [ "$CODE" = "$e" ]; then ok "$d -> $CODE"; else bad "$d: diharapkan $e, dapat $CODE ($BODY)"; fi; }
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
arr='(if type=="array" then . else .items end)'

echo "== 1. Login"
TS=$(login supir1); TG=$(login garasi); TK=$(login kepalagarasi); TF=$(login keuangan); TD=$(login direktur)
echo "   5 login OK"

echo; echo "== 2. Menyiapkan part, stok, dan laporan WAITING_PART"
call GET /vehicles "$TG";           VEH=$(echo "$BODY" | jq -r "$arr[0].id")
call GET /vehicle-components "$TG"; COMP=$(echo "$BODY" | jq -r "$arr[0].id")
SUF=$(date +%H%M%S)
call POST /parts "$TF" "{\"code\":\"DEMO7F-P-$SUF\",\"name\":\"Part uji 7f P\",\"unit\":\"PCS\",\"minStock\":\"3\"}"
P=$(echo "$BODY" | jq -r .id); [ "$CODE" = 201 ] && ok "buat part P (minStock 3) -> 201" || { bad "buat part P ($CODE) $BODY"; exit 1; }
call POST /parts "$TF" "{\"code\":\"DEMO7F-Q-$SUF\",\"name\":\"Part uji 7f Q\",\"unit\":\"PCS\",\"minStock\":\"10\"}"
Q=$(echo "$BODY" | jq -r .id); [ "$CODE" = 201 ] && ok "buat part Q (minStock 10, tanpa stok) -> 201" || { bad "buat part Q ($CODE) $BODY"; exit 1; }
expect "saldo awal P = 5 @50000" 201 POST /stock/opening-balance "$TF" "{\"items\":[{\"partId\":\"$P\",\"quantity\":\"5\",\"unitCost\":\"50000\"}]}"

call POST /damage-reports "$TS" "{\"vehicleId\":\"$VEH\",\"urgency\":\"MEDIUM\",\"description\":\"Uji 7f\",\"items\":[{\"componentId\":\"$COMP\",\"description\":\"Komponen rusak uji 7f\"}]}"
RPT=$(echo "$BODY" | jq -r .id)
call POST "/damage-reports/$RPT/submit" "$TS"
call POST "/damage-reports/$RPT/inspection/start" "$TG"
call POST "/damage-reports/$RPT/inspection/conclude" "$TG" '{"result":"CONFIRMED","findings":"Kerusakan terkonfirmasi di lapangan"}'
call GET "/damage-reports/$RPT" "$TG"; ITEM=$(echo "$BODY" | jq -r '.items[0].id')
call PUT "/damage-reports/$RPT/assessment/items/$ITEM" "$TG" "{\"decision\":\"GANTI_PART_BARU\",\"reason\":\"Ganti part baru\",\"partId\":\"$P\",\"quantity\":8}"
call POST "/damage-reports/$RPT/assessment/finalize" "$TG"
call POST "/damage-reports/$RPT/repair-order/issue" "$TK"
eq "laporan menunggu part (stok 5 < kebutuhan 8)" WAITING_PART "$(echo "$BODY" | jq -r .outcome)"

echo; echo "== 3. Saran kebutuhan pembelian"
expect "driver tidak membaca saran" 403 GET /purchase-requests/suggestions "$TS"
expect "garasi membaca saran" 200 GET /purchase-requests/suggestions "$TG"
SG="$BODY"
eq "P: kebutuhan laporan" 8 "$(echo "$SG" | jq -r --arg p "$P" '.items[] | select(.partId==$p) | .waitingDemand')"
eq "P: tersedia" 5 "$(echo "$SG" | jq -r --arg p "$P" '.items[] | select(.partId==$p) | .available')"
eq "P: saran qty (8 + 3 - 5)" 6 "$(echo "$SG" | jq -r --arg p "$P" '.items[] | select(.partId==$p) | .suggestedQuantity')"
eq "P: sumber" WAITING_PART "$(echo "$SG" | jq -r --arg p "$P" '.items[] | select(.partId==$p) | .sources | join(",")')"
eq "Q: saran qty (stok minimum 10, stok 0)" 10 "$(echo "$SG" | jq -r --arg q "$Q" '.items[] | select(.partId==$q) | .suggestedQuantity')"
eq "Q: sumber" LOW_STOCK "$(echo "$SG" | jq -r --arg q "$Q" '.items[] | select(.partId==$q) | .sources | join(",")')"
eq "saran tanpa field harga" false "$(echo "$SG" | jq '.items[0] | has("avgCost")')"

echo; echo "== 4. Membuat Permintaan Pembelian (garasi)"
ITEMS_OK="[{\"partId\":\"$P\",\"quantity\":6,\"source\":\"WAITING_PART\",\"damageReportId\":\"$RPT\"},{\"partId\":\"$Q\",\"quantity\":10,\"source\":\"LOW_STOCK\"}]"
expect "driver tidak boleh membuat" 403 POST /purchase-requests "$TS" "{\"items\":$ITEMS_OK}"
expect "direktur tanpa purchase_request:create ditolak" 403 POST /purchase-requests "$TD" "{\"items\":$ITEMS_OK}"
expect "qty nol ditolak" 400 POST /purchase-requests "$TG" "{\"items\":[{\"partId\":\"$Q\",\"quantity\":0}]}"
expect "part duplikat ditolak" 400 POST /purchase-requests "$TG" "{\"items\":[{\"partId\":\"$Q\",\"quantity\":1},{\"partId\":\"$Q\",\"quantity\":2}]}"
expect "WAITING_PART tanpa laporan ditolak" 400 POST /purchase-requests "$TG" "{\"items\":[{\"partId\":\"$P\",\"quantity\":1,\"source\":\"WAITING_PART\"}]}"
expect "LOW_STOCK dengan laporan ditolak" 400 POST /purchase-requests "$TG" "{\"items\":[{\"partId\":\"$Q\",\"quantity\":1,\"source\":\"LOW_STOCK\",\"damageReportId\":\"$RPT\"}]}"
expect "laporan tidak memakai part itu ditolak" 400 POST /purchase-requests "$TG" "{\"items\":[{\"partId\":\"$Q\",\"quantity\":1,\"source\":\"WAITING_PART\",\"damageReportId\":\"$RPT\"}]}"
expect "part tidak ada ditolak" 400 POST /purchase-requests "$TG" '{"items":[{"partId":"00000000-0000-7000-8000-000000000000","quantity":1}]}'
expect "field tak dikenal (harga) ditolak" 400 POST /purchase-requests "$TG" "{\"items\":[{\"partId\":\"$Q\",\"quantity\":1,\"estimatedUnitCost\":1}]}"
call POST /purchase-requests "$TG" "{\"note\":\"Pembelian part uji 7f\",\"items\":$ITEMS_OK}"
eq "buat Permintaan Pembelian -> 201" 201 "$CODE"
PR1=$(echo "$BODY" | jq -r .id)
eq "status" DRAFT "$(echo "$BODY" | jq -r .status)"
NUM=$(echo "$BODY" | jq -r .number)
if [[ "$NUM" =~ ^PR/[0-9]{4}/[0-9]{4}$ ]]; then ok "format nomor = $NUM"; else bad "format nomor: $NUM"; fi
eq "garasi: tanpa field harga" false "$(echo "$BODY" | jq '.items[0] | has("estimatedUnitCost")')"

echo; echo "== 5. Draf, visibilitas, dan pengajuan"
call GET /purchase-requests/suggestions "$TG"
eq "P tidak lagi disarankan (sudah diminta 6)" 0 "$(echo "$BODY" | jq --arg p "$P" '[.items[] | select(.partId==$p)] | length')"
eq "Q tidak lagi disarankan (sudah diminta 10)" 0 "$(echo "$BODY" | jq --arg q "$Q" '[.items[] | select(.partId==$q)] | length')"
expect "draf milik orang lain tidak terlihat (kepala garasi)" 404 GET "/purchase-requests/$PR1" "$TK"
expect "draf milik orang lain tidak terlihat (keuangan)" 404 GET "/purchase-requests/$PR1" "$TF"
expect "pembuat mengubah draf (Q jadi 12)" 200 PATCH "/purchase-requests/$PR1" "$TG" "{\"items\":[{\"partId\":\"$P\",\"quantity\":6,\"source\":\"WAITING_PART\",\"damageReportId\":\"$RPT\"},{\"partId\":\"$Q\",\"quantity\":12,\"source\":\"LOW_STOCK\"}]}"
eq "jumlah baris" 2 "$(echo "$BODY" | jq '.items | length')"
eq "qty Q setelah ubah" 12 "$(echo "$BODY" | jq --arg q "$Q" '.items[] | select(.part.id==$q) | .quantity')"
expect "perubahan oleh orang lain ditolak" 403 PATCH "/purchase-requests/$PR1" "$TK" '{"note":"coba ubah"}'
expect "pengajuan oleh orang lain ditolak" 403 POST "/purchase-requests/$PR1/submit" "$TK"
expect "pembuat mengajukan" 200 POST "/purchase-requests/$PR1/submit" "$TG"
eq "status" SUBMITTED "$(echo "$BODY" | jq -r .status)"
expect "ajukan ulang ditolak" 409 POST "/purchase-requests/$PR1/submit" "$TG"
expect "ubah setelah diajukan ditolak" 409 PATCH "/purchase-requests/$PR1" "$TG" '{"note":"terlambat"}'
expect "keuangan kini melihat permintaan" 200 GET "/purchase-requests/$PR1" "$TF"

echo; echo "== 6. Estimasi harga (keuangan)"
call GET "/purchase-requests/$PR1" "$TF"
IP=$(echo "$BODY" | jq -r --arg p "$P" '.items[] | select(.part.id==$p) | .id')
IQ=$(echo "$BODY" | jq -r --arg q "$Q" '.items[] | select(.part.id==$q) | .id')
expect "garasi tanpa purchase_request:price ditolak" 403 PUT "/purchase-requests/$PR1/pricing" "$TG" "{\"items\":[{\"itemId\":\"$IP\",\"estimatedUnitCost\":50000},{\"itemId\":\"$IQ\",\"estimatedUnitCost\":20000}]}"
expect "direktur tanpa purchase_request:price ditolak" 403 PUT "/purchase-requests/$PR1/pricing" "$TD" "{\"items\":[{\"itemId\":\"$IP\",\"estimatedUnitCost\":50000},{\"itemId\":\"$IQ\",\"estimatedUnitCost\":20000}]}"
expect "baris tidak lengkap ditolak" 400 PUT "/purchase-requests/$PR1/pricing" "$TF" "{\"items\":[{\"itemId\":\"$IP\",\"estimatedUnitCost\":50000}]}"
expect "baris tidak dikenal ditolak" 400 PUT "/purchase-requests/$PR1/pricing" "$TF" "{\"items\":[{\"itemId\":\"$IP\",\"estimatedUnitCost\":50000},{\"itemId\":\"00000000-0000-7000-8000-000000000000\",\"estimatedUnitCost\":1}]}"
expect "harga negatif ditolak" 400 PUT "/purchase-requests/$PR1/pricing" "$TF" "{\"items\":[{\"itemId\":\"$IP\",\"estimatedUnitCost\":-1},{\"itemId\":\"$IQ\",\"estimatedUnitCost\":20000}]}"
expect "keuangan mengisi harga" 200 PUT "/purchase-requests/$PR1/pricing" "$TF" "{\"items\":[{\"itemId\":\"$IP\",\"estimatedUnitCost\":50000},{\"itemId\":\"$IQ\",\"estimatedUnitCost\":20000}]}"
eq "status" PRICED "$(echo "$BODY" | jq -r .status)"
eq "total (6 x 50000 + 12 x 20000)" 540000 "$(echo "$BODY" | jq -r .totalEstimate)"
call GET "/purchase-requests/$PR1" "$TG"
eq "garasi: baris tanpa harga" false "$(echo "$BODY" | jq '.items[0] | has("estimatedUnitCost")')"
eq "garasi: tanpa totalEstimate" false "$(echo "$BODY" | jq 'has("totalEstimate")')"
call GET "/purchase-requests/$PR1" "$TD"
eq "direktur: total estimasi" 540000 "$(echo "$BODY" | jq -r .totalEstimate)"
expect "isi ulang harga saat PRICED (P jadi 55000)" 200 PUT "/purchase-requests/$PR1/pricing" "$TF" "{\"items\":[{\"itemId\":\"$IP\",\"estimatedUnitCost\":55000},{\"itemId\":\"$IQ\",\"estimatedUnitCost\":20000}]}"
eq "total setelah isi ulang (6 x 55000 + 12 x 20000)" 570000 "$(echo "$BODY" | jq -r .totalEstimate)"

echo; echo "== 7. Pembatalan dan pemisahan tugas"
call POST /purchase-requests "$TG" "{\"items\":[{\"partId\":\"$Q\",\"quantity\":1}]}"
PR2=$(echo "$BODY" | jq -r .id)
expect "harga pada draf ditolak" 404 PUT "/purchase-requests/$PR2/pricing" "$TF" "{\"items\":[{\"itemId\":\"00000000-0000-7000-8000-000000000000\",\"estimatedUnitCost\":1}]}"
expect "ajukan permintaan kedua" 200 POST "/purchase-requests/$PR2/submit" "$TG"
expect "kepala garasi (bukan pembuat) tidak boleh membatalkan" 403 POST "/purchase-requests/$PR2/cancel" "$TK" '{"reason":"Coba batalkan tanpa hak"}'
expect "alasan pendek ditolak" 400 POST "/purchase-requests/$PR2/cancel" "$TF" '{"reason":"x"}'
expect "keuangan membatalkan" 200 POST "/purchase-requests/$PR2/cancel" "$TF" '{"reason":"Dobel dengan permintaan lain"}'
eq "status" CANCELLED "$(echo "$BODY" | jq -r .status)"
expect "batal ulang ditolak" 409 POST "/purchase-requests/$PR2/cancel" "$TF" '{"reason":"Batal untuk kedua kali"}'
expect "isi harga setelah batal ditolak" 409 PUT "/purchase-requests/$PR2/pricing" "$TF" "{\"items\":[{\"itemId\":\"00000000-0000-7000-8000-000000000000\",\"estimatedUnitCost\":1}]}"
expect "pembuat membatalkan permintaan PRICED" 200 POST "/purchase-requests/$PR1/cancel" "$TG" '{"reason":"Kebutuhan dibatalkan manajemen"}'
call GET /purchase-requests/suggestions "$TG"
eq "P disarankan lagi setelah batal" 6 "$(echo "$BODY" | jq -r --arg p "$P" '.items[] | select(.partId==$p) | .suggestedQuantity')"

echo; echo "== 8. Daftar dan jejak"
call GET "/purchase-requests?status=CANCELLED&limit=100" "$TF"
eq "daftar status CANCELLED memuat PR1 dan PR2" 2 "$(echo "$BODY" | jq --arg a "$PR1" --arg b "$PR2" '[.items[] | select(.id==$a or .id==$b)] | length')"
call GET "/approvals/PURCHASE_REQUEST/$PR1" "$TG"
eq "riwayat PR1" "SUBMIT/DONE,PRICE/DONE,PRICE/DONE,SUBMIT/REJECT" "$(echo "$BODY" | jq -r '[.[] | "\(.step)/\(.action)"] | join(",")')"
expect "direktur membaca riwayat (purchase_request:read)" 200 GET "/approvals/PURCHASE_REQUEST/$PR1" "$TD"
expect "driver tidak membaca riwayat" 403 GET "/approvals/PURCHASE_REQUEST/$PR1" "$TS"

echo
if [ "$FAILS" -eq 0 ]; then echo "Selesai: seluruh alur Step 7f-1 lolos."; else echo "Selesai dengan $FAILS kegagalan."; exit 1; fi
