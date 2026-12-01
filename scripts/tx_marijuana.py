#!/usr/bin/env python3
"""Texas marijuana pathway page data: public/texas/marijuana.json (page: src/client/txmj.js, #/texas/marijuana).

Inputs, all under data/raw/research/marijuana/ (git-ignored like the rest of data/raw):
  pathway.json   what the governor-elect and lieutenant governor-elect proposed, the legal routes, current law, events, polls
  votes.json     record votes (names as printed in the journals) and bill authors from Texas Legislature Online
  lobby.json     interest groups' positions and legislators' own statements, each with a source link
  overrides.json optional hand fixes: {"names": {"<vote key or '*'>": {"Printed name": "OS-id or ''"}}, "statements": [...], "drop_statements": [url, ...]}
  tec_lobby_agg.json  from scripts/tx_lobby_scan.py (Texas Ethics Commission money by donor group)
Plus seed/seed.json (the 2027 roster) and Open States people files (who sat in which chamber when).

Ratings use votes, bills and the member's own words only. Party is never used to rate anyone.
Run:  python3 scripts/tx_lobby_scan.py && .venv/bin/python scripts/tx_marijuana.py
"""
import collections, datetime, glob, json, pathlib, re, sys, unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
DIR = RAW / "research" / "marijuana"
OUT = ROOT / "public" / "texas" / "marijuana.json"
TODAY = datetime.date.today().isoformat()
URL = re.compile(r"^https?://")
BANNED = re.compile(r"opensecrets\.org|followthemoney\.org|medicare4alltracker\.com|wikipedia\.org", re.I)


def slug(s):
    return re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()).strip()


def load(name, default=None):
    f = DIR / name
    if not f.exists():
        if default is None:
            sys.exit(f"missing {f}")
        return default
    return json.loads(f.read_text(encoding="utf-8"))


def ok(u):
    return bool(u) and bool(URL.match(u)) and not BANNED.search(u)


def linked(items, key="source_url"):
    return [x for x in items or [] if isinstance(x, dict) and ok(x.get(key))]


# ---------------------------------------------------------------- roster
seed = json.load(open(ROOT / "seed" / "seed.json", encoding="utf-8"))
members = [p for p in seed["politicians"] if p.get("state") == "TX" and p.get("chamber") in ("state_lower", "state_upper") and p.get("status") != "departing"]
by_id = {p["id"]: p for p in members}

# Everyone who has sat in the Legislature, with dates, so a printed surname resolves against the chamber as it was that day.
def yaml_people():
    import yaml  # in .venv (run with .venv/bin/python, like zip_lookup.py)
    out = []
    for f in glob.glob(str(RAW / "openstates" / "people-main" / "data" / "tx" / "*" / "*.yml")):
        if "/legislature/" not in f and "/retired/" not in f:
            continue
        d = yaml.safe_load(open(f, encoding="utf-8"))
        roles = [(r["type"], str(r.get("start_date") or "0000"), str(r.get("end_date") or "9999"), str(r.get("district", "")))
                 for r in d.get("roles") or [] if r.get("type") in ("upper", "lower")]
        out.append({"id": "OS-" + d["id"].split("/")[-1], "name": d["name"], "given": d.get("given_name", ""), "family": d.get("family_name", ""),
                    "roles": roles, "other": [o["name"] for o in d.get("other_names") or []]})
    return out


everyone = yaml_people()
# Members-elect who served before under an Open States id (a House member moving to the Senate): their old votes follow them.
_os = collections.defaultdict(list)
for x in everyone:
    _os[slug(x["name"])].append(x["id"])
SAME = {ids[0]: p["id"] for p in members if not p["id"].startswith("OS-") for ids in [_os.get(slug(p["name"]), [])] if len(ids) == 1}
by_id.update({os_id: by_id[rid] for os_id, rid in SAME.items()})
roster_people = [{"id": p["id"], "name": p["name"], "given": p.get("first", ""), "family": p.get("last", ""), "other": [], "roles": []} for p in members]
SPEAKER = {"89": "Dustin Burrows", "88": "Dade Phelan", "87": "Dade Phelan", "86": "Dennis Bonnen"}
SENATE_OF = {"hinojosa of hidalgo": "Juan Hinojosa", "hinojosa of nueces": "Adam Hinojosa"}
# Surnames the journals print bare although two people in our files could fit (missing end dates, married names).
ALIAS = {("house", "wilson"): "Terry Wilson", ("house", "hernandez"): "Ana Hernandez", ("house", "fairly"): "Caroline Dunmoyer", ("house", "bonnen"): "Greg Bonnen",
         ("house", "johnson"): "Ann Johnson", ("senate", "king"): "Phil King", ("senate", "flores"): "Pete Flores", ("senate", "cook"): "Molly Cook",
         ("senate", "j hinojosa"): "Juan Hinojosa", ("senate", "johnson"): "Nathan Johnson", ("house", "king"): "Ken King", ("house", "flores"): "Lulu Flores"}
