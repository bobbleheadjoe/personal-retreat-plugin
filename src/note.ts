/**
 * The retreat note. It's written in the format of the web app's Obsidian export (buildObsidianMarkdown in
 * personal-retreat/lib/markdown.ts), with one change: the Wheel of Life chart is a `retreat-wheel` block this
 * plugin draws, instead of a `chart` block that needs the Obsidian Charts plugin.
 *
 * Each answer is read from and written to its own place in the note, so anything else in the note (edits made
 * by hand, other sections) is left as it is. Pure functions, so they can be tested outside Obsidian.
 */
import { Goal, LABEL_ALIASES, Retreat, WHEEL_AREAS, WheelArea, WheelLabels, defaultWheelLabels, emptyRetreat } from "./state";
import { summarizeWeekBlocks } from "./week";

export const WHEEL_BLOCK = "retreat-wheel";
export const LIFE_EMBED = "![[My LifeTheme]]";
export const VALUES_EMBED = "![[My Core Values]]";
export const REVIEW_LINE = "- [ ] Review/Revise [[My Ideal Week]]";
const LIFE_UNSET = "(LifeTheme not set)";
const VALUES_UNSET = "(Core values not set)";
const NOT_SET = "(not set)";
const NO_GOALS = "(no goals set)";

/** The note's sections, in order. */
const H2 = ["Wheel of Life", "Journal Review", "Ideal Future", "Retrospective", "What should I...", "Planning", "My Perfect Week"];
const H3_PARENT: Record<string, string> = {
	"What did I accomplish?": "Retrospective",
	"What went well?": "Retrospective",
	"What could have gone better?": "Retrospective",
	"Start doing?": "What should I...",
	"Stop doing?": "What should I...",
	"Keep doing?": "What should I...",
};
const H3_ORDER = Object.keys(H3_PARENT);

/** Frontmatter keys, in order. Stable ids, not labels, so scores line up across retreats. */
export const FM_KEYS = ["date", ...WHEEL_AREAS.map((a) => a.key)];

// ---------- formatting (as the web app does it) ----------

/** Each line of an answer becomes a bullet. */
export const formatList = (text: string): string => {
	const trimmed = (text ?? "").trim();
	if (!trimmed) return "- ";
	const lines = trimmed
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	return lines.map((l) => (l.startsWith("-") ? l : `- ${l}`)).join("\n");
};

/** The answer back from its bullets. */
const unList = (lines: string[]): string =>
	lines
		.map((l) => l.trim().replace(/^[-*+](\s+|$)/, ""))
		.filter((l) => l !== "")
		.join("\n");

/** Whether two answers come out the same in the note. */
export const sameList = (a: string, b: string): boolean => formatList(a) === formatList(b);

const split = (text: string): string[] => text.split(/\r?\n/);
const isHeading = (l: string): boolean => /^#{1,6}\s/.test(l);
const isH2 = (l: string): boolean => /^##\s/.test(l);
const isTask = (l: string): boolean => /^\s*[-*+]\s+\[.\]/.test(l);
const isListItem = (l: string): boolean => /^\s*(?:[-*+]|\d+[.)])(\s|$)/.test(l);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function bodyStart(lines: string[]): number {
	if (lines[0]?.trim() !== "---") return 0;
	const close = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
	return close > 0 ? close + 1 : 0;
}

/** Indexes of lines inside ``` fences, which never count as headings or answers. */
function fenced(lines: string[]): Set<number> {
	const out = new Set<number>();
	let open = false;
	lines.forEach((l, i) => {
		if (l.trim().startsWith("```")) {
			out.add(i);
			open = !open;
		} else if (open) out.add(i);
	});
	return out;
}

// ---------- properties ----------

