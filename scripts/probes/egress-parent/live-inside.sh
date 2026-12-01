# In the container, as its entrypoint does, then one agent turn instead of the server.
set -eu
umask 077
node /opt/pi-outpost-docker/bootstrap.mjs >&2
cp /seed/auth.json /data/agent/auth.json
node -e 'const f="/data/config.json",fs=require("fs"),c=JSON.parse(fs.readFileSync(f));c.sandbox.allowedHosts=["pypi.org","files.pythonhosted.org","registry.npmjs.org","*.corp.example"];c.workspaceLock=false;fs.writeFileSync(f,JSON.stringify(c))'
echo "--- direct way out (must fail):" >&2
curl -sS --noproxy '*' --max-time 5 -o /dev/null https://pypi.org/ >&2 || echo "none" >&2
exec pi-outpost -p - --config /data/config.json --model "$(cat /seed/model)" --json
