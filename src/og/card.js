// Server-drawn share card (1200x630 PNG) for link previews. Mirrors the browser card in src/client/share.js,
// which crawlers can't run. Satori lays out the card as SVG, resvg turns it into a PNG.
import satori, { init as initSatori } from "satori/standalone";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
// satori 0.18 ships a corrupted yoga.wasm (UTF-8 mangled); this copy is decoded from the base64 build in satori/dist/index.js.
import yogaWasm from "./yoga.wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import serif700 from "./serif-700.bin";
import sans400 from "./sans-400.bin";
import sans600 from "./sans-600.bin";
import sans800 from "./sans-800.bin";

const C = {
	bg: "#111214", panel: "#1a1b1e", ink: "#f1f0ec", ink2: "#b9bbc1", ink3: "#8a8d95", line: "#2f3136",
	supports: "#0e8f7e", public_option: "#b98b00", unclear: "#8a63d2", opposes: "#d8483f", unknown: "#6b6f78",
	D: "#6a9cf0", R: "#ee7a72", I: "#a99fd0",
};
const HEADLINE = {
	supports: "SUPPORTS Medicare for All",
	public_option: "Public option only, NOT Medicare for All",
	unclear: "WISHY-WASHY on Medicare for All",
	opposes: "OPPOSES Medicare for All",
	unknown: "NOT ON RECORD on Medicare for All",
};
const PARTY = { D: "Democrat", R: "Republican", I: "Independent" };
const FONTS = [
	{ name: "Serif", data: serif700, weight: 700, style: "normal" },
	{ name: "Sans", data: sans400, weight: 400, style: "normal" },
	{ name: "Sans", data: sans600, weight: 600, style: "normal" },
	{ name: "Sans", data: sans800, weight: 800, style: "normal" },
];
const money = (n) => "$" + Math.round(n || 0).toLocaleString("en-US");

// Same wording as seat() in src/client/main.js.
const seat = (p) => (p.chamber === "governor" ? `${p.role}, ${p.state}` : p.chamber === "state_upper" || p.chamber === "state_lower"
	? `${p.state} ${p.chamber === "state_upper" ? "Senate" : p.role === "Assemblymember" ? "Assembly" : p.role === "Delegate" ? "House of Delegates" : "House"}${p.sdistrict ? " District " + p.sdistrict : ""}`
	: p.chamber === "executive" ? p.role : `${p.state}${p.chamber === "house" && p.district ? "-" + p.district : p.chamber === "house" ? "-AL" : ""}`);

// Workers can't compile wasm from bytes, and satori's init only takes bytes. During init, hand its
// instantiate call the precompiled module instead.
async function initYoga() {
	const orig = WebAssembly.instantiate;
	WebAssembly.instantiate = (src, imports) => (src instanceof WebAssembly.Module ? orig(src, imports)
		: orig(yogaWasm, imports).then((instance) => ({ instance, module: yogaWasm })));
	// satori instantiates lazily on its first render, so render once before restoring.
	try {
		await initSatori(new Uint8Array(8));
		await satori(el("div", {}, "."), { width: 10, height: 10, fonts: FONTS });
	} finally { WebAssembly.instantiate = orig; }
}
let wasmReady = null;
const ready = () => (wasmReady ??= Promise.all([initYoga(), initWasm(resvgWasm)]).catch((e) => { wasmReady = null; throw e; }));

// Minimal element builder for satori (it takes React-shaped objects, no JSX needed).
const el = (type, style, ...children) => ({ type, props: { style: { display: "flex", ...style }, children: children.flat().filter((c) => c != null && c !== false) } });

