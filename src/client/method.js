// How we count: what each label means and where every figure comes from.
import { S, h, chrome, footer, pill } from "./main.js";

export function renderMethod() {
	const mt = S.data.meta?.m4atracker;
	const counts = {};
	for (const x of S.data.positions) if (x.policy_id === "m4a") counts[x.stance] = (counts[x.stance] || 0) + 1;
	const row = (st, text) => `<div class="glance-row"><span>${pill(st)}</span><span>${text}</span></div>`;
	document.querySelector("#app").innerHTML = `${chrome()}<main class="wrap method">
		<h1 class="pageh">How we count</h1>
		<p class="lede">Every label on this site has a source you can click. Here is what each one means and where the numbers come from.</p>

		<section class="card"><h2>Who is included</h2>
			<p>Every member of the Congress sworn in on January 3, 2027 (returning members and members-elect), the President and Vice President, the nation's governors, and state legislators. Members leaving in January are kept and marked as leaving.</p></section>

		<section class="card"><h2>What the Medicare for All labels mean</h2>
			<div class="method-defs">
				${row("supports", "On record for single-payer Medicare for All: cosponsored the Medicare for All Act (H.R.3069 / S.1506), said so in their own words (a statement, platform, questionnaire or direct quote), or counted as a supporter by the Medicare for All Tracker (see below).")}
				${row("public_option", "Backs a public option or Medicare buy-in instead. A public option keeps private insurers in charge and does not count as support.")}
				${row("unclear", "Wishy-washy: mixed signals, support only in the past, or only secondhand reports, with nothing current in their own words.")}
				${row("opposes", "On record against Medicare for All in their own words or votes.")}
				${row("unknown", "Nothing on record yet. This is not the same as opposing it.")}
			</div>
			<p class="note">The bar is the person's own words or own act. Paraphrases, third-party summaries, survey picks and old support are labeled wishy-washy until there is something current in their own words. Each profile shows the note and source behind its label, and the date it was last checked.</p></section>

		<section class="card"><h2>Medicare for All Tracker cross-check</h2>
			<p><a href="https://medicare4alltracker.com/" target="_blank" rel="noopener">Medicare for All Tracker</a> records a Yes or No for every Democrat in Congress and the independents who caucus with them${mt?.checked ? ` (last checked ${h(mt.checked)})` : ""}. When it says Yes, we count the member as a supporter and link to its page. Its No covers everyone not on record as a supporter, so where it says No we keep our own, finer label (public option, wishy-washy or opposed). A current cosponsor of the Medicare for All Act stays a supporter even where it says No. Every Democratic profile shows the tracker's answer under At a glance.</p></section>

		<section class="card"><h2>Money</h2>
			<ul class="method-list">
				<li><b>Campaign and PAC money:</b> FEC bulk filings for the 2025-26 cycle. Health-industry money is split into drugmakers, insurers, hospitals and other care providers; nurses and unions are not counted as health industry.</li>
				<li><b>Health-industry employees:</b> individual donations grouped by the donor's employer, shown only as totals. No donor names are published.</li>
				<li><b>Industries:</b> every PAC and super PAC is tagged by industry from its name and sponsoring organization in FEC filings (defense, oil and gas, Wall Street, crypto, Big Tech, AI and data centers, guns, real estate, labor, health, pro-Israel).</li>
				<li><b>Israel lobby money:</b> the headline figure is <a href="https://www.trackaipac.com/tracker" target="_blank" rel="noopener">Track AIPAC</a>'s published career total. Under it, our own count from FEC filings for every cycle since 1980 covers the 66 committees on Track AIPAC's list. "AIPAC" means only the AIPAC PAC and its super PAC, United Democracy Project; the other committees are named separately.</li>
				<li><b>State officials:</b> state campaign finance agencies' open data where it exists (WA, NY, HI, TX, CA, IL).</li>
			</ul></section>

		<section class="card"><h2>Votes</h2>
			<ul class="method-list">
				<li><b>Voting records:</b> every roll call of the 119th Congress from Voteview.</li>
				<li><b>Money and votes:</b> a vote counts for an industry only when the industry's own side is on record, from its statement, letter or key-vote notice, or a news report of its lobbying. Each vote links to the roll call and to that source.</li>
			</ul>
			<p class="note">The site shows money and votes side by side so the pattern is plain. Most industries give mainly to one party's members, so party-line votes are part of it.</p></section>

		<section class="card"><h2>Photos and contacts</h2>
			<p>Photos are each member's current X profile picture where one could be found, otherwise their official portrait. Phone numbers, websites and contact forms come from the members' official listings; members-elect get theirs after January 3, 2027.</p></section>

		<section class="card"><h2>Corrections</h2>
			<p>Every change to a label is logged on the <a href="#/changes">changes page</a> with its source. If a label is wrong, the fix is a source in the person's own words.</p></section>

		<p class="note">Labels on this site right now: ${["supports", "public_option", "unclear", "opposes"].map((k) => `${counts[k] || 0} ${pill(k)}`).join(" · ")}</p>
	</main>${footer()}`;
}