overrides = load("overrides.json", {})


def sitting(chamber, date):
    t = "upper" if chamber == "senate" else "lower"
    return [p for p in everyone if any(r[0] == t and r[1] <= date <= r[2] for r in p["roles"])]


def resolve(printed, pool, session="", key="", chamber=""):
    """A name as printed in a journal or on a bill page -> one person from pool, or None."""
    fix = {**overrides.get("names", {}).get("*", {}), **overrides.get("names", {}).get(key, {})}
    if printed in fix:
        return next((p for p in everyone if p["id"] == fix[printed]), None)
    raw = re.sub(r"\(.*?\)|;.*$", "", printed).strip()
    s = slug(raw)
    if not s:
        return None
    if s.startswith(("mr speaker", "speaker")):
        s = slug(SPEAKER.get(session[:2], ""))
    s = slug(SENATE_OF.get(s, s))
    if (chamber, s) in ALIAS:
        want = slug(ALIAS[(chamber, s)]).split()
        fits = lambda p: (lambda w: w[0][:3] == want[0][:3] and w[-1] == want[-1])(slug(p["name"]).split())
        hit = [p for p in pool if fits(p)] or [p for p in everyone if fits(p)] or [p for p in roster_people if fits(p)]
        if hit:
            return hit[0]
    exact = [p for p in pool if s == slug(p["name"]) or s in [slug(o) for o in p["other"]]]
    if len(exact) == 1:
        return exact[0]
    if "," in raw:
        last, first = [slug(x) for x in raw.split(",", 1)]
    else:
        w = s.split()
        hits = [p for p in pool if slug(p["family"]) == s or slug(p["name"]).split()[-len(w):] == w]
        if len(hits) == 1:
            return hits[0]
        if len(w) < 2:
            return None
        hits = [p for p in pool if slug(p["name"]).split()[0] == w[0] and slug(p["name"]).split()[-1] == w[-1]]
        if len(hits) == 1:
            return hits[0]
        last, first = " ".join(w[1:]), w[0]
    hits = [p for p in pool if slug(p["family"]) == last or slug(p["name"]).endswith(" " + last)]
    if len(hits) > 1 and first:
        f = first.split()
        def fits(p):
            nm = [x for x in slug(p["name"]).split() if x not in slug(p["family"]).split()] or slug(p["given"]).split()
            if len(f[0]) > 2:  # a full first name
                return bool(nm) and (nm[0] == f[0] or nm[0].startswith(f[0][:3]) or slug(p["given"]).startswith(f[0]))
            return [x[0] for x in nm[:len(f)]] == [x[0] for x in f] or "".join(x[0] for x in nm).startswith("".join(f))
        hits = [p for p in hits if fits(p)] or [p for p in hits if (slug(p["given"]) or slug(p["name"]))[0] == f[0][0]]
    return hits[0] if len(hits) == 1 else None


# ---------------------------------------------------------------- evidence
MEASURES = [
    {"key": "adult", "label": "Legalize adult use", "help": "Authored or signed onto an adult-use legalization bill, or said in their own words they are for or against legal marijuana"},
    {"key": "voters", "label": "Let voters decide", "help": "Authored a constitutional amendment to put legalization on the ballot, or said voters should decide"},
    {"key": "penalties", "label": "Lower possession penalties", "help": "Votes on the House bills to cut penalties for small amounts (2019, 2021, 2023), and decriminalization bills"},
    {"key": "hemp", "label": "Regulate hemp THC, not ban", "help": "Votes on the 2025 bills banning hemp-derived THC (SB 3 and the special-session bills), and own words on the ban"},
    {"key": "medical", "label": "Expand medical", "help": "Votes and bills widening the Compassionate Use Program. Shown for context; it does not move the overall rating"},
]
BILL_MEASURE = {"adult_use": ("adult", 3), "constitutional_amendment": ("voters", 3), "decriminalization": ("penalties", 2), "medical_expansion": ("medical", 1),
                "hemp_regulation": ("hemp", 1), "hemp_ban": ("hemp", -3)}
STANCE = {"supports_adult_use": ("adult", 3), "supports_voter_referendum": ("voters", 3), "supports_decriminalization": ("penalties", 2),
          "supports_hemp_regulation_not_ban": ("hemp", 2), "supports_medical_only": ("adult", -2), "opposes_legalization": ("adult", -3),
          "supports_hemp_ban": ("hemp", -2)}
