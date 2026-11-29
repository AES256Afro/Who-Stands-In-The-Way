#!/usr/bin/env python3
"""Medicare for All Tracker (https://medicare4alltracker.com): its Yes/No on Medicare for All for every Democrat
in Congress and the independents who caucus with them. One request for the home page, which embeds the whole
member list. Matched to our people by bioguide ID (from the portrait file name), else state, chamber and name.
Writes data/raw/research/m4atracker.json; build_seed.py applies it (its Yes counts as support, cited)."""
import datetime, json, pathlib, re, subprocess, unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "raw" / "research" / "m4atracker.json"

page = subprocess.run(["curl", "-sfL", "-A", "who-stands-in-the-way/1.0", "https://medicare4alltracker.com/"],
                      capture_output=True, check=True).stdout.decode("utf-8", "ignore").replace('\\"', '"')
rows = {}
for o in re.findall(r'\{"slug":"[^{}]*?"stance":"[A-Z_]+"[^{}]*\}', page):
    try:
        d = json.loads(o)
    except ValueError:
        continue
    rows.setdefault(d["slug"], {}).update(d)

seed = json.load(open(ROOT / "seed" / "seed.json"))
pol = {p["id"]: p for p in seed["politicians"] if p.get("chamber") in ("house", "senate") and p.get("status") != "former"}
norm = lambda t: re.sub(r"[^a-z]", "", unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower())


def match(r):
    m = re.search(r"/portraits/([A-Z]\d{6})\.", r.get("photo") or "")
    if m and m.group(1) in pol:
        return m.group(1)
    ch = (r.get("chamber") or "").lower()
    c = [p for p in pol.values() if p["state"] == r.get("state") and p["chamber"] == ch and norm(p.get("last") or p["name"].split()[-1]) in norm(r["name"])]
    if len(c) > 1:
        c = [p for p in c if norm(p["name"]) == norm(r["name"])]
    return c[0]["id"] if len(c) == 1 else None


members = []
for r in rows.values():
    members.append({"slug": r["slug"], "name": r["name"], "chamber": (r.get("chamber") or "").lower(), "state": r.get("state"),
                    "seat": r.get("seat"), "stance": r["stance"], "independent": r.get("independent"), "politician_id": match(r)})
json.dump({"checked": datetime.date.today().isoformat(), "source": "https://medicare4alltracker.com/", "members": members},
          open(OUT, "w"), indent=0)
print("members", len(members), "matched", sum(1 for m in members if m["politician_id"]),
      "yes", sum(1 for m in members if m["stance"] == "YES"))
for m in members:
    if not m["politician_id"]:
        print("  unmatched:", m["name"], m["state"], m["seat"])
