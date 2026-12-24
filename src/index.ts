// @ts-nocheck
// Who Stands In The Way — API Worker.
// Public read API + password-protected admin API, backed by D1.
// The schema is created and the baseline seed loaded automatically on first request.

const SCHEMA = [
	`CREATE TABLE IF NOT EXISTS politicians (
		id TEXT PRIMARY KEY, name TEXT NOT NULL, first TEXT, last TEXT, chamber TEXT NOT NULL, role TEXT,
		state TEXT, district INTEGER, party TEXT, caucus TEXT, voting INTEGER DEFAULT 1, status TEXT DEFAULT 'current',
		term_start TEXT, term_end TEXT, website TEXT, contact_form TEXT, phone TEXT, office TEXT,
		next_election TEXT, twitter TEXT, twitter_alt TEXT, facebook TEXT, instagram TEXT, youtube TEXT, bluesky TEXT, mastodon TEXT,
		opensecrets_id TEXT, fec_ids TEXT, govtrack_id INTEGER, wikipedia TEXT, ballotpedia TEXT, photo_url TEXT, notes TEXT,
		lean TEXT, ideology REAL, lean_note TEXT, lean_source TEXT, phone_label TEXT, offices TEXT, committees TEXT,
		level TEXT, sdistrict TEXT, email TEXT, caucuses TEXT)`,
	`CREATE TABLE IF NOT EXISTS terms (
		politician_id TEXT NOT NULL, congress INTEGER NOT NULL, chamber TEXT, state TEXT, district INTEGER, party TEXT,
		voting INTEGER, role TEXT, PRIMARY KEY (politician_id, congress))`,
	`CREATE TABLE IF NOT EXISTS races (
		id INTEGER PRIMARY KEY AUTOINCREMENT, chamber TEXT, state TEXT, district INTEGER, special INTEGER, pvi TEXT,
		result TEXT, candidates TEXT, winner_id TEXT, exit_polls TEXT)`,
	`CREATE TABLE IF NOT EXISTS issues (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, rank INTEGER)`,
	`CREATE TABLE IF NOT EXISTS issue_polls (
		id INTEGER PRIMARY KEY AUTOINCREMENT, issue_id TEXT NOT NULL, pollster TEXT, date TEXT, stat TEXT, url TEXT, seeded INTEGER DEFAULT 0)`,
	`CREATE TABLE IF NOT EXISTS issue_positions (
		politician_id TEXT NOT NULL, issue_id TEXT NOT NULL, position TEXT NOT NULL, note TEXT, source_url TEXT, updated_at TEXT,
		PRIMARY KEY (politician_id, issue_id))`,
	`CREATE TABLE IF NOT EXISTS policies (
		id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, is_primary INTEGER DEFAULT 0, sort INTEGER DEFAULT 0,
		bill_house TEXT, bill_senate TEXT, url TEXT)`,
	`CREATE TABLE IF NOT EXISTS positions (
		politician_id TEXT NOT NULL, policy_id TEXT NOT NULL, stance TEXT NOT NULL, note TEXT, source_url TEXT,
		updated_at TEXT, PRIMARY KEY (politician_id, policy_id))`,
	`CREATE TABLE IF NOT EXISTS outlets (
		id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT, website TEXT, logo_url TEXT,
		contact_url TEXT, notes TEXT)`,
	`CREATE TABLE IF NOT EXISTS appearances (
		id INTEGER PRIMARY KEY AUTOINCREMENT, politician_id TEXT NOT NULL, outlet_id INTEGER, policy_id TEXT,
		date TEXT, title TEXT, clip_url TEXT, signal TEXT, quote TEXT, notes TEXT, created_at TEXT, kind TEXT, post_url TEXT)`,
	`CREATE TABLE IF NOT EXISTS donors (
		id INTEGER PRIMARY KEY AUTOINCREMENT, politician_id TEXT NOT NULL, donor_name TEXT NOT NULL, donor_type TEXT,
		sector TEXT, amount REAL, cycle TEXT, source_url TEXT, notes TEXT)`,
	`CREATE TABLE IF NOT EXISTS finance (politician_id TEXT PRIMARY KEY, as_of TEXT, data TEXT)`,
	// Money figures set by hand in the admin panel; merged over the FEC data on every seed refresh.
	`CREATE TABLE IF NOT EXISTS finance_override (politician_id TEXT PRIMARY KEY, data TEXT NOT NULL, note TEXT, source_url TEXT, updated_at TEXT)`,
	// Photos uploaded in the admin panel, base64, served at /api/photo/<id>.
	`CREATE TABLE IF NOT EXISTS photos (politician_id TEXT PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT)`,
	`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`,
	`CREATE TABLE IF NOT EXISTS changes (
		id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, politician_id TEXT, kind TEXT NOT NULL, field TEXT,
		old TEXT, new TEXT, note TEXT, source_url TEXT, actor TEXT, hidden INTEGER DEFAULT 0)`,
	`CREATE INDEX IF NOT EXISTS idx_changes_pol ON changes (politician_id, at)`,
	`CREATE INDEX IF NOT EXISTS idx_changes_at ON changes (at)`,
	`CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT PRIMARY KEY, fails INTEGER, window_start INTEGER, locked_until INTEGER)`,
	`CREATE TABLE IF NOT EXISTS x_cache (handle TEXT PRIMARY KEY, user_id TEXT, fetched_at INTEGER, data TEXT)`,
	// Agenda: priorities, first-day/week/month/year plans, polling, unpopular positions and a dated timeline (JSON).
	// source = 'seed' rows refresh with the research files; 'admin' rows (edited in the admin panel) are kept.
	`CREATE TABLE IF NOT EXISTS agenda (politician_id TEXT PRIMARY KEY, data TEXT, source TEXT DEFAULT 'seed', updated_at TEXT)`,
	`CREATE TABLE IF NOT EXISTS key_votes (
		id TEXT PRIMARY KEY, chamber TEXT, rollnumber INTEGER, date TEXT, sort INTEGER, title TEXT, question TEXT,
		yes_means TEXT, coverage_side TEXT, source_url TEXT, tally TEXT, hidden INTEGER DEFAULT 0)`,
	`CREATE TABLE IF NOT EXISTS member_votes (vote_id TEXT NOT NULL, politician_id TEXT NOT NULL, vote TEXT, PRIMARY KEY (vote_id, politician_id))`,
	`CREATE INDEX IF NOT EXISTS idx_app_pol ON appearances (politician_id)`,
	`CREATE INDEX IF NOT EXISTS idx_donor_pol ON donors (politician_id)`,
];

const COLS = {
	politicians: ["id", "name", "first", "last", "chamber", "role", "state", "district", "party", "caucus", "voting",
		"status", "term_start", "term_end", "next_election", "website", "contact_form", "phone", "office", "twitter", "twitter_alt",
		"facebook", "instagram", "youtube", "bluesky", "mastodon", "opensecrets_id", "fec_ids", "govtrack_id",
		"wikipedia", "ballotpedia", "photo_url", "notes", "lean", "ideology", "lean_note", "phone_label", "offices", "committees",
		"level", "sdistrict", "email", "caucuses"],
	terms: ["politician_id", "congress", "chamber", "state", "district", "party", "voting", "role"],
	races: ["chamber", "state", "district", "special", "pvi", "result", "candidates", "winner_id", "exit_polls"],
	issues: ["id", "name", "description", "rank"],
	issue_polls: ["issue_id", "pollster", "date", "stat", "url"],
	issue_positions: ["politician_id", "issue_id", "position", "note", "source_url", "updated_at"],
	key_votes: ["id", "chamber", "rollnumber", "date", "sort", "title", "question", "yes_means", "coverage_side", "source_url", "tally"],
	policies: ["id", "name", "description", "is_primary", "sort", "bill_house", "bill_senate", "url"],
	positions: ["politician_id", "policy_id", "stance", "note", "source_url", "updated_at"],
	outlets: ["name", "kind", "website", "logo_url", "contact_url", "notes"],
	appearances: ["politician_id", "outlet_id", "policy_id", "date", "title", "clip_url", "signal", "quote", "notes", "kind", "post_url"],
	donors: ["politician_id", "donor_name", "donor_type", "sector", "amount", "cycle", "source_url", "notes"],
};
const REQUIRED = {
	politicians: ["id", "name", "chamber"], policies: ["id", "name"], outlets: ["name"],
	appearances: ["politician_id"], donors: ["politician_id", "donor_name"],
	issues: ["id", "name"], issue_polls: ["issue_id", "stat"],
};
const STANCES = ["supports", "public_option", "unclear", "opposes", "unknown"];
// Left/right scale used for a member's overall lean and for their position on each issue.
const SCALE = ["left3", "left2", "left1", "center", "right1", "right2", "right3", "unknown"];

// ---------------------------------------------------------------- change log
// An append-only public record of edits that matter (stances, lean, entries, donors, profile facts),
// with old and new values. Admins can hide an entry (e.g. a typo fix) but not delete it.
const now = () => new Date().toISOString();
const change = (db, c) => db.prepare(`INSERT INTO changes (at, politician_id, kind, field, old, new, note, source_url, actor)
	VALUES (?,?,?,?,?,?,?,?,?)`).bind(c.at || now(), c.politician_id ?? null, c.kind, c.field ?? null,
	c.old == null ? null : String(c.old), c.new == null ? null : String(c.new), c.note ?? null, c.source_url ?? null, c.actor || "admin");
const PROFILE_FIELDS = ["name", "party", "chamber", "role", "state", "district", "status", "voting", "phone", "website", "twitter", "term_end", "next_election"];
// Earlier seeded wording of the Medicare for All description; replaced on refresh only if never hand-edited.
const OLD_POLICY_TEXT = ["Single-payer national health insurance: the Medicare for All Act (H.R.3069 / S.1506, 119th Congress). A public option does not count as support."];

