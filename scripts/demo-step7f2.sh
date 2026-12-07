#!/usr/bin/env bash
# Demo Step 7f-2 (diperbarui untuk Step 7f-3a): cashbon pembelian part (PART_PURCHASE) dari Permintaan Pembelian, sampai SETTLED.
# Sejak 7f-3a: LPJ wajib didahului konfirmasi penerimaan barang oleh akun selain pembuat/pemegang dana (kepalagarasi),
# dan stok masuk saat LPJ disetujui.
# Memerlukan: curl, jq, base64. Variabel: BASE_URL, DEMO_PASS, LOGIN_RETRY_SECONDS. Memakai 5 login.
# Setiap eksekusi menambah part DEMO7F2-*, Permintaan Pembelian, dan cashbon (bersihkan lewat reset database).
set -u
BASE_URL="${BASE_URL:-http://localhost:3000/api}"
PASS="${DEMO_PASS:-password123}"
RETRY="${LOGIN_RETRY_SECONDS:-65}"
for c in jq curl base64; do command -v "$c" >/dev/null || { echo "$c diperlukan"; exit 1; }; done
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
upload() { # token ownerType ownerId kind
  local out
  out=$(curl -s -w '\n%{http_code}' -X POST "$BASE_URL/attachments" -H "Authorization: Bearer $1" \
    -F "file=@$PNG;type=image/png" -F "ownerType=$2" -F "ownerId=$3" -F "kind=$4")
  CODE=${out##*$'\n'}; BODY=${out%$'\n'*}
}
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
arr='(if type=="array" then . else (.data // .items) end)'
PNG=$(mktemp --suffix=.png); trap 'rm -f "$PNG"' EXIT
echo 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' | base64 -d > "$PNG"
TODAY=$(date +%F)

echo "== 1. Login"
TG=$(login garasi); TH=$(login kepalagarasi); TF=$(login keuangan); TC=$(login checker); TD=$(login direktur)
echo "   5 login OK"

echo; echo "== 2. Menyiapkan Permintaan Pembelian berstatus PRICED"
call GET /cash-accounts "$TF"; ACC=$(echo "$BODY" | jq -r "$arr[0].id")
if [ -z "$ACC" ] || [ "$ACC" = null ]; then bad "rekening kas tidak terbaca ($CODE) $BODY"; exit 1; fi
SUF=$(date +%H%M%S)
call POST /parts "$TF" "{\"code\":\"DEMO7F2-$SUF\",\"name\":\"Part uji 7f-2\",\"unit\":\"PCS\"}"
P=$(echo "$BODY" | jq -r .id); [ "$CODE" = 201 ] && ok "buat part -> 201" || { bad "buat part ($CODE) $BODY"; exit 1; }
call POST /purchase-requests "$TG" "{\"items\":[{\"partId\":\"$P\",\"quantity\":10}]}"
PR=$(echo "$BODY" | jq -r .id)
call POST "/purchase-requests/$PR/submit" "$TG"
call GET "/purchase-requests/$PR" "$TF"; PRI=$(echo "$BODY" | jq -r '.items[0].id')
expect "keuangan mengisi estimasi (10 x 50000 = 500000)" 200 PUT "/purchase-requests/$PR/pricing" "$TF" "{\"items\":[{\"itemId\":\"$PRI\",\"estimatedUnitCost\":50000}]}"
eq "status Permintaan Pembelian" PRICED "$(echo "$BODY" | jq -r .status)"
call POST /purchase-requests "$TG" "{\"items\":[{\"partId\":\"$P\",\"quantity\":1}]}"
PR2=$(echo "$BODY" | jq -r .id)
call GET "/purchase-requests/$PR2" "$TG"; PRI2=$(echo "$BODY" | jq -r '.items[0].id')

echo; echo "== 3. Hak akses dan validasi pembuatan cashbon"
ITEM_OK="{\"purchaseRequestItemId\":\"$PRI\",\"advanceAmount\":300000}"
expect "garasi tidak dapat membuat cashbon Work Order (tanpa cash_advance:create)" 403 POST /cash-advances "$TG" '{"workOrderId":"00000000-0000-7000-8000-000000000000","advanceType":"OPERATIONAL","advanceDate":"2026-11-18","recipient":"x","items":[{"plannedCostId":"00000000-0000-7000-8000-000000000000","advanceAmount":1}]}'
expect "direktur tanpa purchase_request:advance ditolak" 403 POST /cash-advances/part-purchase "$TD" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$TODAY\",\"items\":[$ITEM_OK]}"
expect "jumlah nol ditolak" 400 POST /cash-advances/part-purchase "$TG" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$TODAY\",\"items\":[{\"purchaseRequestItemId\":\"$PRI\",\"advanceAmount\":0}]}"
expect "field tak dikenal (tipe) ditolak" 400 POST /cash-advances/part-purchase "$TG" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$TODAY\",\"advanceType\":\"OPERATIONAL\",\"items\":[$ITEM_OK]}"
expect "baris milik permintaan lain ditolak" 400 POST /cash-advances/part-purchase "$TG" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$TODAY\",\"items\":[{\"purchaseRequestItemId\":\"$PRI2\",\"advanceAmount\":1000}]}"
expect "dari permintaan berstatus DRAFT ditolak" 409 POST /cash-advances/part-purchase "$TG" "{\"purchaseRequestId\":\"$PR2\",\"advanceDate\":\"$TODAY\",\"items\":[{\"purchaseRequestItemId\":\"$PRI2\",\"advanceAmount\":1000}]}"
expect "melebihi estimasi (600000 > 500000) ditolak" 409 POST /cash-advances/part-purchase "$TG" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$TODAY\",\"items\":[{\"purchaseRequestItemId\":\"$PRI\",\"advanceAmount\":600000}]}"

echo; echo "== 4. Membuat cashbon C1 (300000) dan C2 (batas kumulatif)"
call POST /cash-advances/part-purchase "$TG" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$TODAY\",\"items\":[$ITEM_OK]}"
eq "buat C1 -> 201" 201 "$CODE"
C1=$(echo "$BODY" | jq -r .id)
eq "tipe" PART_PURCHASE "$(echo "$BODY" | jq -r .advanceType)"
eq "status" DRAFT "$(echo "$BODY" | jq -r .status)"
eq "tanpa Work Order" null "$(echo "$BODY" | jq -r .workOrder)"
NUM=$(echo "$BODY" | jq -r .number)
if [[ "$NUM" =~ ^PP/[0-9]{4}/[0-9]{4}$ ]]; then ok "format nomor = $NUM"; else bad "format nomor: $NUM"; fi
eq "baris menunjuk part" "DEMO7F2-$SUF" "$(echo "$BODY" | jq -r '.items[0].purchaseRequestItem.part.code')"
eq "langkah yang berlaku (CHECK, VERIFY_TRANSFER, REPORT_CHECK)" "CHECK,VERIFY_TRANSFER,REPORT_CHECK" "$(echo "$BODY" | jq -r '.requiredSteps | join(",")')"
CI1=$(echo "$BODY" | jq -r '.items[0].id')
expect "C2 250000 melebihi sisa 200000 ditolak" 409 POST /cash-advances/part-purchase "$TG" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$TODAY\",\"items\":[{\"purchaseRequestItemId\":\"$PRI\",\"advanceAmount\":250000}]}"
call POST /cash-advances/part-purchase "$TG" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$TODAY\",\"items\":[{\"purchaseRequestItemId\":\"$PRI\",\"advanceAmount\":200000}]}"
eq "buat C2 (200000) -> 201" 201 "$CODE"
C2=$(echo "$BODY" | jq -r .id)

echo; echo "== 5. Permintaan Pembelian tertahan selama ada cashbon aktif"
expect "pembatalan permintaan ditolak" 409 POST "/purchase-requests/$PR/cancel" "$TG" '{"reason":"Coba batalkan saat ada cashbon"}'
expect "isi ulang harga ditolak" 409 PUT "/purchase-requests/$PR/pricing" "$TF" "{\"items\":[{\"itemId\":\"$PRI\",\"estimatedUnitCost\":40000}]}"
call GET "/purchase-requests/$PR" "$TF"
eq "ringkasan cashbon pada permintaan (keuangan)" 2 "$(echo "$BODY" | jq '.advances | length')"
call GET "/purchase-requests/$PR" "$TG"
eq "garasi: ringkasan cashbon tanpa nilai uang" false "$(echo "$BODY" | jq '.advances[0] | has("amount")')"

echo; echo "== 6. Visibilitas"
expect "pembuat membaca cashbon miliknya" 200 GET "/cash-advances/part-purchase/$C1" "$TG"
expect "kepala garasi (bukan pembuat atau pemegang) tidak melihat" 403 GET "/cash-advances/part-purchase/$C1" "$TH"
expect "checker (cash_advance:view) membaca lewat jalur umum" 200 GET "/cash-advances/$C1" "$TC"
eq "jalur umum memuat baris pembelian part" "DEMO7F2-$SUF" "$(echo "$BODY" | jq -r '.items[0].purchaseRequestItem.part.code')"
expect "pembatalan oleh non-pembuat ditolak" 403 POST "/cash-advances/part-purchase/$C1/cancel" "$TH" '{"reason":"Bukan pembuat cashbon"}'

echo; echo "== 7. Alur uang: cek, setujui, bayar, verifikasi"
expect "garasi tidak boleh mengecek (tanpa cash_advance:check)" 403 POST "/cash-advances/$C1/check" "$TG" '{}'
expect "checker mengecek" 200 POST "/cash-advances/$C1/check" "$TC" '{}'
expect "direktur menyetujui" 200 POST "/cash-advances/$C1/approve" "$TD" '{}'
expect "pembayaran tanpa bukti transfer ditolak" 409 POST "/cash-advances/$C1/pay" "$TF" "{\"cashAccountId\":\"$ACC\"}"
upload "$TF" CASH_ADVANCE "$C1" TRANSFER_PROOF; eq "keuangan mengunggah bukti transfer -> 201" 201 "$CODE"
expect "keuangan membayar" 200 POST "/cash-advances/$C1/pay" "$TF" "{\"cashAccountId\":\"$ACC\"}"
expect "checker memverifikasi transfer" 200 POST "/cash-advances/$C1/verify-transfer" "$TC" '{}'
eq "status" TRANSFER_VERIFIED "$(echo "$BODY" | jq -r .status)"

echo; echo "== 8. Penerimaan barang (7f-3a) dan LPJ oleh garasi (pemegang dana)"
expect "realisasi 280000" 200 PUT "/cash-advances/$C1/report/actuals" "$TG" "{\"items\":[{\"itemId\":\"$CI1\",\"actualAmount\":280000}]}"
expect "biaya di luar rencana ditolak untuk pembelian part" 400 POST "/cash-advances/$C1/extra-costs" "$TG" '{"workOrderItemId":"00000000-0000-7000-8000-000000000000","chargeTypeId":"00000000-0000-7000-8000-000000000000","description":"Uji","amount":1000}'
expect "pengajuan LPJ tanpa penerimaan dan bon ditolak" 409 POST "/cash-advances/$C1/report/submit" "$TG"
upload "$TG" CASH_ADVANCE_ITEM "$CI1" RECEIPT; eq "garasi mengunggah bon -> 201" 201 "$CODE"
expect "pengajuan LPJ tanpa konfirmasi penerimaan ditolak" 409 POST "/cash-advances/$C1/report/submit" "$TG"
if echo "$BODY" | jq -e '[.. | strings | select(test("penerimaan"))] | length > 0' >/dev/null; then ok "pesan menyebut penerimaan barang"; else bad "pesan tidak menyebut penerimaan: $BODY"; fi
RCPT="{\"items\":[{\"cashAdvanceItemId\":\"$CI1\",\"receivedQuantity\":6}]}"
expect "pemegang dana tidak boleh mengonfirmasi penerimaan" 403 PUT "/cash-advances/part-purchase/$C1/receipt" "$TG" "$RCPT"
expect "kepala garasi mengonfirmasi 6 PCS diterima" 200 PUT "/cash-advances/part-purchase/$C1/receipt" "$TH" "$RCPT"
expect "garasi mengajukan LPJ" 200 POST "/cash-advances/$C1/report/submit" "$TG"
expect "checker memeriksa LPJ" 200 POST "/cash-advances/$C1/report/check" "$TC" '{}'
expect "direktur menyetujui LPJ" 200 POST "/cash-advances/$C1/report/approve" "$TD" '{}'
eq "status (selisih 20000 belum diselesaikan)" REPORT_APPROVED "$(echo "$BODY" | jq -r .status)"
eq "selisih" 20000 "$(echo "$BODY" | jq -r '.settlement.due')"
eq "arah selisih" RETURN_TO_COMPANY "$(echo "$BODY" | jq -r '.settlement.direction')"
call GET "/stock/balances?partId=$P" "$TF"
eq "stok masuk: onHand" 6 "$(echo "$BODY" | jq -r '.items[0].onHand')"
eq "harga rata-rata ~ 280000 / 6 = 46666.6667" true "$(echo "$BODY" | jq -r '((.items[0].avgCost - 46666.6667) | fabs) < 0.001')"

echo; echo "== 9. Pengembalian sisa dana sampai SETTLED"
call POST /advance-returns "$TG" "{\"returnDate\":\"$TODAY\",\"returnedBy\":\"Joko Garasi\",\"cashAccountId\":\"$ACC\",\"items\":[{\"cashAdvanceId\":\"$C1\",\"amount\":20000}]}"
eq "garasi mencatat pengembalian -> 201" 201 "$CODE"
RT=$(echo "$BODY" | jq -r .id)
upload "$TG" ADVANCE_RETURN "$RT" TRANSFER_PROOF; eq "garasi mengunggah bukti pengembalian -> 201" 201 "$CODE"
expect "keuangan mengonfirmasi penerimaan" 200 POST "/advance-returns/$RT/receive" "$TF" '{}'
call GET "/cash-advances/part-purchase/$C1" "$TG"
eq "status cashbon" SETTLED "$(echo "$BODY" | jq -r .status)"
call GET "/approvals/CASH_ADVANCE/$C1" "$TC"
# RECEIVE pertama = konfirmasi penerimaan barang (7f-3a), RECEIVE terakhir = penerimaan pengembalian sisa dana.
eq "riwayat" "CHECK/DONE,APPROVE/DONE,PAY/DONE,VERIFY_TRANSFER/DONE,RECEIVE/DONE,REPORT_SUBMIT/DONE,REPORT_CHECK/DONE,REPORT_APPROVE/DONE,RECEIVE/DONE" "$(echo "$BODY" | jq -r '[.[] | "\(.step)/\(.action)"] | join(",")')"

echo; echo "== 10. Pembatalan dan batas setelah selesai"
expect "pembuat membatalkan C2" 200 POST "/cash-advances/part-purchase/$C2/cancel" "$TG" '{"reason":"Dana tidak jadi diajukan"}'
eq "status C2" CANCELLED "$(echo "$BODY" | jq -r .status)"
expect "pembatalan Permintaan Pembelian tetap ditolak (C1 sudah SETTLED)" 409 POST "/purchase-requests/$PR/cancel" "$TG" '{"reason":"Dana sudah terpakai"}'
call POST /cash-advances/part-purchase "$TG" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$TODAY\",\"items\":[{\"purchaseRequestItemId\":\"$PRI\",\"advanceAmount\":200000}]}"
eq "sisa estimasi terbuka lagi setelah C2 batal -> 201" 201 "$CODE"
expect "C1 (SETTLED) bukan jalur pembatalan cashbon" 409 POST "/cash-advances/part-purchase/$C1/cancel" "$TG" '{"reason":"Sudah selesai"}'

echo
if [ "$FAILS" -eq 0 ]; then echo "Selesai: seluruh alur Step 7f-2 (dengan penerimaan barang 7f-3a) lolos."; else echo "Selesai dengan $FAILS kegagalan."; exit 1; fi