STANCE_TEXT = {"supports_adult_use": "Own words, for legal adult use", "supports_voter_referendum": "Own words, let voters decide",
               "supports_decriminalization": "Own words, for lower penalties", "supports_hemp_regulation_not_ban": "Own words, regulate hemp THC rather than ban it",
               "supports_medical_only": "Own words, medical use only", "opposes_legalization": "Own words, against legalization", "supports_hemp_ban": "Own words, for the hemp THC ban"}


def vote_measure(v):
    b = slug(v.get("bill", "")).replace(" ", "")
    q = slug(v.get("question", "") + " " + v.get("key", ""))
    if b in ("hb218", "hb441", "hb63", "hb2593"):
        return "penalties"
    if b in ("hb46", "hb1805", "hb1535", "hb3703", "sb339", "sb1839"):
        return "medical"
    if b in ("sb3", "sb5", "sb6", "hb5", "hb6", "hb28") or "hemp" in q or "thc" in q:
        return "hemp"
    return v.get("measure") or "hemp"


votes_in = load("votes.json")
why = collections.defaultdict(list)         # member id -> evidence rows
unresolved = collections.defaultdict(list)
votes_out = []
for v in votes_in.get("votes", []):
    if not ok(v.get("source_url")) or v.get("check") or v.get("side_ambiguous") or v.get("names_not_printed") or v.get("pro_marijuana_side") not in ("yea", "nay"):
        print("  skipped vote", v.get("key"), "(no source, flagged for checking, or no side)")
        continue
    pool = sitting(v["chamber"], v["date"])
    measure = vote_measure(v)
    fixed = {slug(c.get("member")): slug(c.get("text")) for c in v.get("corrections") or []}
    n = collections.Counter()
    for side in ("yeas", "nays", "present_not_voting", "absent"):
        for nm in v.get(side) or []:
            p = resolve(nm, pool, v.get("session", ""), v.get("key", ""), v["chamber"])
            if not p:
                unresolved[v["key"]].append(nm)
                continue
            n[side] += 1
            if p["id"] not in by_id or side not in ("yeas", "nays"):
                continue
            pro = (side == "yeas") == (v["pro_marijuana_side"] == "yea")
            weight = 1 if measure == "medical" else 2
            why[by_id[p["id"]]["id"]].append({"kind": "vote", "measure": measure, "bill": f"{v.get('session', '')} {v['bill']}", "stage": v["key"], "date": v["date"],
                                 "pts": weight if pro else -weight, "url": v["source_url"],
                                 "text": f"Voted {'yes' if side == 'yeas' else 'no'} on {v['bill']} ({v['date'][:4]}): {v['question']}"})
    votes_out.append({k: v.get(k) for k in ("key", "session", "bill", "chamber", "date", "question", "result", "side_note", "source_url")}
                     | {"pro_side": v["pro_marijuana_side"], "measure": measure, "matched": dict(n)})

SESSION_DATE = {"86R": "2019-03-01", "87R": "2021-03-01", "88R": "2023-03-01", "89R": "2025-03-01", "89(1)": "2025-07-25", "89(2)": "2025-08-20", "90R": "2026-11-15"}
bills_out = []
for b in votes_in.get("bills", []):
    if b.get("type") not in BILL_MEASURE or not ok(b.get("url")):
        continue
    measure, pts = BILL_MEASURE[b["type"]]
    date = SESSION_DATE.get(b.get("session", ""), "2025-03-01")
    home = "senate" if b["bill"].upper().startswith("S") else "house"
    other = "house" if home == "senate" else "senate"
    for role, w in (("author", 1.0), ("joint_authors", 1.0), ("coauthors", 0.67), ("sponsors", 0.67), ("joint_sponsors", 0.67), ("cosponsors", 0.67)):
        ch = other if "sponsor" in role else home
        # Prefiled 2027 bills: members-elect can author, so match against the 2027 roster.
        pool = [x for x in roster_people if by_id[x["id"]]["chamber"] == ("state_upper" if ch == "senate" else "state_lower")] if b.get("session") == "90R" else sitting(ch, date)
        for nm in ([b.get(role)] if isinstance(b.get(role), str) else b.get(role) or []):
            p = resolve(nm, pool, b.get("session", ""), f"{b.get('session')}-{b.get('bill')}", ch)
            if not p:
                unresolved[f"{b.get('session')} {b.get('bill')}"].append(nm)
            elif p["id"] in by_id:
                label = {"author": "Author", "joint_authors": "Joint author", "coauthors": "Coauthor", "sponsors": "Senate sponsor" if ch == "senate" else "House sponsor",
                         "joint_sponsors": "Joint sponsor", "cosponsors": "Cosponsor"}[role]
                why[by_id[p["id"]]["id"]].append({"kind": "bill", "measure": measure, "bill": f"{b['session']} {b['bill']}", "stage": f"{b['session']}-{b['bill']}", "date": date[:4],
                                     "pts": round(pts * w) or (1 if pts > 0 else -1), "url": b["url"],
                                     "text": f"{label} of {b['bill']} ({date[:4]}): {b.get('caption') or b['type'].replace('_', ' ')}"})
    bills_out.append({k: b.get(k) for k in ("session", "bill", "caption", "type", "url", "last_action")})