/** Sets, replaces or (with null) removes one property, keeping the keys in the web app's order. */
export function setProperty(text: string, key: string, value: string | null): string {
	const lines = split(text);
	const close = lines[0]?.trim() === "---" ? lines.findIndex((l, i) => i > 0 && l.trim() === "---") : -1;
	if (close < 0) {
		if (value === null) return text;
		return ["---", `${key}: ${value}`, "---", ...lines].join("\n");
	}
	const find = (k: string) => lines.findIndex((l, i) => i > 0 && i < close && new RegExp(`^${esc(k)}\\s*:`).test(l));
	// A value can carry on over indented lines (a list); those go with it.
	const extent = (i: number) => {
		let j = i + 1;
		while (j < close && /^(\s+\S|\s*-\s)/.test(lines[j])) j++;
		return j;
	};
	const at = find(key);
	if (value === null) {
		if (at > 0) lines.splice(at, extent(at) - at);
		return lines.join("\n");
	}
	if (at > 0) {
		lines.splice(at, extent(at) - at, `${key}: ${value}`);
		return lines.join("\n");
	}
	let insert = 1;
	const order = FM_KEYS.indexOf(key);
	for (let k = order - 1; k >= 0; k--) {
		const j = find(FM_KEYS[k]);
		if (j > 0) {
			insert = extent(j);
			break;
		}
	}
	lines.splice(insert, 0, `${key}: ${value}`);
	return lines.join("\n");
}

export function getProperty(text: string, key: string): string | null {
	const lines = split(text);
	const close = lines[0]?.trim() === "---" ? lines.findIndex((l, i) => i > 0 && l.trim() === "---") : -1;
	for (let i = 1; i < close; i++) {
		const m = new RegExp(`^${esc(key)}\\s*:\\s*(.*)$`).exec(lines[i]);
		if (m) return m[1].trim().replace(/^["']|["']$/g, "");
	}
	return null;
}

export function toScore(v: unknown): number | null {
	const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
	if (!Number.isFinite(n)) return null;
	return Math.max(0, Math.min(10, Math.round(n)));
}

// ---------- LifeTheme and core values (under their embeds) ----------

/** The lines right after an embed that match `keep`, skipping blank lines first. */
function underEmbed(lines: string[], embed: string, keep: (l: string) => boolean): { at: number; from: number; to: number } | null {
	const at = lines.findIndex((l) => l.trim() === embed);
	if (at < 0) return null;
	let j = at + 1;
	while (j < lines.length && lines[j].trim() === "") j++;
	let k = j;
	while (k < lines.length && keep(lines[k])) k++;
	return k > j ? { at, from: j, to: k } : { at, from: at + 1, to: at + 1 };
}

const isQuote = (l: string) => /^\s*>/.test(l);
const isValue = (l: string) => isListItem(l) && !isTask(l);

export function getLifeTheme(text: string): string {
	const lines = split(text);
	const r = underEmbed(lines, LIFE_EMBED, isQuote);
	if (!r) return "";
	const v = lines
		.slice(r.from, r.to)
		.map((l) => l.replace(/^\s*>\s?/, ""))
		.join("\n")
		.trim();
	return v === LIFE_UNSET ? "" : v;
}

function setUnderEmbed(text: string, embed: string, keep: (l: string) => boolean, block: string[], before: string | null): string {
	const lines = split(text);
	let r = underEmbed(lines, embed, keep);
	if (!r) {
		// The embed isn't there: add it at the top, or before the one that comes after it.
		const next = before ? lines.findIndex((l) => l.trim() === before) : -1;
		const at = next >= 0 ? next : bodyStart(lines);
		lines.splice(at, 0, embed, "");
		r = { at, from: at + 1, to: at + 1 };
	}
	lines.splice(r.at + 1, r.to - (r.at + 1), "", ...block);
	const after = r.at + 1 + 1 + block.length;
	if (after < lines.length && lines[after].trim() !== "") lines.splice(after, 0, "");
	return lines.join("\n");
}

export function setLifeTheme(text: string, value: string): string {
	const v = value.trim();
	const quote = (v ? split(v) : [LIFE_UNSET]).map((l) => (l.trim() ? `> ${l.trimEnd()}` : ">"));
	return setUnderEmbed(text, LIFE_EMBED, isQuote, quote, VALUES_EMBED);
}

export function getCoreValues(text: string): string[] {
	const lines = split(text);
	const r = underEmbed(lines, VALUES_EMBED, isValue);
	if (!r) return [];
	const values = lines
		.slice(r.from, r.to)
		.map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s*/, "").trim())
		.filter(Boolean);
	return values.length === 1 && values[0] === VALUES_UNSET ? [] : values;
}

export function setCoreValues(text: string, values: string[]): string {
	const list = values.map((v) => v.trim()).filter(Boolean);
	const block = list.length ? list.map((v) => `- ${v}`) : [`- ${VALUES_UNSET}`];
	return setUnderEmbed(text, VALUES_EMBED, isValue, block, null);
}

