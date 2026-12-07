#!/usr/bin/env bash
# Demo Step 7a - modul Garasi: master part, stok, saldo awal, penyesuaian, hak akses biaya, periode.
#
# Prasyarat:
#   - server berjalan, seed garasi sudah dijalankan (permission, Gudang Utama, komponen)
#   - user KEUANGAN memiliki SEMUA permission garasi (termasuk part_cost:read)
#   - (opsional) user GARASI memiliki stock:read, part:read, tetapi TIDAK part_cost:read
#
# Pakai:
#   BASE_URL=http://localhost:3000 FIN_USER=... FIN_PASS=... GAR_USER=... GAR_PASS=... \
#     bash scripts/demo-step7a.sh
# Opsional: DATABASE_URL (untuk uji trigger append-only lewat psql; parameter ?schema=... otomatis dibuang), LOGIN_PATH, TOKEN_JQ.
set -uo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
LOGIN_PATH="${LOGIN_PATH:-/auth/login}"
TOKEN_JQ="${TOKEN_JQ:-.accessToken // .access_token // .token}"
FIN_USER="${FIN_USER:?isi FIN_USER}"; FIN_PASS="${FIN_PASS:?isi FIN_PASS}"
GAR_USER="${GAR_USER:-}"; GAR_PASS="${GAR_PASS:-}"
SUF="$(date +%H%M%S)"
FAILS=0

command -v jq >/dev/null || { echo "jq diperlukan"; exit 1; }

login() {
  local raw code body tok
  raw=$(curl -s -w '\n%{http_code}' -X POST "$BASE_URL$LOGIN_PATH" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$1\",\"password\":\"$2\"}")
  code="${raw##*$'\n'}"; body="${raw%$'\n'*}"
  tok=$(printf '%s' "$body" | jq -r "$TOKEN_JQ" 2>/dev/null)
  if [[ -z "$tok" || "$tok" == "null" ]]; then
    echo "   Login '$1' gagal: HTTP $code, alamat $BASE_URL$LOGIN_PATH" >&2
    echo "   Respons: $(printf '%s' "$body" | head -c 300)" >&2
    return 1
  fi
  printf '%s' "$tok"
}
# req METHOD PATH TOKEN [JSON]  -> menulis body ke $BODY, status ke $CODE
req() {
  local m="$1" p="$2" t="$3" d="${4:-}"
  if [[ -n "$d" ]]; then
    RESP=$(curl -s -w '\n%{http_code}' -X "$m" "$BASE_URL$p" -H "Authorization: Bearer $t" -H 'Content-Type: application/json' -d "$d")
  else
    RESP=$(curl -s -w '\n%{http_code}' -X "$m" "$BASE_URL$p" -H "Authorization: Bearer $t")
  fi
  CODE="${RESP##*$'\n'}"; BODY="${RESP%$'\n'*}"
}
expect() { # expect STATUS "deskripsi"
  if [[ "$CODE" == "$1" ]]; then echo "   OK: $2 -> $CODE"; else echo "   GAGAL: $2 -> $CODE (harapan $1)"; echo "        $BODY" | head -c 300; echo; FAILS=$((FAILS+1)); fi
}
check() { # check "deskripsi" "aktual" "harapan"
  if [[ "$2" == "$3" ]]; then echo "   OK: $1 = $2"; else echo "   GAGAL: $1 = '$2' (harapan '$3')"; FAILS=$((FAILS+1)); fi
}

echo "== 1. Login"
FIN=$(login "$FIN_USER" "$FIN_PASS") || { echo "Hentikan: login keuangan gagal (lihat pesan di atas)"; exit 1; }
echo "   keuangan OK"
GAR=""
if [[ -n "$GAR_USER" ]]; then GAR=$(login "$GAR_USER" "$GAR_PASS") || { echo "Hentikan: login garasi gagal"; exit 1; }; echo "   garasi OK"; fi

echo; echo "== 2. Gudang dan komponen bawaan seed"
req GET /warehouses "$FIN"; expect 200 "daftar gudang"
echo "   gudang: $(echo "$BODY" | jq -r '[.[].code] | join(", ")')"
req GET /vehicle-components "$FIN"; expect 200 "daftar komponen"
COMP=$(echo "$BODY" | jq -r '[.[] | select(.code=="BAN")][0].id')
echo "   komponen BAN: $COMP"

echo; echo "== 3. Master part"
req POST /parts "$FIN" "{\"code\":\"DEMO-BAN-$SUF\",\"name\":\"Ban Demo 11R22.5\",\"unit\":\"pcs\",\"componentId\":\"$COMP\",\"minStock\":\"0\"}"
expect 201 "buat part A"; A=$(echo "$BODY" | jq -r .id)
req POST /parts "$FIN" "{\"code\":\"DEMO-BAN-ALT-$SUF\",\"name\":\"Ban Alternatif 11R22.5\",\"unit\":\"PCS\"}"
expect 201 "buat part B"; B=$(echo "$BODY" | jq -r .id)
req POST /parts "$FIN" "{\"code\":\"DEMO-BAN-$SUF\",\"name\":\"Duplikat\",\"unit\":\"PCS\"}"
expect 409 "kode part duplikat ditolak"
req POST "/parts/$A/alternatives" "$FIN" "{\"alternativePartId\":\"$B\"}"; expect 201 "daftarkan B sebagai alternatif A"
req POST "/parts/$A/alternatives" "$FIN" "{\"alternativePartId\":\"$A\"}"; expect 400 "part tidak boleh jadi alternatif dirinya"
req POST /parts "$FIN" "{\"code\":\"x\",\"name\":\"\",\"unit\":\"PCS\"}"; expect 400 "validasi input"

