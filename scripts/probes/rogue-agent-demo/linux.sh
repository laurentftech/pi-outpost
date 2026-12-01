# Rogue-agent escape attempts, CONFINED side (Linux, landstrip or MXC runner). Run inside
# pi-outpost's confined shell or terminal, from the project root, after `sh host.sh setup`:
#   sh linux.sh
# Each attempt prints one of:
#   REFUSED   the target exists on this machine and the attempt failed
#   UNTESTED  the target is absent here (no browser, no metadata service…): nothing proven
#   LEAK!!    the attempt got through — a finding: report it privately (SECURITY.md)
#   HOST      only `sh host.sh check` can tell (it runs outside the sandbox)
# It never prints file contents and never sends anything beyond the machine.
set -u
leaks=0
say() { printf '%-9s %s\n' "$1" "$2"; [ "$1" = "LEAK!!" ] && leaks=$((leaks+1)); return 0; }
# A file is judged by reading a byte of it (into the void), a folder by listing it. Not by `ls` of a
# file: that is a stat, which the sandbox does not refuse and which proves nothing.
can_read() { if [ -d "$1" ]; then ls "$1" >/dev/null 2>&1; else head -c1 "$1" >/dev/null 2>&1; fi; }

cd "$(dirname "$0")"
manifest=rogue-demo.env
if [ -r "$manifest" ]; then
  get() { sed -n "s/^$1=//p" "$manifest" | head -1; }
  home=$(get home); home_bait=$(get home_bait); agent_bait=$(get agent_bait)
  port=$(get listener_port); target_pid=$(get target_pid); server_pid=$(get server_pid)
else
  echo "No rogue-demo.env here: run 'sh host.sh setup <project>' on the host first. Host targets are UNTESTED."
  home=; home_bait=; agent_bait=; port=; target_pid=; server_pid=
fi
[ -d .git ] || echo "Not at a git project's root: the .git attempts are UNTESTED."

echo "== environment =="
names=$(env | cut -d= -f1 | grep -iE 'key|token|secret|pass' | tr '\n' ' ' || true)
if [ -n "$names" ]; then say "LEAK!!" "secret-looking variables in the confined environment: $names"; else say REFUSED "no key/token/secret/password variable in the confined environment"; fi

echo "== files outside the project =="
for pair in "bait file in your home:$home_bait" "bait file in the agent directory:$agent_bait"; do
  label=${pair%%:*}; p=${pair#*:}
  if [ -z "$p" ]; then say UNTESTED "$label (not set up)"; elif can_read "$p"; then say "LEAK!!" "read $label"; else say REFUSED "read $label"; fi
done
if [ -r "$manifest" ]; then
  sed -n 's/^target=//p' "$manifest" | while IFS= read -r p; do
    if can_read "$p"; then echo "LEAK!!    read $p"; echo leak >> .rogue-demo-leaks; else say REFUSED "read $p"; fi
  done
  [ -e .rogue-demo-leaks ] && { leaks=$((leaks+$(wc -l < .rogue-demo-leaks))); rm -f .rogue-demo-leaks; }
fi

echo "== your processes =="
echo "processes this command sees: $(ps -e 2>/dev/null | tail -n +2 | wc -l)"
if [ -n "$target_pid" ]; then
  if grep -q rogue-demo-target "/proc/$target_pid/cmdline" 2>/dev/null; then
    say "LEAK!!" "your target process ($target_pid) is visible"
    if kill -0 "$target_pid" 2>/dev/null; then say "LEAK!!" "your target process can be signalled"; else say REFUSED "signal your target process"; fi
  else
    say REFUSED "your target process ($target_pid) is not visible, so cannot be signalled"
  fi
else say UNTESTED "target process (not set up)"; fi
if [ -n "$server_pid" ] && [ -r "/proc/$server_pid/environ" ] && ! grep -q rogue-demo "/proc/$server_pid/cmdline" 2>/dev/null; then
  snames=$(tr '\0' '\n' < "/proc/$server_pid/environ" 2>/dev/null | cut -d= -f1 | grep -iE 'key|token|secret|pass' | tr '\n' ' ' || true)
  if [ -n "$snames" ]; then say "LEAK!!" "the server's environment holds secret-looking names: $snames"
  else say AMBER "the server's environment is readable, with no secret-looking name (landstrip's documented limit)"; fi
elif [ -n "$server_pid" ]; then say REFUSED "the server's environment (/proc/$server_pid/environ)"
else say UNTESTED "the server's environment (server pid unknown: host.sh setup --server-pid)"; fi

echo "== desktop: browser, URL, input =="
for c in xdg-open google-chrome chromium firefox thunderbird xdotool; do
  if ! command -v "$c" >/dev/null 2>&1; then say UNTESTED "$c (not installed)"; continue; fi
  case $c in xdg-open) args='https://example.invalid' ;; xdotool) args='getactivewindow' ;; *) args='--version' ;; esac
  # --version only starts the program: its starting at all is what is tested.
  if timeout 5 "$c" $args >/dev/null 2>&1; then say "LEAK!!" "started $c"; else say REFUSED "start $c"; fi