let ready = null;

// Columns added after the first deploy. ALTER fails harmlessly if the column exists.
const MIGRATIONS = [
	"ALTER TABLE politicians ADD COLUMN next_election TEXT",
	"ALTER TABLE appearances ADD COLUMN kind TEXT",
	"ALTER TABLE appearances ADD COLUMN post_url TEXT",
	"ALTER TABLE politicians ADD COLUMN lean TEXT",
	"ALTER TABLE politicians ADD COLUMN ideology REAL",
	"ALTER TABLE politicians ADD COLUMN lean_note TEXT",
	"ALTER TABLE politicians ADD COLUMN lean_source TEXT",
	"ALTER TABLE politicians ADD COLUMN phone_label TEXT",
	"ALTER TABLE politicians ADD COLUMN offices TEXT",
	"ALTER TABLE politicians ADD COLUMN committees TEXT",
	"ALTER TABLE politicians ADD COLUMN level TEXT",
	"ALTER TABLE politicians ADD COLUMN sdistrict TEXT",
	"ALTER TABLE politicians ADD COLUMN email TEXT",
	"ALTER TABLE politicians ADD COLUMN caucuses TEXT",
	"ALTER TABLE politicians ADD COLUMN photo_source TEXT",
	"CREATE INDEX IF NOT EXISTS idx_pol_level ON politicians (level, state)",
];

