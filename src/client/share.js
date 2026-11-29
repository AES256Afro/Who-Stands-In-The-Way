// Share cards: the same PNG the server draws for link previews (src/og/card.js, sized in admin → Site look →
// Share card), landscape 1200x630 for X/Facebook and square 1080x1080 for Instagram. On phones the system
// share sheet is used when it can take files; otherwise the image downloads.
import { S, api, toast, h } from "./main.js";

export const shareUrl = (id) => `${location.origin}/p/${encodeURIComponent(id)}`;
const slug = (s) => String(s || "member").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export async function shareCard(id, square) {
	let name = S.byId?.get(id)?.name;
	if (!name) {
		try { name = (await api("politicians/" + encodeURIComponent(id))).politician.name; } catch (e) { return toast(e.message, true); }
	}
	let blob;
	try {
		const r = await fetch(`/m/${encodeURIComponent(id)}${square ? "-square" : ""}.png`);
		if (!r.ok || !(r.headers.get("content-type") || "").startsWith("image/")) throw new Error();
		blob = await r.blob();
	} catch { return toast("Couldn't get the card. Try again in a moment.", true); }
	const file = new File([blob], `${slug(name)}-medicare-for-all${square ? "-square" : ""}.png`, { type: "image/png" });
	const text = `Where does ${name} stand on Medicare for All? ${shareUrl(id)}`;
	if (navigator.canShare?.({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
		try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e.name === "AbortError") return; }
	}
	const a = document.createElement("a");
	a.href = URL.createObjectURL(blob); a.download = file.name;
	document.body.appendChild(a); a.click(); a.remove();
	setTimeout(() => URL.revokeObjectURL(a.href), 4000);
	toast("Card downloaded");
}

export const shareButtons = (id) => `<div class="sharebar">
	<button type="button" class="btn small" data-card="${h(id)}">🖼 Share card</button>
	<button type="button" class="btn small" data-card="${h(id)}" data-square="1">Square card</button>
	<button type="button" class="btn small" data-copylink="${h(id)}">🔗 Copy link</button>
</div>`;

export function bindShare() {
	document.addEventListener("click", async (e) => {
		const b = e.target.closest("[data-card]");
		if (b) {
			e.preventDefault(); e.stopPropagation();
			b.disabled = true; const t = b.textContent; b.textContent = "Making card…";
			try { await shareCard(b.dataset.card, !!b.dataset.square); } finally { b.disabled = false; b.textContent = t; }
			return;
		}
		const l = e.target.closest("[data-copylink]");
		if (l) {
			e.preventDefault(); e.stopPropagation();
			try { await navigator.clipboard.writeText(shareUrl(l.dataset.copylink)); toast("Link copied"); }
			catch { toast(shareUrl(l.dataset.copylink)); }
		}
	});
}
