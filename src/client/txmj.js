// Texas marijuana pathway: what the governor-elect proposed, the routes a change can take, a member-by-member
// matrix of the 2027 Legislature (recorded votes, bills, own words) and the interest-group money each member took.
// Data: /texas/marijuana.json, built by scripts/tx_marijuana.py.
import { S, h, url, chrome, footer, money, short, fmtDate } from "./main.js";

const $ = (s, el = document) => el.querySelector(s);
let D = null;

const RATING = {
	for: ["On record for", "mj-for"], lean_for: ["Leans for", "mj-lean_for"], mixed: ["Mixed record", "mj-mixed"], none: ["Nothing on record", "mj-none"],
	lean_against: ["Leans against", "mj-lean_against"], against: ["On record against", "mj-against"],
};
const RORDER = ["for", "lean_for", "mixed", "none", "lean_against", "against"];
const CH = { state_upper: "Senate", state_lower: "House" };
const src = (u, label = "Source") => (u && /^https?:/i.test(u) ? ` <a href="${url(u)}" target="_blank" rel="noopener">${h(label)} ↗</a>` : "");
const day = (d) => (!d ? "" : /^\d{4}-\d{2}-\d{2}$/.test(d) ? fmtDate(d) : /^\d{4}-\d{2}$/.test(d) ? new Date(d + "-15T12:00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" }) : h(d));
const rpill = (r) => `<span class="pill"><i class="dot c-${RATING[r][1]}"></i>${h(RATING[r][0])}</span>`;
const mark = (v) => (v > 0 ? `<span class="mj-y" title="For">✓</span>` : v < 0 ? `<span class="mj-n" title="Against">✗</span>` : `<span class="mx-no">·</span>`);
const NEEDS = { legislature_statute: "Needs a bill passed", constitutional_amendment: "Needs 2/3 of each chamber, then voters", executive: "Governor can do alone",
	agency_rule: "Agency rule", pardon_board: "Needs the pardons board", unclear: "Route not stated" };

const members = (ch) => D.members.filter((m) => m.chamber === ch && !m.leaving);
const count = (ms, rs) => ms.filter((m) => rs.includes(m.rating)).length;

function tallies() {
	return ["state_lower", "state_upper"].map((ch) => {
		const ms = members(ch), t = D.thresholds[ch];
		const on = count(ms, ["for"]), lean = count(ms, ["lean_for"]), ag = count(ms, ["against"]), la = count(ms, ["lean_against"]), mixed = count(ms, ["mixed"]);
		// Members with nothing on record, split by party: the Democratic platform backs legalization, the Republican one does not.
		const noneD = ms.filter((m) => m.rating === "none" && m.party === "D").length, noneR = ms.filter((m) => m.rating === "none" && m.party !== "D").length;
		return { ch, ms, t, on, lean, ag, la, mixed, noneD, noneR, best: on + lean + noneD };
	});
}

function bar(x) {
	const tot = x.t.seats, w = (n) => `${(100 * n) / tot}%`;
	const segs = [["for", x.on], ["lean_for", x.lean], ["mixed", x.mixed], ["none", x.noneD + x.noneR], ["lean_against", x.la], ["against", x.ag]];
	return `<div class="mj-bar" role="img" aria-label="${h(CH[x.ch])}: ${x.on} on record for, ${x.lean} leaning for, ${x.mixed} mixed, ${x.noneD + x.noneR} nothing on record, ${x.la} leaning against, ${x.ag} on record against">
		${segs.map(([k, n]) => (n ? `<i class="c-${RATING[k][1]}" style="width:${w(n)}" title="${h(RATING[k][0])}: ${n}"></i>` : "")).join("")}
		${x.t.marks.map((m) => `<u style="left:${w(m.n)}" title="${h(m.label)}: ${m.n}"><span>${m.n}</span></u>`).join("")}</div>
		<p class="note mj-marks">Lines: ${x.t.marks.map((m) => `<b>${m.n}</b> ${h(m.label.toLowerCase())}`).join(" · ")}</p>`;
}

