#!/usr/bin/env bash
# Demo Step 7f-3: konfirmasi penerimaan barang + stok masuk dari LPJ pembelian part.
# Pemakaian: sleep 65 && BASE_URL=http://localhost:3000/api bash scripts/demo-step7f3.sh
# Memakai 5 login (keuangan, garasi, kepalagarasi, checker, direktur). Memerlukan jq, base64, curl.
# Menambah part DEMO7F3-<jam> (buku stok tidak dapat dihapus; bersihkan lewat reset database).
set -uo pipefail
BASE="${BASE_URL:-http://localhost:3000/api}"; PASS="${DEMO_PASS:-password123}"
OKN=0; BADN=0
ok()  { echo "  OK    $1"; OKN=$((OKN+1)); }
bad() { echo "  GAGAL $1"; BADN=$((BADN+1)); }
PNG="$(mktemp --suffix=.png)"
echo 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' | base64 -d > "$PNG"

login() {
  local t
  for _ in 1 2 3; do
    t=$(curl -s -X POST "$BASE/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$1\",\"password\":\"$PASS\"}" | jq -r '.accessToken // empty')
    [ -n "$t" ] && { echo "$t"; return; }
    sleep 65
  done
  echo "Login $1 gagal" >&2; exit 1
}
call() { # METHOD PATH TOKEN [BODY]  -> CODE, JSON
  local m=$1 p=$2 t=$3 b="${4:-}" res
  if [ -n "$b" ]; then res=$(curl -s -w '\n%{http_code}' -X "$m" "$BASE/$p" -H "Authorization: Bearer $t" -H 'Content-Type: application/json' -d "$b")
  else res=$(curl -s -w '\n%{http_code}' -X "$m" "$BASE/$p" -H "Authorization: Bearer $t"); fi
  CODE=$(echo "$res" | tail -n1); JSON=$(echo "$res" | sed '$d')
}
expect() { if [ "$CODE" = "$2" ]; then ok "$1 ($CODE)"; else bad "$1: diharapkan $2, dapat $CODE: $(echo "$JSON" | head -c 300)"; fi; }
upload() { # TOKEN OWNERTYPE OWNERID KIND
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/attachments" -H "Authorization: Bearer $1" \
    -F "ownerType=$2" -F "ownerId=$3" -F "kind=$4" -F "file=@$PNG;type=image/png")
}
need() { echo "$JSON" | jq -e "$1" >/dev/null 2>&1; }

echo "== 0. Login"
FIN=$(login keuangan); GAR=$(login garasi); HEAD=$(login kepalagarasi); CHK=$(login checker); DIR=$(login direktur)

echo "== 1. Part, Permintaan Pembelian (10 PCS, Rp 5.000), cashbon Rp 50.000"
call POST parts "$FIN" "{\"code\":\"DEMO7F3-$(date +%H%M%S)\",\"name\":\"Part uji 7f-3\",\"unit\":\"PCS\"}"; expect "buat part" 201
PART=$(echo "$JSON" | jq -r .id)
call POST purchase-requests "$GAR" "{\"items\":[{\"partId\":\"$PART\",\"quantity\":10,\"source\":\"MANUAL\"}]}"; expect "buat PR" 201
PR=$(echo "$JSON" | jq -r .id); PRI=$(echo "$JSON" | jq -r '.items[0].id')
call POST "purchase-requests/$PR/submit" "$GAR"; expect "ajukan PR" 200
call PUT "purchase-requests/$PR/pricing" "$FIN" "{\"items\":[{\"itemId\":\"$PRI\",\"estimatedUnitCost\":5000}]}"; expect "harga PR" 200
call POST cash-advances/part-purchase "$GAR" "{\"purchaseRequestId\":\"$PR\",\"advanceDate\":\"$(date +%F)\",\"items\":[{\"purchaseRequestItemId\":\"$PRI\",\"advanceAmount\":50000}]}"; expect "buat cashbon" 201
CA=$(echo "$JSON" | jq -r .id); CAI=$(echo "$JSON" | jq -r '.items[0].id'); STEPS=$(echo "$JSON" | jq -r '.requiredSteps | join(",")')
HAS_CHECK=$(echo "$JSON" | jq -r '.requiredSteps | index("CHECK") != null'); HAS_VERIFY=$(echo "$JSON" | jq -r '.requiredSteps | index("VERIFY_TRANSFER") != null')
echo "   cashbon $(echo "$JSON" | jq -r .number), langkah wajib: $STEPS"