// ---------- sections ----------

function h2Index(lines: string[], title: string): number {
	const f = fenced(lines);
	return lines.findIndex((l, i) => !f.has(i) && l.trim() === `## ${title}`);
}

/** Where the section starting at `h` ends: the next `## ` heading, or the end of the note. */
function h2End(lines: string[], h: number): number {
	const f = fenced(lines);
	for (let i = h + 1; i < lines.length; i++) if (!f.has(i) && isH2(lines[i])) return i;
	return lines.length;
}

/** Adds a missing `## title` section where it belongs, and returns its line. */
function ensureH2(lines: string[], title: string, body: string[] = []): number {
	const have = h2Index(lines, title);
	if (have >= 0) return have;
	const order = H2.indexOf(title);
	for (const later of H2.slice(order + 1)) {
		const at = h2Index(lines, later);
		if (at >= 0) {
			lines.splice(at, 0, `## ${title}`, "", ...body, ...(body.length ? [""] : []));
			return at;
		}
	}
	while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
	if (lines.length) lines.push("");
	const at = lines.length;
	lines.push(`## ${title}`, "", ...body, "");
	return at;
}

export function getSection(text: string, title: string): string {
	const lines = split(text);
	const h = h2Index(lines, title);
	if (h < 0) return "";
	return lines
		.slice(h + 1, h2End(lines, h))
		.join("\n")
		.trim();
}

export function setSection(text: string, title: string, body: string): string {
	const lines = split(text);
	const bodyLines = split(body);
	const h = h2Index(lines, title);
	if (h < 0) {
		ensureH2(lines, title, bodyLines);
		return lines.join("\n");
	}
	lines.splice(h + 1, h2End(lines, h) - (h + 1), "", ...bodyLines, "");
	return lines.join("\n");
}

/** A `### heading` inside its section: its line and where its answer ends. */
function h3Range(lines: string[], title: string): { h: number; end: number } | null {
	const parent = h2Index(lines, H3_PARENT[title]);
	const f = fenced(lines);
	const from = parent >= 0 ? parent + 1 : 0;
	const to = parent >= 0 ? h2End(lines, parent) : lines.length;
	for (let i = from; i < to; i++) {
		if (!f.has(i) && lines[i].trim() === `### ${title}`) {
			let end = i + 1;
			while (end < to && !(isHeading(lines[end]) && !f.has(end))) end++;
			return { h: i, end };
		}
	}
	return null;
}

export function getSub(text: string, title: string): string {
	const lines = split(text);
	const r = h3Range(lines, title);
	return r ? unList(lines.slice(r.h + 1, r.end)) : "";
}

export function setSub(text: string, title: string, value: string): string {
	const lines = split(text);
	const block = [...split(formatList(value)), ""];
	const r = h3Range(lines, title);
	if (r) {
		lines.splice(r.h + 1, r.end - (r.h + 1), ...block);
		return lines.join("\n");
	}
	// Missing: add it to its section, before the next question that's there, or at the section's end.
	const parent = ensureH2(lines, H3_PARENT[title]);
	const siblings = H3_ORDER.filter((t) => H3_PARENT[t] === H3_PARENT[title]);
	for (const later of siblings.slice(siblings.indexOf(title) + 1)) {
		const next = h3Range(lines, later);
		if (next) {
			lines.splice(next.h, 0, `### ${title}`, ...block);
			return lines.join("\n");
		}
	}
	let end = h2End(lines, parent);
	while (end > parent + 1 && lines[end - 1].trim() === "") end--;
	lines.splice(end, 0, "", `### ${title}`, ...split(formatList(value)));
	const after = end + 2 + split(formatList(value)).length;
	if (after < lines.length && lines[after].trim() !== "") lines.splice(after, 0, "");
	return lines.join("\n");
}

// ---------- journal, ideal future ----------

export const getJournal = (text: string): string => {
	const lines = split(text);
	const h = h2Index(lines, "Journal Review");
	return h < 0 ? "" : unList(lines.slice(h + 1, h2End(lines, h)));
};
export const setJournal = (text: string, v: string): string => setSection(text, "Journal Review", formatList(v));

export const getIdealFuture = (text: string): string => {
	const v = getSection(text, "Ideal Future");
	return v === NOT_SET ? "" : v;
};
export const setIdealFuture = (text: string, v: string): string => setSection(text, "Ideal Future", v.trim() || NOT_SET);