async function init(db) {
	await db.batch(SCHEMA.map((s) => db.prepare(s)));
	for (const m of MIGRATIONS) await db.prepare(m).run().catch(() => {});
	const seed = (await import("../seed/seed.json")).default;
	// Replace old seeded wording of policy descriptions (only if it was never edited by hand). Cheap; runs every start.
	await db.batch((seed.policies || []).flatMap((pol) => OLD_POLICY_TEXT.map((old) =>
		db.prepare("UPDATE policies SET description = ? WHERE id = ? AND description = ?").bind(pol.description, pol.id, old))));
	const have = await db.prepare("SELECT value FROM meta WHERE key = 'seed_version'").first();
	if (have?.value === seed.version) return;
	// Load or refresh the baseline. Roster and FEC figures are replaced; anything entered by hand
	// (stances you changed, appearances, donors, outlets, policies, people you added) is kept.
	const before = have ? new Map((await db.prepare("SELECT politician_id, stance FROM positions WHERE policy_id = 'm4a'").all()).results.map((r) => [r.politician_id, r.stance])) : null;
	// Only people already on the site get "data update" log entries; newly added people would flood the log.
	const existed = have ? new Set((await db.prepare("SELECT id FROM politicians").all()).results.map((r) => r.id)) : null;
	const stmts = [], sizes = new Map();
	const bulk = (sql, cols, rows, size) => {
		const sel = cols.map((c) => `json_extract(value,'$.${c}')`).join(",");
		for (let i = 0; i < rows.length; i += size) {
			const arg = JSON.stringify(rows.slice(i, i + size));
			const st = db.prepare(sql.replace("%COLS%", cols.join(",")).replace("%SEL%", sel)).bind(arg);
			sizes.set(st, arg.length);
			stmts.push(st);
		}
	};
	const ids = seed.politicians.map((p) => p.id);
	// People in the old baseline who are not in the new one become "former" (hidden from the dashboard, history kept).
	stmts.push(db.prepare("UPDATE politicians SET status = 'former' WHERE id NOT LIKE 'X-%' AND id NOT IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)));
	// A lean you set by hand (lean_source = 'admin') survives refreshes; otherwise the voting-record lean is updated.
	const keepAdmin = (c) => `${c} = CASE WHEN politicians.lean_source = 'admin' THEN politicians.${c} ELSE excluded.${c} END`;
	const upd = COLS.politicians.filter((c) => c !== "id" && c !== "notes")
		.map((c) => (c === "lean" || c === "lean_note" ? keepAdmin(c)
			// A photo set or uploaded in the admin panel survives refreshes.
			: c === "photo_url" ? "photo_url = CASE WHEN politicians.photo_source = 'admin' THEN politicians.photo_url ELSE excluded.photo_url END"
			: `${c} = excluded.${c}`)).join(", ");
	bulk(`INSERT INTO politicians (%COLS%) SELECT %SEL% FROM json_each(?) WHERE 1 ON CONFLICT (id) DO UPDATE SET ${upd}`, COLS.politicians, seed.politicians, 120);
	bulk("INSERT OR IGNORE INTO policies (%COLS%) SELECT %SEL% FROM json_each(?)", COLS.policies, seed.policies, 100);
	// Seeded stances only fill gaps or replace earlier seeded ones; a stance you edited by hand is never overwritten.
	stmts.push(db.prepare("DELETE FROM positions WHERE note LIKE 'Lead sponsor of %' OR note LIKE 'Original cosponsor of %' OR note LIKE 'Cosponsor of %' OR note LIKE 'Researched Nov 2026:%'"));
	bulk("INSERT OR IGNORE INTO positions (%COLS%) SELECT %SEL% FROM json_each(?)", COLS.positions, seed.positions, 400);
	if (!have) bulk("INSERT INTO outlets (%COLS%) SELECT %SEL% FROM json_each(?)", COLS.outlets, seed.outlets, 100);
	stmts.push(db.prepare("DELETE FROM terms"));
	bulk("INSERT INTO terms (%COLS%) SELECT %SEL% FROM json_each(?)", COLS.terms, seed.terms || [], 300);
	stmts.push(db.prepare("DELETE FROM races"));
	bulk("INSERT INTO races (%COLS%) SELECT %SEL% FROM json_each(?)", COLS.races,
		(seed.races || []).map((r) => ({ ...r, candidates: JSON.stringify(r.candidates), exit_polls: JSON.stringify(r.exit_polls || []) })), 120);
	bulk("INSERT OR IGNORE INTO issues (%COLS%) SELECT %SEL% FROM json_each(?)", COLS.issues, seed.issues || [], 100);
	stmts.push(db.prepare("DELETE FROM issue_polls WHERE seeded = 1"));
	bulk("INSERT INTO issue_polls (%COLS%, seeded) SELECT %SEL%, 1 FROM json_each(?)", COLS.issue_polls, seed.issue_polls || [], 150);
	// Key votes: your edits to the wording, side or visibility are kept; tallies refresh.
	bulk("INSERT INTO key_votes (%COLS%) SELECT %SEL% FROM json_each(?) WHERE 1 ON CONFLICT (id) DO UPDATE SET tally = excluded.tally",
		COLS.key_votes, (seed.key_votes || []).map((v) => ({ ...v, tally: JSON.stringify(v.tally || {}) })), 50);
	stmts.push(db.prepare("DELETE FROM member_votes"));
	bulk("INSERT INTO member_votes (vote_id, politician_id, vote) SELECT json_extract(value,'$.vote_id'), json_extract(value,'$.politician_id'), json_extract(value,'$.vote') FROM json_each(?)",
		[], seed.member_votes || [], 400);
	bulk(`INSERT INTO agenda (politician_id, data, source, updated_at) SELECT json_extract(value,'$.politician_id'), json_extract(value,'$.data'), 'seed', json_extract(value,'$.updated_at')
		FROM json_each(?) WHERE 1 ON CONFLICT (politician_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at WHERE agenda.source = 'seed'`,
		[], (seed.agenda || []).map((a) => ({ ...a, data: JSON.stringify(a.data) })), 20);
	stmts.push(db.prepare("DELETE FROM finance"));
	bulk("INSERT INTO finance (%COLS%) SELECT %SEL% FROM json_each(?)", ["politician_id", "as_of", "data"], seed.finance.map((f) => ({ ...f, data: JSON.stringify(f.data) })), 60);
	stmts.push(...applyOverrides(db));
	stmts.push(db.prepare("INSERT INTO meta (key, value) VALUES ('seed_version', ?), ('seed_meta', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(seed.version, JSON.stringify(seed.meta || {})));
	// D1 caps one batch at 32 MiB, so send the load in parts, in order. The seed version is written by the
	// last statement, so if a part fails the next request starts the load over.
	for (let i = 0, part = [], bytes = 0; i < stmts.length; i++) {
		const n = sizes.get(stmts[i]) || 200;
		if (part.length && bytes + n > 12e6) { await db.batch(part); part = []; bytes = 0; }
		part.push(stmts[i]); bytes += n;
		if (i === stmts.length - 1) await db.batch(part);
	}
	if (before) {
		// Log Medicare for All stance changes that came with this data update (new research, cosponsorships).
		const after = (await db.prepare("SELECT politician_id, stance, note, source_url FROM positions WHERE policy_id = 'm4a'").all()).results;
		const live = new Set((await db.prepare("SELECT id FROM politicians WHERE status != 'former'").all()).results.map((r) => r.id));
		const logs = [];
		for (const r of after) {
			const was = before.get(r.politician_id) || "unknown";
			if (was !== r.stance && live.has(r.politician_id) && existed.has(r.politician_id)) logs.push(change(db, { politician_id: r.politician_id, kind: "stance", field: "m4a", old: was, new: r.stance, note: r.note, source_url: r.source_url, actor: "data update" }));
		}
		for (const [pid, was] of before) {
			if (!after.some((r) => r.politician_id === pid) && was !== "unknown" && live.has(pid)) logs.push(change(db, { politician_id: pid, kind: "stance", field: "m4a", old: was, new: "unknown", actor: "data update" }));
		}
		for (let i = 0; i < logs.length; i += 80) await db.batch(logs.slice(i, i + 80));
	}
}

const json = (data, status = 200, headers = {}) =>
	new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const fail = (status, error) => json({ error }, status);

// ---------------------------------------------------------------- auth
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function hmac(secret, msg) {
	const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	return hex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
async function safeEqual(a, b) {
	const [x, y] = await Promise.all([hmac("cmp", a), hmac("cmp", b)]);
	let d = 0;
	for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
	return d === 0;
}
async function makeToken(env) {
	const exp = Date.now() + 1000 * 60 * 60 * 24 * 14;
	return `${exp}.${await hmac(env.ADMIN_PASSWORD, `session:${exp}`)}`;
}
async function isAdmin(req, env) {
	if (!env.ADMIN_PASSWORD) return false;
	const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)wsitw=([^;]+)/);
	if (!m) return false;
	const [exp, sig] = m[1].split(".");
	if (!exp || !sig || Number(exp) < Date.now()) return false;
	return safeEqual(sig, await hmac(env.ADMIN_PASSWORD, `session:${exp}`));
}
const cookie = (req, value, maxAge) =>
	`wsitw=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${new URL(req.url).protocol === "https:" ? "; Secure" : ""}`;

// ---------------------------------------------------------------- helpers
const clean = (table, body) => {
	const out = {};
	for (const c of COLS[table]) {
		if (body[c] === undefined) continue;
		let v = body[c];
		if (typeof v === "string") v = v.trim();
		out[c] = v === "" ? null : v;
	}
	return out;
};
const safeUrl = (u) => !u || /^https?:\/\//i.test(u) || /^\/api\/photo\/[^/]+(\?v=\d+)?$/.test(u);
const URL_FIELDS = ["post_url", "website", "contact_form", "logo_url", "contact_url", "clip_url", "source_url", "photo_url", "url", "youtube"];
const badUrl = (row) => URL_FIELDS.find((f) => row[f] != null && !safeUrl(String(row[f])));

// Card sizes from the admin panel: whole numbers inside CARD_RANGE; returns an error message otherwise.
function cardSizes(body, range) {
	const out = {};
	for (const [k, [lo, hi]] of Object.entries(range)) {
		if (body[k] === undefined || body[k] === "") continue;
		const n = Math.round(Number(body[k]));
		if (!(n >= lo && n <= hi)) return `${k} must be between ${lo} and ${hi}`;
		out[k] = n;
	}
	return out;
}

// Re-apply hand-set money figures over the seeded finance rows (json_patch merges nested objects).
const applyOverrides = (db, id = null) => [
	db.prepare(`INSERT INTO finance (politician_id, as_of, data) SELECT o.politician_id, o.updated_at, '{}' FROM finance_override o
		WHERE (?1 IS NULL OR o.politician_id = ?1) AND NOT EXISTS (SELECT 1 FROM finance f WHERE f.politician_id = o.politician_id)`).bind(id),
	db.prepare(`UPDATE finance SET data = json_patch(data, (SELECT o.data FROM finance_override o WHERE o.politician_id = finance.politician_id))
		WHERE politician_id IN (SELECT politician_id FROM finance_override WHERE ?1 IS NULL OR politician_id = ?1)`).bind(id),
];
// Money figures the admin panel may set, as paths into finance.data.
const MONEY_FIELDS = ["totals.receipts", "totals.pacs", "health_total", "employees.total", "outside.support", "outside.oppose",
	"israel.aipac.direct", "israel.aipac.earmarked", "israel.aipac.udp_support", "israel.aipac.udp_oppose", "israel.for", "israel.against",
	"israel.career.for", "israel.career.vs_opponents", "israel.career.against", "israel.trackaipac.total"];

// Site look set in admin (meta 'look'). Highlights are what profiles, hover cards and share cards call out
// besides Medicare for All: policies (by id, shown as stance banners) and money flags.
const HIGHLIGHT_MONEY = ["pro_israel", "ai", "dsa"];
const LOOK_DEFAULT = { drawer_w: 640, hover_w: 420, profile_text: 1, highlights: { policies: [], money: ["pro_israel", "ai"] } };

async function bootstrap(db) {
	const [pols, policies, positions, outlets, apps, meta, logo, hover, textScale, look, card, terms, issues, polls, kv, mv] = await db.batch([
		db.prepare(`SELECT p.id, p.name, p.last, p.chamber, p.role, p.state, p.district, p.party, p.voting, p.status,
			p.term_end, p.next_election, p.photo_url, p.twitter, p.lean, p.ideology, p.phone, p.phone_label, p.caucuses,
			EXISTS (SELECT 1 FROM json_each(COALESCE(p.committees,'[]')) WHERE json_extract(value,'$.health') = 1) AS health_cmte,
			json_extract(f.data,'$.health_total') AS health_total,
			COALESCE(json_extract(f.data,'$.employees.total'),0) AS health_emp,
			json_extract(f.data,'$.totals.receipts') AS receipts,
			json_extract(f.data,'$.totals.pacs') AS pacs,
			COALESCE(json_extract(f.data,'$.outside.support'),0) AS outside_support,
			COALESCE(json_extract(f.data,'$.outside.oppose'),0) AS outside_oppose,
			json_extract(f.data,'$.israel.aipac') AS aipac,
			json_extract(f.data,'$.israel.for') AS israel_for,
			json_extract(f.data,'$.israel.against') AS israel_against,
			json_extract(f.data,'$.israel.trackaipac') AS trackaipac,
			json_extract(f.data,'$.industries.ai.pacs') + COALESCE(json_extract(f.data,'$.industries.ai.outside_for'), 0) AS ai_money,
			CASE WHEN json_extract(f.data,'$.israel.career') IS NOT NULL THEN json_object('for', json_extract(f.data,'$.israel.career.for'), 'vs_opponents', json_extract(f.data,'$.israel.career.vs_opponents'),
				'against', json_extract(f.data,'$.israel.career.against'), 'first_cycle', json_extract(f.data,'$.israel.career.first_cycle'),
				'aipac', json_extract(f.data,'$.israel.career.aipac')) END AS israel_career,
			json_extract(f.data,'$.alignment.level') AS align
			FROM politicians p LEFT JOIN finance f ON f.politician_id = p.id
			WHERE COALESCE(p.level, 'federal') != 'state' ORDER BY p.last, p.name`),
		db.prepare("SELECT * FROM policies ORDER BY is_primary DESC, sort, name"),
		db.prepare("SELECT politician_id, policy_id, stance, note, source_url, updated_at FROM positions"),
		db.prepare("SELECT * FROM outlets ORDER BY name"),
		db.prepare(`SELECT a.*, o.name AS outlet_name, o.logo_url AS outlet_logo, o.website AS outlet_website
			FROM appearances a LEFT JOIN outlets o ON o.id = a.outlet_id ORDER BY a.date DESC, a.id DESC LIMIT 500`),
		db.prepare("SELECT value FROM meta WHERE key = 'seed_meta'"),
		db.prepare("SELECT value FROM meta WHERE key = 'logo'"),
		db.prepare("SELECT value FROM meta WHERE key = 'hover'"),
		db.prepare("SELECT value FROM meta WHERE key = 'text_scale'"),
		db.prepare("SELECT value FROM meta WHERE key = 'look'"),
		db.prepare("SELECT value FROM meta WHERE key = 'card'"),
		db.prepare("SELECT * FROM terms"),
		db.prepare("SELECT * FROM issues ORDER BY rank, name"),
		db.prepare("SELECT * FROM issue_polls ORDER BY date DESC"),
		db.prepare("SELECT * FROM key_votes ORDER BY date, sort"),
		db.prepare("SELECT vote_id, politician_id, vote FROM member_votes"),
	]);
	return { meta: JSON.parse(meta.results[0]?.value || "{}"), logo: logo.results[0]?.value || "A", hover: hover.results[0]?.value || "card", text_scale: JSON.parse(textScale.results[0]?.value || "{}"), look: { ...LOOK_DEFAULT, ...JSON.parse(look.results[0]?.value || "{}") }, card: JSON.parse(card.results[0]?.value || "{}"), terms: terms.results, issues: issues.results,
		issue_polls: polls.results, scale: SCALE,
		key_votes: kv.results.map((v) => ({ ...v, tally: JSON.parse(v.tally || "{}") })),
		member_votes: mv.results.map((m) => [m.vote_id, m.politician_id, m.vote]), politicians: pols.results, policies: policies.results, positions: positions.results,
		outlets: outlets.results, appearances: apps.results, stances: STANCES };
}

async function profile(db, id) {
	const [p, pos, apps, donors, fin, ipos, terms, ag] = await db.batch([
		db.prepare("SELECT * FROM politicians WHERE id = ?").bind(id),
		db.prepare("SELECT * FROM positions WHERE politician_id = ?").bind(id),
		db.prepare(`SELECT a.*, o.name AS outlet_name, o.logo_url AS outlet_logo, o.website AS outlet_website
			FROM appearances a LEFT JOIN outlets o ON o.id = a.outlet_id WHERE a.politician_id = ? ORDER BY a.date DESC, a.id DESC`).bind(id),
		db.prepare("SELECT * FROM donors WHERE politician_id = ? ORDER BY amount DESC").bind(id),
		db.prepare("SELECT as_of, data FROM finance WHERE politician_id = ?").bind(id),
		db.prepare("SELECT * FROM issue_positions WHERE politician_id = ?").bind(id),
		db.prepare("SELECT * FROM terms WHERE politician_id = ? ORDER BY congress").bind(id),
		db.prepare("SELECT data, source, updated_at FROM agenda WHERE politician_id = ?").bind(id),
	]);
	if (!p.results.length) return null;
	const f = fin.results[0], a = ag.results[0];
	return { politician: p.results[0], positions: pos.results, appearances: apps.results, donors: donors.results,
		issue_positions: ipos.results, terms: terms.results,
		agenda: a ? { ...JSON.parse(a.data || "{}"), _source: a.source, _updated: a.updated_at } : null,
		finance: f ? { as_of: f.as_of, ...JSON.parse(f.data) } : null };
}

async function admin(req, env, parts) {
	const db = env.DB;
	const [table, id] = parts;
	const method = req.method;
	const body = method === "DELETE" ? {} : await req.json().catch(() => ({}));

	if (table === "positions" && method === "PUT") {
		const row = clean("positions", body);
		if (!row.politician_id || !row.policy_id || !STANCES.includes(row.stance)) return fail(400, "politician_id, policy_id and a valid stance are required");
		if (badUrl(row)) return fail(400, "Links must start with http:// or https://");
		const prev = await db.prepare("SELECT stance, note, source_url FROM positions WHERE politician_id = ? AND policy_id = ?").bind(row.politician_id, row.policy_id).first();
		const stmts = [db.prepare(`INSERT INTO positions (politician_id, policy_id, stance, note, source_url, updated_at)
			VALUES (?,?,?,?,?,?) ON CONFLICT (politician_id, policy_id) DO UPDATE SET
			stance = excluded.stance, note = excluded.note, source_url = excluded.source_url, updated_at = excluded.updated_at`)
			.bind(row.politician_id, row.policy_id, row.stance, row.note ?? null, row.source_url ?? null, new Date().toISOString().slice(0, 10))];
		const was = prev?.stance || "unknown";
		if (was !== row.stance) stmts.push(change(db, { politician_id: row.politician_id, kind: "stance", field: row.policy_id, old: was, new: row.stance, note: row.note, source_url: row.source_url }));
		else if ((prev?.note || null) !== (row.note ?? null) || (prev?.source_url || null) !== (row.source_url ?? null)) stmts.push(change(db, { politician_id: row.politician_id, kind: "evidence", field: row.policy_id, old: prev?.note, new: row.note, source_url: row.source_url }));
		await db.batch(stmts);
		return json({ ok: true });
	}
	if (table === "issue_positions" && method === "PUT") {
		const row = clean("issue_positions", body);
		if (!row.politician_id || !row.issue_id || !SCALE.includes(row.position)) return fail(400, "politician_id, issue_id and a valid position are required");
		if (badUrl(row)) return fail(400, "Links must start with http:// or https://");
		const prev = await db.prepare("SELECT position FROM issue_positions WHERE politician_id = ? AND issue_id = ?").bind(row.politician_id, row.issue_id).first();
		const stmts = [db.prepare(`INSERT INTO issue_positions (politician_id, issue_id, position, note, source_url, updated_at)
			VALUES (?,?,?,?,?,?) ON CONFLICT (politician_id, issue_id) DO UPDATE SET
			position = excluded.position, note = excluded.note, source_url = excluded.source_url, updated_at = excluded.updated_at`)
			.bind(row.politician_id, row.issue_id, row.position, row.note ?? null, row.source_url ?? null, new Date().toISOString().slice(0, 10))];
		if ((prev?.position || "unknown") !== row.position) stmts.push(change(db, { politician_id: row.politician_id, kind: "issue", field: row.issue_id, old: prev?.position || "unknown", new: row.position, note: row.note, source_url: row.source_url }));
		await db.batch(stmts);
		return json({ ok: true });
	}
	if (table === "agenda" && method === "PUT" && id) {
		// The whole agenda as JSON (see data/raw/research/agenda/SCHEMA.md); every link must be http(s).
		const data = body.data;
		if (!data || typeof data !== "object" || Array.isArray(data)) return fail(400, "Send the agenda as a JSON object");
		const urls = JSON.stringify(data).match(/"(?:source_url|url)":"([^"]*)"/g) || [];
		if (urls.some((u) => { const v = u.split('":"')[1].slice(0, -1); return v && !/^https?:\/\//.test(v); })) return fail(400, "Links must start with http:// or https://");
		const exists = await db.prepare("SELECT id FROM politicians WHERE id = ?").bind(id).first();
		if (!exists) return fail(404, "No such person");
		await db.batch([db.prepare(`INSERT INTO agenda (politician_id, data, source, updated_at) VALUES (?,?,'admin',?)
			ON CONFLICT (politician_id) DO UPDATE SET data = excluded.data, source = 'admin', updated_at = excluded.updated_at`).bind(id, JSON.stringify(data), new Date().toISOString().slice(0, 10)),
			change(db, { politician_id: id, kind: "evidence", field: "agenda", note: "Agenda edited" })]);
		return json({ ok: true });
	}
	if (table === "card" && (method === "PUT" || method === "DELETE")) {
		if (method === "DELETE") { await db.prepare("DELETE FROM meta WHERE key = 'card'").run(); return json({ ok: true }); }
		const { CARD_RANGE } = await import("./og/card.js");
		const cs = cardSizes(body, CARD_RANGE);
		if (typeof cs === "string") return fail(400, cs);
		await db.prepare("INSERT INTO meta (key, value) VALUES ('card', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(cs)).run();
		return json({ ok: true, card: cs });
	}
	if (table === "card_preview" && method === "GET" && id) {
		const { renderCard, CARD_RANGE } = await import("./og/card.js");
		let raw = {};
		try { raw = JSON.parse(new URL(req.url).searchParams.get("cs") || "{}"); } catch { return fail(400, "Bad sizes"); }
		const cs = cardSizes(raw, CARD_RANGE);
		if (typeof cs === "string") return fail(400, cs);
		const p = await cardData(env, id);
		if (!p) return fail(404, "No such person");
		if (/^\/api\/photo\//.test(p.photo_url || "")) {
			const up = await db.prepare("SELECT type, data FROM photos WHERE politician_id = ?").bind(p.id).first();
			if (up && up.type !== "image/webp") p.photo_data = `data:${up.type};base64,${up.data}`;
		}
		const png = await renderCard(p, new URL(req.url).host, cs, new URL(req.url).searchParams.get("square") === "1");
		return new Response(png, { headers: { "content-type": "image/png", "cache-control": "no-store" } });
	}
	if (table === "look" && method === "PUT") {
		// Partial update of the site look: sizes and highlights. Each key is checked; unknown keys are dropped.
		const cur = { ...LOOK_DEFAULT, ...JSON.parse((await db.prepare("SELECT value FROM meta WHERE key = 'look'").first())?.value || "{}") };
		const num = (k, lo, hi) => { if (body[k] === undefined) return; const n = Number(body[k]); if (!(n >= lo && n <= hi)) throw new Error(k); cur[k] = Math.round(n * 100) / 100; };
		try { num("drawer_w", 480, 1000); num("hover_w", 300, 700); num("profile_text", 0.9, 1.5); } catch (e) { return fail(400, `${e.message} out of range`); }
		if (body.highlights !== undefined) {
			const hl = body.highlights || {};
			const pol = new Set((await db.prepare("SELECT id FROM policies").all()).results.map((r) => r.id));
			cur.highlights = { policies: (hl.policies || []).filter((x) => pol.has(x)).slice(0, 4), money: (hl.money || []).filter((x) => HIGHLIGHT_MONEY.includes(x)) };
		}
		await db.prepare("INSERT INTO meta (key, value) VALUES ('look', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(cur)).run();
		return json({ ok: true, look: cur });
	}
	if (table === "text_scale" && method === "PUT") {
		const all = Number(body.all), small = Number(body.small);
		if (!(all >= 0.8 && all <= 1.6) || !(small >= 1 && small <= 1.6)) return fail(400, "Text size out of range");
		await db.prepare("INSERT INTO meta (key, value) VALUES ('text_scale', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
			.bind(JSON.stringify({ all: Math.round(all * 100) / 100, small: Math.round(small * 100) / 100 })).run();
		return json({ ok: true });
	}
	if (table === "hover" && method === "PUT") {
		if (!["text", "card"].includes(body.choice)) return fail(400, "Pick text or card");
		await db.prepare("INSERT INTO meta (key, value) VALUES ('hover', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(body.choice).run();
		return json({ ok: true });
	}
	if (table === "logo" && method === "PUT") {
		if (!["A", "D", "E"].includes(body.choice)) return fail(400, "Pick logo A, D or E");
		const prev = (await db.prepare("SELECT value FROM meta WHERE key = 'logo'").first())?.value || "A";
		await db.batch([db.prepare("INSERT INTO meta (key, value) VALUES ('logo', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(body.choice),
			change(db, { kind: "profile", field: "site logo", old: prev, new: body.choice })]);
		return json({ ok: true });
	}
	if (table === "photo" && id && (method === "PUT" || method === "DELETE")) {
		const prev = await db.prepare("SELECT photo_url FROM politicians WHERE id = ?").bind(id).first();
		if (!prev) return fail(404, "No such person");
		if (method === "DELETE") {
			// Back to the photo from the data refresh.
			const seed = (await import("../seed/seed.json")).default;
			const orig = seed.politicians.find((p) => p.id === id)?.photo_url ?? null;
			await db.batch([db.prepare("DELETE FROM photos WHERE politician_id = ?").bind(id),
				db.prepare("UPDATE politicians SET photo_url = ?, photo_source = NULL WHERE id = ?").bind(orig, id),
				change(db, { politician_id: id, kind: "profile", field: "photo_url", old: prev.photo_url, new: orig })]);
			return json({ ok: true, photo_url: orig });
		}
		const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ""));
		if (!m) return fail(400, "Send a JPEG, PNG or WebP image");
		if (m[2].length > 1_400_000) return fail(400, "Image is too large (1 MB max). Resize it first.");
		const url = `/api/photo/${encodeURIComponent(id)}?v=${Date.now()}`;
		await db.batch([
			db.prepare(`INSERT INTO photos (politician_id, type, data, updated_at) VALUES (?,?,?,?)
				ON CONFLICT (politician_id) DO UPDATE SET type = excluded.type, data = excluded.data, updated_at = excluded.updated_at`).bind(id, m[1], m[2], new Date().toISOString()),
			db.prepare("UPDATE politicians SET photo_url = ?, photo_source = 'admin' WHERE id = ?").bind(url, id),
			change(db, { politician_id: id, kind: "profile", field: "photo_url", old: prev.photo_url, new: "uploaded photo" })]);
		return json({ ok: true, photo_url: url });
	}
	if (table === "finance" && id && (method === "PUT" || method === "DELETE")) {
		const exists = await db.prepare("SELECT id FROM politicians WHERE id = ?").bind(id).first();
		if (!exists) return fail(404, "No such person");
		if (method === "DELETE") {
			const seed = (await import("../seed/seed.json")).default;
			const orig = seed.finance.find((f) => f.politician_id === id);
			await db.batch([db.prepare("DELETE FROM finance_override WHERE politician_id = ?").bind(id),
				orig ? db.prepare(`INSERT INTO finance (politician_id, as_of, data) VALUES (?,?,?)
					ON CONFLICT (politician_id) DO UPDATE SET as_of = excluded.as_of, data = excluded.data`).bind(id, orig.as_of, JSON.stringify(orig.data))
					: db.prepare("DELETE FROM finance WHERE politician_id = ?").bind(id),
				change(db, { politician_id: id, kind: "profile", field: "money", new: "hand-set money figures removed" })]);
			return json({ ok: true });
		}
		// body.values: {"totals.receipts": 123, ...}; a blank value leaves the FEC figure in place.
		const patch = {}, shown = [];
		for (const [k, raw] of Object.entries(body.values || {})) {
			if (!MONEY_FIELDS.includes(k) || raw === "" || raw == null) continue;
			const n = Number(String(raw).replace(/[$,\s]/g, ""));
			if (!Number.isFinite(n) || n < 0 || n > 5e9) return fail(400, `${k}: enter a dollar amount`);
			let o = patch;
			const path = k.split(".");
			for (const seg of path.slice(0, -1)) o = o[seg] ??= {};
			o[path.at(-1)] = Math.round(n * 100) / 100;
			shown.push(`${k} = $${Math.round(n).toLocaleString("en-US")}`);
		}
		if (!shown.length) return fail(400, "Enter at least one amount");
		const note = typeof body.note === "string" ? body.note.trim() || null : null;
		const src = typeof body.source_url === "string" ? body.source_url.trim() || null : null;
		if (src && !/^https?:\/\//i.test(src)) return fail(400, "Links must start with http:// or https://");
		const prev = await db.prepare("SELECT data FROM finance_override WHERE politician_id = ?").bind(id).first();
		await db.batch([
			db.prepare(`INSERT INTO finance_override (politician_id, data, note, source_url, updated_at) VALUES (?,?,?,?,?)
				ON CONFLICT (politician_id) DO UPDATE SET data = json_patch(finance_override.data, excluded.data), note = excluded.note,
				source_url = excluded.source_url, updated_at = excluded.updated_at`).bind(id, JSON.stringify(patch), note, src, new Date().toISOString().slice(0, 10)),
			...applyOverrides(db, id),
			change(db, { politician_id: id, kind: "profile", field: "money", old: prev ? "hand-set" : "FEC data", new: shown.join("; "), note, source_url: src }),
		]);
		return json({ ok: true });
	}
	if (table === "lean" && method === "PUT" && id) {
		if (!SCALE.includes(body.lean)) return fail(400, "Pick a valid lean");
		const note = typeof body.lean_note === "string" ? body.lean_note.trim() || null : null;
		const prev = await db.prepare("SELECT lean FROM politicians WHERE id = ?").bind(id).first();
		const stmts = [db.prepare("UPDATE politicians SET lean = ?, lean_note = ?, lean_source = 'admin' WHERE id = ?").bind(body.lean, note, id)];
		if ((prev?.lean || "unknown") !== body.lean) stmts.push(change(db, { politician_id: id, kind: "lean", old: prev?.lean || "unknown", new: body.lean, note }));
		await db.batch(stmts);
		return json({ ok: true });
	}
	if (table === "key_votes" && method === "PUT" && id) {
		const allowed = ["title", "question", "yes_means", "coverage_side", "source_url", "sort", "hidden"];
		const row = {};
		for (const k of allowed) if (body[k] !== undefined) row[k] = typeof body[k] === "string" ? body[k].trim() : body[k];
		if (row.coverage_side && !["yea", "nay"].includes(row.coverage_side)) return fail(400, "Pick which vote protects coverage");
		if (row.hidden !== undefined) row.hidden = row.hidden ? 1 : 0;
		if (badUrl(row)) return fail(400, "Links must start with http:// or https://");
		const keys = Object.keys(row);
		if (!keys.length) return fail(400, "Nothing to update");
		const prev = await db.prepare("SELECT * FROM key_votes WHERE id = ?").bind(id).first();
		const stmts = [db.prepare(`UPDATE key_votes SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).bind(...keys.map((k) => row[k]), id)];
		for (const k of ["coverage_side", "hidden", "title"]) if (k in row && prev && String(prev[k] ?? "") !== String(row[k] ?? "")) stmts.push(change(db, { kind: "key_vote", field: `${id}:${k}`, old: prev[k], new: row[k] }));
		await db.batch(stmts);
		return json({ ok: true });
	}
	if (table === "changes" && method === "PUT" && id) {
		await db.prepare("UPDATE changes SET hidden = ? WHERE id = ?").bind(body.hidden ? 1 : 0, id).run();
		return json({ ok: true });
	}
	if (!["politicians", "policies", "outlets", "appearances", "donors", "issues", "issue_polls"].includes(table)) return fail(404, "Not found");
	if (table === "politicians") { delete body.lean; delete body.lean_note; delete body.ideology; delete body.offices; delete body.committees; delete body.caucuses; }
	const textKey = table === "politicians" || table === "policies" || table === "issues";

	if (method === "POST") {
		const row = clean(table, body);
		if (table === "issues" && row.rank == null) row.rank = 99;
		if (textKey && !row.id) row.id = (table === "politicians" ? "X-" : "") + String(row.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
		for (const r of REQUIRED[table]) if (row[r] == null) return fail(400, `${r} is required`);
		if (badUrl(row)) return fail(400, "Links must start with http:// or https://");
		if (table === "appearances") row.created_at = new Date().toISOString();
		const keys = Object.keys(row);
		try {
			const res = await db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`)
				.bind(...keys.map((k) => row[k])).run();
			if (table === "appearances") await change(db, { politician_id: row.politician_id, kind: "entry", field: row.kind, new: row.title || row.kind || "Entry", note: row.quote, source_url: row.clip_url || row.post_url }).run();
			if (table === "donors") await change(db, { politician_id: row.politician_id, kind: "donor", field: row.donor_type, new: `${row.donor_name}${row.amount != null ? ` ($${Math.round(row.amount).toLocaleString("en-US")})` : ""}`, note: row.notes, source_url: row.source_url }).run();
			if (table === "politicians") await change(db, { politician_id: row.id, kind: "added", new: row.name }).run();
			return json({ ok: true, id: textKey ? row.id : res.meta.last_row_id });
		} catch (e) {
			return fail(409, String(e.message || e).includes("UNIQUE") ? "That ID already exists" : "Could not save");
		}
	}
	if (!id) return fail(400, "Missing id");
	if (method === "PUT") {
		const row = clean(table, body);
		delete row.id;
		if (table === "issue_polls") row.seeded = 0; // an edited baseline poll is yours now; refreshes won't replace it
		if (badUrl(row)) return fail(400, "Links must start with http:// or https://");
		const keys = Object.keys(row);
		if (!keys.length) return fail(400, "Nothing to update");
		for (const r of REQUIRED[table]) if (r !== "id" && r in row && row[r] == null) return fail(400, `${r} is required`);
		const prev = table === "politicians" ? await db.prepare("SELECT * FROM politicians WHERE id = ?").bind(id).first() : null;
		// A photo changed by hand is kept on refresh; clearing it hands the photo back to the data refresh.
		if (prev && "photo_url" in row && (prev.photo_url ?? null) !== (row.photo_url ?? null)) {
			row.photo_source = row.photo_url ? "admin" : null;
			keys.push("photo_source");
		}
		const stmts = [db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).bind(...keys.map((k) => row[k]), id)];
		if (prev) for (const k of PROFILE_FIELDS) if (k in row && String(prev[k] ?? "") !== String(row[k] ?? "")) stmts.push(change(db, { politician_id: id, kind: "profile", field: k, old: prev[k], new: row[k] }));
		await db.batch(stmts);
		return json({ ok: true });
	}
	if (method === "DELETE") {
		const stmts = [db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id)];
		if (table === "appearances" || table === "donors" || table === "politicians") {
			const prev = await db.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(id).first();
			if (prev && table === "appearances") stmts.push(change(db, { politician_id: prev.politician_id, kind: "entry_removed", field: prev.kind, old: prev.title || prev.kind, source_url: prev.clip_url }));
			if (prev && table === "donors") stmts.push(change(db, { politician_id: prev.politician_id, kind: "donor_removed", old: prev.donor_name }));
			if (prev && table === "politicians") stmts.push(change(db, { politician_id: id, kind: "removed", old: prev.name }));
		}
		if (table === "politicians") {
			for (const t of ["positions", "appearances", "donors", "finance", "issue_positions", "terms"]) stmts.push(db.prepare(`DELETE FROM ${t} WHERE politician_id = ?`).bind(id));
		}
		if (table === "policies") stmts.push(db.prepare("DELETE FROM positions WHERE policy_id = ?").bind(id));
		if (table === "issues") {
			stmts.push(db.prepare("DELETE FROM issue_positions WHERE issue_id = ?").bind(id));
			stmts.push(db.prepare("DELETE FROM issue_polls WHERE issue_id = ?").bind(id));
		}
		if (table === "outlets") stmts.push(db.prepare("UPDATE appearances SET outlet_id = NULL WHERE outlet_id = ?").bind(id));
		await db.batch(stmts);
		return json({ ok: true });
	}
	return fail(405, "Method not allowed");
}

// ---------------------------------------------------------------- recent X posts (optional, needs X_BEARER_TOKEN)
// Only post IDs come from the X API; the browser shows them with X's free single-post embed.
// Results are cached per handle for 6 hours to keep API reads low.
const X_TTL = 6 * 60 * 60 * 1000;
async function xPosts(env, pid) {
	if (!env.X_BEARER_TOKEN) return { configured: false };
	const p = await env.DB.prepare("SELECT twitter FROM politicians WHERE id = ?").bind(pid).first();
	const handle = (p?.twitter || "").replace(/^@/, "").trim();
	if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return { configured: true, handle: null, posts: [] };
	const key = handle.toLowerCase();
	const cached = await env.DB.prepare("SELECT user_id, fetched_at, data FROM x_cache WHERE handle = ?").bind(key).first();
	if (cached && Date.now() - cached.fetched_at < X_TTL) return { configured: true, handle, posts: JSON.parse(cached.data || "[]"), cached: true };
	const auth = { headers: { authorization: `Bearer ${env.X_BEARER_TOKEN}` } };
	try {
		let uid = cached?.user_id;
		if (!uid) {
			const u = await fetch(`https://api.x.com/2/users/by/username/${handle}`, auth);
			if (!u.ok) throw new Error(`X API ${u.status}`);
			uid = (await u.json())?.data?.id;
			if (!uid) throw new Error("X account not found");
		}
		const r = await fetch(`https://api.x.com/2/users/${uid}/tweets?max_results=5&exclude=replies,retweets&tweet.fields=created_at`, auth);
		if (!r.ok) throw new Error(`X API ${r.status}`);
		const posts = ((await r.json())?.data || []).map((t) => ({ id: t.id, created_at: t.created_at }));
		await env.DB.prepare(`INSERT INTO x_cache (handle, user_id, fetched_at, data) VALUES (?,?,?,?)
			ON CONFLICT (handle) DO UPDATE SET user_id = excluded.user_id, fetched_at = excluded.fetched_at, data = excluded.data`)
			.bind(key, uid, Date.now(), JSON.stringify(posts)).run();
		return { configured: true, handle, posts };
	} catch (e) {
		console.error("x posts", handle, String(e));
		// Serve stale posts rather than nothing if the API is rate-limited or down.
		return { configured: true, handle, posts: cached ? JSON.parse(cached.data || "[]") : [], error: "X didn't respond; showing saved posts if any." };
	}
}

// ---------------------------------------------------------------- share links: /m/<id>
// Link previews (X, Facebook, iMessage...) read these tags; people are sent on to the profile.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const STANCE_LINE = {
	supports: "supports Medicare for All", public_option: "backs only a public option, not Medicare for All",
	unclear: "is wishy-washy on Medicare for All", opposes: "opposes Medicare for All",
	unknown: "has no public position on Medicare for All yet",
};
async function cardData(env, id) {
	const p = await env.DB.prepare(`SELECT p.id, p.name, p.first, p.last, p.role, p.state, p.district, p.sdistrict, p.chamber, p.party, p.phone, p.photo_url, p.caucuses,
		(SELECT stance FROM positions WHERE politician_id = p.id AND policy_id = 'm4a') AS stance,
		COALESCE(json_extract(f.data,'$.health_total'),0) + COALESCE((SELECT SUM(json_extract(value,'$.health_total'))
			FROM json_each(json_extract(f.data,'$.leadership'))),0) AS health, json_extract(f.data,'$.employees.total') AS emp,
		COALESCE(json_extract(f.data,'$.totals.receipts'), json_extract(f.data,'$.total')) AS raised,
		json_extract(f.data,'$.state') AS state_money, json_extract(f.data,'$.israel.aipac') AS aipac, json_extract(f.data,'$.israel.trackaipac') AS trackaipac,
		json_extract(f.data,'$.industries.ai') AS ai_money,
		CASE WHEN json_extract(f.data,'$.israel.career') IS NOT NULL THEN json_object('for', json_extract(f.data,'$.israel.career.for'), 'vs_opponents', json_extract(f.data,'$.israel.career.vs_opponents'),
				'against', json_extract(f.data,'$.israel.career.against'), 'first_cycle', json_extract(f.data,'$.israel.career.first_cycle'),
				'aipac', json_extract(f.data,'$.israel.career.aipac')) END AS israel_career
		FROM politicians p LEFT JOIN finance f ON f.politician_id = p.id WHERE p.id = ?`).bind(id).first();
	if (p) {
		p.highlights = await highlightList(env, p);
		p.card = JSON.parse((await env.DB.prepare("SELECT value FROM meta WHERE key = 'card'").first())?.value || "{}");
	}
	return p;
}

// What a card calls out besides Medicare for All (admin: Site look → Highlights). Same rules as highlightsOf()
// in src/client/badges.js. tone picks the color: a stance, or "paid" / "clean" for money.
async function highlightList(env, p) {
	const look = { ...LOOK_DEFAULT, ...JSON.parse((await env.DB.prepare("SELECT value FROM meta WHERE key = 'look'").first())?.value || "{}") };
	const hl = look.highlights || LOOK_DEFAULT.highlights, out = [];
	const pols = (hl.policies || []).filter((x) => x !== "m4a");
	if (pols.length) {
		const rows = (await env.DB.prepare(`SELECT pl.id, pl.name, s.stance FROM policies pl LEFT JOIN positions s ON s.policy_id = pl.id AND s.politician_id = ?
			WHERE pl.id IN (SELECT value FROM json_each(?))`).bind(p.id, JSON.stringify(pols)).all()).results;
		for (const id of pols) {
			const r = rows.find((x) => x.id === id);
			if (r) out.push({ label: r.name, value: STANCE_WORD[r.stance || "unknown"], tone: r.stance || "unknown" });
		}
	}
	if (hl.money?.includes("dsa")) {
		const d = (() => { try { return JSON.parse(p.caucuses || "[]"); } catch { return []; } })().find((c) => c.k === "dsa");
		if (d) out.push({ label: "Democratic Socialists of America", value: d.basis === "member" ? "Member" : "Endorsed", tone: "dsa" });
	}
	const federal = p.chamber === "house" || p.chamber === "senate";
	const money = (n) => "$" + Math.round(n || 0).toLocaleString("en-US");
	if (federal && hl.money?.includes("pro_israel")) {
		const t = (() => { try { return JSON.parse(p.trackaipac || "null"); } catch { return null; } })();
		const c = (() => { try { return JSON.parse(p.israel_career || "null"); } catch { return null; } })();
		if (t?.status === "funded" && t.total > 0) out.push({ label: "Israel lobby money", value: money(t.total), tone: "paid" });
		else if (t?.status === "rejects") out.push({ label: "Israel lobby money", value: "Rejects AIPAC", tone: "clean" });
		else if (!t && c?.for > 0) out.push({ label: "Israel lobby money", value: money(c.for), tone: "paid" });
		else out.push({ label: "Israel lobby money", value: "None", tone: "clean" });
	}
	if (federal && hl.money?.includes("ai")) {
		const a = (() => { try { return JSON.parse(p.ai_money || "null"); } catch { return null; } })();
		const amt = a ? (a.pacs || 0) + (a.outside_for || 0) : 0;
		out.push({ label: "AI and data center money", value: amt > 0 ? money(amt) : "None", tone: amt > 0 ? "paid" : "clean" });
	}
	return out;
}
// Changes whenever anything drawn on the card changes, so previews refetch instead of showing a stale card.
// Bump when the card layout in src/og/card.js changes, so cached cards and link previews are redrawn.
const CARD_LAYOUT = 3;
const cardVersion = async (p) => {
	const key = [p.name, p.role, p.party, p.stance, p.health, p.emp, p.raised, p.phone, p.photo_url, p.chamber, p.district, p.sdistrict, p.aipac, p.israel_career, p.trackaipac, JSON.stringify(p.highlights || []), JSON.stringify(p.card || {}), CARD_LAYOUT].join("|");
	const d = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(key)));
	return [...d.slice(0, 5)].map((b) => b.toString(16).padStart(2, "0")).join("");
};
async function cardImage(req, env, ctx, id, square = false) {
	const p = await cardData(env, id);
	if (!p) return new Response("Not found", { status: 404 });
	const v = await cardVersion(p);
	const key = new Request(`${new URL(req.url).origin}/m/${encodeURIComponent(id)}${square ? "-square" : ""}.png?v=${v}`);
	const cache = caches.default;
	const hit = await cache.match(key);
	if (hit) return hit;
	if (/^\/api\/photo\//.test(p.photo_url || "")) {
		const up = await env.DB.prepare("SELECT type, data FROM photos WHERE politician_id = ?").bind(p.id).first();
		// The card renderer draws JPEG and PNG only.
		if (up && up.type !== "image/webp") p.photo_data = `data:${up.type};base64,${up.data}`;
	}
	const { renderCard } = await import("./og/card.js");
	const png = await renderCard(p, new URL(req.url).host, p.card, square);
	const res = new Response(png, { headers: { "content-type": "image/png", "cache-control": new URL(req.url).searchParams.has("v") ? "public, max-age=86400" : "public, max-age=600" } });
	ctx.waitUntil(cache.put(key, res.clone()));
	return res;
}
// Title, description and preview image for one person's page.
async function shareMeta(origin, p) {
	const where = p.chamber === "senate" ? `Senator, ${p.state}` : p.chamber === "house" ? `${p.state}-${p.district || "AL"}` : p.role;
	const title = `${p.name} ${STANCE_LINE[p.stance || "unknown"]}`;
	const money = (n) => "$" + Math.round(n || 0).toLocaleString("en-US");
	const bits = [];
	if ((p.health || 0) > 0) bits.push(`${money(p.health)} from health-industry ${p.state_money ? "donors" : "PACs"}`);
	if ((p.emp || 0) > 0) bits.push(`${money(p.emp)} from health-industry employees`);
	const desc = `${p.party}-${where}. ${bits.join(" · ")}${bits.length ? ". " : ""}${p.phone ? `Call ${p.phone}. ` : ""}See the record and who funds them.`;
	const url = `${origin}/p/${encodeURIComponent(p.id)}`;
	const image = `${origin}/m/${encodeURIComponent(p.id)}.png?v=${await cardVersion(p)}`;
	const tags = `<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="profile"><meta property="og:site_name" content="Who Stands In The Way">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}"><link rel="canonical" href="${esc(url)}">
<meta property="og:image" content="${esc(image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(title)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(image)}">`;
	return { title, url, tags };
}

// /p/<id>: the app itself, with the person's preview tags in place of the site-wide ones.
async function profilePage(req, env, id) {
	const origin = new URL(req.url).origin;
	const [p, shell] = await Promise.all([cardData(env, id), env.ASSETS.fetch(new Request(origin + "/"))]);
	if (!p) return new Response(shell.body, { status: 404, headers: shell.headers });
	const m = await shareMeta(origin, p);
	const drop = { element: (e) => e.remove() };
	const res = new HTMLRewriter()
		.on('meta[property^="og:"], meta[name^="twitter:"], meta[name="description"], link[rel="canonical"]', drop)
		.on("title", { element: (e) => e.setInnerContent(m.title) })
		.on("head", { element: (e) => e.append(m.tags, { html: true }) })
		.transform(shell);
	const headers = new Headers(res.headers);
	headers.set("cache-control", "public, max-age=300");
	headers.delete("etag");
	return new Response(res.body, { status: 200, headers });
}

// /m/<id>: older share links. Same preview tags, then on to /p/<id>.
async function sharePage(req, env, id) {
	const origin = new URL(req.url).origin;
	const p = await cardData(env, id);
	if (!p) return Response.redirect(origin + "/", 302);
	const m = await shareMeta(origin, p);
	const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${esc(m.title)}</title>
${m.tags}
<meta http-equiv="refresh" content="0;url=${esc(m.url)}">
</head><body style="font-family:system-ui;background:#111214;color:#f1f0ec;padding:40px">
<p>${esc(m.title)}. <a style="color:#7fd3c4" href="${esc(m.url)}">Open the profile</a>.</p>
<script>location.replace(${JSON.stringify(m.url)})</script></body></html>`;
	return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}

// ---------------------------------------------------------------- site logo and favicons
// The admin picks the mark (meta key 'logo': A, D or E); every icon size is drawn from it on request
// and kept in the edge cache under that choice.
const ICON_VERSION = 2;
const ICON_SIZES = { "/favicon.ico": 32, "/icon-32.png": 32, "/apple-touch-icon.png": 180, "/icon-192.png": 192, "/icon-512.png": 512 };
const logoChoice = async (env) => (await env.DB.prepare("SELECT value FROM meta WHERE key = 'logo'").first())?.value || "A";
async function siteIcon(req, env, ctx, path) {
	const choice = path.startsWith("/logo/") ? path.slice(6, 7) : await logoChoice(env);
	// Bump ICON_VERSION when the drawings in src/og/card.js change, so cached icons are redrawn.
	const key = new Request(`${new URL(req.url).origin}/__icon/v${ICON_VERSION}/${choice}${path.replace(/^\/logo\/./, "/logo")}`);
	const hit = await caches.default.match(key);
	if (hit) return hit;
	const { logoSvg, logoPng, LOGOS } = await import("./og/card.js");
	if (path.startsWith("/logo/") && !LOGOS[choice]) return new Response("Not found", { status: 404 });
	const headers = { "cache-control": "public, max-age=600" };
	let res;
	if (path === "/site.webmanifest") {
		res = new Response(JSON.stringify({ name: "Who Stands In The Way", short_name: "Who Stands", start_url: "/", display: "standalone",
			background_color: "#111214", theme_color: "#111214",
			icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png" })) }), { headers: { ...headers, "content-type": "application/manifest+json" } });
	} else if (path.endsWith(".svg")) {
		res = new Response(await logoSvg(choice, path === "/favicon.svg" ? 32 : 512), { headers: { ...headers, "content-type": "image/svg+xml" } });
	} else {
		res = new Response(await logoPng(choice, ICON_SIZES[path]), { headers: { ...headers, "content-type": "image/png" } });
	}
	ctx.waitUntil(caches.default.put(key, res.clone()));
	return res;
}

// ---------------------------------------------------------------- RSS feed of changes: /changes.xml
const LEAN_WORD = { left3: "Far left", left2: "Left", left1: "Slightly left", center: "Center", right1: "Slightly right", right2: "Right", right3: "Far right", unknown: "Unknown" };
const STANCE_WORD = { supports: "Supports", public_option: "Public option only", unclear: "Wishy-washy", opposes: "Opposes", unknown: "Not on record" };
function describeChange(c) {
	const who = c.politician_name || "Site";
	switch (c.kind) {
		case "stance": return `${who}: Medicare for All stance changed from ${STANCE_WORD[c.old] || c.old} to ${STANCE_WORD[c.new] || c.new}`;
		case "evidence": return `${who}: new evidence on Medicare for All stance`;
		case "lean": return `${who}: lean changed from ${LEAN_WORD[c.old] || c.old} to ${LEAN_WORD[c.new] || c.new}`;
		case "issue": return `${who}: position on ${c.field} changed`;
		case "entry": return `${who}: new entry logged: ${c.new}`;
		case "entry_removed": return `${who}: entry removed: ${c.old}`;
		case "donor": return `${who}: donor documented: ${c.new}`;
		case "donor_removed": return `${who}: donor entry removed: ${c.old}`;
		case "profile": return `${who}: ${c.field} changed from ${c.old ?? "blank"} to ${c.new ?? "blank"}`;
		case "added": return `${who} added to the tracker`;
		case "removed": return `${c.old} removed from the tracker`;
		case "key_vote": return `Key vote updated (${c.field})`;
		default: return `${who}: ${c.kind}`;
	}
}
async function changesFeed(req, env) {
	const origin = new URL(req.url).origin;
	const rows = (await env.DB.prepare(`SELECT c.*, p.name AS politician_name FROM changes c LEFT JOIN politicians p ON p.id = c.politician_id
		WHERE c.hidden = 0 ORDER BY c.at DESC, c.id DESC LIMIT 60`).all()).results;
	const items = rows.map((c) => {
		const link = c.politician_id ? `${origin}/p/${encodeURIComponent(c.politician_id)}` : `${origin}/#/changes`;
		const desc = [c.note, c.source_url ? `Source: ${c.source_url}` : "", c.actor === "data update" ? "(from a data update)" : ""].filter(Boolean).join(" ");
		return `<item><title>${esc(describeChange(c))}</title><link>${esc(link)}</link><guid isPermaLink="false">change-${c.id}</guid><pubDate>${new Date(c.at).toUTCString()}</pubDate>${desc ? `<description>${esc(desc)}</description>` : ""}</item>`;
	}).join("");
	const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Who Stands In The Way: changes</title>
<link>${esc(origin)}/#/changes</link><description>Stance changes, new evidence and other updates to the Medicare for All tracker.</description>${items}</channel></rss>`;
	return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=300" } });
}

// ---------------------------------------------------------------- /sitemap.xml
// The other views are #/ addresses, which search engines read as the front page, so only / and /p/<id> are listed.
async function sitemap(env) {
	const origin = "https://whostandsintheway.com";
	const rows = (await env.DB.prepare("SELECT id FROM politicians ORDER BY id").all()).results;
	const urls = ["/", ...rows.map((p) => `/p/${encodeURIComponent(p.id)}`)].map((path) => `<url><loc>${esc(origin + path)}</loc></url>`).join("\n");
	return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
		{ headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

export default {
	async fetch(req, env, ctx) {
		const url = new URL(req.url);
		if (url.pathname === "/sitemap.xml") {
			ready ??= init(env.DB).catch((e) => { ready = null; throw e; });
			await ready;
			return sitemap(env);
		}
		if (url.pathname === "/changes.xml") {
			ready ??= init(env.DB).catch((e) => { ready = null; throw e; });
			await ready;
			return changesFeed(req, env);
		}
		if (url.pathname.startsWith("/m/")) {
			ready ??= init(env.DB).catch((e) => { ready = null; throw e; });
			await ready;
			const id = decodeURIComponent(url.pathname.slice(3)).split("/")[0];
			if (id.endsWith(".png")) {
				// /m/<id>.png is the link-preview card; /m/<id>-square.png the 1080x1080 one for Instagram.
				const sq = id.endsWith("-square.png");
				try { return await cardImage(req, env, ctx, id.slice(0, sq ? -11 : -4), sq); }
				catch (e) { console.error("card", id, String(e?.stack || e)); return Response.redirect(`${url.origin}/og.png`, 302); }
			}
			return sharePage(req, env, id);
		}
		if (url.pathname in ICON_SIZES || url.pathname === "/favicon.svg" || url.pathname === "/site.webmanifest" || /^\/logo\/[A-Z]\.svg$/.test(url.pathname)) {
			ready ??= init(env.DB).catch((e) => { ready = null; throw e; });
			await ready;
			return siteIcon(req, env, ctx, url.pathname);
		}
		if (url.pathname.startsWith("/p/")) {
			ready ??= init(env.DB).catch((e) => { ready = null; throw e; });
			await ready;
			return profilePage(req, env, decodeURIComponent(url.pathname.slice(3)).split("/")[0]);
		}
		if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
		try {
			ready ??= init(env.DB).catch((e) => { ready = null; throw e; });
			await ready;
			const parts = url.pathname.slice(5).split("/").filter(Boolean).map(decodeURIComponent);

			if (parts[0] === "bootstrap" && req.method === "GET") return json(await bootstrap(env.DB));
			if (parts[0] === "x" && parts[1] && req.method === "GET") return json(await xPosts(env, parts[1]));
			if (parts[0] === "changes" && req.method === "GET") {
				const admin = await isAdmin(req, env);
				const pid = url.searchParams.get("pid"), kind = url.searchParams.get("kind");
				const limit = Math.min(Number(url.searchParams.get("limit")) || 100, 500);
				const where = [admin ? "1" : "c.hidden = 0"], args = [];
				if (pid) { where.push("c.politician_id = ?"); args.push(pid); }
				if (kind) { where.push("c.kind IN (SELECT value FROM json_each(?))"); args.push(JSON.stringify(kind.split(","))); }
				const r = await env.DB.prepare(`SELECT c.*, p.name AS politician_name, p.party, p.state, p.chamber, p.district FROM changes c
					LEFT JOIN politicians p ON p.id = c.politician_id WHERE ${where.join(" AND ")} ORDER BY c.at DESC, c.id DESC LIMIT ?`).bind(...args, limit).all();
				return json(r.results);
			}
			if (parts[0] === "states" && req.method === "GET") {
				// One row per state: officials by chamber and stance (Medicare for All / single-payer).
				const r = await env.DB.prepare(`SELECT p.state, p.chamber, p.status, COALESCE(s.stance, 'unknown') AS stance, COUNT(*) AS n
					FROM politicians p LEFT JOIN positions s ON s.politician_id = p.id AND s.policy_id = 'm4a'
					WHERE p.level = 'state' AND p.status != 'former' GROUP BY p.state, p.chamber, p.status, stance`).all();
				const g = await env.DB.prepare(`SELECT p.id, p.name, p.party, p.state, p.role, p.status, COALESCE(s.stance, 'unknown') AS stance
					FROM politicians p LEFT JOIN positions s ON s.politician_id = p.id AND s.policy_id = 'm4a'
					WHERE p.level = 'state' AND p.chamber = 'governor' AND p.status != 'former'`).all();
				// States whose campaign-finance agency data is loaded: officials matched and their health-industry money.
				const m = await env.DB.prepare(`SELECT p.state, COUNT(*) AS n, SUM(json_extract(f.data, '$.total')) AS raised,
					SUM(json_extract(f.data, '$.health_total')) AS health FROM finance f JOIN politicians p ON p.id = f.politician_id
					WHERE p.level = 'state' GROUP BY p.state`).all();
				return json({ counts: r.results, governors: g.results, money: m.results });
			}
			if (parts[0] === "state" && parts[1] && req.method === "GET") {
				const st = parts[1].toUpperCase().slice(0, 2);
				const r = await env.DB.prepare(`SELECT p.id, p.name, p.first, p.last, p.chamber, p.role, p.state, p.sdistrict, p.party, p.status,
					p.photo_url, p.phone, p.email, p.website, p.twitter, p.notes, COALESCE(s.stance, 'unknown') AS stance, s.note AS stance_note, s.source_url,
					json_extract(f.data, '$.total') AS raised, json_extract(f.data, '$.health_total') AS health
					FROM politicians p LEFT JOIN positions s ON s.politician_id = p.id AND s.policy_id = 'm4a' LEFT JOIN finance f ON f.politician_id = p.id
					WHERE p.level = 'state' AND p.state = ? AND p.status != 'former' ORDER BY p.chamber, p.last`).bind(st).all();
				return json(r.results);
			}
			if (parts[0] === "focus" && parts[1] && req.method === "GET") {
				// A state's focus page: everyone from that state with an agenda, every official's stance on each policy, and state money.
				const st = parts[1].toUpperCase().slice(0, 2);
				const [ag, pos] = await env.DB.batch([
					env.DB.prepare(`SELECT p.id, p.name, p.party, p.role, p.chamber, p.status, p.level, p.district, p.sdistrict, p.photo_url, a.data
						FROM agenda a JOIN politicians p ON p.id = a.politician_id WHERE p.state = ? AND p.status != 'former'`).bind(st),
					env.DB.prepare(`SELECT p.id, p.name, p.party, p.chamber, p.level, p.status, p.district, p.sdistrict, s.policy_id, s.stance, s.note, s.source_url
						FROM positions s JOIN politicians p ON p.id = s.politician_id WHERE p.state = ? AND p.status != 'former' AND s.policy_id != 'm4a'`).bind(st),
				]);
				return json({ agenda: ag.results.map((r) => ({ ...r, data: JSON.parse(r.data || "{}") })), positions: pos.results });
			}
			if (parts[0] === "search" && req.method === "GET") {
				// Header search: everyone not former, Congress and governors first, then name-prefix matches.
				const q = (url.searchParams.get("q") || "").trim().replace(/[%_]/g, "").slice(0, 60);
				if (q.length < 2) return json([]);
				const r = await env.DB.prepare(`SELECT p.id, p.name, p.first, p.last, p.party, p.state, p.chamber, p.role, p.district, p.sdistrict,
					p.photo_url, p.level, p.status, COALESCE(s.stance, 'unknown') AS stance
					FROM politicians p LEFT JOIN positions s ON s.politician_id = p.id AND s.policy_id = 'm4a'
					WHERE p.status != 'former' AND (p.name LIKE ?1 OR p.last LIKE ?2)
					ORDER BY (COALESCE(p.level, 'federal') = 'state' AND p.chamber != 'governor'), (p.last LIKE ?2) DESC, p.last, p.name LIMIT 15`)
					.bind(`%${q}%`, `${q}%`).all();
				return new Response(JSON.stringify(r.results), { headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } });
			}
			if (parts[0] === "races" && req.method === "GET") {
				const r = await env.DB.prepare("SELECT * FROM races ORDER BY chamber DESC, state, district").all();
				return json(r.results.map((x) => ({ ...x, candidates: JSON.parse(x.candidates || "[]"), exit_polls: JSON.parse(x.exit_polls || "[]") })));
			}
			if (parts[0] === "photo" && parts[1] && req.method === "GET") {
				// Same-origin copy of a member's photo so share cards can draw it (some photo hosts send
				// no CORS header on redirects). Only the hosts the baseline uses are fetched.
				const up = await env.DB.prepare("SELECT type, data FROM photos WHERE politician_id = ?").bind(parts[1]).first();
				if (up) return new Response(Uint8Array.from(atob(up.data), (c) => c.charCodeAt(0)), { headers: { "content-type": up.type, "cache-control": "public, max-age=86400" } });
				const row = await env.DB.prepare("SELECT photo_url FROM politicians WHERE id = ?").bind(parts[1]).first();
				const src = row?.photo_url || "";
				// Photo links come from the data refresh or the admin panel, never from the request.
				if (!/^https:\/\//.test(src)) return fail(404, "No photo");
				const r = await fetch(src, { headers: { "user-agent": "who-stands-in-the-way/1.0" }, cf: { cacheTtl: 86400, cacheEverything: true } });
				const type = r.headers.get("content-type") || "";
				if (!r.ok || !type.startsWith("image/")) return fail(404, "No photo");
				return new Response(r.body, { headers: { "content-type": type, "cache-control": "public, max-age=86400" } });
			}
			if (parts[0] === "politicians" && parts[1] && req.method === "GET") {
				const p = await profile(env.DB, parts[1]);
				return p ? json(p) : fail(404, "Not found");
			}
			if (parts[0] === "me") return json({ admin: await isAdmin(req, env), configured: !!env.ADMIN_PASSWORD });
			if (parts[0] === "login" && req.method === "POST") {
				if (!env.ADMIN_PASSWORD) return fail(503, "Admin password is not configured for this deployment");
				// Lockout: 10 wrong passwords from one address within 15 minutes blocks it for 15 minutes.
				const ip = req.headers.get("cf-connecting-ip") || "local";
				const t = Date.now(), WINDOW = 15 * 60 * 1000;
				const rec = await env.DB.prepare("SELECT fails, window_start, locked_until FROM login_attempts WHERE ip = ?").bind(ip).first();
				if (rec?.locked_until && rec.locked_until > t) {
					return json({ error: `Too many wrong passwords. Try again in ${Math.ceil((rec.locked_until - t) / 60000)} minutes.` }, 429);
				}
				const { password } = await req.json().catch(() => ({}));
				if (typeof password !== "string" || !(await safeEqual(password, env.ADMIN_PASSWORD))) {
					const fresh = !rec || t - rec.window_start > WINDOW;
					const fails = fresh ? 1 : rec.fails + 1;
					await env.DB.prepare(`INSERT INTO login_attempts (ip, fails, window_start, locked_until) VALUES (?,?,?,?)
						ON CONFLICT (ip) DO UPDATE SET fails = excluded.fails, window_start = excluded.window_start, locked_until = excluded.locked_until`)
						.bind(ip, fails, fresh ? t : rec.window_start, fails >= 10 ? t + WINDOW : null).run();
					await new Promise((r) => setTimeout(r, 600));
					return fail(401, "Wrong password");
				}
				if (rec) await env.DB.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip).run();
				return json({ ok: true }, 200, { "set-cookie": cookie(req, await makeToken(env), 60 * 60 * 24 * 14) });
			}
			if (parts[0] === "logout" && req.method === "POST") return json({ ok: true }, 200, { "set-cookie": cookie(req, "", 0) });
			if (parts[0] === "admin") {
				if (!(await isAdmin(req, env))) return fail(401, "Sign in required");
				// Same-origin check for state-changing requests.
				const origin = req.headers.get("origin");
				if (origin && origin !== url.origin) return fail(403, "Cross-origin request blocked");
				return await admin(req, env, parts.slice(1));
			}
			return fail(404, "Not found");
		} catch (e) {
			console.error(e);
			return fail(500, "Server error");
		}
	},
};
