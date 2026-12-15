/**
 * Send to ObsiFocus, as on the web app's export page (personal-retreat/lib/obsifocus.ts): the retreat note and
 * the Ideal Week travel inside an obsifocus:// link, raw-deflated and base64url'd. Nothing goes through a
 * server; ObsiFocus asks which quarter it's for before writing anything.
 */
export const OBSIFOCUS_SITE = "https://obsifocus.app";

async function pack(text: string): Promise<{ value: string; deflated: boolean }> {
	let bytes = new TextEncoder().encode(text);
	let deflated = false;
	if (typeof CompressionStream !== "undefined") {
		const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
		bytes = new Uint8Array(await new Response(stream).arrayBuffer());
		deflated = true;
	}
	let binary = "";
	for (const b of bytes) binary += String.fromCharCode(b);
	const value = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
	return { value, deflated };
}

export async function buildObsiFocusLink(date: string, retreatMarkdown: string, weekMarkdown: string): Promise<string> {
	const retreat = await pack(retreatMarkdown);
	const week = weekMarkdown ? await pack(weekMarkdown) : null;
	const params = [`date=${encodeURIComponent(date)}`];
	if (retreat.deflated) params.push("z=1");
	params.push(`md=${retreat.value}`);
	if (week) params.push(`week=${week.value}`);
	return `obsifocus://retreat?${params.join("&")}`;
}