// ---------- Wheel of Life ----------

/** The labels an area may be written under in a note: the current one, the default, and older spellings. */
export function areaCandidates(area: WheelArea, current: string): string[] {
	const def = WHEEL_AREAS.find((a) => a.key === area)!.label;
	return [...new Set([current, def, ...(LABEL_ALIASES[area] ?? [])])];
}

const SCORE_RE = /^\*\*(.+?):\s*(\d{1,2})?\s*\*\*\s*$/;

function areaLine(lines: string[], candidates: string[]): { i: number; label: string; score: number | null } | null {
	const f = fenced(lines);
	for (let i = bodyStart(lines); i < lines.length; i++) {
		if (f.has(i)) continue;
		const m = SCORE_RE.exec(lines[i].trim());
		if (m && candidates.includes(m[1].trim())) return { i, label: m[1].trim(), score: m[2] ? Number(m[2]) : null };
	}
	return null;
}

/** An area's notes: the lines after its score, up to a blank line or anything that isn't an answer. */
function answerEnd(lines: string[], start: number): number {
	let i = start;
	while (i < lines.length) {
		const t = lines[i].trim();
		if (!t || t.startsWith("**") || t.startsWith("#") || t.startsWith(">") || t.startsWith("```") || t === "---") break;
		i++;
	}
	return i;
}

export function getArea(text: string, candidates: string[]): { found: boolean; score: number | null; notes: string } {
	const lines = split(text);
	const a = areaLine(lines, candidates);
	if (!a) return { found: false, score: null, notes: "" };
	return { found: true, score: a.score, notes: unList(lines.slice(a.i + 1, answerEnd(lines, a.i + 1))) };
}

/**
 * Writes one area's score and notes. A label that was renamed is written with its new name; otherwise the
 * label already in the note is kept (so "Career/Work" in an older note stays as it was).
 */
export function setArea(text: string, area: WheelArea, labels: WheelLabels, score: number | null, notes: string, previousLabel?: string): string {
	const current = labels[area];
	const candidates = areaCandidates(area, current);
	if (previousLabel) candidates.push(previousLabel);
	const lines = split(text);
	const scoreLine = (label: string) => (score === null ? `**${label}:**` : `**${label}: ${score}**`);
	const block = split(formatList(notes));
	const found = areaLine(lines, candidates);
	if (found) {
		const def = WHEEL_AREAS.find((a) => a.key === area)!.label;
		const label = current !== def || found.label === previousLabel ? current : found.label;
		lines.splice(found.i, answerEnd(lines, found.i + 1) - found.i, scoreLine(label), ...block);
		return lines.join("\n");
	}
	// Missing: after the area before it, or before the area after it, or under the chart at the top of the section.
	const index = WHEEL_AREAS.findIndex((a) => a.key === area);
	const insertAt = (at: number) => {
		let after: number;
		if (lines[at]?.trim() === "") {
			lines.splice(at + 1, 0, scoreLine(current), ...block);
			after = at + 2 + block.length;
		} else {
			lines.splice(at, 0, "", scoreLine(current), ...block);
			after = at + 2 + block.length;
		}
		if (after < lines.length && lines[after].trim() !== "") lines.splice(after, 0, "");
		return lines.join("\n");
	};
	for (let k = index - 1; k >= 0; k--) {
		const prev = WHEEL_AREAS[k].key;
		const p = areaLine(lines, areaCandidates(prev, labels[prev]));
		if (p) return insertAt(answerEnd(lines, p.i + 1));
	}
	for (let k = index + 1; k < WHEEL_AREAS.length; k++) {
		const nxt = WHEEL_AREAS[k].key;
		const n = areaLine(lines, areaCandidates(nxt, labels[nxt]));
		if (n) {
			lines.splice(n.i, 0, scoreLine(current), ...block, "");
			return lines.join("\n");
		}
	}
	const h = ensureH2(lines, "Wheel of Life");
	const f = fenced(lines);
	let at = h + 1;
	while (at < lines.length && f.has(at)) at++;
	return insertAt(at);
}