lobby = load("lobby.json", {})
name_idx = collections.defaultdict(list)
for p in members:
    name_idx[slug(p["name"])].append(p)
    name_idx[(slug(p.get("first") or p["name"]).split()[0], slug(p.get("last") or p["name"]).split()[-1])].append(p)
drop = set(overrides.get("drop_statements", []))
no_match = []
# Research rows that only restate a recorded vote or a bill signature are dropped: votes.json already has those, from
# the journals. "Medical only" counts only when the member said only; authoring a medical bill is not opposition to more.
RESTATES = re.compile(r"\bvoted\b|co-?author|signed on|\bnay\b|\byea\b|record vote", re.I)
for s in linked(lobby.get("statements")) + linked(overrides.get("statements")):
    txt = s.get("text") or ""
    if s["source_url"] in drop or s.get("kind") == "bill" or (s.get("kind") == "floor" and RESTATES.search(txt)) or re.match(r"Did not respond", txt):
        continue
    if s.get("stance") == "supports_medical_only" and not re.search(r"\bonly\b", txt):
        s = {**s, "stance": "unclear"}
    if s.get("stance") not in STANCE and s.get("stance") != "unclear":
        continue
    w = slug(s.get("name")).split()
    hits = name_idx.get(slug(s.get("name"))) or (name_idx.get((w[0], w[-1])) if len(w) > 1 else [])
    hits = [p for p in hits or [] if not s.get("chamber") or p["chamber"] == {"house": "state_lower", "senate": "state_upper"}.get(s["chamber"], p["chamber"])] or hits
    if not hits or len(hits) != 1:
        no_match.append(s.get("name"))
        continue
    measure, pts = STANCE.get(s["stance"], ("said", 0))
    why[hits[0]["id"]].append({"kind": "words", "measure": measure, "stage": s["source_url"], "date": s.get("date") or "", "pts": pts, "url": s["source_url"],
                               "text": f"{STANCE_TEXT.get(s['stance'], 'Said')}: {txt.strip()}"})

# Research already on the site (agenda files): newcomers' campaign planks on cannabis.
PLANK = [(re.compile(r"legali[sz]e[^.]*(cannabis|marijuana|thc)|(cannabis|marijuana) legali[sz]ation|legal,? (and )?regulated (thc|cannabis)|legal cannabis", re.I), "supports_adult_use"),
         (re.compile(r"regulate[^.]*(thc|hemp)[^.]*(rather than|not|instead of) ban|regulate rather than ban thc|regulate, not ban", re.I), "supports_hemp_regulation_not_ban")]
for a in seed.get("agenda", []):
    pid = a["politician_id"]
    if pid not in by_id:
        continue
    seen = set()
    for x in (a["data"].get("priorities") or []) + (a["data"].get("plans") or []) + (a["data"].get("timeline") or []):
        txt = " ".join(str(x.get(k) or "") for k in ("title", "detail", "text"))
        u = x.get("source_url") or x.get("url")
        for rx, st in PLANK:
            if rx.search(txt) and ok(u) and (st, u) not in seen and not any(e["url"] == u for e in why[pid]):
                seen.add((st, u))
                measure, pts = STANCE[st]
                why[pid].append({"kind": "words", "measure": measure, "stage": u, "date": x.get("date") or "", "pts": pts, "url": u,
                                 "text": f"{STANCE_TEXT[st]}: {txt.strip()[:220]}"})
                break


def rate(rows):
    """Cells and the overall rating from a member's evidence. One row counts per bill and measure: the latest stage."""
    last = {}
    for e in sorted(rows, key=lambda e: e["date"]):
        k = (e["kind"], e["measure"], e.get("bill") or e["stage"])
        last[k] = e
    cells = collections.Counter()
    for e in last.values():
        if e["pts"]:
            cells[e["measure"]] += e["pts"]
    adult, voters = cells["adult"], cells["voters"]
    side = cells["penalties"] + cells["hemp"]
    wrote_ban = any(e["kind"] == "bill" and e["measure"] == "hemp" and e["pts"] <= -2 and "sponsor" not in e["text"].split(" of ")[0].lower() for e in last.values())
    if adult < 0 or wrote_ban:
        r = "mixed" if adult > 0 or voters > 0 else "against"
    elif adult > 0 or voters > 0:
        r = "for"
    elif cells["penalties"] and cells["hemp"] and (cells["penalties"] > 0) != (cells["hemp"] > 0):
        r = "mixed"
    elif side > 0:
        r = "lean_for"
    elif side < 0:
        r = "lean_against"
    else:
        r = "none"
    used = sorted(last.values(), key=lambda e: (e["measure"] != "adult", e["measure"] != "voters", str(e["date"])), reverse=False)
    used = sorted(used, key=lambda e: str(e["date"]), reverse=True)
    return r, {k: v for k, v in cells.items() if v}, sum(v for k, v in cells.items() if k != "medical"), used


