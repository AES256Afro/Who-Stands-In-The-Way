// Medicare for All Matrix: every member of Congress, their stance and the kind of evidence behind it, in one
// sortable, filterable table with a CSV download. Built only from this site's own records.
import { S, h, chrome, footer, pill, seat, STANCE, STANCE_ORDER, PARTY } from "./main.js";
import { caucusesOf } from "./badges.js";

const $ = (s) => document.querySelector(s);

// What kind of evidence backs a member's Medicare for All label, read from the stance note the data build writes.
export function m4aEvidence(pid, x) {
	if (!x || !x.stance || x.stance === "unknown") return null;
	const n = x.note || "";
	const bill = (n.match(/(H\.R\.\s?\d+|S\.\s?\d+)/) || [])[1];
	if (/^Lead sponsor of/.test(n)) return { kind: "sponsor", label: `Lead sponsor${bill ? ` of ${bill}` : ""}` };
	if (/^Original cosponsor of/.test(n)) return { kind: "cosponsor", label: `Original cosponsor${bill ? ` of ${bill}` : ""}` };
	if (/^Cosponsor of/.test(n)) return { kind: "cosponsor", label: `Cosponsor${bill ? ` of ${bill}` : ""}` };
	if (/^Past support|cosponsored the Medicare for All Act (before|during an earlier)/.test(n)) return { kind: "past", label: "Past support" };
	if (x.stance === "supports") return { kind: "words", label: "In their own words" };
	if (x.stance === "public_option") return { kind: "words", label: "Backs a public option instead" };
	if (x.stance === "opposes") return { kind: "words", label: "On record against" };
	return { kind: "mixed", label: "Mixed or secondhand" };
}

const EVIDENCE = { sponsor: "Bill sponsor", cosponsor: "Bill cosponsor", words: "Own words", past: "Past support", mixed: "Mixed or secondhand", none: "Nothing on record" };
const PARTY_ORDER = { D: 0, I: 1, R: 2 };

function rowsFor() {
	const m4a = new Map(S.data.positions.filter((x) => x.policy_id === "m4a").map((x) => [x.politician_id, x]));
	return S.data.politicians.filter((p) => p.chamber === "house" || p.chamber === "senate").map((p) => {
		const x = m4a.get(p.id), ev = m4aEvidence(p.id, x);
		return { p, st: x?.stance || "unknown", ev, kind: ev?.kind || "none", caucus: caucusesOf(p).some((c) => c.k === "m4a"), updated: x?.updated_at || "" };
	});
}

function table() {
	const f = (S.mx ||= { q: "", chamber: "", party: "", stance: "", state: "", kind: "", sort: "seat" });
	const q = f.q.trim().toLowerCase();
	let rows = rowsFor().filter((r) => (!q || `${r.p.name} ${r.p.state} ${seat(r.p)}`.toLowerCase().includes(q)) && (!f.chamber || r.p.chamber === f.chamber)
		&& (!f.party || r.p.party === f.party) && (!f.stance || r.st === f.stance) && (!f.state || r.p.state === f.state) && (!f.kind || r.kind === f.kind));
	const by = {
		seat: (a, b) => a.p.state.localeCompare(b.p.state) || (a.p.chamber === "senate" ? -1 : 1) - (b.p.chamber === "senate" ? -1 : 1) || (a.p.district || 0) - (b.p.district || 0),
		name: (a, b) => (a.p.last || a.p.name).localeCompare(b.p.last || b.p.name),
		stance: (a, b) => STANCE_ORDER.indexOf(a.st) - STANCE_ORDER.indexOf(b.st) || (PARTY_ORDER[a.p.party] ?? 1) - (PARTY_ORDER[b.p.party] ?? 1),
	}[f.sort];
	rows = rows.sort(by);
	S.mxRows = rows;
	return `<p class="note">${rows.length} member${rows.length === 1 ? "" : "s"}</p>
	<div class="mx-wrap"><table class="t mx"><thead><tr><th>Member</th><th>Seat</th><th>Medicare for All</th><th>Current bill</th><th>M4A Caucus</th><th>Evidence</th><th>Checked</th></tr></thead><tbody>
	${rows.map((r) => `<tr data-id="${h(r.p.id)}"><td><b>${h(r.p.name)}</b> <span class="party ${h(r.p.party)}">${h(r.p.party)}</span>${r.p.status === "incoming" ? ` <span class="tag new">New</span>` : ""}</td>
		<td>${h(seat(r.p))}</td><td>${pill(r.st)}</td>
		<td>${r.kind === "sponsor" || r.kind === "cosponsor" ? `<span class="mx-yes">✓</span> ${h(r.ev.label.replace(/^(Lead sponsor|Original cosponsor|Cosponsor)( of)?\s*/, (m, a) => a === "Lead sponsor" ? "Sponsor " : a === "Original cosponsor" ? "Original " : ""))}` : r.kind === "past" ? "Earlier bill" : `<span class="mx-no">—</span>`}</td>
		<td>${r.caucus ? `<span class="mx-yes">✓</span>` : `<span class="mx-no">—</span>`}</td>
		<td>${h(r.ev?.label || "Nothing on record")}</td><td class="mx-date">${h(r.updated || "")}</td></tr>`).join("")}</tbody></table></div>`;
}

