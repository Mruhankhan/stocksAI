"""Temporary parity comparison helper (deleted before the final commit)."""
import json
import sys
from pathlib import Path

js = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
py = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
print("js trades", len(js["trades"]), "py trades", len(py["trades"]))
ok = True
if len(js["trades"]) != len(py["trades"]):
    ok = False
    print("TRADE COUNT MISMATCH")
for index, (left, right) in enumerate(zip(js["trades"], py["trades"])):
    for key in left:
        a, b = left[key], right[key]
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            if abs(a - b) > 1e-9 * max(1, abs(a)):
                ok = False
                print("trade diff", index, key, a, b)
        elif a != b:
            ok = False
            print("trade diff", index, key, a, b)
for index, (a, b) in enumerate(zip(js["equity"], py["equity"])):
    if abs(a - b) > 1e-8 * max(1, abs(a)):
        ok = False
        print("equity diff", index, a, b)
for key in js["metrics"]:
    a, b = js["metrics"][key], py["metrics"][key]
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if abs(a - b) > 1e-9 * max(1, abs(a)):
            ok = False
            print("metric diff", key, a, b)
    elif a != b:
        ok = False
        print("metric diff", key, a, b)
print("js reasons", [trade["exitReason"] for trade in js["trades"]])
print("py reasons", [trade["exitReason"] for trade in py["trades"]])
print("PARITY OK" if ok else "PARITY FAILED")