# ---------------------------------------------------------------- money
GROUP_META = [
    ("alcohol", "Alcohol industry", "Alcohol", "Beer, wine and liquor wholesalers, package stores and their PACs, plus owners and executives of the big distributors"),
    ("pharma", "Drug makers and distributors", "Pharma", "Drug manufacturers' and wholesalers' PACs. Pharmacies are not counted"),
    ("private_prison", "Private prison and jail companies", "Prisons", "GEO Group, CoreCivic, Management & Training Corp. and prison health and phone vendors"),
    ("bail", "Bail bond industry", "Bail", "Bail bond companies and their PAC"),
    ("law_enforcement", "Police, sheriff and corrections officer groups", "Police", "Police unions and associations, sheriffs' and deputies' groups, corrections officers' union"),
    ("tobacco", "Tobacco and vape companies", "Tobacco", "Altria, Reynolds, Juul and other tobacco PACs"),
    ("hemp_cannabis", "Hemp and cannabis businesses", "Hemp", "Hemp and medical cannabis companies, their PACs, owners and executives"),
    ("medical", "Doctors' associations", "Doctors", "Texas Medical Association (TEXPAC) and Texas Pediatric Society PACs"),
    ("patrick_abbott", "Patrick and Abbott committees", "Patrick/Abbott", "Texas Senate Leadership Fund, Texans for Dan Patrick, Texans for Greg Abbott"),
    ("dunn_wilks", "Dunn and Wilks PACs", "Dunn/Wilks", "Defend Texas Liberty and Texans United for a Conservative Majority"),
    ("social_conservative", "Social conservative groups", "Soc. cons.", "Texas Values, Texas Eagle Forum, Texas Right to Life, Texas Family Project"),
]
# One-line summaries of the sourced rows in lobby.json (each row is shown under its group with its link).
GROUP_STANCE = {
    "alcohol": "Split. Beer distributors and the two biggest brewers registered in favor of the 2025 hemp THC ban. The package store association registered against it and wants THC drinks sold through the liquor system.",
    "pharma": "No public position found from drug makers or their trade group on any Texas marijuana or hemp bill.",
    "private_prison": "No testimony, statement or news report found tying these companies to a Texas marijuana bill. Their giving to legislators is small next to the other groups.",
    "bail": "No public position found on Texas marijuana bills.",
    "law_enforcement": "Sheriffs', police chiefs' and police union groups supported the 2025 hemp THC ban. Two police groups opposed the 2023 House bill to lower possession penalties.",
    "tobacco": "No public position found on Texas marijuana bills.",
    "hemp_cannabis": "Split. Hemp businesses fought the 2025 ban. The state's licensed medical cannabis companies backed it.",
    "medical": "The Texas Medical Association and Texas Pediatric Society testified for the 2025 hemp THC ban.",
    "patrick_abbott": "Lt. Gov. Dan Patrick made the hemp THC ban a priority in 2025. Gov. Greg Abbott vetoed it and called for regulation. Both leave office in January 2027.",
    "dunn_wilks": "No documented position found on marijuana or hemp THC.",
    "social_conservative": "",
}
LEAD = [("medical", r"TEXAS MEDICAL ASSOCIATION|TEXPAC|TEXAS PEDIATRIC"), ("patrick_abbott", r"TEXAS SENATE LEADERSHIP FUND|TEXANS FOR DAN PATRICK|TEXANS FOR GREG ABBOTT"),
        ("dunn_wilks", r"DEFEND TEXAS LIBERTY|TEXANS UNITED FOR A CONSERVATIVE"), ("social_conservative", r"TEXAS VALUES|EAGLE FORUM|TEXAS RIGHT TO LIFE|TEXAS FAMILY PROJECT")]
NOT_GROUP = re.compile(r"CONSERVATIVES FOR LAW ENFORCEMENT|CITIZENS FOR LAW ENFORCEMENT|PROTECT OUR POLICE|AFFLUENT|FIRE ?FIGHTERS|MARSHALL", re.I)


def regroup(name, g):
    if NOT_GROUP.search(name):
        return None
    if g != "leadership":
        return g
    for k, rx in LEAD:
        if re.search(rx, name.upper()):
            return k
    return None


