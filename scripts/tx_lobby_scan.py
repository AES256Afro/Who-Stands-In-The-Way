#!/usr/bin/env python3
"""Texas Ethics Commission money from the interest groups with a stake in marijuana law, per candidate/officeholder.

One pass over the TEC bulk file (data/raw/bulk/TEC_CF_CSV.zip, the same download state_finance.py uses). Keeps
contributions since 2015-01-01 to candidate/officeholder filers (and committees named for them) from donors whose
name matches one of the groups in GROUPS. Individuals are never kept by name: only as a total per employer, and only
for the employers in EMPLOYERS (same rule as the rest of the site).

Writes data/raw/research/marijuana/tec_lobby_agg.json:
  {"filers": {filerIdent: {"type": "COH"|"SPAC", "full", and for COH "last", "first", "seek": [[office, district]...], "hold": [office, district]}},
   "money": {filerIdent: {donor name: {"g": group, "all": dollars since 2015, "cy": dollars since 2025-01-01, "n": gifts, "via": "org"|"employees"}}}}
Run:  python3 scripts/tx_lobby_scan.py   (about 10 minutes)
"""
import collections, csv, io, json, pathlib, re, unicodedata, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
ZIP = ROOT / "data" / "raw" / "bulk" / "TEC_CF_CSV.zip"
OUT = ROOT / "data" / "raw" / "research" / "marijuana" / "tec_lobby_agg.json"
SINCE, CYCLE = "20150101", "20250101"

# First match wins. Names are matched upper-cased. Kept narrow on purpose: a group here should be one a reader
# would recognize as that industry, so "Constellation Energy" (a power company) is excluded from alcohol and
# pharmacies (retail) are not counted as drug makers.
GROUPS = [
    ("hemp_cannabis", r"\bHEMP\b|CANNABIS|MARIJUANA|\bTHC\b|\bCBD\b|HOMETOWN HERO|BAYOU CITY HEMP|TEXAS ORIGINAL|COMPASSIONATE CULTIVATION|"
                      r"GOODBLEND|PARALLEL (HEALTH|TEXAS)|\bFLUENT\b|TEXANS FOR COMPASSIONATE|\bNORML\b|DISPENSAR|SMOKE SHOP|\bVAPE|VAPOR"),
    ("private_prison", r"GEO GROUP|\bGEO CARE|CORECIVIC|CORRECTIONS CORP(ORATION)? OF AMERICA|\bCCA\b.*PAC|MANAGEMENT (&|AND) TRAINING|"
                       r"LASALLE (CORRECTIONS|SOUTHWEST|MANAGEMENT)|COMMUNITY EDUCATION CENTERS|EMERALD CORRECTION|SECURUS|GLOBAL TEL|VIAPATH|"
                       r"AVENTIV|\bJPAY\b|KEEFE (GROUP|COMMISSARY)|WELLPATH|CORIZON|CORRECT CARE|SOUTHWESTERN CORRECTIONAL"),
    ("bail", r"\bBAIL\b"),
    ("law_enforcement", r"POLICE|SHERIFF|PEACE OFFICER|LAW ENFORCEMENT|\bCLEAT\b|\bTMPA\b|TROOPER|DEPUTIES|DEPUTY|PROSECUT|DISTRICT (&|AND) COUNTY ATTORNEYS|"
                        r"CONSTABLE|CORRECTIONAL (OFFICERS|EMPLOYEES)|GAME WARDEN|DPS OFFICERS|HIGHWAY PATROL|MARSHAL"),
    ("alcohol", r"\bBEER\b|\bWINE\b|SPIRITS|LIQUOR|DISTILL|BREWER|BREWING|PACKAGE STORE|TEXAS BEVERAGE ALLIANCE|LICENSED BEVERAGE|ANHEUSER|"
                r"MOLSON|MILLERCOORS|\bCOORS\b|GLAZER|REPUBLIC NATIONAL DIST|\bRNDC\b|SPEC'?S (WINE|FAMILY|LIQUOR)|TOTAL WINE|DIAGEO|"
                r"CONSTELLATION BRANDS|SILVER EAGLE|BEN E\.? KEITH|L ?& ?F DISTRIBUTORS|ANDREWS DISTRIBUTING|SAZERAC|BROWN-FORMAN|"
                r"BACARDI|PERNOD|GALLO|TWIN LIQUORS|GOODY GOODY|FAUST DISTRIBUTING|STANDARD SALES|DEL PAPA|GLI DISTRIBUTING"),
    ("tobacco", r"ALTRIA|PHILIP MORRIS|REYNOLDS AMERICAN|R\.? ?J\.? REYNOLDS|\bRAI SERVICES|TOBACCO|\bJUUL\b|SWISHER INTERNATIONAL|CIGAR"),
    ("pharma", r"PHARMACEUTICAL|\bPHRMA\b|PFIZER|MERCK|ABBVIE|ABBOTT LAB|ELI LILLY|\bLILLY\b.*PAC|JOHNSON ?& ?JOHNSON|NOVARTIS|ASTRAZENECA|"
               r"GLAXO|\bGSK\b|SANOFI|\bBAYER\b|AMGEN|GILEAD|BRISTOL|TAKEDA|NOVO NORDISK|GENENTECH|\bTEVA\b|VERTEX PHARM|REGENERON|"
               r"BOEHRINGER|ASTELLAS|OTSUKA|DAIICHI|BIOGEN|ALKERMES|INDIVIOR|JAZZ PHARM|PURDUE PHARMA|MCKESSON|CARDINAL HEALTH|"
               r"AMERISOURCE|CENCORA|ALLERGAN|MALLINCKRODT|ENDO (PHARM|HEALTH)|SUNOVION|LUNDBECK|BIOTECHNOLOGY (INNOVATION|INDUSTRY)|"
               r"HEALTHCARE DISTRIBUTION ALLIANCE"),
    ("leadership", r"TEXAS SENATE LEADERSHIP FUND|TEXANS FOR DAN PATRICK|TEXANS FOR GREG ABBOTT|TEXANS UNITED FOR A CONSERVATIVE|"
                   r"DEFEND TEXAS LIBERTY|TEXANS FOR LAWSUIT REFORM|TEXAS SANDS|ASSOCIATED REPUBLICANS OF TEXAS|TEXAS DEFENSE PAC|"
                   r"TEXAS HOUSE DEMOCRATIC CAMPAIGN|TEXAS MAJORITY PAC|TEXAS VALUES|EAGLE FORUM|TEXAS RIGHT TO LIFE|TEXAS HOUSE REPUBLICAN CAUCUS|"
                   r"TEXAS REPUBLICAN LEADERSHIP FUND|TEXAS FAMILY PROJECT|TEXAS HOMESCHOOL|FAMILY EMPOWERMENT COALITION|"
                   r"TEXAS MEDICAL ASSOCIATION|TEXPAC|TEXAS PEDIATRIC"),
]
GROUPS = [(k, re.compile(p)) for k, p in GROUPS]
NOT = re.compile(r"CONSTELLATION ENERGY|PHARMAC(Y|IES|ISTS)|FIRE ?FIGHTERS? (&|AND) POLICE|REYNOLDS FRIZZELL|COMPASSIONATE CARE HOSPICE|BAILEY|LILLY ENDOWMENT")
# Employers whose owners and executives give in their own names. Totals only, no individual names.
EMPLOYERS = [
    ("private_prison", r"GEO GROUP|CORECIVIC|CORRECTIONS CORP(ORATION)? OF AMERICA|MANAGEMENT (&|AND) TRAINING CORP|LASALLE CORRECTIONS|LASALLE SOUTHWEST"),
    ("alcohol", r"SILVER EAGLE|REPUBLIC NATIONAL DIST|GLAZER|BEN E\.? KEITH|ANDREWS DISTRIBUTING|L ?& ?F DISTRIBUTORS|SPEC'?S (WINE|FAMILY|LIQUOR)|"
                r"ANHEUSER|MOLSON|TWIN LIQUORS|GOODY GOODY|FAUST DISTRIBUTING|STANDARD SALES|DEL PAPA DIST"),
    ("hemp_cannabis", r"HOMETOWN HERO|BAYOU CITY HEMP|TEXAS ORIGINAL|COMPASSIONATE CULTIVATION|GOODBLEND|\bHEMP\b|CANNABIS"),
]
EMPLOYERS = [(k, re.compile(p)) for k, p in EMPLOYERS]