export function renderMatrix() {
	const all = rowsFor();
	const sup = (ms) => ms.filter((r) => r.st === "supports").length;
	const senate = all.filter((r) => r.p.chamber === "senate" && r.p.voting !== 0), house = all.filter((r) => r.p.chamber === "house" && r.p.voting !== 0);
	const voting = all.filter((r) => r.p.voting !== 0);
	const dem = voting.filter((r) => r.p.party === "D" || r.p.party === "I"), rep = voting.filter((r) => r.p.party === "R");
	const kinds = {};
	for (const r of all.filter((r) => r.st === "supports")) kinds[r.kind] = (kinds[r.kind] || 0) + 1;
	const f = (S.mx ||= { q: "", chamber: "", party: "", stance: "", state: "", kind: "", sort: "seat" });
	const opt = (v, l, cur) => `<option value="${h(v)}"${String(cur) === String(v) ? " selected" : ""}>${h(l)}</option>`;
	const states = [...new Set(all.map((r) => r.p.state))].sort();
	$("#app").innerHTML = `${chrome()}<main class="wrap matrix">
		<h1 class="pageh">Medicare for All Matrix</h1>
		<p class="lede">Every member of the Congress sworn in January 3, 2027, where they stand on Medicare for All, and what the label rests on. Click a row for the full profile and its sources.</p>
		<div class="kv mx-kv">
			<div><b>${sup(senate)} <small>of ${senate.length}</small></b><span>Senators on record for it · 51 to pass, 60 to end a filibuster</span></div>
			<div><b>${sup(house)} <small>of ${house.length}</small></b><span>House members on record for it · 218 to pass</span></div>
			<div><b>${sup(dem)} <small>of ${dem.length}</small></b><span>Democrats and independents who caucus with them</span></div>
			<div><b>${sup(rep)} <small>of ${rep.length}</small></b><span>Republicans</span></div>
		</div>
		<p class="note">Supporters by evidence: ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${h(EVIDENCE[k].toLowerCase())}`).join(" · ")}. <a href="#/method">How we count</a></p>
		<div class="filters" style="position:static">
			<input type="search" id="mxq" placeholder="Search name, state or seat" value="${h(f.q)}">
			<select data-mx="chamber">${opt("", "Both chambers", f.chamber)}${opt("senate", "Senate", f.chamber)}${opt("house", "House", f.chamber)}</select>
			<select data-mx="party">${opt("", "Any party", f.party)}${Object.entries(PARTY).map(([k, v]) => opt(k, v, f.party)).join("")}</select>
			<select data-mx="stance">${opt("", "Any stance", f.stance)}${STANCE_ORDER.map((s) => opt(s, STANCE[s], f.stance)).join("")}</select>
			<select data-mx="kind">${opt("", "Any evidence", f.kind)}${Object.entries(EVIDENCE).map(([k, v]) => opt(k, v, f.kind)).join("")}</select>
			<select data-mx="state">${opt("", "All states", f.state)}${states.map((s) => opt(s, s, f.state)).join("")}</select>
			<select data-mx="sort">${opt("seat", "Sort: state and seat", f.sort)}${opt("name", "Sort: name", f.sort)}${opt("stance", "Sort: stance", f.sort)}</select>
			<button type="button" class="btn small" data-mx-csv>Download CSV</button>
		</div>
		<div id="mxtable">${table()}</div>
	</main>${footer()}`;
}

function csv() {
	const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
	const lines = [["Name", "Party", "Chamber", "State", "Seat", "Medicare for All", "Evidence", "Medicare for All Caucus", "Checked", "Profile"].map(esc).join(",")];
	for (const r of S.mxRows || []) lines.push([r.p.name, r.p.party, r.p.chamber, r.p.state, seat(r.p), STANCE[r.st], r.ev?.label || "Nothing on record", r.caucus ? "Yes" : "No", r.updated,
		`${location.origin}/p/${encodeURIComponent(r.p.id)}`].map(esc).join(","));
	const a = document.createElement("a");
	a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
	a.download = "medicare-for-all-matrix.csv";
	document.body.appendChild(a); a.click(); a.remove();
	setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function bindMatrix() {
	document.addEventListener("input", (e) => { if (e.target.id === "mxq") { S.mx.q = e.target.value; $("#mxtable").innerHTML = table(); } });
	document.addEventListener("change", (e) => { const k = e.target.dataset?.mx; if (k) { S.mx[k] = e.target.value; $("#mxtable").innerHTML = table(); } });
	document.addEventListener("click", (e) => { if (e.target.closest("[data-mx-csv]")) csv(); });
}