echo "== 2. Cek, setujui, bayar, verifikasi transfer"
if [ "$HAS_CHECK" = "true" ]; then call POST "cash-advances/$CA/check" "$CHK" '{}'; expect "checker cek" 200; fi
call POST "cash-advances/$CA/approve" "$DIR" '{}'; expect "direktur setujui" 200
upload "$FIN" CASH_ADVANCE "$CA" TRANSFER_PROOF; expect "unggah bukti transfer" 201
call GET cash-accounts "$FIN"
ACC=$(echo "$JSON" | jq -r 'if type=="array" then .[0].id else (.data // .items)[0].id end')
call POST "cash-advances/$CA/pay" "$FIN" "{\"cashAccountId\":\"$ACC\"}"; expect "keuangan cairkan" 200
if [ "$HAS_VERIFY" = "true" ]; then call POST "cash-advances/$CA/verify-transfer" "$CHK" '{}'; expect "checker verifikasi transfer" 200; fi

echo "== 3. LPJ ditolak sebelum penerimaan dikonfirmasi"
call PUT "cash-advances/$CA/report/actuals" "$GAR" "{\"items\":[{\"itemId\":\"$CAI\",\"actualAmount\":45000}]}"; expect "isi realisasi 45000" 200
upload "$GAR" CASH_ADVANCE_ITEM "$CAI" RECEIPT; expect "unggah bon" 201
call POST "cash-advances/$CA/report/submit" "$GAR"; expect "ajukan LPJ tanpa penerimaan" 409
need '[.. | strings | select(test("penerimaan"))] | length > 0' && ok "pesan menyebut penerimaan barang" || bad "pesan tidak menyebut penerimaan: $JSON"

echo "== 3b. Daftar penerimaan menunggu"
call GET cash-advances/part-purchase/receipts/pending "$HEAD"; expect "kepala garasi membaca daftar" 200
need "[.items[] | select(.cashAdvanceId==\"$CA\")] | length == 1" && ok "cashbon muncul di daftar kepala garasi" || bad "cashbon tidak muncul: $JSON"
need "[.. | objects | keys[]] | any(test(\"amount|Amount|cost|Cost\")) | not" && ok "daftar tanpa nilai uang" || bad "daftar memuat nilai uang"
call GET cash-advances/part-purchase/receipts/pending "$GAR"; expect "pemegang dana membaca daftar" 200
need "[.items[] | select(.cashAdvanceId==\"$CA\")] | length == 0" && ok "cashbon sendiri tidak muncul bagi pemegang dana" || bad "cashbon sendiri muncul: $JSON"
call GET cash-advances/part-purchase/receipts/pending "$DIR"; expect "direktur (tanpa izin) ditolak" 403