def slug(s):
    return re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()).strip()


def group_of(name, rules=GROUPS):
    u = re.sub(r"\s+", " ", (name or "").upper()).strip()
    if not u or (rules is GROUPS and NOT.search(u)):
        return None
    for k, rx in rules:
        if rx.search(u):
            return k
    return None


def rows(z, name):
    return csv.DictReader(io.TextIOWrapper(z.open(name), encoding="latin-1", newline=""))


def main():
    csv.field_size_limit(10 ** 8)
    z = zipfile.ZipFile(ZIP)
    # Candidate/officeholder filers, plus specific-purpose committees: many members raise through a committee named
    # with a nickname ("Friends of Dr. Greg Bonnen"), which tx_marijuana.py matches to the member by name.
    filers = {}
    for r in rows(z, "filers.csv"):
        if r["filerTypeCd"] == "COH":
            seek = [[oc, od] for oc, od in ((r["ctaSeekOfficeCd"], r["ctaSeekOfficeDistrict"]), (r["contestSeekOfficeCd"], r["contestSeekOfficeDistrict"])) if oc]
            filers[r["filerIdent"]] = {"type": "COH", "full": f"{r['filerNameFirst']} {r['filerNameLast']}".strip(), "last": r["filerNameLast"].strip(),
                                       "first": r["filerNameFirst"].strip(), "seek": seek, "hold": [r["filerHoldOfficeCd"], r["filerHoldOfficeDistrict"]]}
        elif r["filerTypeCd"] == "SPAC" and r["filerIdent"] not in filers:
            filers[r["filerIdent"]] = {"type": "SPAC", "full": r["filerName"].strip()}
    money = collections.defaultdict(dict)
    files = sorted(n for n in z.namelist() if re.match(r"contribs_\d+\.csv$", n))
    for i, name in enumerate(files):
        for r in rows(z, name):
            if r["contributionDt"] < SINCE or r["infoOnlyFlag"] == "Y":
                continue
            fid = r["filerIdent"]
            if fid not in filers:
                continue
            if r["contributorPersentTypeCd"] == "ENTITY":
                nm = re.sub(r"\s+", " ", r["contributorNameOrganization"]).strip()
                g, via = group_of(nm), "org"
            else:
                nm = re.sub(r"\s+", " ", (r["contributorEmployer"] or "").upper()).strip()
                g, via = group_of(nm, EMPLOYERS), "employees"
            if not g:
                continue
            try:
                amt = float(r["contributionAmount"] or 0)
            except ValueError:
                continue
            d = money[fid].setdefault(nm, {"g": g, "all": 0.0, "cy": 0.0, "n": 0, "via": via})
            d["all"] += amt; d["n"] += 1
            if r["contributionDt"] >= CYCLE:
                d["cy"] += amt
        print(f"  {i + 1}/{len(files)} {name} filers with money: {len(money)}", flush=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"since": SINCE, "cycle": CYCLE, "filers": {k: filers[k] for k in money}, "money": money}))
    print("wrote", OUT)


if __name__ == "__main__":
    main()