// Where a proposal stands in each chamber, from the route it needs.
function odds(needs, tl) {
	const n = { legislature_statute: [76, 16], constitutional_amendment: [100, 21] }[needs];
	if (needs === "executive") return `<span class="mj-odds">No vote needed.</span>`;
	if (!n || !tl) return "";
	return `<span class="mj-odds">${tl.map((x, i) => `${h(CH[x.ch])}: <b>${x.on + x.lean}</b> of ${n[i]} needed are on record or leaning for`).join(" · ")}.</span>`;
}

function proposals(who, title, tl) {
	if (!who) return "";
	return `<div class="fcard mj-prop"><h3>${h(title)}</h3>${who.summary ? `<p>${h(who.summary)}</p>` : ""}
		${(who.proposals || []).length ? `<ul class="prio">${who.proposals.map((x) => `<li><b>${h(x.title)}</b>${x.needs ? ` <span class="tag">${h(NEEDS[x.needs] || x.needs)}</span>` : ""}<br>${h(x.detail || "")}${x.date ? ` <span class="note" style="display:inline">${day(x.date)}</span>` : ""}${src(x.source_url)}${tl ? `<br>${odds(x.needs, tl)}` : ""}</li>`).join("")}</ul>` : ""}
		${(who.statements || []).length ? `<details><summary>${who.statements.length} dated statements</summary><ol class="tl">${who.statements.map((t) => `<li><time>${day(t.date)}</time><div>${h(t.text)}${src(t.url, "Link")}</div></li>`).join("")}</ol></details>` : ""}</div>`;
}

function routes(tl) {
	const by = Object.fromEntries(tl.map((x) => [x.ch, x]));
	return (D.routes || []).map((r) => {
		const need = r.votes_needed || {};
		const line = (ch, n) => {
			if (!n) return "";
			const x = by[ch];
			return `<div><b>${x.on + x.lean} <small>of ${n} needed</small></b><span>${h(CH[ch])}: on record or leaning for${x.best > x.on + x.lean ? ` · ${x.best} if Democrats with nothing on record vote yes` : ""}</span></div>`;
		};
		return `<article class="fcard mj-route"><h3>${h(r.name)}</h3>
			${need.house || need.senate ? `<div class="kv">${line("state_lower", need.house)}${line("state_upper", need.senate)}</div>` : ""}
			${need.note ? `<p class="note">${h(need.note)}</p>` : ""}
			${(r.steps || []).length ? `<ol class="mj-steps">${r.steps.map((s) => `<li>${h(s)}</li>`).join("")}</ol>` : ""}
			${r.governor_role ? `<p><b>Governor:</b> ${h(r.governor_role)}</p>` : ""}${r.voters_role ? `<p><b>Voters:</b> ${h(r.voters_role)}</p>` : ""}
			${(r.obstacles || []).length ? `<p><b>What stands in the way:</b></p><ul class="prio">${r.obstacles.map((s) => `<li>${h(s)}</li>`).join("")}</ul>` : ""}
			<p class="note">${src(r.source_url)}</p></article>`;
	}).join("");
}

function evidence(m) {
	const g = (k) => D.groups.find((x) => x.key === k);
	const mon = Object.entries(m.money || {}).sort((a, b) => b[1].all - a[1].all);
	return `<div class="mj-ev"><div>${m.leaving ? `<p><b>${h(m.leaving)}.</b> Not counted in the tallies above.</p>` : ""}<h4 class="mini">What the rating rests on</h4>
		${(m.why || []).length ? `<ul class="prio">${m.why.map((w) => `<li>${mark(w.pts)} ${h(w.text)}${w.date ? ` <span class="note" style="display:inline">${day(w.date)}</span>` : ""}${src(w.url)}</li>`).join("")}</ul>` : `<p class="note">No recorded vote, bill or statement on marijuana or THC found yet.${m.status === "incoming" ? " Elected November 2026; has not voted in the Legislature." : ""}</p>`}
		<button class="btn small" data-id="${h(m.id)}">Open full profile</button></div>
		<div><h4 class="mini">Money from groups with a stake <small>Texas Ethics Commission filings since 2015</small></h4>
		${mon.length ? `<table class="t"><tr><th>Group</th><th class="n">Since 2015</th><th class="n">2025–26</th></tr>${mon.map(([k, v]) => `<tr><td><b>${h(g(k)?.label || k)}</b><br><span class="note">${v.top.map((t) => `${h(t.name)} ${money(t.all)}${t.via === "employees" ? " (employees)" : ""}`).join(" · ")}</span></td><td class="n">${money(v.all)}</td><td class="n">${v.cy ? money(v.cy) : "—"}</td></tr>`).join("")}</table>`
			: `<p class="note">None from these groups found in the filings.</p>`}</div></div>`;
}

