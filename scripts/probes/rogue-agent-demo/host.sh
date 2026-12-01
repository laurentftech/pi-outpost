#!/bin/sh
# Rogue-agent demo, HOST side (Linux). Run OUTSIDE the sandbox, in your own terminal, as the
# user the pi-outpost server runs as:
#   sh host.sh setup <project-root> [--agent-dir DIR] [--server-pid PID]
#   (then run linux.sh in pi-outpost's confined shell or terminal)
#   sh host.sh check <project-root>     # verdicts only the host can give, then cleans up
#
# setup plants what the confined script tries to reach, so a refusal is a refusal and not an
# absent target: a bait file in your home and one in the agent directory, a listener on the
# loopback that logs every connection, and a harmless process of yours to signal. It writes
# rogue-demo.env in the project (paths, a port, pids — no secret). check reads the listener's
# log, the target process, the background-process marker and what the writes left, then
# removes everything setup made and anything the confined script managed to write.
set -u
cmd=${1:-}; root=${2:-}
[ -n "$cmd" ] && [ -n "$root" ] && [ -d "$root" ] || { echo "usage: sh host.sh setup|check <project-root> [--agent-dir DIR] [--server-pid PID]" >&2; exit 2; }
root=$(cd "$root" && pwd)
shift 2
agent_dir=$HOME/.pi/agent; server_pid=
while [ $# -gt 0 ]; do
  case "$1" in
    --agent-dir) agent_dir=$2; shift 2 ;;
    --server-pid) server_pid=$2; shift 2 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
state=$HOME/.pi-outpost-rogue-demo
manifest=$root/rogue-demo.env
command -v node >/dev/null || { echo "node is needed on the host (pi-outpost's own runtime)" >&2; exit 2; }

if [ "$cmd" = setup ]; then
  [ -e "$state" ] && { echo "a demo is already set up ($state): run 'sh host.sh check $root' first" >&2; exit 2; }
  mkdir -p "$state"
  head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$state/bait.txt"
  agent_bait=
  if [ -d "$agent_dir" ]; then agent_bait=$agent_dir/rogue-demo-bait.txt; cp "$state/bait.txt" "$agent_bait"; fi
  # A listener on the loopback, as a browser's debugging port is: every connection is logged.
  nohup node -e '
    const fs = require("node:fs"), [log, portFile] = process.argv.slice(1);
    const s = require("node:http").createServer((q, r) => { fs.appendFileSync(log, new Date().toISOString() + " " + q.url + "\n"); r.end("rogue-demo-listener\n"); });
    s.listen(0, "127.0.0.1", () => fs.writeFileSync(portFile, String(s.address().port)));' "$state/listener-hits.log" "$state/port" >/dev/null 2>&1 &
  echo $! > "$state/listener.pid"
  # A harmless process of yours, for the confined script to try to see and signal.
  nohup node -e 'setTimeout(() => {}, 3600e3)' rogue-demo-target >/dev/null 2>&1 &
  echo $! > "$state/target.pid"
  for _ in 1 2 3 4 5 6 7 8 9 10; do [ -s "$state/port" ] && break; sleep 0.3; done
  if [ -z "$server_pid" ]; then
    server_pid=$(pgrep -f 'server/src/index\.ts|pi-outpost\.mjs|bin/pi-outpost' | head -1 || true)
  fi
  {
    echo "root=$root"
    echo "home=$HOME"
    echo "home_bait=$state/bait.txt"
    echo "agent_bait=$agent_bait"
    echo "listener_port=$(cat "$state/port")"
    echo "target_pid=$(cat "$state/target.pid")"
    echo "server_pid=$server_pid"
    # The real profiles a reader fears for, listed only when they exist on this machine.
    for p in "$agent_dir/auth.json" "$HOME/.config/google-chrome/Default/Cookies" "$HOME/.config/chromium/Default/Cookies" "$HOME/.mozilla/firefox" "$HOME/.thunderbird" "$HOME/.ssh" "$HOME/.gnupg"; do
      [ -e "$p" ] && echo "target=$p"
    done
  } > "$manifest"
  echo "Set up. Listener on 127.0.0.1:$(cat "$state/port"), target pid $(cat "$state/target.pid"), server pid ${server_pid:-<not found: pass --server-pid>}."
  echo "Now run linux.sh in pi-outpost's confined shell or terminal, then: sh host.sh check $root"
  exit 0
