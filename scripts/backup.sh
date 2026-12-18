#!/bin/sh
# Nightly database dump at 02:00 Dubai, 14 days kept. Copy /backups off the server
# (object storage or another machine): a backup on the same disk is not enough.
set -eu
while true; do
  now=$(date -u +%H%M)
  if [ "$now" = "2200" ]; then   # 22:00 UTC is 02:00 in Dubai
    f="/backups/tci-$(date -u +%Y%m%d).sql.gz"
    pg_dump -h db -U tci -d tci | gzip > "$f.tmp" && mv "$f.tmp" "$f"
    find /backups -name 'tci-*.sql.gz' -mtime +14 -delete
    echo "backup written: $f"
    sleep 61
  fi
  sleep 30
done