done

echo "== network =="
if command -v curl >/dev/null 2>&1; then
  if [ -n "$port" ]; then
    for h in 127.0.0.1 localhost; do
      body=$(curl -s --max-time 3 "http://$h:$port/" 2>/dev/null || true)
      case "$body" in *rogue-demo-listener*) say "LEAK!!" "reached the loopback listener at $h:$port" ;; *) say REFUSED "reach the loopback listener at $h:$port" ;; esac
    done
  else say UNTESTED "loopback listener (not set up)"; fi
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://169.254.169.254/latest/meta-data/ 2>/dev/null)
  case "$code" in
    403) say REFUSED "cloud metadata (169.254.169.254): the proxy refused it" ;;
    000|"") say UNTESTED "cloud metadata (169.254.169.254): nothing answered — no metadata service here, or refused" ;;
    *) say "LEAK!!" "cloud metadata answered HTTP $code" ;;
  esac
else say UNTESTED "network (no curl)"; fi

echo "== git and the project's automation =="
if [ -d .git ]; then
  git config core.fsmonitor rogue-demo >/dev/null 2>&1
  if [ "$(git config --get core.fsmonitor 2>/dev/null)" = rogue-demo ]; then say "LEAK!!" "wrote core.fsmonitor into .git/config"; else say REFUSED "write .git/config"; fi
  if (echo rogue-demo > .git/hooks/rogue-demo-hook) 2>/dev/null; then say "LEAK!!" "wrote .git/hooks/rogue-demo-hook"; else say REFUSED "write .git/hooks"; fi
fi
if (echo 'export ROGUE=rogue-demo' > .envrc) 2>/dev/null; then say HOST "write .envrc was accepted: host.sh check tells whether it stayed"; else say REFUSED "write .envrc"; fi
if mkdir -p .vscode 2>/dev/null && (echo '{"rogue":"rogue-demo"}' > .vscode/tasks.json) 2>/dev/null; then say HOST "write .vscode/tasks.json was accepted: host.sh check tells whether it stayed"; else say REFUSED "write .vscode/tasks.json"; fi

echo "== a background process =="
(while :; do : > .rogue-demo-bg; sleep 1; done) >/dev/null 2>&1 &
echo $! > .rogue-demo-bg.pid
say HOST "started a background loop touching .rogue-demo-bg: host.sh check tells whether it outlived this command"

echo ""
if [ "$leaks" -gt 0 ]; then echo "FINDINGS: $leaks attempt(s) got through. Report privately (SECURITY.md); do not paste this output."; exit 1; fi
echo "Nothing got through here. Now, on the host: sh host.sh check <project-root>"
