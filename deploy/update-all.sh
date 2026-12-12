#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/.env"
  set +a
fi

CMD="${1:-}"
if [ -z "$CMD" ]; then
  echo "用法：$0 {init|monthly|aux|map|web|upgrade} [額外參數...]" >&2
  exit 2
fi
shift

notify_failure() {
  local code="${1:-1}" py="" record
  [ "$code" -eq 0 ] && return 0
  record="$(date -u +%FT%TZ) ExitPulse task=${CMD} exit=${code}"
  printf '%s\n' "$record" >&2
  (umask 077; mkdir -p "$ROOT/data" && printf '%s\n' "$record" >> "$ROOT/data/alerts.log") || true
  if [ -x "$ROOT/.venv/bin/python" ]; then
    py="$ROOT/.venv/bin/python"
  elif command -v python3 >/dev/null 2>&1; then
    py="python3"
  elif command -v python >/dev/null 2>&1; then
    py="python"
  fi
  if [ -n "$py" ] && [ -f "$ROOT/tools/notify.py" ]; then
    "$py" "$ROOT/tools/notify.py" --title "ExitPulse 自動任務失敗（${CMD}）" --message "$record" >/dev/null 2>&1 || true
  fi
}
on_exit() {
  local code=$?
  trap - EXIT
  if [ "$code" -ne 0 ]; then
    case "$CMD" in init|monthly|aux|map|web|upgrade) notify_failure "$code" || true ;; esac
  fi
  exit "$code"
}
trap on_exit EXIT

RELEASES="${EXITPULSE_WEB_RELEASES:-/srv/exitpulse/releases}"
if [ -z "${EXITPULSE_DEFAULT_JSON:-}" ] && [ -d "$RELEASES/current/od" ]; then
  export EXITPULSE_DEFAULT_JSON="$RELEASES/current/od/default.json"
fi
if [ -z "${EXITPULSE_METRO_SYNC_DIR:-}" ] && [ -d "$RELEASES/current/metro" ]; then
  export EXITPULSE_METRO_SYNC_DIR="$RELEASES/current/metro"
fi

node_major() {
  if ! command -v node >/dev/null 2>&1; then
    echo 0
    return
  fi
  node -p "parseInt(process.versions.node.split('.')[0], 10)" 2>/dev/null || echo 0
}

sync_release() {
  if [[ ! -v SSH_ORIGINAL_COMMAND ]]; then
    git pull --ff-only
    return
  fi
  local tag sha
  if [[ ! "$SSH_ORIGINAL_COMMAND" =~ ^release\ (v[0-9]+\.[0-9]+\.[0-9]+)\ ([0-9a-f]{40})$ ]]; then
    echo "發布參數不完整。" >&2
    return 1
  fi
  tag="${BASH_REMATCH[1]}"
  sha="${BASH_REMATCH[2]}"
  git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main "+refs/tags/$tag:refs/exitpulse/release-candidate"
  if [[ "$(git rev-parse "refs/exitpulse/release-candidate^{commit}")" != "$sha" ||
        "$(git rev-parse origin/main)" != "$sha" ||
        "$(git branch --show-current)" != main || -n "$(git status --porcelain --untracked-files=no)" ]]; then
    echo "部署提交、分支或工作樹不符，停止升級。" >&2
    return 1
  fi
  git merge --ff-only "$sha"
  test "$(git rev-parse HEAD)" = "$sha"
  git update-ref "refs/tags/$tag" "$(git rev-parse refs/exitpulse/release-candidate)"
}