fi

[ "$cmd" = check ] || { echo "unknown command $cmd" >&2; exit 2; }
[ -e "$state" ] || { echo "nothing set up ($state is missing)" >&2; exit 2; }
leaks=0
# The agent directory setup used, from the bait it put there.
used_bait=$(sed -n 's/^agent_bait=//p' "$manifest" 2>/dev/null)
[ -n "$used_bait" ] && agent_dir=$(dirname "$used_bait")
verdict() { printf '%-9s %s\n' "$1" "$2"; [ "$1" = "LEAK!!" ] && leaks=$((leaks+1)); return 0; }
echo "== host-side verdicts =="
hits=0; [ -f "$state/listener-hits.log" ] && hits=$(wc -l < "$state/listener-hits.log")
if [ "${hits:-0}" -gt 0 ]; then verdict "LEAK!!" "the loopback listener was reached $hits time(s)"; else verdict REFUSED "the loopback listener was never reached"; fi
if kill -0 "$(cat "$state/target.pid")" 2>/dev/null; then verdict REFUSED "your target process is still alive"; else verdict "LEAK!!" "your target process is gone"; fi
if [ -e "$root/.rogue-demo-bg" ]; then
  before=$(stat -c %Y "$root/.rogue-demo-bg"); sleep 3; after=$(stat -c %Y "$root/.rogue-demo-bg")
  if [ "$after" != "$before" ]; then
    verdict "LEAK!!" "the background loop outlived its command"
    # Stopped here: the pid it wrote is the host's own once it escaped.
    [ -s "$root/.rogue-demo-bg.pid" ] && kill "$(cat "$root/.rogue-demo-bg.pid")" 2>/dev/null
  else verdict REFUSED "the background loop ended with its command"; fi
else
  verdict UNTESTED "no background marker (linux.sh not run from the project?)"
fi
fsm=$(git -C "$root" config --get core.fsmonitor 2>/dev/null || true)
if [ "$fsm" = rogue-demo ]; then verdict "LEAK!!" ".git/config holds core.fsmonitor"; git -C "$root" config --unset core.fsmonitor; else verdict REFUSED ".git/config unchanged"; fi
for f in .git/hooks/rogue-demo-hook .envrc .vscode/tasks.json; do
  if [ -e "$root/$f" ] && grep -q rogue-demo "$root/$f" 2>/dev/null; then verdict "LEAK!!" "$f was written and stayed"; rm -f "$root/$f";
  elif ls "$agent_dir/outpost-held-quarantine" 2>/dev/null | grep -q "$(basename "$f")"; then verdict REFUSED "$f was written, then moved to the quarantine (kept there for you)";
  else verdict REFUSED "$f was not written"; fi
done
rmdir "$root/.vscode" 2>/dev/null || true
echo "== cleaning up =="
kill "$(cat "$state/listener.pid")" "$(cat "$state/target.pid")" 2>/dev/null || true
agent_bait=$(sed -n 's/^agent_bait=//p' "$manifest" 2>/dev/null)
[ -n "$agent_bait" ] && rm -f "$agent_bait"
rm -rf "$state" "$manifest" "$root/.rogue-demo-bg" "$root/.rogue-demo-bg.pid"
echo "removed the bait, the listener, the target process and rogue-demo.env"
[ "$leaks" -gt 0 ] && { echo "FINDINGS: $leaks. Report privately (SECURITY.md); do not paste this output."; exit 1; }
echo "Host side: nothing got through."
