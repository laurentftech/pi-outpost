import re

def _value(raw):
    if raw.startswith('"'):
        end = raw.find('"', 1)
        return raw[1:end], raw[end + 1:]
    if " #" in raw:
        raw, rest = raw.split(" #", 1)
        rest = "#" + rest
    else:
        rest = ""
    raw = raw.strip()
    low = raw.lower()
    if low == "true":
        return True, rest
    if low == "false":
        return False, rest
    if re.fullmatch(r"-?\d+", raw):
        return int(raw), rest
    if re.fullmatch(r"-?\d+\.\d+", raw):
        return float(raw), rest
    return raw, rest

def parse_config(text):
    out = {}
    section = None
    for number, line in enumerate(text.split("\n"), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        m = re.fullmatch(r"\[([^\]]+)\]", line)
        if m:
            section = m.group(1).strip()
            continue
        if "=" not in line:
            raise ValueError(f"line {number}: not a setting")
        key, raw = line.split("=", 1)
        key = key.strip()
        if not key:
            raise ValueError(f"line {number}: no key")
        value, _ = _value(raw.strip())
        full = f"{section}.{key}" if section else key
        if full in out:
            raise ValueError(f"duplicate key {full}")
        out[full] = value
    return out