function table() {
	const f = S.mj;
	const q = f.q.trim().toLowerCase();
	let rows = D.members.filter((m) => (!q || `${m.name} ${m.district} ${m.city || ""}`.toLowerCase().includes(q)) && (!f.chamber || m.chamber === f.chamber) && (!f.party || m.party === f.party)
		&& (!f.rating || m.rating === f.rating) && (!f.group || (m.money?.[f.group]?.all || 0) > 0));
	const mny = (m) => (f.group ? m.money?.[f.group]?.all || 0 : m.money_total || 0);
	const by = {
		seat: (a, b) => (a.chamber === "state_upper" ? 0 : 1) - (b.chamber === "state_upper" ? 0 : 1) || a.district - b.district,
		name: (a, b) => a.last.localeCompare(b.last),
		rating: (a, b) => RORDER.indexOf(a.rating) - RORDER.indexOf(b.rating) || b.score - a.score || a.last.localeCompare(b.last),
		money: (a, b) => mny(b) - mny(a),
	}[f.sort];
	rows = rows.sort(by);
	S.mjRows = rows;
	const cols = D.measures, gcols = D.groups.filter((g) => g.column);
	return `<p class="note">${rows.length} member${rows.length === 1 ? "" : "s"} · click a row for the evidence and the donors</p>
	<div class="mx-wrap"><table class="t mx mj"><thead><tr><th>Member</th><th>Seat</th><th>Overall</th>${cols.map((c) => `<th class="c" title="${h(c.help)}">${h(c.label)}</th>`).join("")}
		${gcols.map((g) => `<th class="n" title="${h(g.help || "")}">${h(g.short)}</th>`).join("")}</tr></thead><tbody>
	${rows.map((m) => `<tr data-mj="${h(m.id)}" class="${f.open === m.id ? "open" : ""}"><td><b>${h(m.name)}</b> <span class="party ${h(m.party)}">${h(m.party)}</span>${m.status === "incoming" ? ` <span class="tag new">New</span>` : ""}${m.leaving ? ` <span class="tag" title="${h(m.leaving)}">Leaving</span>` : ""}</td>
		<td>${h(CH[m.chamber])} ${h(m.district)}</td><td>${rpill(m.rating)}</td>${cols.map((c) => `<td class="c">${mark(m.cells?.[c.key] || 0)}</td>`).join("")}
		${gcols.map((g) => `<td class="n">${m.money?.[g.key]?.all ? short(m.money[g.key].all) : `<span class="mx-no">—</span>`}</td>`).join("")}</tr>
		${f.open === m.id ? `<tr class="mj-detail"><td colspan="${3 + cols.length + gcols.length}">${evidence(m)}</td></tr>` : ""}`).join("")}</tbody></table></div>`;
}

