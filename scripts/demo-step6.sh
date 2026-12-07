#!/usr/bin/env bash
# Demo Step 6: data kontainer, posisi kontainer, dan laporan posisi container (Excel).
# Prasyarat: Step 6a + 6b terpasang, migrasi + seed dijalankan, server berjalan (npm run start:dev).
# Memakai 2 login (operasional, checker), di bawah batas 5 login per menit.
#   BASE=http://localhost:3000/api bash scripts/demo-step6.sh
set -euo pipefail
BASE="${BASE:-http://localhost:3000/api}"
PASS="${PASS:-password123}"
declare -A T

step() { printf '\n== %s\n' "$*"; }
api() { # api USER METHOD PATH [JSON]
  local u=$1 m=$2 p=$3 b=${4:-} out code body
  if [ -n "$b" ]; then
    out=$(curl -sS -w '\n%{http_code}' -X "$m" "$BASE$p" -H "Authorization: Bearer ${T[$u]}" -H 'Content-Type: application/json' -d "$b")
  else
    out=$(curl -sS -w '\n%{http_code}' -X "$m" "$BASE$p" -H "Authorization: Bearer ${T[$u]}")
  fi
  code=${out##*$'\n'}; body=${out%$'\n'*}
  if [ "$code" -ge 400 ]; then echo "GAGAL ($code): $m $p" >&2; echo "$body" | jq . >&2 || echo "$body" >&2; exit 1; fi
  printf '%s' "$body"
}
expect_code() { # expect_code KODE USER METHOD PATH JSON  -> gagal bila kode HTTP tidak sama
  local want=$1 u=$2 m=$3 p=$4 b=$5 code
  code=$(curl -sS -o /dev/null -w '%{http_code}' -X "$m" "$BASE$p" -H "Authorization: Bearer ${T[$u]}" -H 'Content-Type: application/json' -d "$b")
  if [ "$code" = "$want" ]; then echo "   OK: $u $m $p -> $code (sesuai harapan)"; else echo "   GAGAL: $u $m $p -> $code, seharusnya $want" >&2; exit 1; fi
}
setpos() { # setpos ITEM KODE_POSISI [CATATAN]; dilewati bila sudah di posisi itu (agar skrip bisa diulang)
  local note=${3:-} cur
  cur=$(api operasional GET "/work-orders/$WO" | jq -r --arg i "$1" '.items[] | select(.id==$i) | .currentPosition.code // ""')
  if [ "$cur" = "$2" ] && [ -z "$note" ]; then echo "   $2 -> sudah di posisi ini, dilewati"; return; fi
  api operasional POST "/work-orders/$WO/items/$1/position" \
    "$(jq -n --arg p "$(pos "$2")" --arg n "$note" 'if $n=="" then {positionId:$p} else {positionId:$p,note:$n} end')" \
    | jq -r --arg c "$2" '"   \($c) -> posisi sekarang: \(.currentPosition.name) \(if .positionNote then "(" + .positionNote + ")" else "" end)"'
}

step "1. Login (operasional, checker)"
for u in operasional checker; do
  T[$u]=$(curl -sS -X POST "$BASE/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$u\",\"password\":\"$PASS\"}" | jq -r '.accessToken')
  [ -n "${T[$u]}" ] && [ "${T[$u]}" != null ] || { echo "Login $u gagal (cek batas 5 login/menit atau password)"; exit 1; }
done

step "2. Daftar posisi kontainer (GET /container-positions)"
POS_JSON=$(api operasional GET /container-positions)
pos() { echo "$POS_JSON" | jq -r --arg c "$1" '.data[] | select(.code==$c) | .id'; }
echo "$POS_JSON" | jq -r '.data[] | "   \(.sortOrder). \(.code) = \(.name)"'
[ -n "$(pos AT_DEPOT)" ] || { echo "Posisi belum ter-seed. Jalankan: npx prisma db seed"; exit 1; }

step "3. Ambil WO-DEMO-001, customer, dan 2 item"
WO=$(api operasional GET "/work-orders?search=WO-DEMO-001" | jq -r '.data[] | select(.number=="WO-DEMO-001") | .id' | head -1)
DETAIL=$(api operasional GET "/work-orders/$WO")
CUST=$(echo "$DETAIL" | jq -r .customer.id)
ITEM1=$(echo "$DETAIL" | jq -r '.items[0].id'); ITEM2=$(echo "$DETAIL" | jq -r '.items[1].id')
echo "   WO=$WO  customer=$(echo "$DETAIL" | jq -r .customer.name)  item=2"

step "4. Operasional melengkapi data kontainer (PATCH item; semua field opsional)"
api operasional PATCH "/work-orders/$WO/items/$ITEM1" \
  '{"containerNo":"CMAU8865448","sealNo":"M2856433","tare":3700,"containerSize":"40 HC","actualContainerSize":"40 HC","referenceNo":"DJA1551168","destination":"JEBEL ALI","stuffingLocation":"LEEA"}' \
  | jq -c '{containerNo,sealNo,tare,containerSize,actualContainerSize,referenceNo,destination,stuffingLocation}'
api operasional PATCH "/work-orders/$WO/items/$ITEM2" '{"tare":3750.5,"stuffingLocation":"Gudang contoh"}' | jq -c '{containerNo,tare,stuffingLocation}'

step "5. Memperbarui posisi item 1 (tidak harus berurutan, catatan opsional)"
setpos "$ITEM1" AT_DEPOT
setpos "$ITEM1" TO_FACTORY
setpos "$ITEM1" STUFFED
setpos "$ITEM1" IN_CUSTODY "Penitipan contoh"
setpos "$ITEM2" AT_PORT

step "6. Riwayat posisi item 1 (terbaru dulu)"
api operasional GET "/work-orders/$WO/items/$ITEM1/position-history" \
  | jq -r '.[] | "   \(.createdAt[0:19]) \(.position.name) oleh \(.actor.fullName) \(if .note then "- " + .note else "" end)"'

step "7. Penolakan yang diharapkan"
expect_code 403 checker POST "/work-orders/$WO/items/$ITEM1/position" "{\"positionId\":\"$(pos AT_DEPOT)\"}"
expect_code 409 operasional POST "/work-orders/$WO/items/$ITEM2/position" "{\"positionId\":\"$(pos AT_PORT)\"}"

step "8. Laporan posisi container (JSON): kontainer yang masih berjalan"
api operasional GET "/reports/container-positions?customerId=$CUST" | jq -r '.rows[] | "   \(.no). \(.containerNo | if . == "" then "-" else . end)  | \(.position | if . == "" then "(belum ada posisi)" else . end)  | \(.tare // "-") kg"'
setpos "$ITEM2" DONE
echo "   Setelah item 2 'Selesai' (disembunyikan secara bawaan):"
api operasional GET "/reports/container-positions?customerId=$CUST" | jq -r '"   jumlah baris: \(.rows | length)"'
echo "   Dengan includeDone=true:"
api operasional GET "/reports/container-positions?customerId=$CUST&includeDone=true" | jq -r '"   jumlah baris: \(.rows | length)"'

step "9. Unduh laporan Excel (format=xlsx)"
OUT=laporan-posisi-container.xlsx
CODE=$(curl -sS -o "$OUT" -D /tmp/hdr.txt -w '%{http_code}' "$BASE/reports/container-positions?customerId=$CUST&includeDone=true&format=xlsx" -H "Authorization: Bearer ${T[operasional]}")
[ "$CODE" = 200 ] || { echo "GAGAL unduh ($CODE)"; cat "$OUT"; exit 1; }
[ "$(head -c2 "$OUT")" = "PK" ] || { echo "GAGAL: berkas bukan xlsx yang valid"; exit 1; }
grep -i '^content-disposition' /tmp/hdr.txt | sed 's/^/   /'
echo "   Tersimpan: $(pwd)/$OUT ($(wc -c < "$OUT") byte). Buka dengan Excel/LibreOffice."
echo; echo "Selesai: seluruh alur Step 6 lolos."