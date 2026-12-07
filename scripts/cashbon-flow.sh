#!/usr/bin/env bash
# Menjalankan langkah Checker, Direktur, dan Keuangan pada cashbon pembelian part,
# untuk menguji layar cashbon garasi. Memakai 2 sampai 3 login per tahap (batas 5 per menit per IP).
#
# Pemakaian (ID diambil dari alamat halaman: /garage/cashbon/<ID>):
#   bash scripts/cashbon-flow.sh ID pay             cek -> setujui -> bukti transfer -> cairkan -> verifikasi transfer
#   bash scripts/cashbon-flow.sh ID lpj             periksa LPJ -> setujui LPJ   (setelah garasi mengajukan LPJ)
#   bash scripts/cashbon-flow.sh ID receive RET_ID  Keuangan menerima pengembalian sisa dana
# Contoh:
#   bash scripts/cashbon-flow.sh 01a2b3c4-1111-7222-8333-444455556666 pay
set -uo pipefail
BASE="${BASE:-http://localhost:3000/api}"; PASS="${PASS:-password123}"
ID="${1:-}"; STAGE="${2:-}"; RET="${3:-}"

if [ -z "$ID" ] || [ -z "$STAGE" ]; then
  sed -n '2,12p' "$0"; exit 1
fi
case "$ID" in *'<'*|*'>'*) echo "ID masih berupa placeholder. Salin id asli dari alamat /garage/cashbon/<id>."; exit 1;; esac

login() {
  local t
  t=$(curl -s -X POST "$BASE/auth/login" -H 'Content-Type: application/json' \
      -d "{\"username\":\"$1\",\"password\":\"$PASS\"}" | jq -r '.accessToken // empty')
  [ -n "$t" ] || { echo "Login $1 gagal (batas 5 per menit atau password salah)" >&2; exit 1; }
  printf '%s' "$t"
}
post() { # token path [json]
  local out code
  out=$(curl -s -w '\n%{http_code}' -X POST "$BASE/$2" -H "Authorization: Bearer $1" -H 'Content-Type: application/json' -d "${3:-{\}}")
  code=${out##*$'\n'}; out=${out%$'\n'*}
  if [ "$code" -ge 400 ]; then echo "   GAGAL ($code) $2: $(echo "$out" | jq -r '.message // .')"; exit 1; fi
  echo "   OK $2 -> $(echo "$out" | jq -r '.status // "selesai"')"
}

case "$STAGE" in
  list)
    TC=$(login checker)
    echo "== Cashbon pembelian part (terbaru dulu)"
    curl -s "$BASE/cash-advances?limit=100" -H "Authorization: Bearer $TC" \
      | jq -r '.data[] | select(.advanceType=="PART_PURCHASE")
        | "\(.id)  |  \(.number)  |  \(.status)  |  \(.holder.fullName)  |  Rp \(.totalAmount)"'
    ;;
  pay)
    TC=$(login checker); TD=$(login direktur); TF=$(login keuangan)
    echo "== Checker mengecek"; post "$TC" "cash-advances/$ID/check"
    echo "== Direktur menyetujui"; post "$TD" "cash-advances/$ID/approve"
    echo "== Keuangan mengunggah bukti transfer"
    PNG=$(mktemp --suffix=.png); trap 'rm -f "$PNG"' EXIT
    printf '\x89PNG\r\n\x1a\n' > "$PNG"; head -c 64 /dev/zero >> "$PNG"
    curl -s -X POST "$BASE/attachments" -H "Authorization: Bearer $TF" \
      -F ownerType=CASH_ADVANCE -F "ownerId=$ID" -F kind=TRANSFER_PROOF -F "file=@$PNG;type=image/png" \
      | jq -r '"   bukti: " + (.id // .message)'
    ACC=$(curl -s "$BASE/cash-accounts" -H "Authorization: Bearer $TF" | jq -r '[.. | objects | select(.code? == "BANK")][0].id')
    echo "== Keuangan mencairkan"; post "$TF" "cash-advances/$ID/pay" "{\"cashAccountId\":\"$ACC\"}"
    echo "== Checker memverifikasi transfer"; post "$TC" "cash-advances/$ID/verify-transfer"
    echo; echo "Selesai. Muat ulang halaman cashbon sebagai garasi: formulir LPJ seharusnya muncul."
    ;;
  lpj)
    TC=$(login checker); TD=$(login direktur)
    echo "== Checker memeriksa LPJ"; post "$TC" "cash-advances/$ID/report/check"
    echo "== Direktur menyetujui LPJ"; post "$TD" "cash-advances/$ID/report/approve"
    echo; echo "Selesai. Bila ada selisih, panel Pengembalian Sisa Dana muncul di halaman garasi."
    ;;
  receive)
    [ -n "$RET" ] || { echo "Sebutkan id pengembalian: bash scripts/cashbon-flow.sh ID receive RET_ID"; exit 1; }
    TF=$(login keuangan)
    echo "== Keuangan menerima pengembalian"; post "$TF" "advance-returns/$RET/receive"
    echo; echo "Selesai. Cashbon seharusnya berstatus Selesai."
    ;;
  *) echo "Tahap tidak dikenal: $STAGE (pay | lpj | receive)"; exit 1;;
esac