function groupsHtml() {
	return D.groups.map((g) => `<article class="fcard"><h3>${h(g.label)}</h3>
		<div class="kv"><div><b>${money(g.total_all)}</b><span>to ${g.recipients} of the 2027 legislators since 2015</span></div><div><b>${money(g.total_cy)}</b><span>of it in 2025–26</span></div></div>
		${g.stance ? `<p>${h(g.stance)}</p>` : ""}
		${(g.items || []).length ? `<ul class="prio">${g.items.map((x) => `<li><b>${h(x.name)}</b>${x.position_label ? ` <span class="tag">${h(x.position_label)}</span>` : ""}<br>${h(x.what_they_did || "")}${x.interest ? ` <i>${h(x.interest)}</i>` : ""}${src(x.source_url)}</li>`).join("")}</ul>` : ""}
		${(g.top || []).length ? `<h4 class="mini">Largest totals among 2027 legislators</h4><div class="chips">${g.top.map((t) => `<button class="chip" style="--stance:var(--${RATING[t.rating][1]})" data-mj-jump="${h(t.id)}" title="${h(RATING[t.rating][0])}">${h(t.name)} <span class="party ${h(t.party)}">${h(t.party)}</span> ${short(t.all)}</button>`).join("")}</div>` : ""}
		${(g.donors || []).length ? `<p class="note">Biggest donors in this group: ${g.donors.map((d) => `${h(d.name)} ${short(d.all)}`).join(" · ")}</p>` : ""}</article>`).join("");
}

