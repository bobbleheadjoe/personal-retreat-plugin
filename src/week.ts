/**
 * The Ideal Week: colors, the text form the web app exports (personal-retreat/lib/week.ts, copied as is),
 * and reading that text back, so a My Ideal Week note in this format fills the calendar.
 */
import { WeekBlock, newId } from "./state";

export const BLOCK_COLORS: { key: string; bg: string; border: string; label: string }[] = [
	{ key: "purple", bg: "rgba(195,34,255,0.35)", border: "#c322ff", label: "Purple" },
	{ key: "blue", bg: "rgba(36,105,255,0.35)", border: "#2469ff", label: "Blue" },
	{ key: "teal", bg: "rgba(45,212,191,0.35)", border: "#2dd4bf", label: "Teal" },
	{ key: "amber", bg: "rgba(251,191,36,0.35)", border: "#fbbf24", label: "Amber" },
	{ key: "rose", bg: "rgba(244,63,94,0.35)", border: "#f43f5e", label: "Rose" },
	{ key: "slate", bg: "rgba(148,163,184,0.35)", border: "#94a3b8", label: "Slate" },
	{ key: "emerald", bg: "rgba(16,185,129,0.35)", border: "#10b981", label: "Emerald" },
	{ key: "pink", bg: "rgba(236,72,153,0.35)", border: "#ec4899", label: "Pink" },
	{ key: "orange", bg: "rgba(249,115,22,0.35)", border: "#f97316", label: "Orange" },
	{ key: "indigo", bg: "rgba(99,102,241,0.35)", border: "#6366f1", label: "Indigo" },
];

export const colorFor = (key: string) => BLOCK_COLORS.find((c) => c.key === key) ?? BLOCK_COLORS[0];

export const WEEK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const WEEK_DAYS_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export const fmtHour = (h: number): string => {
	const whole = Math.floor(h);
	const min = Math.round((h - whole) * 60);
	const ampm = whole >= 12 ? "p" : "a";
	const display = whole === 0 ? 12 : whole > 12 ? whole - 12 : whole;
	return min === 0 ? `${display}${ampm}` : `${display}:${String(min).padStart(2, "0")}${ampm}`;
};

export function summarizeWeekBlocks(blocks: WeekBlock[], dayThemes?: string[]): string {
	if (blocks.length === 0) return "";
	const byDay = new Map<number, WeekBlock[]>();
	for (const b of blocks) {
		if (!byDay.has(b.day)) byDay.set(b.day, []);
		byDay.get(b.day)!.push(b);
	}
	const lines: string[] = [];
	for (let d = 0; d < 7; d++) {
		const day = byDay.get(d);
		if (!day || day.length === 0) continue;
		const theme = dayThemes?.[d]?.trim();
		lines.push(theme ? `${WEEK_DAYS_FULL[d]} – ${theme}` : WEEK_DAYS_FULL[d]);
		const sorted = [...day].sort((a, b) => a.startHour - b.startHour);
		for (const b of sorted) {
			lines.push(`- ${fmtHour(b.startHour)}–${fmtHour(b.endHour)}  ${b.label || "(untitled)"}`);
		}
		lines.push("");
	}
	return lines.join("\n").trim();
}

/** The swatch a label falls back to when no color was hand-picked. */
export function colorForLabel(label: string): string {
	let hash = 7;
	for (const ch of label.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
	return BLOCK_COLORS[hash % BLOCK_COLORS.length].key;
}

const COLOR_KEYS = new Set(BLOCK_COLORS.map((c) => c.key));

/**
 * The schedule as a `My Ideal Week.md` note: day sections over `- 7a–8a  Block` lines, after a frontmatter
 * `colors:` List property for labels whose picked swatch differs from the label-hash fallback.
 */
export function buildIdealWeekMarkdown(blocks: WeekBlock[], dayThemes?: string[]): string {
	const trimmed = blocks.map((b) => ({ ...b, label: b.label.trim() }));
	const body = summarizeWeekBlocks(trimmed, dayThemes);
	if (!body) return "";

	const colors = new Map<string, string>();
	const ordered = [...trimmed].sort((a, b) => a.day - b.day || a.startHour - b.startHour);
	for (const b of ordered) {
		const label = b.label || "(untitled)";
		if (!colors.has(label) && COLOR_KEYS.has(b.color) && b.color !== colorForLabel(label)) {
			colors.set(label, b.color);
		}
	}
	if (colors.size === 0) return body;

	const front = ["---", "colors:"];
	for (const [label, key] of colors) front.push(`  - "${label}: ${key}"`);
	front.push("---");
	return front.join("\n") + "\n" + body;
}

// ---------- reading it back ----------

function parseTime(t: string): number | null {
	const m = /^(\d{1,2})(?::(\d{2}))?\s*([ap])m?$/i.exec(t.trim());
	if (!m) return null;
	let h = Number(m[1]) % 12;
	if (m[3].toLowerCase() === "p") h += 12;
	const min = m[2] ? Number(m[2]) : 0;
	return h + Math.round(min / 30) / 2;
}

export interface ParsedWeek {
	blocks: WeekBlock[];
	dayThemes: string[];
}

/**
 * Reads a note in the format above: `Monday – Theme` lines over `- 7a–8a  Label` lines, plus the `colors:`
 * property. Returns null when there's no schedule in it (a table, say), so a note in another format is left alone.
 */
export function parseIdealWeek(text: string): ParsedWeek | null {
	let lines = text.split(/\r?\n/);
	const colors = new Map<string, string>();
	if (lines[0]?.trim() === "---") {
		const close = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
		if (close > 0) {
			let inColors = false;
			for (const l of lines.slice(1, close)) {
				const t = l.trim();
				if (t === "colors:") {
					inColors = true;
					continue;
				}
				if (!inColors) continue;
				if (!(l.startsWith(" ") || l.startsWith("\t") || t.startsWith("- "))) {
					inColors = false;
					continue;
				}
				let e = t.replace(/^-\s+/, "");
				if (/^(".*"|'.*')$/.test(e)) e = e.slice(1, -1);
				const c = e.lastIndexOf(":");
				if (c > 0) colors.set(e.slice(0, c).trim(), e.slice(c + 1).trim());
			}
			lines = lines.slice(close + 1);
		}
	}
	const blocks: WeekBlock[] = [];
	const dayThemes = ["", "", "", "", "", "", ""];
	let day = -1;
	for (const l of lines) {
		const t = l.trim();
		const d = WEEK_DAYS_FULL.findIndex((name) => t === name || t.startsWith(name + " ") || t.startsWith(name + "–"));
		if (d >= 0) {
			day = d;
			const rest = t.slice(WEEK_DAYS_FULL[d].length).replace(/^\s*[–-]\s*/, "").trim();
			dayThemes[d] = rest;
			continue;
		}
		if (day < 0 || !t.startsWith("- ")) continue;
		const m = /^-\s+(\S+?)\s*[–-]\s*(\S+?)(?:\s+(.*))?$/.exec(t);
		if (!m) continue;
		const start = parseTime(m[1]);
		const end = parseTime(m[2]);
		if (start === null || end === null || end <= start) continue;
		const label = (m[3] ?? "").trim();
		const clean = label === "(untitled)" ? "" : label;
		const key = colors.get(label || "(untitled)");
		blocks.push({
			id: newId(),
			day,
			startHour: start,
			endHour: end,
			label: clean,
			color: key && COLOR_KEYS.has(key) ? key : colorForLabel(label || "(untitled)"),
		});
	}
	return blocks.length ? { blocks, dayThemes } : null;
}
