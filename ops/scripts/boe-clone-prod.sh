#!/usr/bin/env bash
set -euo pipefail

# Clone clean production MySQL data into BOE database & refresh BOE Redis hot state
source /home/ubuntu/.auction-boe.env

echo "[boe-clone] Dumping douyin_auction (prod) -> douyin_auction_boe (boe)..."
sudo mysqldump --single-transaction --routines --triggers douyin_auction | sudo mysql douyin_auction_boe

echo "[boe-clone] Flushing BOE Redis DB ${REDIS_DB}..."
REDISCLI_AUTH="${REDIS_PASSWORD}" redis-cli -h 127.0.0.1 -n "${REDIS_DB}" FLUSHDB >/dev/null

echo "[boe-clone] Restarting bytebid-api-boe..."
sudo systemctl restart bytebid-api-boe
sleep 1
sudo systemctl is-active bytebid-api-boe
echo "[boe-clone] Done! Prod data cloned into BOE (:8000)."