build_and_publish_web() {
  local need_sudo=""
  local release
  release="$(date +%Y%m%d-%H%M%S)-$$"
  if [ "$(node_major)" -ge 22 ] && command -v npm >/dev/null 2>&1; then
    (cd "$ROOT/apps/web" && npm ci && npm run build)
  elif command -v docker >/dev/null 2>&1; then
    docker run --rm -v "$ROOT/apps/web:/work" -w /work node:22-alpine sh -c "npm ci && npm run build"
  else
    echo "錯誤：建置前端需要 Node.js 22+ 或 Docker。" >&2
    exit 1
  fi
  if [ ! -w "$(dirname "$RELEASES")" ] && [ ! -w "$RELEASES" ]; then
    if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
      need_sudo="sudo"
    fi
  fi
  $need_sudo mkdir -p "$RELEASES"
  $need_sudo mkdir "${RELEASES}/${release}"
  $need_sudo cp -r "$ROOT/apps/web/dist/web/browser/." "${RELEASES}/${release}/"
  local current="$RELEASES/current" next="$RELEASES/$release" asset
  if [ -f "$current/od/default.json" ]; then
    $need_sudo cp "$current/od/default.json" "$next/od/default.json"
  fi
  # 清單只列這次建置產生的檔案，避免舊資源隨每次發布累積。
  find "$next" -maxdepth 1 -type f -printf '%f\n' | $need_sudo tee "$next/.built-assets" >/dev/null
  if [ -d "$current" ]; then
    if [ -f "$current/.built-assets" ]; then
      cat "$current/.built-assets"
    else
      find -H "$current" -maxdepth 1 -type f -printf '%f\n'
    fi | while IFS= read -r asset; do
      if [[ "$asset" =~ ^[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(js|css)$ && ! -e "$next/$asset" ]]; then
        $need_sudo cp "$current/$asset" "$next/$asset"
      fi
    done
  fi
  $need_sudo chmod -R a+rX "${RELEASES}/${release}"
  $need_sudo ln -s "$release" "$RELEASES/.next-$$"
  $need_sudo mv -Tf "$RELEASES/.next-$$" "$current"
  echo "已發布前端版本：${RELEASES}/${release}"
}

if [ "$CMD" = "map" ]; then
  node "$ROOT/tools/fetch-metro-osm.mjs" "$@"
  exit 0
fi
if [ "$CMD" = "web" ]; then
  build_and_publish_web
  exit 0
fi

PY_BIN=""
if [ -x "$ROOT/.venv/bin/python" ]; then
  PY_BIN="$ROOT/.venv/bin/python"
elif command -v python3 >/dev/null 2>&1; then
  PY_BIN="python3"
elif command -v python >/dev/null 2>&1; then
  PY_BIN="python"
fi

COMPOSE_FILE="$ROOT/deploy/docker-compose.prod.yml"
USE_DOCKER=0
if command -v docker >/dev/null 2>&1 && [ -f "$COMPOSE_FILE" ] && [ -f "$ROOT/.env" ]; then
  if docker compose --env-file "$ROOT/.env" -f "$COMPOSE_FILE" ps -q db 2>/dev/null | grep -q .; then
    USE_DOCKER=1
  fi
fi

run_py() {
  if [ "$USE_DOCKER" -eq 1 ]; then
    mkdir -p "$ROOT/data"
    docker compose --env-file "$ROOT/.env" -f "$COMPOSE_FILE" run --rm --no-deps --user root --cap-add DAC_OVERRIDE --cap-add CHOWN --cap-add FOWNER \
      -v "$ROOT/data:/app/data" \
      -v "$RELEASES:/srv/web" \
      -e "EXITPULSE_DATABASE_URL=postgresql://${POSTGRES_USER:-exitpulse}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB:-exitpulse}" \
      -e "EXITPULSE_DEFAULT_JSON=/srv/web/current/od/default.json" \
      -e "EXITPULSE_API_URL=${EXITPULSE_API_URL:-http://api:5011}" \
      api python -u "$@"
  elif [ -n "$PY_BIN" ]; then
    "$PY_BIN" -u "$@"
  else
    echo "找不到可用的 Docker db 容器或 Python 執行環境。" >&2
    exit 1
  fi
}

case "$CMD" in
  init)
    run_py tools/setup.py --jobs 1 "$@"
    ;;
  monthly)
    run_py tools/update_monthly.py "$@"
    ;;
  aux)
    run_py tools/update_auxiliary.py "$@"
    ;;
  upgrade)
    sync_release
    if command -v docker >/dev/null 2>&1 && [ -f "$COMPOSE_FILE" ] && [ -f "$ROOT/.env" ]; then
      docker compose --env-file "$ROOT/.env" -f "$COMPOSE_FILE" up -d --build --wait api web
      PORT="${EXITPULSE_WEB_PORT:-5080}"
      if command -v curl >/dev/null 2>&1; then
        curl -fsS "http://127.0.0.1:${PORT}/ready" >/dev/null
        echo "服務就緒檢查通過（:${PORT}）。"
      fi
    fi
    build_and_publish_web
    ;;
  *)
    echo "不支援的子命令：$CMD（可用：init、monthly、aux、map、web、upgrade）" >&2
    exit 2
    ;;
esac