async function photoData(url) {
	if (!/^https:\/\//.test(url || "")) return null;
	try {
		const r = await fetch(url, { headers: { "user-agent": "who-stands-in-the-way/1.0" }, cf: { cacheTtl: 86400, cacheEverything: true } });
		const type = (r.headers.get("content-type") || "").split(";")[0];
		// resvg draws only PNG and JPEG; anything else falls back to initials.
		if (!r.ok || !/^image\/(png|jpe?g)$/.test(type)) return null;
		const buf = new Uint8Array(await r.arrayBuffer());
		if (buf.length > 3e6) return null;
		let bin = "";
		for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
		return `data:${type};base64,${btoa(bin)}`;
	} catch { return null; }
}

// Card sizes in pixels on the 1200x630 image (admin: Site look → Share card). Link previews and the hover
// card show the image at a third of its size or less, so the defaults are large.
export const CARD_DEFAULT = { name: 76, role: 32, banner: 44, chip_label: 18, chip_value: 32, facts: 30, phone: 34, photo: 300, footer: 26, sources: 1 };
export const CARD_RANGE = { name: [40, 110], role: [18, 48], banner: [24, 64], chip_label: [12, 30], chip_value: [18, 48], facts: [18, 48],
	phone: [18, 52], photo: [160, 400], footer: [16, 40], sources: [0, 1] };

// p: politician row plus stance and finance fields (see cardData in src/index.ts); cs: card sizes.
// square: the 1080x1080 version for Instagram, same pieces stacked vertically.
export async function renderCard(p, host, cs = {}, square = false) {
	await ready();
	cs = { ...CARD_DEFAULT, ...cs };
	// The square card is nearly twice as tall; the same settings scaled up fill it.
	if (square) cs = Object.fromEntries(Object.entries(cs).map(([k, v]) => [k, k === "sources" ? v : Math.round(v * (k === "footer" ? 1.05 : 1.15))]));
	const st = HEADLINE[p.stance] ? p.stance : "unknown";
	const photo = p.photo_data || (await photoData(p.photo_url));
	const initials = ((p.first || p.name || "?")[0] + ((p.last || "")[0] || "")).toUpperCase();
	const role = p.chamber === "executive" ? p.role : p.chamber === "governor" ? seat(p) : `${p.role} · ${seat(p)}`;
	const facts = [];
	const donors = p.state_money ? "donors" : "PACs";
	if (p.health > 0) facts.push(`${money(p.health)} from health-industry ${donors}`);
	if (p.emp > 0) facts.push(`${money(p.emp)} from health-industry employees`);
	if (!facts.length && p.raised > 0) facts.push(`${money(p.raised)} raised in ${p.state_money ? "their latest campaign" : "2025-26"}`);
	const ta = (() => { try { return JSON.parse(p.trackaipac || "null"); } catch { return null; } })();
	const chips = (p.highlights || []).slice(0, 4);
	if (!chips.some((c) => c.label === "Israel lobby money") && (p.chamber === "house" || p.chamber === "senate") && ta?.status) {
		// Same wording as aipacLine() in src/client/badges.js: Track AIPAC's total first.
		facts.push(ta.status === "funded" && ta.total > 0 ? `Israel lobby: ${money(ta.total)} (Track AIPAC)`
			: ta.status === "rejects" ? "Rejects AIPAC money" : "No pro-Israel PAC money");
	}
	const TONE = { paid: C.opposes, clean: C.supports, dsa: "#d1202a" };
	const W = square ? 1080 : 1200, H = square ? 1080 : 630, PAD = square ? 56 : 44, strip = 16, footH = Math.round(cs.footer * 2.4);
	const colW = square ? W - PAD * 2 : W - PAD * 2 - cs.photo - 36;
	// Long names step down so they stay on one or two lines at the chosen size.
	const nameSize = Math.round(cs.name * (p.name.length > 24 ? 0.72 : p.name.length > 17 ? 0.86 : 1));
	const head = HEADLINE[st];
	const bannerSize = Math.round(cs.banner * (head.length > 34 ? 0.8 : 1));
	const chipRow = chips.length ? el("div", { flexDirection: "row", flexWrap: "wrap", flexShrink: 0, marginTop: 12 },
		chips.map((c) => el("div", { flexDirection: "column", background: TONE[c.tone] || C[c.tone] || C.unknown, borderRadius: 12,
			padding: `${Math.round(cs.chip_value * 0.2)}px ${Math.round(cs.chip_value * 0.45)}px`, marginRight: 10, marginBottom: 10 },
			el("div", { fontSize: cs.chip_label, fontWeight: 700, color: "#ffffff", opacity: 0.9 }, c.label.toUpperCase()),
			el("div", { fontSize: cs.chip_value, fontWeight: 800, color: "#ffffff", lineHeight: 1.1 }, c.value)))) : null;
	const src = p.state_money ? "Sources on the profile · state campaign finance records" : "Sources on the profile · FEC, Track AIPAC";

	const ph = Math.round(cs.photo * 1.2);
	const photoBox = el("div", { width: cs.photo, height: ph, borderRadius: 20, overflow: "hidden", background: C.panel, alignItems: "center", justifyContent: "center", flexShrink: 0 },
		photo
			? { type: "img", props: { src: photo, width: cs.photo, height: ph, style: { width: cs.photo, height: ph, objectFit: "cover", objectPosition: "center 25%" } } }
			: el("div", { fontSize: Math.round(cs.photo / 3), fontWeight: 800, color: C.ink3 }, initials));
	const nameEl = el("div", { fontFamily: "Serif", fontWeight: 700, fontSize: nameSize, lineHeight: 1.02 }, p.name);
	const roleEl = el("div", { marginTop: 8, fontSize: cs.role, fontWeight: 600, color: C[p.party] || C.ink2 }, `${PARTY[p.party] || p.party || ""} · ${role}`);
	const bannerEl = el("div", { marginTop: 14, flexShrink: 0, background: C[st], borderRadius: 14, padding: `${Math.round(bannerSize * 0.28)}px ${Math.round(bannerSize * 0.5)}px`,
		fontSize: bannerSize, fontWeight: 800, color: "#ffffff", lineHeight: 1.1 }, head);
	const factsEl = el("div", { flexDirection: "column", flexShrink: 0, marginTop: chips.length ? 4 : 14 },
		facts.slice(0, chips.length && !square ? 2 : 3).map((t) => el("div", { fontSize: cs.facts, fontWeight: 600, marginBottom: 4, lineHeight: 1.15 }, t)),
		p.phone ? el("div", { fontSize: cs.phone, fontWeight: 700, color: C.supports, marginTop: 4 }, `Call ${p.phone}`) : null);
	// Fixed height so the footer always shows; sizes too large for the card get cut off (the admin preview shows it).
	const body = square
		? el("div", { flexDirection: "column", padding: `${PAD - 8}px ${PAD}px 0 ${PAD}px`, height: H - strip - footH, flexShrink: 0, overflow: "hidden" },
			el("div", { flexDirection: "row", alignItems: "flex-end", flexShrink: 0 }, photoBox,
				el("div", { flexDirection: "column", marginLeft: 32, width: W - PAD * 2 - cs.photo - 32 }, nameEl, roleEl)),
			bannerEl, chipRow, factsEl,
			cs.sources ? el("div", { fontSize: Math.round(cs.footer * 0.75), color: C.ink3, marginTop: 14 }, src) : null)
		: el("div", { flexDirection: "row", padding: `${PAD - 8}px ${PAD}px 0 ${PAD}px`, height: H - strip - footH, flexShrink: 0, overflow: "hidden" },
			photoBox, el("div", { flexDirection: "column", marginLeft: 36, width: colW }, nameEl, roleEl, bannerEl, chipRow, factsEl));
	const tree = el("div", { width: W, height: H, flexDirection: "column", background: C.bg, fontFamily: "Sans", color: C.ink },
		el("div", { height: strip, width: W, background: C[st] }),
		body,
		el("div", { height: footH, flexShrink: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: `0 ${PAD}px`, borderTop: `2px solid ${C.line}` },
			el("div", { flexDirection: "row", alignItems: "baseline", fontSize: cs.footer, fontWeight: 700 },
				el("span", { fontFamily: "Serif", color: C.ink }, "Who Stands"), el("span", { fontFamily: "Serif", color: C.opposes, marginLeft: 8 }, "In The Way"),
				el("span", { color: C.ink2, marginLeft: 16, fontWeight: 600 }, host)),
			cs.sources && !square ? el("div", { fontSize: Math.round(cs.footer * 0.7), color: C.ink3 }, src) : null));

	const svg = await satori(tree, { width: W, height: H, fonts: FONTS });
	return new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().asPng();
}

// ---------------------------------------------------------------- site logo / favicon
// Three marks the admin can switch between (meta key 'logo'). Text is drawn through satori so the SVG
// carries outlines, not font references, and looks the same everywhere. E's stacked words can't be read
// below ~48px, so small sizes of E use A's W.
export const LOGOS = { A: "W monogram", D: "Capitol, blocked", E: "Stacked wordmark" };
const tile = (...children) => el("div", { width: 64, height: 64, borderRadius: 14, background: C.bg, flexDirection: "column",
	alignItems: "center", justifyContent: "center", fontFamily: "Serif", fontWeight: 700 }, ...children);
const LOGO_TREES = {
	A: () => tile(el("div", { fontSize: 42, lineHeight: 1, color: C.ink, marginTop: -2 }, "W"),
		el("div", { width: 40, height: 5, borderRadius: 2, background: C.opposes, marginTop: 4 })),
	E: () => tile(el("div", { fontSize: 12, lineHeight: 1.1, color: C.ink, whiteSpace: "nowrap" }, "WHO"),
		el("div", { fontSize: 12, lineHeight: 1.1, color: C.ink, whiteSpace: "nowrap" }, "STANDS"),
		el("div", { fontSize: 8.5, lineHeight: 1.5, color: C.opposes, whiteSpace: "nowrap", letterSpacing: 0.2 }, "IN THE WAY")),
};
const LOGO_D = `<svg viewBox="0 0 64 64" width="64" height="64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" rx="14" fill="${C.bg}"/>`
	+ `<path d="M32 9 L32 14" stroke="${C.ink}" stroke-width="2.5" stroke-linecap="round"/><path d="M18 34 A14 14 0 0 1 46 34 Z" fill="${C.ink}"/>`
	+ `<rect x="14" y="34" width="36" height="4" fill="${C.ink}"/><rect x="17" y="38" width="3" height="9" fill="${C.ink}"/><rect x="25" y="38" width="3" height="9" fill="${C.ink}"/>`
	+ `<rect x="36" y="38" width="3" height="9" fill="${C.ink}"/><rect x="44" y="38" width="3" height="9" fill="${C.ink}"/><rect x="10" y="49" width="44" height="6" rx="2" fill="${C.opposes}"/></svg>`;

// size: the pixel size it will be shown at (picks E's small fallback); returns SVG text.
export async function logoSvg(choice, size = 512) {
	const k = LOGOS[choice] ? (choice === "E" && size < 48 ? "A" : choice) : "A";
	if (k === "D") return LOGO_D;
	await ready();
	return satori(LOGO_TREES[k](), { width: 64, height: 64, fonts: FONTS });
}

export async function logoPng(choice, size) {
	const svg = await logoSvg(choice, size);
	await ready();
	return new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
}
