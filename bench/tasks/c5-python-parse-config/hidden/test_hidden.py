import sys
from config_parser import parse_config

failures = []

def check(label, got, expected):
    if got != expected or type(got) is not type(expected):
        failures.append(f"{label}: got {got!r}, expected {expected!r}")

def raises(label, text, fragment):
    try:
        parse_config(text)
    except ValueError as error:
        if fragment not in str(error):
            failures.append(f"{label}: ValueError {error!r} does not mention {fragment!r}")
        return
    except Exception as error:  # noqa: BLE001
        failures.append(f"{label}: raised {type(error).__name__}, expected ValueError")
        return
    failures.append(f"{label}: no error")

check("empty", parse_config(""), {})
check("types", parse_config("a = TRUE\nb=false\nc = -7\nd = 3.5\ne = -0.25\nf = hello world"),
      {"a": True, "b": False, "c": -7, "d": 3.5, "e": -0.25, "f": "hello world"})
check("comments", parse_config("# head\n\n  # indented\nx = 1 # one\n"), {"x": 1})
check("quoted", parse_config('title = "Rapport #3"\nempty = ""'), {"title": "Rapport #3", "empty": ""})
check("quoted then comment", parse_config('t = "a b" # c'), {"t": "a b"})
check("sections", parse_config("top = 1\n[db]\nhost = db1\nport = 5432\n[cache]\nport = 6379"),
      {"top": 1, "db.host": "db1", "db.port": 5432, "cache.port": 6379})
check("spaces", parse_config("   key   =   value with  spaces   "), {"key": "value with  spaces"})
check("crlf", parse_config("a = 1\r\nb = 2\r\n"), {"a": 1, "b": 2})
check("version is text", parse_config("v = 1.2.3"), {"v": "1.2.3"})
raises("duplicate", "a = 1\nb = 2\na = 3", "a")
raises("duplicate in section", "[s]\nk = 1\nk = 2", "k")
raises("bad line", "a = 1\nthis is wrong\n", "2")
check("same key, other section", parse_config("[a]\nk = 1\n[b]\nk = 2"), {"a.k": 1, "b.k": 2})

if failures:
    print("\n".join(failures))
    sys.exit(1)
print("all hidden tests passed")