/** The labels line inside the chart block, so the chart shows renamed areas. */
export function setChartLabels(text: string, labels: WheelLabels): string {
	const lines = split(text);
	const open = lines.findIndex((l) => l.trim() === "```" + WHEEL_BLOCK);
	if (open < 0) return text;
	const line = `labels: [${WHEEL_AREAS.map((a) => labels[a.key]).join(", ")}]`;
	for (let i = open + 1; i < lines.length && !lines[i].trim().startsWith("```"); i++) {
		if (/^labels\s*:/.test(lines[i].trim())) {
			lines[i] = line;
			return lines.join("\n");
		}
	}
	lines.splice(open + 1, 0, line);
	return lines.join("\n");
}

/** The chart block's labels, or the defaults. */
export function chartLabels(source: string): string[] {
	const m = /^\s*labels\s*:\s*\[(.*)\]\s*$/m.exec(source);
	const defaults = WHEEL_AREAS.map((a) => a.label);
	if (!m) return defaults;
	const parts = m[1].split(",").map((s) => s.trim());
	return defaults.map((d, i) => parts[i] || d);
}

export function setScore(text: string, area: WheelArea, score: number | null): string {
	return setProperty(text, area, score === null ? null : String(score));
}

// ---------- goals ----------

function planningRegion(lines: string[]): { h: number; from: number; to: number; review: boolean } | null {
	const h = h2Index(lines, "Planning");
	if (h < 0) return null;
	const end = h2End(lines, h);
	for (let i = h + 1; i < end; i++) {
		if (/^\s*-\s+\[.\]\s+Review\/Revise\s+\[\[My Ideal Week\]\]/.test(lines[i])) return { h, from: h + 1, to: i, review: true };
	}
	return { h, from: h + 1, to: end, review: false };
}

export function getGoals(text: string): Goal[] {
	const lines = split(text);
	const r = planningRegion(lines);
	const goals: Goal[] = [];
	if (r) {
		let cur: { title: string; desc: string[] } | null = null;
		const push = () => cur && goals.push({ title: cur.title, description: cur.desc.join("\n").trim() });
		for (const l of lines.slice(r.from, r.to)) {
			const m = /^###\s+Goal\s+\d+:?\s*(.*)$/.exec(l.trim());
			if (m) {
				push();
				const t = m[1].trim();
				cur = { title: t === "(untitled)" ? "" : t, desc: [] };
			} else if (cur) cur.desc.push(l);
		}
		push();
	}
	while (goals.length < 2) goals.push({ title: "", description: "" });
	return goals;
}

/** The goals as the web app writes them: empty ones left out, the rest numbered in order. */
export function goalsBlock(goals: Goal[]): string {
	return goals
		.filter((g) => g.title.trim() || g.description.trim())
		.map((g, i) => `### Goal ${i + 1}: ${g.title.trim() || "(untitled)"}\n${g.description.trim()}`)
		.join("\n\n");
}

export function setGoals(text: string, goals: Goal[]): string {
	const lines = split(text);
	let r = planningRegion(lines);
	if (!r) {
		ensureH2(lines, "Planning", [NO_GOALS, "", REVIEW_LINE]);
		r = planningRegion(lines)!;
	}
	const block = split(goalsBlock(goals) || NO_GOALS);
	lines.splice(r.from, r.to - r.from, "", ...block, "", ...(r.review ? [] : [REVIEW_LINE, ""]));
	return lines.join("\n");
}

// ---------- the perfect week ----------

export function weekBody(r: Pick<Retreat, "perfectWeekBlocks" | "perfectWeekDayThemes" | "perfectWeek">): string {
	const summary = summarizeWeekBlocks(r.perfectWeekBlocks, r.perfectWeekDayThemes);
	return `${summary || r.perfectWeek || NOT_SET}${summary && r.perfectWeek ? `\n\n### Notes\n${r.perfectWeek}` : ""}`;
}

export const setWeek = (text: string, r: Pick<Retreat, "perfectWeekBlocks" | "perfectWeekDayThemes" | "perfectWeek">): string =>
	setSection(text, "My Perfect Week", weekBody(r));

/** The perfect week's free-form notes, from the note. */
export function getWeekNotes(text: string): string {
	const body = getSection(text, "My Perfect Week");
	const lines = split(body);
	const n = lines.findIndex((l) => l.trim() === "### Notes");
	if (n >= 0) return lines.slice(n + 1).join("\n").trim();
	if (body === NOT_SET) return "";
	if (/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/.test(lines[0]?.trim() ?? "")) return "";
	return body;
}

// ---------- the whole note ----------

