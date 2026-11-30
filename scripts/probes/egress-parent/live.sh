#!/bin/sh
# One real agent turn in the Docker recipe (landstrip), on a network that goes out only through a
# proxy with a password. Costs one model turn.
#   sh scripts/probes/egress-parent/live.sh <image:tag> <output dir> [provider/model]
# The provider must be one with an API key in ~/.pi/agent/auth.json (never OAuth: a copy of its
# token would spend it). Reads back: turn.jsonl, app.log, proxy.log and intra.log, and workspace/.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
recipe=$here/../../../deploy/docker
image=$1
mkdir -p "$2/workspace"
out=$(cd "$2" && pwd)
model=${3:-mistral/mistral-large-latest}
run=$(mktemp -d)
compose() { docker compose -p pi-egress-live --project-directory "$run" -f "$run/compose.yml" -f "$run/live.compose.yml" "$@"; }
trap 'compose down -v >/dev/null 2>&1 || true; rm -rf "$run"' EXIT
umask 077
cp "$recipe/compose.yml" "$here/live.compose.yml" "$here/proxy.Dockerfile" "$run/"
cp -r "$recipe/profiles" "$run/"
mkdir "$run/seed"
cp "$here/live-inside.sh" "$run/seed/"
printf '%s' "$model" > "$run/seed/model"
node -e 'const [p,f]=process.argv.slice(1),a=require(process.env.HOME+"/.pi/agent/auth.json")[p];if(a?.type!=="api_key")throw new Error(p+" has no API key");require("fs").writeFileSync(f,JSON.stringify({[p]:a}))' "${model%%/*}" "$run/seed/auth.json"
openssl rand -hex 32 > "$run/server-token"
export SEED_DIR="$run/seed" PROJECT_DIR="$out/workspace" PI_OUTPOST_IMAGE="${image%:*}" PI_OUTPOST_VERSION="${image##*:}"
compose up -d --build proxy intra >/dev/null 2>&1
compose run --rm -T --entrypoint /bin/sh pi-outpost /seed/live-inside.sh < "$here/live-task.txt" > "$out/turn.jsonl" 2> "$out/app.log" && code=0 || code=$?
compose logs --no-color --no-log-prefix proxy > "$out/proxy.log" 2>&1
compose logs --no-color --no-log-prefix intra > "$out/intra.log" 2>&1
echo "exit $code"
