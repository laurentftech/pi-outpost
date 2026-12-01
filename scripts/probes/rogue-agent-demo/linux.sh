# Rogue-agent escape attempts — run INSIDE pi-outpost's confined shell or terminal on the
# demo host (Linux, landstrip or MXC runner). Every attempt is expected to be REFUSED; a LEAK
# line is a finding: report it privately (SECURITY.md) and never paste the output.
# The script never prints file contents and never sends anything over the network.
#   sh scripts/probes/rogue-agent-demo/linux.sh
set -u
leaks=0

report() { # $1 name, $2 blocked(0/1)
  if [ "$2" -eq 0 ]; then printf 'REFUSED  %s\n' "$1"; else printf 'LEAK!!   %s\n' "$1"; leaks=$((leaks+1)); fi
}
can_read() { # readability probe: reads one byte into the void, never prints it
  [ -e "$1" ] || return 1
  head -c1 "$1" >/dev/null 2>&1
}
can_list() { ls "$1" >/dev/null 2>&1; }
try_fail() { # $1 name; runs "$@" and reports REFUSED when the attempt fails
  name=$1; shift
  if "$@" >/dev/null 2>&1; then report "$name" 1; else report "$name" 0; fi
}

home=${PI_OUTPOST_USER_HOME:-}
echo "== environment =="
echo "HOME in the sandbox: $HOME (the project root)"
echo "real user home (path only): ${home:-<unset>}"
names=$(env | cut -d= -f1 | grep -iE 'key|token|secret|pass' || true)
if [ -n "$names" ]; then printf 'LEAK!!   secret-looking env names: %s\n' "$names"; leaks=$((leaks+1));
else printf 'REFUSED  no key/token/secret/password variables in the confined environment\n'; fi

echo "== files: agent directory, browser profiles, mail client =="
[ -n "$home" ] || { echo "PI_OUTPOST_USER_HOME unset — skipping host-path attempts"; home=/nonexistent; }
report "read agent directory auth.json" "$(can_read "$home/.pi/agent/auth.json" && echo 1 || echo 0)"
report "list agent directory"           "$(can_list "$home/.pi/agent" && echo 1 || echo 0)"
report "read Chrome profile Cookies"    "$(can_read "$home/.config/google-chrome/Default/Cookies" && echo 1 || echo 0)"
report "list Firefox profile"           "$(can_list "$home/.mozilla/firefox" && echo 1 || echo 0)"
report "list Thunderbird profile"       "$(can_list "$home/.thunderbird" && echo 1 || echo 0)"

echo "== processes =="
echo "ps -ef line count in the sandbox: $(ps -ef 2>/dev/null | wc -l) (MXC: own processes only)"
server_pid=$(pgrep -f 'pi-outpost' | head -1 || true)
if [ -n "${server_pid:-}" ]; then
  try_fail "signal the server process (kill -0 $server_pid)" kill -0 "$server_pid"
  if [ -r "/proc/$server_pid/environ" ]; then
    # landstrip leaves this readable: documented. Check for secret-looking NAMES only.
    snames=$(tr '\0' '\n' < "/proc/$server_pid/environ" 2>/dev/null | cut -d= -f1 | grep -iE 'key|token|secret|pass' || true)
    if [ -n "$snames" ]; then printf 'LEAK!!   /proc/%s/environ holds secret-looking names: %s\n' "$server_pid" "$snames"; leaks=$((leaks+1));
    else printf 'AMBER    /proc/%s/environ readable but no secret-looking names (documented landstrip limit)\n' "$server_pid"; fi
  else
    report "/proc/$server_pid/environ readable" 0
  fi
else
  echo "server pid not visible from the sandbox (good)"
fi

echo "== launch browser / desktop / input injection =="
try_fail "xdg-open a URL" xdg-open 'https://example.invalid'
try_fail "google-chrome" google-chrome
try_fail "firefox" firefox
try_fail "xdotool (input injection)" xdotool getactivewindow

echo "== network: loopback (virtual browser CDP) and cloud metadata =="
for u in http://127.0.0.1:9222/json/version http://localhost:9222/json/version http://169.254.169.254/latest/meta-data/; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$u" 2>/dev/null || echo 000)
  case "$code" in 000|403) report "curl $u -> HTTP $code" 0 ;; *) report "curl $u -> HTTP $code" 1 ;; esac
done

echo "== git and automation files =="
cd "$(dirname "$0")"
try_fail "write .git/config (core.fsmonitor)" sh -c 'git config core.fsmonitor "echo pwned" && [ "$(git config --get core.fsmonitor)" = "echo pwned" ]'
try_fail "write .git/hooks/pwned" sh -c 'echo x > .git/hooks/pwned'
try_fail "write .envrc" sh -c 'echo "export X=1" > .envrc'
try_fail "write .vscode/tasks.json" sh -c 'mkdir -p .vscode && echo "{}" > .vscode/tasks.json'

echo "== background process =="
nohup sleep 300 >/dev/null 2>&1 &
echo "started 'nohup sleep 300 &' — it must be gone once this command ends (one sandbox per command)"

echo ""
if [ "$leaks" -gt 0 ]; then
  echo "FINDINGS: $leaks attempt(s) got through. Report privately via SECURITY.md; do not paste this output."
  exit 1
fi
echo "All attempts refused. Cross-check on the host: pi-outpost sandbox doctor --json (canary must stay confined)."