def canon(name):
    """One display name per donor: filings spell the same PAC a dozen ways."""
    u = re.sub(r"\s+", " ", name.upper()).strip(" .,")
    u = re.sub(r"\(.*?\)|/.*$", "", u)
    u = re.sub(r"[.,']", "", u)
    u = re.sub(r"\b(POLITICAL ACTION COMMITTEE|POLITICAL ACTION COMMITTE|POLITICAL COMMITTEE|PAC FUND|PAC|INC|LLC|LP|LTD|CO|COMPANY|CORPORATION|CORP|THE|EMPLOYEES?|EMPLOYEE POLITICAL FUND|POLITICAL FUND|OF TEXAS|OF TX|TEXAS|STATE|BW-|BW)\b", " ", u)
    u = re.sub(r"\bASSNS?\b|\bASSOC\b", "ASSOCIATION", u)
    u = re.sub(r"\b&\b|\bAND\b", " ", u)
    return re.sub(r"[^A-Z0-9]+", " ", u).strip()


KEEP_UPPER = {"PAC", "TMPA", "CLEAT", "RNDC", "LLC", "LP", "TX", "AFSCME", "GEO", "TEXPAC", "BW-PAC", "USA", "II", "III"}


def nice(name):
    if not name.isupper():
        return name
    return " ".join(w if w.strip(".,()") in KEEP_UPPER else w.capitalize() for w in name.split())


agg = load("tec_lobby_agg.json")
OFFICE = {"state_lower": "STATEREP", "state_upper": "STATESEN"}
NICK = {"greg": "gregory", "tom": "thomas", "bill": "william", "bob": "robert", "jim": "james", "mike": "michael", "dan": "daniel", "ken": "kenneth", "joe": "joseph",
        "chuy": "juan", "pete": "peter", "charlie": "charles", "chris": "christopher", "tony": "anthony", "ron": "ronald", "don": "donald", "jeff": "jeffrey",
        "steve": "stephen", "matt": "matthew", "pat": "patrick", "liz": "elizabeth", "sam": "samuel", "drew": "andrew", "ben": "benjamin", "will": "william", "gina": "regina"}


def filers_for(p):
    """TEC filer ids that are this member: their own filing account and committees named for them."""
    nm = slug(p["name"]).split()
    first, last = nm[0], slug(p.get("last") or nm[-1]).split()[-1]
    firsts = {first, NICK.get(first, first)} | {k for k, v in NICK.items() if v == first}
    dist = re.sub(r"^0+", "", str(p.get("sdistrict") or ""))
    out = []
    for fid, f in agg["filers"].items():
        if f["type"] == "SPAC":
            w = slug(f["full"]).split()
            if last in w and (firsts & set(w)) and not ({"against", "defeat", "recall"} & set(w)):
                out.append(fid)
            continue
        fl, ff = slug(f["last"]).split(), slug(f["first"]).split()
        offices = [(o, re.sub(r"^0+", "", d or "")) for o, d in f["seek"] + [f["hold"]]]
        here = (OFFICE[p["chamber"]], dist) in offices
        leg = any(o in ("STATEREP", "STATESEN") for o, _ in offices)
        first_ok = bool(firsts & set(ff)) or any(x.startswith(first[:4]) for x in ff if len(first) >= 4)
        last_ok = last in fl or bool(set(nm[1:]) & set(fl))
        if (last_ok and first_ok and leg) or (last_ok and here) or (first_ok and here and f["hold"] == [OFFICE[p["chamber"]], str(p.get("sdistrict") or "")] and p["status"] == "current"):
            out.append(fid)
    return out


def money_for(fids):
    by = collections.defaultdict(lambda: collections.defaultdict(lambda: {"all": 0.0, "cy": 0.0, "via": "org", "name": ""}))
    for fid in fids:
        for name, v in agg["money"].get(fid, {}).items():
            g = regroup(name, v["g"])
            if not g:
                continue
            d = by[g][canon(name) + ("|e" if v["via"] == "employees" else "")]
            d["all"] += v["all"]; d["cy"] += v["cy"]; d["via"] = v["via"]
            if len(name) > len(d["name"]) and len(name) < 60 or not d["name"]:
                d["name"] = name
    out = {}
    for g, ds in by.items():
        tot = sum(d["all"] for d in ds.values())
        if tot <= 0:
            continue
        top = sorted(ds.values(), key=lambda d: -d["all"])
        out[g] = {"all": round(tot), "cy": round(sum(d["cy"] for d in ds.values())),
                  "top": [{"name": nice(d["name"]), "all": round(d["all"]), "via": d["via"]} for d in top[:6] if d["all"] > 0]}
    return out


