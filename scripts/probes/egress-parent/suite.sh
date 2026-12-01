#!/bin/sh
# The landstrip network suite on Linux, under the Docker recipe's seccomp profile, with no
# capability and no root:   sh scripts/probes/egress-parent/suite.sh
set -eu
root=$(git rev-parse --show-toplevel)
cd "$root"
context=$(mktemp -d)
trap 'rm -rf "$context"' EXIT
git ls-files -z | tar --null -T - -cf - | tar -xf - -C "$context"
docker build -q -f scripts/probes/egress-parent/suite.Dockerfile -t pi-outpost-egress-suite "$context"
docker run --rm --init --cap-drop ALL --security-opt no-new-privileges:true \
  --security-opt "seccomp=$root/deploy/docker/profiles/seccomp-landstrip.json" \
  --security-opt "apparmor=${LANDSTRIP_APPARMOR_PROFILE:-unconfined}" --security-opt systempaths=unconfined \
  pi-outpost-egress-suite