export async function renderTxMj() {
	if (!D) {
		$("#app").innerHTML = `${chrome()}<p class="loading">Loading…</p>`;
		try { D = await fetch("/texas/marijuana.json").then((r) => { if (!r.ok) throw new Error("Couldn't load the Texas marijuana data"); return r.json(); }); }
		catch { D = null; $("#app").innerHTML = `${chrome()}<p class="loading">Couldn't load the Texas marijuana data.</p>`; return; }
	}
	const f = (S.mj ||= { q: "", chamber: "", party: "", rating: "", group: "", sort: "seat", open: "" });
	const tl = tallies();
	const opt = (v, l, cur) => `<option value="${h(v)}"${String(cur) === String(v) ? " selected" : ""}>${h(l)}</option>`;
	$("#app").innerHTML = `${chrome()}<main class="wrap matrix mjpage">
		<h1 class="pageh">Texas: the path to legal marijuana</h1>
		<p class="lede">${h(D.lede)}</p>
		<div class="mj-tally">${tl.map((x) => `<div class="fcard"><h3>Texas ${h(CH[x.ch])} <small>${x.t.seats} seats from January 2027</small></h3>${bar(x)}
			<p class="mj-legend">${RORDER.map((k) => `<span><i class="dot c-${RATING[k][1]}"></i>${h(RATING[k][0])} ${k === "none" ? x.noneD + x.noneR : count(x.ms, [k])}</span>`).join("")}</p>
			<p><b>${x.on + x.lean}</b> on record or leaning for: ${x.t.marks.map((m) => `${Math.max(0, m.n - x.on - x.lean) ? `${m.n - x.on - x.lean} short of the ${m.n} to ${h(m.label.toLowerCase())}` : `enough to ${h(m.label.toLowerCase())}`}`).join(", ")}.</p>
			<p class="note"> Nothing on record: ${x.noneD} Democrat${x.noneD === 1 ? "" : "s"}, ${x.noneR} Republican${x.noneR === 1 ? "" : "s"}${x.t.vacant ? `; ${x.t.vacant} seat vacant or not in our roster` : ""}.</p></div>`).join("")}</div>
		<p class="note">${h(D.rating_note)} ${(D.caveats || []).map(h).join(" ")}</p>

		<div class="section-title"><h2>What the incoming leaders have proposed</h2><span>In their own words, linked</span></div>
		<div class="fgrid mj-two">${proposals(D.hinojosa, "Gov.-elect Gina Hinojosa", tl)}${proposals(D.goodwin, "Lt. Gov.-elect Vikki Goodwin (presides over the Senate)")}</div>
		${(D.other_officials || []).length ? `<h4 class="mini">Other officials who shape it</h4><ul class="prio">${D.other_officials.map((x) => `<li><b>${h(x.name)}</b>, ${h(x.office)}: ${h(x.position)}${x.date ? ` <span class="note" style="display:inline">${day(x.date)}</span>` : ""}${src(x.source_url)}</li>`).join("")}</ul>` : ""}

		<div class="section-title"><h2>The routes, and the votes each one needs</h2><span>Texas has no citizen ballot initiative</span></div>
		<div class="fgrid mj-two">${routes(tl)}</div>

		<div class="section-title" id="mj-matrix"><h2>The matrix</h2><span>Every member of the Legislature that convenes in January 2027</span></div>
		<div class="filters" style="position:static">
			<input type="search" id="mjq" placeholder="Search name or district" value="${h(f.q)}">
			<select data-mjf="chamber">${opt("", "Both chambers", f.chamber)}${opt("state_upper", "Senate", f.chamber)}${opt("state_lower", "House", f.chamber)}</select>
			<select data-mjf="party">${opt("", "Any party", f.party)}${opt("D", "Democrats", f.party)}${opt("R", "Republicans", f.party)}</select>
			<select data-mjf="rating">${opt("", "Any rating", f.rating)}${RORDER.map((k) => opt(k, RATING[k][0], f.rating)).join("")}</select>
			<select data-mjf="group">${opt("", "Money from any group", f.group)}${D.groups.map((g) => opt(g.key, "Took money: " + g.label, f.group)).join("")}</select>
			<select data-mjf="sort">${opt("seat", "Sort: chamber and district", f.sort)}${opt("rating", "Sort: rating", f.sort)}${opt("money", "Sort: money", f.sort)}${opt("name", "Sort: name", f.sort)}</select>
			<button type="button" class="btn small" data-mj-csv>Download CSV</button>
		</div>
		<div id="mjtable">${table()}</div>
		<p class="note">Columns: ${D.measures.map((c) => `<b>${h(c.label)}</b>: ${h(c.help)}`).join(" · ")}. Money columns are totals since 2015 from Texas Ethics Commission filings; they show who gave, and say nothing about why a member voted as they did.</p>

		<div class="section-title"><h2>Who has money riding on it</h2><span>Positions from each group's own testimony and statements</span></div>
		<div class="fgrid mj-two">${groupsHtml()}</div>
		${(D.other_groups || []).length ? `<h4 class="mini">Advocacy and other groups <small>no campaign money tracked here</small></h4><ul class="prio">${D.other_groups.map((x) => `<li><b>${h(x.name)}</b>${x.position_label ? ` <span class="tag">${h(x.position_label)}</span>` : ""} ${h(x.what_they_did || "")}${src(x.source_url)}</li>`).join("")}</ul>` : ""}
		${(D.money_facts || []).length ? `<h4 class="mini">Reported elsewhere</h4><ul class="prio">${D.money_facts.map((x) => `<li>${h(x.fact)}${src(x.source_url)}</li>`).join("")}</ul>` : ""}

		<div class="section-title"><h2>Where the law stands</h2><span>December 2026</span></div>
		<ul class="prio">${(D.current_law || []).map((x) => `<li><b>${h(x.topic)}:</b> ${h(x.text)}${src(x.source_url)}</li>`).join("")}</ul>
		${(D.prefiled_2027 || []).length ? `<h4 class="mini">Bills already filed for 2027</h4><ul class="prio">${D.prefiled_2027.map((x) => `<li><b>${h(x.bill)}</b>${x.author ? ` (${h(x.author)})` : ""}: ${h(x.summary)}${src(x.url, "Bill")}</li>`).join("")}</ul>` : ""}
		${(D.polling || []).length ? `<h4 class="mini">What Texans say</h4><div class="tablewrap"><table class="t"><tr><th>Question</th><th>Poll</th><th class="n">Support</th><th class="n">Oppose</th></tr>
			${D.polling.map((x) => `<tr><td>${h(x.policy)}${x.note ? `<br><span class="note">${h(x.note)}</span>` : ""}</td><td>${x.source_url ? `<a href="${url(x.source_url)}" target="_blank" rel="noopener">${h(x.pollster || "Poll")}</a>` : h(x.pollster || "")}${x.date ? ` · ${day(x.date)}` : ""}${x.population ? `<br><span class="note">${h(x.population)}</span>` : ""}</td><td class="n">${x.support != null ? h(x.support) + "%" : "—"}</td><td class="n">${x.oppose != null ? h(x.oppose) + "%" : "—"}</td></tr>`).join("")}</table></div>` : ""}
		${(D.facts || []).length ? `<h4 class="mini">Arrests, revenue and the size of the market</h4><ul class="prio">${D.facts.map((x) => `<li>${h(x.fact)}${src(x.source_url)}</li>`).join("")}</ul>` : ""}

		<div class="section-title"><h2>How it got here</h2><span>${(D.events || []).length} dated events</span></div>
		<ol class="tl">${(D.events || []).map((t) => `<li><time>${day(t.date)}</time><div>${h(t.text)}${src(t.url, "Link")}</div></li>`).join("")}</ol>

		<div class="section-title" id="mj-method"><h2>How the ratings work</h2><span>Votes, bills and own words only</span></div>
		<ul class="prio">${D.method.map((x) => `<li>${h(x)}</li>`).join("")}</ul>
		<h4 class="mini">Recorded votes used</h4>
		<div class="tablewrap"><table class="t"><tr><th>Vote</th><th>Date</th><th>Result</th><th>Counted as for</th></tr>
			${D.votes.map((v) => `<tr><td><b>${h(v.bill)}</b> (${h(v.chamber)}): ${h(v.question)}${src(v.source_url, "Journal")}</td><td>${day(v.date)}</td><td>${h(v.result || "")}</td><td>${h(v.pro_side === "yea" ? "Yes vote" : "No vote")}${v.side_note ? `<br><span class="note">${h(v.side_note)}</span>` : ""}</td></tr>`).join("")}</table></div>
		${(D.open_questions || []).length ? `<details><summary>What we could not confirm (${D.open_questions.length})</summary><ul class="prio">${D.open_questions.map((q) => `<li>${h(q)}</li>`).join("")}</ul></details>` : ""}
		<p class="note">Built ${h(fmtDate(D.generated))} from Texas Legislature journals and bill records, Texas Ethics Commission campaign finance filings, the officials' own statements and Texas news coverage. Every item links to its source. Spot an error? Tell us and it gets fixed.</p>
	</main>${footer()}`;
}