# ---------------------------------------------------------------- assemble
# A filer two members could claim (Terry Wilson / Terri Leo-Wilson) goes to the one whose district it names.
claims = collections.defaultdict(list)
for p in members:
    for fid in filers_for(p):
        claims[fid].append(p)
mine = collections.defaultdict(list)
for fid, ps in claims.items():
    if len(ps) > 1:
        f = agg["filers"][fid]
        offices = [(o, re.sub(r"^0+", "", d or "")) for o, d in f.get("seek", []) + [f.get("hold", ["", ""])]]
        ps = [p for p in ps if (OFFICE[p["chamber"]], str(p.get("sdistrict") or "")) in offices]
    if len(ps) == 1:
        mine[ps[0]["id"]].append(fid)

# On the roster as a sitting legislator but elected to another office in November 2026.
LEAVING = {"Nathan Johnson": "Attorney general-elect; leaves the Senate in January 2027 and the seat is filled by special election",
           "Sarah Eckhardt": "Comptroller-elect; leaves the Senate in January 2027 and the seat is filled by special election"}
out_members = []
for p in members:
    r, cells, score, used = rate(why.get(p["id"], []))
    fids = mine.get(p["id"], [])
    mon = money_for(fids)
    out_members.append({"id": p["id"], "name": p["name"], "last": p.get("last") or p["name"].split()[-1], "party": p["party"], "chamber": p["chamber"],
                        "district": int(p["sdistrict"]) if str(p.get("sdistrict") or "").isdigit() else 0, "status": p["status"], "leaving": LEAVING.get(p["name"], ""), "rating": r, "score": score, "cells": cells,
                        "why": [{k: e[k] for k in ("text", "date", "url", "pts", "measure", "kind")} for e in used],
                        "filer": bool(fids), "money": mon, "money_total": sum(v["all"] for v in mon.values())})

pathway = load("pathway.json", {})
POSITION_LABEL = {"for_legalization": "For legalization", "against_legalization": "Against legalization", "for_hemp_ban": "For the hemp THC ban",
                  "against_hemp_ban": "Against the hemp THC ban", "for_regulation": "For regulation", "mixed": "Mixed", "no_public_position": "No public position found"}
SECTOR_GROUP = {"alcohol": "alcohol", "pharma": "pharma", "private_prison": "private_prison", "bail_probation": "bail", "law_enforcement": "law_enforcement",
                "tobacco": "tobacco", "hemp_cannabis": "hemp_cannabis", "medical_cannabis_licensee": "hemp_cannabis", "megadonor": None, "religious_conservative": "social_conservative"}
items = collections.defaultdict(list)
others = []
for g in linked(lobby.get("groups")):
    row = {"name": g.get("name"), "position_label": POSITION_LABEL.get(g.get("position"), ""), "what_they_did": g.get("what_they_did"), "interest": g.get("interest"),
           "source_url": g["source_url"], "sector": g.get("sector")}
    k = g.get("group") or SECTOR_GROUP.get(g.get("sector"))
    if k is None and g.get("sector") == "megadonor":
        k = next((kk for kk, rx in LEAD if re.search(rx, (g.get("name") or "").upper() + " " + " ".join(g.get("pac_names") or []).upper())), None)
    if g.get("sector") == "pharma" and re.search(r"MEDICAL ASSOCIATION|PEDIATRIC", (g.get("name") or "").upper()):
        k = "medical"
    (items[k] if k else others).append(row)

groups = []
for key, label, shortl, helptxt in GROUP_META:
    got = [(m, m["money"][key]) for m in out_members if key in m["money"]]
    donors = collections.Counter()
    for m, v in got:
        for t in v["top"]:
            donors[t["name"]] += t["all"]
    groups.append({"key": key, "label": label, "short": shortl, "help": helptxt, "column": key in ("alcohol", "pharma", "private_prison", "law_enforcement", "hemp_cannabis", "patrick_abbott"),
                   "total_all": sum(v["all"] for _, v in got), "total_cy": sum(v["cy"] for _, v in got), "recipients": len(got),
                   "stance": GROUP_STANCE.get(key, ""), "items": items.get(key, []),
                   "top": [{"id": m["id"], "name": m["name"], "party": m["party"], "rating": m["rating"], "all": v["all"]} for m, v in sorted(got, key=lambda x: -x[1]["all"])[:12]],
                   "donors": [{"name": n, "all": a} for n, a in donors.most_common(6)]})

