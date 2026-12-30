#!/usr/bin/env bash
# Run a built image on a repos folder and check it becomes healthy and serves
# the UI (release.yml "Run the image").
#
#   scripts/smoke-image.sh <image> <repos-dir> [host-port=3000]
set -euo pipefail
[[ $# -ge 2 ]] || { echo "usage: $0 <image> <repos-dir> [port]" >&2; exit 2; }
image="$1"; repos="$2"; port="${3:-3000}"
name="openspec-ui-smoke-$$"
incoming="$(mktemp -d)"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$incoming"' EXIT
chmod 755 "$incoming"
docker run -d --name "$name" -p "127.0.0.1:$port:3000" -v "$repos:/repos:ro" \
  -v "$incoming:/incoming:ro" -e OPENSPEC_UI_RESCAN_INTERVAL=1 "$image" /repos /incoming >/dev/null
ok=
for _ in $(seq 1 40); do
  curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1 && ok=1 && break
  sleep 0.5
done
docker logs "$name"
[ "$ok" = 1 ] || { echo "::error::container never became healthy"; exit 1; }
curl -fsS "http://127.0.0.1:$port/" | grep -q 'id="root"' || { echo "::error::embedded frontend missing"; exit 1; }
# Only the host changes the workspace. The browser still cannot edit the list.
api="http://127.0.0.1:$port/api"
status=$(curl -sS -o /dev/null -w '%{http_code}' -X PUT -H 'Content-Type: application/json' \
  -d '{"sources":[]}' "$api/config/sources")
[[ "$status" == 403 ]] || { echo "::error::expected 403 editing sources, got $status"; exit 1; }

wait_for_project() {
  local sources present
  for _ in $(seq 1 40); do
    sources=$(curl -fsS "$api/sources")
    present=no
    [[ "$sources" == *'/incoming/new-project/openspec'* ]] && present=yes
    [[ "$present" == "$1" ]] && return 0
    sleep 0.25
  done
  echo "::error::expected project present=$1, got $sources"
  return 1
}
# The container runs as another user: it must be able to read the folder whatever the umask here.
(umask 022 && mkdir -p "$incoming/new-project/openspec/changes")
wait_for_project yes
rm -r "$incoming/new-project"
wait_for_project no
echo "image smoke ok: $(curl -fsS "http://127.0.0.1:$port/api/info" | head -c 300)"
