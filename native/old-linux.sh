#!/usr/bin/env bash
# The release's Linux archive on distributions older than the machine that compiled it: a program needs a C
# library at least as recent as the one it was linked with. It must start there and serve its page.
#
#   native/old-linux.sh <archive.tar.gz> [image...]
set -euo pipefail
archive=$1; shift
[ $# -gt 0 ] || set -- debian:11 rockylinux:8
work=$(mktemp -d)
trap 'docker rm -f pi-old-linux > /dev/null 2>&1 || true; rm -rf "$work"' EXIT
tar -xzf "$archive" -C "$work"
program=$(ls "$work"/*/pi-outpost)
version=$(basename "$(dirname "$program")" | sed 's/^pi-outpost-//; s/-linux-x64$//')
for image in "$@"; do
  docker run -d --name pi-old-linux -p 127.0.0.1:4390:4390 -v "$(dirname "$program"):/app:ro" "$image" sh -c '
    mkdir -p /tmp/project && cd /tmp/project
    echo "{\"cwd\":\".\",\"host\":\"0.0.0.0\",\"port\":4390,\"agentDir\":\"agent\",\"updateCheck\":false,\"sandbox\":{\"root\":\".\",\"allowBash\":false}}" > pi-outpost.config.json
    exec /app/pi-outpost --no-open' > /dev/null
  page=""
  for _ in $(seq 60); do
    # Its address asks for a token; the page itself does not.
    page=$(curl -fsS http://127.0.0.1:4390/ 2> /dev/null) && break
    [ "$(docker inspect -f '{{.State.Running}}' pi-old-linux)" = true ] || break
    sleep 1
  done
  if ! grep -q '<div id="root"' <<< "$page"; then
    echo "::error::the program does not serve its page on $image"
    docker logs pi-old-linux 2>&1 | tail -20
    exit 1
  fi
  [ "$(docker exec pi-old-linux /app/pi-outpost --version)" = "$version" ]
  echo "[old-linux] ✓ $image: $(docker exec pi-old-linux sh -c 'ldd --version 2>&1 | head -1')"
  docker rm -f pi-old-linux > /dev/null
done