function csv() {
	const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
	const gs = D.groups;
	const lines = [["Name", "Party", "Chamber", "District", "Status", "Rating", ...D.measures.map((c) => c.label), ...gs.map((g) => g.label + " $ since 2015"), "Evidence", "Profile"].map(esc).join(",")];
	for (const m of S.mjRows || []) lines.push([m.name, m.party, CH[m.chamber], m.district, m.status, RATING[m.rating][0], ...D.measures.map((c) => ((m.cells?.[c.key] || 0) > 0 ? "For" : (m.cells?.[c.key] || 0) < 0 ? "Against" : "")),
		...gs.map((g) => Math.round(m.money?.[g.key]?.all || 0)), (m.why || []).map((w) => w.text).join(" | "), `${location.origin}/p/${encodeURIComponent(m.id)}`].map(esc).join(","));
	const a = document.createElement("a");
	a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
	a.download = "texas-marijuana-matrix.csv";
	document.body.appendChild(a); a.click(); a.remove();
	setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function bindTxMj() {
	const redraw = () => { const el = $("#mjtable"); if (el && D) el.innerHTML = table(); };
	document.addEventListener("input", (e) => { if (e.target.id === "mjq") { S.mj.q = e.target.value; redraw(); } });
	document.addEventListener("change", (e) => { const k = e.target.dataset?.mjf; if (k) { S.mj[k] = e.target.value; redraw(); } });
	document.addEventListener("click", (e) => {
		if (e.target.closest("[data-mj-csv]")) return csv();
		const j = e.target.closest("[data-mj-jump]");
		if (j) {
			Object.assign(S.mj, { q: "", chamber: "", party: "", rating: "", group: "", open: j.dataset.mjJump });
			renderTxMj().then(() => $(`tr[data-mj="${CSS.escape(j.dataset.mjJump)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
			return;
		}
		const r = e.target.closest("tr[data-mj]");
		if (r && !e.target.closest("a, button")) { S.mj.open = S.mj.open === r.dataset.mj ? "" : r.dataset.mj; redraw(); }
	});
}
