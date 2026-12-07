#!/usr/bin/env bash
# Demo laporan garasi. Prasyarat: izin garage_report:read di-seed, demo 7f-3 pernah dijalankan.
#   BASE_URL=http://localhost:3000/api bash scripts/demo-garage-report.sh
set -u
BASE="${BASE_URL:-http://localhost:3000/api}"; PASS="${DEMO_PASS:-password123}"
FAILS=0
tok() { curl -s -X POST "$BASE/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$1\",\"password\":\"$PASS\"}" | jq -r .accessToken; }
code() { curl -s -o "${3:-/dev/null}" -w '%{http_code}' -H "Authorization: Bearer $2" "$BASE/$1"; }
chk() { if [ "$2" = "$3" ]; then echo "   OK: $1 -> $3"; else echo "   GAGAL: $1 -> $3 (harus $2)"; FAILS=$((FAILS+1)); fi; }
DIR=$(tok direktur); GAR=$(tok garasi)
M=$(date +%Y-%m); TODAY=$(date +%F); FIRST="$M-01"
chk "garasi ditolak" 403 "$(code "reports/garage/summary" "$GAR")"
chk "direktur ringkasan" 200 "$(code "reports/garage/summary?month=$M" "$DIR" /tmp/s.json)"
echo "   12 titik tren: $(jq '.trend|length' /tmp/s.json), part kosong: $(jq .lowStockCount /tmp/s.json)"
chk "bulan salah" 400 "$(code "reports/garage/summary?month=2026-13" "$DIR")"
chk "transaksi" 200 "$(code "reports/garage/transactions?from=$FIRST&to=$TODAY&limit=5" "$DIR" /tmp/t.json)"
echo "   total transaksi: $(jq .total /tmp/t.json)"
chk "from > to" 400 "$(code "reports/garage/transactions?from=$TODAY&to=$FIRST" "$DIR")"
chk "xlsx" 200 "$(code "reports/garage/transactions?from=$FIRST&to=$TODAY&format=xlsx" "$DIR" /tmp/lap.xlsx)"
[ "$(head -c2 /tmp/lap.xlsx)" = "PK" ] && echo "   OK: berkas xlsx valid" || { echo "   GAGAL: bukan xlsx"; FAILS=$((FAILS+1)); }
chk "stok kosong" 200 "$(code "reports/garage/low-stock" "$DIR")"
[ "$FAILS" -eq 0 ] && echo "Selesai: laporan garasi lolos." || { echo "$FAILS gagal"; exit 1; }