#!/usr/bin/env bash
# Dọn đĩa an toàn cho máy chạy QLBS (dexx trước; chỉ chạy trên máy khác khi được duyệt).
# Mặc định xem trước (dry-run). Thêm --apply để xoá thật.
# Tuyệt đối không xoá: volume dữ liệu, image/container đang chạy, sao lưu, uploads.
set -u

APPLY=0
[ "${1:-}" = "--apply" ] && APPLY=1
KEEP_ROLLBACK=2          # container rollback dừng gần nhất cho mỗi qlbs-web/qlbs-api
KEEP_IMAGES=3            # image qlbs-web/qlbs-api gần nhất (đang chạy + 2 rollback)
CACHE_UNTIL_HOURS=168    # build cache không dùng quá 7 ngày
WARN_PERCENT=80

log() { echo "[$(date '+%F %T')] $*"; }
run() {
  if [ "$APPLY" = 1 ]; then log "CHẠY: $*"; "$@" || log "CẢNH BÁO: lệnh lỗi: $*";
  else log "XEM TRƯỚC: $*"; fi
}

log "=== Dọn đĩa QLBS (apply=$APPLY) ==="
df -h / | tail -1
docker system df || true
USED_PCT=$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}')
if [ "${USED_PCT:-0}" -ge "$WARN_PERCENT" ]; then
  log "CẢNH BÁO: đĩa đã dùng ${USED_PCT}% (>= ${WARN_PERCENT}%)"
fi
for d in "$HOME/qlbv-backups" "$HOME/qlbv-backup-engine"; do
  [ -d "$d" ] && log "Dung lượng $d: $(du -sh "$d" 2>/dev/null | cut -f1) (chỉ báo cáo, không xoá sao lưu tại đây)"
done

# 1) Build cache cũ — khoản phình chính mỗi lần build web/API.
log "Build cache không dùng quá ${CACHE_UNTIL_HOURS} giờ:"
run docker builder prune -f --filter "until=${CACHE_UNTIL_HOURS}h"
log "Giới hạn tổng build cache tối đa 10 GB (phần cũ nhất bị dọn trước):"
run docker builder prune -f --max-used-space 10GB

# 2) Container rollback đã dừng của qlbs-web/qlbs-api: giữ 2 gần nhất mỗi loại.
for svc in qlbs-web qlbs-api; do
  mapfile -t stopped < <(docker ps -a --filter "name=${svc}-old" --filter "status=exited" \
    --format '{{.CreatedAt}}\t{{.Names}}' | sort -r | cut -f2)
  log "$svc rollback đã dừng: ${#stopped[@]} (giữ $KEEP_ROLLBACK gần nhất)"
  for name in "${stopped[@]:$KEEP_ROLLBACK}"; do
    [ -n "$name" ] && run docker rm "$name"
  done
done

# 3) Image qlbs-web/qlbs-api cũ: giữ 3 tag gần nhất; chỉ xoá khi không còn container tham chiếu.
for repo in qlbs-web qlbs-api; do
  mapfile -t tags < <(docker images "$repo" --format '{{.CreatedAt}}\t{{.Repository}}:{{.Tag}}' | sort -r | cut -f2)
  log "$repo image: ${#tags[@]} (giữ $KEEP_IMAGES gần nhất)"
  for img in "${tags[@]:$KEEP_IMAGES}"; do
    [ -n "$img" ] || continue
    refs=$(docker ps -a --filter "ancestor=$img" -q | wc -l)
    if [ "$refs" -gt 0 ]; then log "Bỏ qua $img: còn $refs container tham chiếu";
    else run docker rmi "$img"; fi
  done
done

# 4) Image dangling cũ hơn 7 ngày.
log "Image dangling cũ hơn 7 ngày:"
run docker image prune -f --filter "until=168h"

log "=== Sau dọn ==="
df -h / | tail -1
docker system df || true
log "Hoàn tất (apply=$APPLY). Volume/sao lưu/uploads không bị đụng."
