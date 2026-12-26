/**
 * The Wheel of Life as a polar area chart, drawn in SVG with the web app's colors and orientation (one slice
 * per area, clockwise from the top, as long as its score). Drawn at a fixed pixel size, never scaled down,
 * so its labels stay at the theme's normal text size.
 */

/** The web app's palette (WheelOfLifeChart.tsx): [fill, line] per area. */
export const PALETTE: [string, string][] = [
	["rgba(75, 192, 192, 0.55)", "rgba(75, 192, 192, 1)"],
	["rgba(255, 99, 132, 0.55)", "rgba(255, 99, 132, 1)"],
	["rgba(54, 162, 235, 0.55)", "rgba(54, 162, 235, 1)"],
	["rgba(255, 206, 86, 0.55)", "rgba(255, 206, 86, 1)"],
	["rgba(153, 102, 255, 0.55)", "rgba(153, 102, 255, 1)"],
	["rgba(255, 159, 64, 0.55)", "rgba(255, 159, 64, 1)"],
	["rgba(46, 204, 113, 0.55)", "rgba(46, 204, 113, 1)"],
	["rgba(231, 76, 60, 0.55)", "rgba(231, 76, 60, 1)"],
	["rgba(241, 196, 15, 0.55)", "rgba(241, 196, 15, 1)"],
];

export const areaColor = (i: number): string => PALETTE[i % PALETTE.length][1];

const NS = "http://www.w3.org/2000/svg";

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element): SVGElementTagNameMap[K] {
	const e = parent.doc.createElementNS(NS, tag);
	for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
	parent.appendChild(e);
	return e;
}

export interface WheelSize {
	width: number;
	height: number;
	radius: number;
}

/** In a note. */
export const NOTE_WHEEL: WheelSize = { width: 600, height: 360, radius: 130 };
/** Beside the scores while you rate. */
export const SIDE_WHEEL: WheelSize = { width: 400, height: 222, radius: 82 };

export function drawWheel(parent: HTMLElement, scores: (number | null)[], labels: string[], size: WheelSize, current?: number): SVGSVGElement {
	const { width: W, height: H, radius: R } = size;
	const cx = W / 2;
	const cy = H / 2;
	const n = labels.length;
	const step = 360 / n;
	const pt = (r: number, deg: number) => {
		const a = (deg * Math.PI) / 180;
		return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
	};
	const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: "pr-wheel", role: "img" }, parent);
	el("title", {}, svg).textContent = "Wheel of Life";

	for (let k = 2; k <= 10; k += 2) el("circle", { cx, cy, r: (R * k) / 10, class: "pr-wheel-grid" }, svg);
	for (let i = 0; i < n; i++) {
		const [x, y] = pt(R, -90 + i * step);
		el("line", { x1: cx, y1: cy, x2: x, y2: y, class: "pr-wheel-grid" }, svg);
	}

	labels.forEach((label, i) => {
		const start = -90 + i * step;
		const mid = start + step / 2;
		const score = scores[i];
		if (score) {
			const r = (R * score) / 10;
			const [x0, y0] = pt(r, start);
			const [x1, y1] = pt(r, start + step);
			el(
				"path",
				{
					d: `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1} Z`,
					class: "pr-wheel-slice" + (i === current ? " is-current" : ""),
					fill: PALETTE[i % PALETTE.length][0],
					stroke: PALETTE[i % PALETTE.length][1],
				},
				svg,
			);
		}
		const [lx, ly] = pt(R + 14, mid);
		const anchor = lx > cx + 8 ? "start" : lx < cx - 8 ? "end" : "middle";
		const t = el("text", { x: lx, y: ly, "text-anchor": anchor, "dominant-baseline": "middle", class: "pr-wheel-label" + (i === current ? " is-current" : "") }, svg);
		t.textContent = label + " ";
		const s = el("tspan", { class: "pr-wheel-score" }, t);
		s.textContent = score === null || score === undefined ? "–" : String(score);
	});
	return svg;
}