/** A new note: the web app's export with nothing filled in yet. */
export function skeleton(date: string, labels: WheelLabels = defaultWheelLabels()): string {
	const areas = WHEEL_AREAS.map((a) => `**${labels[a.key]}:**\n- `).join("\n\n");
	return `---
date: ${date}
---
${LIFE_EMBED}

> ${LIFE_UNSET}

${VALUES_EMBED}

- ${VALUES_UNSET}

## Wheel of Life
\`\`\`${WHEEL_BLOCK}
labels: [${WHEEL_AREAS.map((a) => labels[a.key]).join(", ")}]
\`\`\`

${areas}

## Journal Review

-

## Ideal Future

${NOT_SET}

## Retrospective

### What did I accomplish?
-

### What went well?
-

### What could have gone better?
-

## What should I...

### Start doing?
-

### Stop doing?
-

### Keep doing?
-

## Planning

${NO_GOALS}

${REVIEW_LINE}

## My Perfect Week

${NOT_SET}
`;
}

/** The whole note for a retreat, written the same way the plugin fills it in as you go. */
export function buildNote(r: Retreat): string {
	let t = skeleton(r.retreatDate, r.wheelLabels);
	for (const a of WHEEL_AREAS) t = setScore(t, a.key, r.wheel[a.key].score);
	t = setLifeTheme(t, r.lifeTheme);
	t = setCoreValues(t, r.coreValues);
	for (const a of WHEEL_AREAS) t = setArea(t, a.key, r.wheelLabels, r.wheel[a.key].score, r.wheel[a.key].notes);
	t = setJournal(t, r.journalNotes);
	t = setIdealFuture(t, r.idealFuture);
	t = setSub(t, "What did I accomplish?", r.retroAccomplished);
	t = setSub(t, "What went well?", r.retroWentWell);
	t = setSub(t, "What could have gone better?", r.retroWentPoorly);
	t = setSub(t, "Start doing?", r.retroStart);
	t = setSub(t, "Stop doing?", r.retroStop);
	t = setSub(t, "Keep doing?", r.retroKeep);
	t = setGoals(t, r.goals);
	t = setWeek(t, r);
	return t;
}

/** Everything the note holds for this retreat. The week's blocks aren't read back: the calendar keeps them. */
export function readRetreat(text: string, labels: WheelLabels): Retreat {
	const r = emptyRetreat(getProperty(text, "date") ?? "");
	r.wheelLabels = { ...labels };
	r.lifeTheme = getLifeTheme(text);
	const values = getCoreValues(text);
	r.coreValues = values.length ? values : ["", "", ""];
	r.journalNotes = getJournal(text);
	r.idealFuture = getIdealFuture(text);
	for (const a of WHEEL_AREAS) {
		const got = getArea(text, areaCandidates(a.key, labels[a.key]));
		const prop = toScore(getProperty(text, a.key));
		r.wheel[a.key] = { score: prop ?? got.score, notes: got.notes };
	}
	r.retroAccomplished = getSub(text, "What did I accomplish?");
	r.retroWentWell = getSub(text, "What went well?");
	r.retroWentPoorly = getSub(text, "What could have gone better?");
	r.retroStart = getSub(text, "Start doing?");
	r.retroStop = getSub(text, "Stop doing?");
	r.retroKeep = getSub(text, "Keep doing?");
	r.goals = getGoals(text).slice(0, 2);
	r.perfectWeek = getWeekNotes(text);
	return r;
}

// ---------- the notes the retreat embeds ----------

/** A LifeTheme note's text: its first line that isn't a heading (after any properties). */
export function parseLifeThemeNote(text: string): string {
	const lines = split(text).slice(bodyStart(split(text)));
	const line = lines.map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
	return (line ?? "").replace(/^>\s?/, "").trim();
}

/** A core values note's values: its list items, numbered or bulleted. */
export function parseCoreValuesNote(text: string): string[] {
	const lines = split(text).slice(bodyStart(split(text)));
	return lines
		.filter((l) => isListItem(l) && !isTask(l))
		.map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s*/, "").trim())
		.filter(Boolean);
}

export const lifeThemeNoteText = (v: string): string => `${v.trim()}\n`;
export const coreValuesNoteText = (values: string[]): string =>
	values
		.map((v) => v.trim())
		.filter(Boolean)
		.map((v, i) => `${i + 1}. ${v}`)
		.join("\n") + "\n";