echo "== 4. Hak akses dan aturan konfirmasi penerimaan"
call GET "cash-advances/part-purchase/$CA/receipt" "$DIR"; expect "direktur baca penerimaan (tanpa izin)" 403
call PUT "cash-advances/part-purchase/$CA/receipt" "$GAR" "{\"items\":[{\"cashAdvanceItemId\":\"$CAI\",\"receivedQuantity\":9}]}"; expect "pemegang dana tidak boleh konfirmasi" 403
call GET "cash-advances/part-purchase/$CA/receipt" "$GAR"; expect "pemegang dana membaca penerimaan" 200
need '.canConfirm == false and .blockedReason == "SEPARATION"' && ok "pemegang dana: canConfirm=false, blockedReason=SEPARATION" || bad "blockedReason tidak sesuai: $JSON"
call GET "cash-advances/part-purchase/$CA/receipt" "$HEAD"; expect "kepala garasi membaca penerimaan" 200
need '.canConfirm == true and (.blockedReason == null)' && ok "kepala garasi: canConfirm=true" || bad "canConfirm kepala garasi tidak sesuai: $JSON"
call PUT "cash-advances/part-purchase/$CA/receipt" "$HEAD" "{\"items\":[{\"cashAdvanceItemId\":\"$CAI\",\"receivedQuantity\":11}]}"; expect "qty melebihi yang diminta" 409
call PUT "cash-advances/part-purchase/$CA/receipt" "$HEAD" "{\"items\":[{\"cashAdvanceItemId\":\"$CAI\",\"receivedQuantity\":-1}]}"; expect "qty negatif" 400
call PUT "cash-advances/part-purchase/$CA/receipt" "$HEAD" "{\"items\":[{\"cashAdvanceItemId\":\"$PRI\",\"receivedQuantity\":9}]}"; expect "baris bukan bagian cashbon" 400
call PUT "cash-advances/part-purchase/$CA/receipt" "$HEAD" "{\"items\":[{\"cashAdvanceItemId\":\"$CAI\",\"receivedQuantity\":9}],\"note\":\"Kurang 1 pcs\"}"; expect "kepala garasi konfirmasi 9 dari 10" 200
need '.items[0].receivedQuantity == 9' && ok "qty terkonfirmasi 9" || bad "qty terkonfirmasi tidak 9: $JSON"
need '[.. | objects | keys[]] | any(test("amount|Amount|cost|Cost"))' && bad "respons penerimaan memuat nilai uang" || ok "respons penerimaan tanpa nilai uang"
call PUT "cash-advances/part-purchase/$CA/receipt" "$HEAD" "{\"items\":[{\"cashAdvanceItemId\":\"$CAI\",\"receivedQuantity\":9}]}"; expect "konfirmasi ulang (ganti) diizinkan sebelum LPJ" 200

echo "== 5. LPJ diajukan, penerimaan terkunci, lalu periksa dan setujui"
call POST "cash-advances/$CA/report/submit" "$GAR"; expect "ajukan LPJ setelah penerimaan" 200
call PUT "cash-advances/part-purchase/$CA/receipt" "$HEAD" "{\"items\":[{\"cashAdvanceItemId\":\"$CAI\",\"receivedQuantity\":8}]}"; expect "ubah penerimaan setelah LPJ diajukan" 409
call POST "cash-advances/$CA/report/check" "$CHK" '{}'; expect "checker periksa LPJ" 200
call POST "cash-advances/$CA/report/approve" "$DIR" '{}'; expect "direktur setujui LPJ" 200

echo "== 6. Stok masuk: 9 PCS dengan harga rata-rata 45000 / 9 = 5000"
call GET "stock/balances?partId=$PART" "$FIN"; expect "saldo part" 200
need '.items[0].onHand == 9' && ok "onHand = 9" || bad "onHand bukan 9: $JSON"
need '.items[0].avgCost == 5000' && ok "avgCost = 5000" || bad "avgCost bukan 5000: $JSON"
call GET "stock/movements?partId=$PART&type=IN" "$FIN"; expect "riwayat IN" 200
need '.items | length == 1 and .[0].sourceType == "PURCHASE_RECEIPT" and .[0].actor.username == "kepalagarasi"' \
  && ok "1 movement IN, sumber PURCHASE_RECEIPT, pelaku = penerima barang" || bad "movement tidak sesuai: $JSON"
call GET "cash-advances/part-purchase/$CA/receipt" "$HEAD"; expect "baca penerimaan setelah posting" 200
need '.receipt.posted == true and .canConfirm == false' && ok "penerimaan berstatus diposting" || bad "status posting tidak sesuai: $JSON"
call GET "cash-advances/$CA/history" "$FIN"; expect "riwayat cashbon" 200
need '[.. | objects | select(.step=="RECEIVE")] | length >= 1' && ok "riwayat memuat RECEIVE" || bad "riwayat tanpa RECEIVE"

rm -f "$PNG"
echo; echo "Hasil: $OKN OK, $BADN GAGAL"; [ "$BADN" -eq 0 ]