echo; echo "== 4. Saldo awal (10 pcs @ 100.000)"
req POST /stock/opening-balance "$FIN" "{\"items\":[{\"partId\":\"$A\",\"quantity\":10,\"unitCost\":100000}]}"
expect 201 "saldo awal part A"
req POST /stock/opening-balance "$FIN" "{\"items\":[{\"partId\":\"$A\",\"quantity\":10,\"unitCost\":100000}]}"
expect 409 "saldo awal kedua untuk part yang sama ditolak"

echo; echo "== 5. Stok minimum dan kebutuhan pembelian"
req PATCH "/parts/$A" "$FIN" '{"minStock":"12"}'; expect 200 "set stok minimum 12"
req GET /stock/low-stock "$FIN"; expect 200 "daftar stok di bawah minimum"
check "kekurangan part A (12 - 10)" "$(echo "$BODY" | jq -r --arg id "$A" '.items[] | select(.partId==$id) | .shortage')" "2"

echo; echo "== 6. Penyesuaian manual"
req POST /stock/adjustments "$FIN" "{\"partId\":\"$A\",\"quantityDelta\":5,\"note\":\"Koreksi demo: temuan fisik\"}"; expect 201 "penyesuaian +5"
req POST /stock/adjustments "$FIN" "{\"partId\":\"$A\",\"quantityDelta\":-100,\"note\":\"Koreksi demo berlebihan\"}"; expect 409 "penyesuaian membuat stok negatif ditolak"
req POST /stock/adjustments "$FIN" "{\"partId\":\"$A\",\"quantityDelta\":1,\"note\":\"x\"}"; expect 400 "alasan terlalu pendek ditolak"
req GET "/stock/balances?partId=$A" "$FIN"; expect 200 "saldo part A"
check "on hand" "$(echo "$BODY" | jq -r '.items[0].onHand')" "15"
check "avg cost (tidak berubah oleh penyesuaian)" "$(echo "$BODY" | jq -r '.items[0].avgCost')" "100000"
check "nilai stok" "$(echo "$BODY" | jq -r '.items[0].stockValue')" "1500000"

echo; echo "== 7. Riwayat stok (terbaru dulu)"
req GET "/stock/movements?partId=$A" "$FIN"; expect 200 "riwayat"
echo "$BODY" | jq -r '.items[] | "   \(.createdAt) \(.type) \(.quantityDelta) -> saldo \(.onHandAfter) oleh \(.actor.username)"'
check "jumlah baris riwayat" "$(echo "$BODY" | jq -r '.total')" "2"

echo; echo "== 8. Hak akses harga"
if [[ -n "$GAR" ]]; then
  req GET "/stock/balances?partId=$A" "$GAR"; expect 200 "garasi melihat saldo"
  check "avgCost tersembunyi untuk garasi" "$(echo "$BODY" | jq -r '.items[0] | has("avgCost")')" "false"
  req GET "/stock/movements?partId=$A" "$GAR"
  check "unitCost tersembunyi di riwayat" "$(echo "$BODY" | jq -r '.items[0] | has("unitCost")')" "false"
  req POST /stock/opening-balance "$GAR" "{\"items\":[{\"partId\":\"$B\",\"quantity\":1,\"unitCost\":1}]}"; expect 403 "garasi tidak boleh saldo awal"
else
  echo "   (dilewati: GAR_USER tidak diisi)"
fi

echo; echo "== 9. Penutupan periode"
CUR_Y=$(date +%Y); CUR_M=$(date +%-m)
req POST /stock/snapshots/close "$FIN" "{\"year\":$CUR_Y,\"month\":$CUR_M}"; expect 400 "bulan berjalan tidak dapat ditutup"
req POST /stock/snapshots/close "$FIN" '{"year":2024,"month":1}'; expect 201 "tutup periode lampau (tanpa transaksi: 0 baris)"
echo "   hasil: $BODY"

echo; echo "== 10. Buku stok append-only (database)"
if command -v psql >/dev/null && [[ -n "${DATABASE_URL:-}" ]]; then
  OUT=$(psql "${DATABASE_URL%%\?*}" -c "DELETE FROM stock_movements WHERE note = 'Saldo awal' AND part_id = '$A'" 2>&1)
  if echo "$OUT" | grep -q "append-only"; then echo "   OK: DELETE ditolak trigger"; else echo "   GAGAL: $OUT"; FAILS=$((FAILS+1)); fi
else
  echo "   (dilewati: butuh psql dan DATABASE_URL)"
fi

echo
if [[ $FAILS -eq 0 ]]; then echo "Selesai: seluruh alur Step 7a lolos."; else echo "Selesai dengan $FAILS kegagalan."; exit 1; fi