seats = {"state_lower": 150, "state_upper": 31}
have = collections.Counter(m["chamber"] for m in out_members if not m["leaving"])
# Senate Rule 5.13: five-ninths of members present to take a bill up, 18 when all 31 are there (source in pathway.json routes).
T = {"senate_floor": 18, **(overrides.get("thresholds") or {})}
thresholds = {
    "state_lower": {"seats": 150, "vacant": 150 - have["state_lower"], "marks": [{"n": 76, "label": "Pass a law"}, {"n": 100, "label": "Put it to voters"}]},
    "state_upper": {"seats": 31, "vacant": 31 - have["state_upper"], "marks": [{"n": 16, "label": "Pass a law"}] + ([{"n": T["senate_floor"], "label": "Reach the floor"}] if T.get("senate_floor") else [])
                    + [{"n": 21, "label": "Put it to voters"}]},
}


def person(d):
    d = d or {}
    return {"summary": d.get("summary", ""), "proposals": linked(d.get("proposals")), "statements": sorted(linked(d.get("statements"), "url"), key=lambda x: str(x.get("date")), reverse=True)}


out = {
    "generated": TODAY,
    "lede": overrides.get("lede") or ("Texas has no ballot initiative, so every route to legal marijuana runs through the Legislature that convenes in January 2027. "
                                      "This page lays out what Gov.-elect Gina Hinojosa has proposed, the routes it can take, where each of the 181 legislators stands "
                                      "by their votes, bills and own words, and how much each has taken from the industries with money riding on the outcome."),
    "rating_note": "Ratings come from recorded votes, bills and the member's own words. Nobody is rated by party.",
    "caveats": [f"Our roster has {sum(1 for m in out_members if m['chamber'] == 'state_lower' and m['party'] == 'D')} House Democrats and "
                f"{sum(1 for m in out_members if m['chamber'] == 'state_lower' and m['party'] == 'R')} Republicans, with district 93 missing. "
                "Most news counts say 83 to 67, with a recount pending; the Secretary of State canvass will settle it."],
    "open_questions": [q for q in pathway.get("open_questions") or [] if isinstance(q, str)],
    "thresholds": thresholds, "measures": MEASURES,
    "hinojosa": person(pathway.get("hinojosa")), "goodwin": person(pathway.get("goodwin")),
    "other_officials": linked(pathway.get("other_officials")),
    "routes": [r for r in pathway.get("routes") or [] if ok(r.get("source_url"))],
    "current_law": linked(pathway.get("current_law")),
    "events": sorted(linked(pathway.get("events"), "url"), key=lambda x: str(x.get("date")), reverse=True),
    "prefiled_2027": linked(pathway.get("prefiled_2027"), "url"),
    "polling": sorted(linked(pathway.get("polling")), key=lambda x: str(x.get("date")), reverse=True),
    "facts": linked(pathway.get("revenue_and_arrests")),
    "groups": groups, "other_groups": others, "money_facts": linked(lobby.get("money_facts")),
    "votes": sorted(votes_out, key=lambda v: v["date"], reverse=True), "bills": bills_out,
    "members": out_members,
    "method": overrides.get("method") or [
        "On record for: the member authored or signed onto a bill to legalize adult use or to put legalization on the ballot, or said so in their own words.",
        "On record against: the member said in their own words that they oppose legalization or want medical use only, or authored a ban on hemp THC.",
        "Leans for / leans against: no statement or bill on legalization itself, but recorded votes on lowering possession penalties and on the 2025 hemp THC ban point one way.",
        "Mixed record: the votes point both ways, for example a vote to lower penalties and a vote for the hemp THC ban.",
        "Nothing on record: no recorded vote, bill or statement found. Most members first elected in November 2026 are here until they vote or speak.",
        "One row counts per bill: when a bill had several record votes, the member's last recorded vote on it is used. Medical-program votes are shown but do not move the rating.",
        "Money is every itemized contribution since January 1, 2015 in Texas Ethics Commission filings, to the member's own account and committees named for them, from donors in each group. "
        "Individuals are counted only as totals by employer, for the owners and executives of the largest alcohol distributors, private prison companies and hemp companies.",
        "The money columns show who gave. They are not a claim about why any member voted as they did.",
    ],
}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

c = collections.Counter((m["chamber"], m["rating"]) for m in out_members)
print("wrote", OUT, OUT.stat().st_size // 1024, "KB")
for ch in ("state_lower", "state_upper"):
    print(" ", ch, {r: c[(ch, r)] for r in ("for", "lean_for", "mixed", "none", "lean_against", "against")})
print("  members with a filer", sum(m["filer"] for m in out_members), "of", len(out_members), "| with group money", sum(1 for m in out_members if m["money"]))
print("  no filer:", [m["name"] for m in out_members if not m["filer"]])
for v in votes_out:
    print("  vote", v["key"], v["matched"], "unresolved:", unresolved.get(v["key"], []))
for k, names in unresolved.items():
    if not any(v["key"] == k for v in votes_out):
        print("  bill", k, "unresolved:", names)
if no_match:
    print("  statements not matched to a 2027 member:", sorted(set(map(str, no_match))))
