/**
 * The retreat, in its own tab so your notes (and your journal, for step 2) stay a click away. One screen at a
 * time, with the step's title, prompt and timer at the top. Every answer is written into the retreat note as
 * you go: when you move on, and a moment after you stop typing.
 */
import { ItemView, Notice, Platform, Scope, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type PersonalRetreatPlugin from "../main";
import { WeekCalendar, WeekChange } from "./calendar";
import { RetreatProgress, newProgress } from "./data";
import {
	areaCandidates,
	buildNote,
	coreValuesNoteText,
	getArea,
	lifeThemeNoteText,
	parseCoreValuesNote,
	parseLifeThemeNote,
	readRetreat,
	sameList,
	setArea,
	setChartLabels,
	setCoreValues,
	setGoals,
	setIdealFuture,
	setJournal,
	setLifeTheme,
	setScore,
	setSub,
	setWeek,
} from "./note";
import { buildObsiFocusLink, OBSIFOCUS_SITE } from "./obsifocus";
import { Quarter, Retreat, WHEEL_AREAS, WheelArea, defaultWheelLabels, emptyRetreat, isoDate, nextQuarter, ownQuarter, quarterFor, quarterName } from "./state";
import { PARTS, Part, REVIEW_PROMPTS, RetroQuestion, SHORT_LABEL, STEP_CONFIG, TOTAL_STEPS, firstPartOf, lastPartOf } from "./steps";
import { TimerRing } from "./timer";
import { Embedded, FOLDER, createEmbedded, createRetreatNote, findRetreatNote, linkedNote } from "./vault";
import { SIDE_WHEEL, areaColor, drawWheel } from "./wheel";
import { buildIdealWeekMarkdown, parseIdealWeek } from "./week";
import { later } from "./later";

export const VIEW_TYPE = "personal-retreat";

/** The step list on the first screen, from the web app's home page. */
const OVERVIEW: [string, string][] = [
	["Vision & Values", "30 min"],
	["Journal Review", "60 min"],
	["Ideal Future", "30 min"],
	["Wheel of Life", "60 min"],
	["Retrospective: Past", "60 min"],
	["Retrospective: Forward", "120 min"],
	["Set Intentions", "60 min"],
	["Perfect Week", "60 min"],
];

type Screen = "intro" | "part" | "break" | "end";

const G_START = { r: 0xc3, g: 0x22, b: 0xff };
const G_END = { r: 0x24, g: 0x69, b: 0xff };
const lerp = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);
const segmentColor = (i: number) => {
	const t = (i + 0.5) / TOTAL_STEPS;
	return `rgb(${lerp(G_START.r, G_END.r, t)}, ${lerp(G_START.g, G_END.g, t)}, ${lerp(G_START.b, G_END.b, t)})`;
};

export class RetreatView extends ItemView {
	quarter: Quarter = quarterFor();
	file: TFile | null = null;
	r: Retreat = emptyRetreat(isoDate());
	screen: Screen = "intro";
	part = 0;
	/** Writes to the note run one after another, in order. */
	saving: Promise<void> = Promise.resolve();
	private root!: HTMLElement;
	private ring: TimerRing | null = null;
	cal: WeekCalendar | null = null;
	private collect: (() => void) | null = null;
	private autosave: number | null = null;
	private weekTimer: number | null = null;
	private opened = false;

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: PersonalRetreatPlugin,
	) {
		super(leaf);
		// ⌘↩ / Ctrl+Enter goes on. Obsidian's own keymap sees keys first, so this goes through a Scope.
		this.scope = new Scope(this.app.scope);
		this.scope.register(["Mod"], "Enter", (e) => {
			if (this.screen !== "part" || e.isComposing) return true;
			void this.go(1);
			return false;
		});
	}

	getViewType() {
		return VIEW_TYPE;
	}
	getDisplayText() {
		return this.file ? `Personal Retreat · ${this.file.basename}` : "Personal Retreat";
	}
	getIcon() {
		return "compass";
	}

	getState(): Record<string, unknown> {
		return { ...super.getState(), path: this.file?.path ?? null, quarter: quarterName(this.quarter) };
	}

	async setState(state: unknown, result: ViewStateResult) {
		const s = (state ?? {}) as { path?: string | null; quarter?: string };
		const m = /^(\d{4}) Q([1-4])$/.exec(s.quarter ?? "");
		if (m) this.quarter = { year: Number(m[1]), number: Number(m[2]) };
		const f = s.path ? this.app.vault.getFileByPath(s.path) : null;
		this.file = f ?? findRetreatNote(this.app, quarterName(this.quarter));
		await super.setState(state, result);
		if (this.opened) await this.showIntro();
	}

	async onOpen() {
		this.contentEl.addClass("pr-view");
		this.root = this.contentEl.createDiv("pr-root");
		this.registerInterval(window.setInterval(() => this.ring?.update(), 500));
		this.registerEvent(
			this.app.vault.on("delete", (f) => {
				if (f === this.file) {
					this.file = null;
					this.collect = null;
					void this.showIntro();
				}
			}),
		);
		this.opened = true;
		if (!this.file) this.file = findRetreatNote(this.app, quarterName(this.quarter));
		await this.showIntro();
	}

	async onClose() {
		this.saveCurrent();
		this.flushWeek();
		await this.saving;
		this.leaveScreen();
	}

	// ---------- data ----------

	private get data() {
		return this.plugin.data;
	}

	progress(): RetreatProgress {
		const path = this.file!.path;
		if (!this.data.retreats[path]) {
			this.data.retreats[path] = newProgress(this.r.retreatDate || isoDate());
			this.plugin.saveSoon();
		}
		return this.data.retreats[path];
	}

	private async reload() {
		await this.saving;
		if (!this.file) return;
		const text = await this.app.vault.read(this.file);
		const r = readRetreat(text, this.data.wheelLabels);
		r.perfectWeekBlocks = this.data.week.blocks;
		r.perfectWeekDayThemes = this.data.week.dayThemes;
		this.r = r;
	}

	/** Queues a change to the note, plus anything that has to follow it. */
	private queue(change: (text: string) => string, after?: () => Promise<void>) {
		const file = this.file;
		if (!file) return;
		this.saving = this.saving
			.then(async () => {
				await this.app.vault.process(file, change);
				if (after) await after();
			})
			.catch((e) => {
				console.error("Personal Retreat: couldn't save", e);
				new Notice(`Personal Retreat couldn't save to ${file.path}. The developer console (Cmd+Option+I) has the details.`);
			});
	}

	/** Saves what's on screen, if it changed. */
	saveCurrent() {
		if (this.autosave !== null) window.clearTimeout(this.autosave);
		this.autosave = null;
		this.collect?.();
	}

	private saveSoon() {
		if (this.autosave !== null) window.clearTimeout(this.autosave);
		this.autosave = window.setTimeout(() => {
			this.autosave = null;
			this.collect?.();
		}, 900);
	}

	/**
	 * Keeps My LifeTheme, My Core Values and My Ideal Week in step with what you write, but only when this
	 * plugin made the note (or there isn't one yet). A note you already had is never changed.
	 */
	private async syncEmbedded(which: Embedded) {
		if (!this.file) return;
		const text =
			which === "lifeTheme"
				? this.r.lifeTheme.trim()
					? lifeThemeNoteText(this.r.lifeTheme)
					: ""
				: which === "coreValues"
					? this.r.coreValues.some((v) => v.trim())
						? coreValuesNoteText(this.r.coreValues)
						: ""
					: buildIdealWeekMarkdown(this.data.week.blocks, this.data.week.dayThemes);
		const existing = linkedNote(this.app, which, this.file.path);
		if (!existing) {
			if (!text) return;
			const f = await createEmbedded(this.app, which, text);
			this.data.made[which] = f.path;
			this.plugin.saveSoon();
			return;
		}
		if (this.data.made[which] !== existing.path) return;
		if ((await this.app.vault.read(existing)) !== text) await this.app.vault.modify(existing, text);
	}

	/** Whether that note is someone's own (it was there before, so the plugin leaves it alone). */
	private ownNote(which: Embedded): TFile | null {
		if (!this.file) return null;
		const f = linkedNote(this.app, which, this.file.path);
		return f && this.data.made[which] !== f.path ? f : null;
	}

	// ---------- screens ----------

	private leaveScreen() {
		this.ring?.destroy();
		this.ring = null;
		this.cal?.destroy();
		this.cal = null;
		this.collect = null;
		if (this.autosave !== null) window.clearTimeout(this.autosave);
		this.autosave = null;
	}

	private frame(cls: string): HTMLElement {
		this.leaveScreen();
		this.root.empty();
		return this.root.createDiv(cls);
	}

	private buttons(parent: HTMLElement, list: { text: string; cta?: boolean; onClick: () => void }[]) {
		const row = parent.createDiv("pr-actions");
		for (const b of list) row.createEl("button", { text: b.text, cls: b.cta ? "mod-cta" : "" }).addEventListener("click", b.onClick);
		return row;
	}

	private quietLink(parent: HTMLElement, text: string, onClick: () => void) {
		const a = parent.createEl("a", { cls: "pr-quiet", text, href: "#" });
		a.addEventListener("click", (e) => {
			e.preventDefault();
			onClick();
		});
		return a;
	}

	async showIntro(): Promise<void> {
		this.saveCurrent();
		this.flushWeek();
		await this.saving;
		this.screen = "intro";
		if (this.file && !this.app.vault.getFileByPath(this.file.path)) this.file = null;
		const named = this.file ? /^(\d{4}) Q([1-4])$/.exec(this.file.basename) : null;
		if (named) this.quarter = { year: Number(named[1]), number: Number(named[2]) };
		if (this.file) {
			await this.reload();
			const p = this.progress();
			if (p.finished) return this.showEnd();
			const s = this.frame("pr-center");
			const part = PARTS[Math.min(p.part, PARTS.length - 1)];
			s.createDiv({ cls: "pr-eyebrow", text: `Your ${this.file.basename} retreat` });
			s.createEl("h1", { text: "Welcome back" });
			const done = p.completedSteps.length;
			s.createEl("p", { text: `You're on step ${part.step} of ${TOTAL_STEPS}: ${STEP_CONFIG[part.step - 1].title}. ${done === 0 ? "No steps done yet." : `${done} of ${TOTAL_STEPS} steps done.`}` });
			this.buttons(s, [
				{ text: "Pick up where I left off", cta: true, onClick: () => void this.showPart(p.part) },
				{ text: "Start from step 1", onClick: () => void this.showPart(0) },
			]);
			this.quietLink(s, "Open the note instead", () => void this.openNote());
			this.quarterPicker(s);
			return;
		}
		const s = this.frame("pr-center pr-intro");
		s.createDiv({ cls: "pr-eyebrow", text: "Maximum clarity for the next 90 days" });
		const h = s.createEl("h1");
		h.appendText("Your ");
		h.createSpan({ cls: "pr-gradient", text: "Personal Retreat" });
		h.appendText(", step by step");
		s.createEl("p", {
			text: "Once a quarter, step away from the noise. Reflect on the last 90 days, recommit to what matters, and plan the next 90. This walks you through the same 8-step process I've used for years — in about 8 hours, with timers and prompts. Everything you write is saved to your retreat note as you go.",
		});
		const list = s.createDiv("pr-overview");
		OVERVIEW.forEach(([title, time], i) => {
			const row = list.createDiv("pr-overview-row");
			row.createSpan({ cls: "pr-overview-num", text: String(i + 1) });
			row.createSpan({ cls: "pr-overview-title", text: title });
			row.createSpan({ cls: "pr-overview-time", text: time });
		});
		this.quarterPicker(s, `Saves to ${FOLDER}/${quarterName(this.quarter)}.md`);
		this.buttons(s, [{ text: "Start my retreat →", cta: true, onClick: () => void this.startNew() }]);
	}

	/**
	 * Which quarter this retreat plans: this quarter or the next (plus the one open now). Switching only changes
	 * what the tab shows; a new quarter's note is made when you press Start.
	 */
	private quarterPicker(parent: HTMLElement, note?: string) {
		const pick = parent.createDiv("pr-quarter");
		pick.createSpan({ text: "Planning" });
		const select = pick.createEl("select", { cls: "dropdown", attr: { "aria-label": "Quarter to plan" } });
		const own = ownQuarter();
		const names = [...new Set([quarterName(this.quarter), quarterName(own), quarterName(nextQuarter(own))])].sort();
		for (const n of names) select.createEl("option", { text: n, value: n });
		select.value = quarterName(this.quarter);
		if (note) pick.createSpan({ cls: "pr-quiet-text", text: note });
		select.addEventListener("change", () => void this.switchQuarter(select.value));
	}

	async switchQuarter(name: string): Promise<void> {
		const m = /^(\d{4}) Q([1-4])$/.exec(name);
		if (!m) return;
		this.saveCurrent();
		this.flushWeek();
		await this.saving;
		this.quarter = { year: Number(m[1]), number: Number(m[2]) };
		this.file = findRetreatNote(this.app, name);
		(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
		this.app.workspace.requestSaveLayout();
		await this.showIntro();
	}

	/** Makes this quarter's note, carrying over the LifeTheme, values, ideal future and week like the web app. */
	async startNew(): Promise<void> {
		const name = quarterName(this.quarter);
		const existing = findRetreatNote(this.app, name);
		if (existing) {
			this.file = existing;
			return this.showIntro();
		}
		const d = this.data;
		const r = emptyRetreat(isoDate());
		r.wheelLabels = { ...d.wheelLabels };
		const from = `${FOLDER}/${name}.md`;
		const theme = linkedNote(this.app, "lifeTheme", from);
		r.lifeTheme = (theme ? parseLifeThemeNote(await this.app.vault.read(theme)) : "") || d.lifeTheme;
		const values = linkedNote(this.app, "coreValues", from);
		const fromNote = values ? parseCoreValuesNote(await this.app.vault.read(values)) : [];
		r.coreValues = fromNote.length ? fromNote : d.coreValues.length ? [...d.coreValues] : ["", "", ""];
		r.idealFuture = d.idealFuture;
		const week = linkedNote(this.app, "idealWeek", from);
		const parsed = week ? parseIdealWeek(await this.app.vault.read(week)) : null;
		if (parsed) {
			d.week.blocks = parsed.blocks;
			d.week.dayThemes = parsed.dayThemes;
			d.week.startHour = Math.min(d.week.startHour, ...parsed.blocks.map((b) => Math.floor(b.startHour)));
			d.week.endHour = Math.max(d.week.endHour, ...parsed.blocks.map((b) => Math.ceil(b.endHour)));
		}
		r.perfectWeekBlocks = d.week.blocks;
		r.perfectWeekDayThemes = d.week.dayThemes;
		r.perfectWeek = d.week.notes;
		try {
			this.file = await createRetreatNote(this.app, name, buildNote(r));
		} catch (e) {
			console.error("Personal Retreat: couldn't create the note", e);
			new Notice(`Personal Retreat couldn't create ${from}. The developer console (Cmd+Option+I) has the details.`);
			return;
		}
		d.retreats[this.file.path] = newProgress(r.retreatDate);
		this.plugin.saveSoon();
		(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
		this.app.workspace.requestSaveLayout();
		await this.showPart(0);
	}

	async showPart(i: number): Promise<void> {
		this.saveCurrent();
		this.flushWeek();
		if (!this.file) return this.showIntro();
		await this.reload();
		const part = PARTS[i];
		const p = this.progress();
		if (part.step === 6 && p.completedSteps.includes(5) && !p.breakShown) return this.showBreak(i);
		this.screen = "part";
		this.part = i;
		p.part = i;
		this.plugin.saveSoon();
		const cfg = STEP_CONFIG[part.step - 1];
		const s = this.frame(`pr-screen pr-kind-${part.kind}`);
		this.drawProgress(s, part.step);
		const head = s.createDiv("pr-titlerow");
		head.createEl("h2", { cls: "pr-title", text: cfg.title });
		this.ring = new TimerRing(head, cfg.durationMin, {
			get: () => p.timers[part.step],
			set: (t) => {
				if (t) p.timers[part.step] = t;
				else delete p.timers[part.step];
				p.notified[part.step] = false;
				this.plugin.saveSoon();
			},
		});
		if (firstPartOf(part.step) === i) s.createDiv({ cls: "pr-prompt", text: cfg.prompt });
		const body = s.createDiv("pr-body");
		this.drawPart(body, part);

		const foot = s.createDiv("pr-foot");
		const back = foot.createEl("button", { text: "← Previous" });
		back.addEventListener("click", () => void this.go(-1));
		foot.createSpan({ cls: "pr-keys", text: Platform.isMobile ? "" : `${Platform.isMacOS ? "⌘↩" : "Ctrl+Enter"} to go on` });
		const next = foot.createEl("button", { cls: "mod-cta", text: i === PARTS.length - 1 ? "Finish →" : "Next →" });
		next.addEventListener("click", () => void this.go(1));

		window.setTimeout(() => {
			const first = body.querySelector<HTMLTextAreaElement | HTMLInputElement>("textarea, input[type=text]:not(.pr-area-name)");
			if (first && part.kind !== "week") {
				first.focus();
				first.setSelectionRange(first.value.length, first.value.length);
			}
		}, 0);
	}

	private drawProgress(parent: HTMLElement, current: number) {
		const p = this.progress();
		const wrap = parent.createDiv("pr-progress");
		const text = wrap.createDiv("pr-progress-text");
		text.createSpan({ text: `Step ${current} of ${TOTAL_STEPS}` });
		text.createSpan({ text: `${p.completedSteps.length}/${TOTAL_STEPS} complete` });
		const bar = wrap.createDiv("pr-segments");
		STEP_CONFIG.forEach((cfg, i) => {
			const done = p.completedSteps.includes(cfg.id);
			const here = cfg.id === current;
			const seg = bar.createEl("button", {
				cls: "pr-segment" + (done ? " is-done" : "") + (here ? " is-current" : ""),
				text: done || here ? SHORT_LABEL[cfg.id] : String(cfg.id),
				attr: { "aria-label": cfg.title, title: cfg.title },
			});
			if (done || here) seg.style.background = segmentColor(i);
			if (!(done || here)) seg.disabled = true;
			seg.addEventListener("click", () => {
				if (done || here) void this.showPart(firstPartOf(cfg.id));
			});
		});
	}

	async go(delta: number): Promise<void> {
		const from = this.part;
		const to = from + delta;
		const p = this.progress();
		if (delta > 0 && lastPartOf(PARTS[from].step) === from && !p.completedSteps.includes(PARTS[from].step)) {
			p.completedSteps.push(PARTS[from].step);
			this.plugin.saveSoon();
		}
		if (to < 0) return this.showIntro();
		if (to >= PARTS.length) {
			p.finished = true;
			this.plugin.saveSoon();
			return this.showEnd();
		}
		return this.showPart(to);
	}

	private async showBreak(next: number): Promise<void> {
		this.screen = "break";
		const s = this.frame("pr-center pr-break");
		const h = s.createEl("h1");
		h.appendText("You're making ");
		h.createSpan({ cls: "pr-gradient", text: "great progress" });
		h.appendText("!");
		s.createEl("p", { text: "Why not take a short break before continuing? You've earned it 😉" });
		this.buttons(s, [
			{
				text: "Continue when I'm back",
				cta: true,
				onClick: () => {
					this.progress().breakShown = true;
					this.plugin.saveSoon();
					void this.showPart(next);
				},
			},
		]);
	}

	async showEnd(): Promise<void> {
		this.saveCurrent();
		this.flushWeek();
		await this.saving;
		if (!this.file) return this.showIntro();
		this.screen = "end";
		const s = this.frame("pr-center pr-end");
		const h = s.createEl("h1");
		h.appendText("Your retreat is ");
		h.createSpan({ cls: "pr-gradient", text: "saved" });
		h.appendText(".");
		const p = s.createEl("p");
		p.appendText("Everything you wrote is in ");
		this.quietLink(p, this.file.path, () => void this.openNote()).addClass("pr-notelink");
		p.appendText(", with your Wheel of Life chart.");
		this.buttons(s, [{ text: "Open my retreat note", cta: true, onClick: () => void this.openNote() }]);

		const card = s.createDiv("pr-card");
		card.createEl("h3", { text: "ObsiFocus" });
		card.createEl("p", { text: "Opens ObsiFocus with this retreat, which saves it as the quarter's Personal Retreat note, with your Ideal Week. Needs ObsiFocus on this Mac or iPhone." });
		const send = card.createEl("button", { text: "Send to ObsiFocus" });
		send.addEventListener("click", () => void this.sendToObsiFocus(send));
		const what = card.createEl("a", { cls: "pr-quiet", text: "What's ObsiFocus? →", href: OBSIFOCUS_SITE });
		what.setAttr("target", "_blank");
		what.setAttr("rel", "noopener");
		this.quietLink(s, "← Back to the retreat", () => void this.showPart(PARTS.length - 1));
		this.quarterPicker(s);
	}

	async sendToObsiFocus(button?: HTMLButtonElement) {
		if (!this.file) return;
		if (button) {
			button.disabled = true;
			button.setText("Opening ObsiFocus…");
			window.setTimeout(() => {
				button.disabled = false;
				button.setText("Send to ObsiFocus");
			}, 2500);
		}
		await this.saving;
		const text = await this.app.vault.read(this.file);
		const link = await buildObsiFocusLink(this.r.retreatDate || isoDate(), text, buildIdealWeekMarkdown(this.data.week.blocks, this.data.week.dayThemes));
		this.plugin.lastObsiFocusLink = link;
		window.open(link);
	}

	async openNote() {
		this.saveCurrent();
		this.flushWeek();
		await this.saving;
		if (!this.file) return;
		await this.app.workspace.getLeaf("tab").openFile(this.file);
	}

	// ---------- each kind of screen ----------

	private drawPart(body: HTMLElement, part: Part) {
		switch (part.kind) {
			case "lifeTheme":
				return this.drawLifeTheme(body);
			case "coreValues":
				return this.drawValues(body);
			case "journal":
				return this.drawJournal(body);
			case "idealFuture":
				return this.drawFuture(body);
			case "area":
				return this.drawArea(body, part.area, part.index);
			case "retro":
				return this.drawRetro(body, part.q);
			case "goal":
				return this.drawGoal(body, part.goal);
			case "week":
				return this.drawWeek(body);
		}
	}

	private field(parent: HTMLElement, label: string, help?: string) {
		parent.createEl("h3", { cls: "pr-label", text: label });
		if (help) parent.createDiv({ cls: "pr-help", text: help });
	}

	private textarea(parent: HTMLElement, value: string, placeholder: string, rows = 4): HTMLTextAreaElement {
		const t = parent.createEl("textarea", { cls: "pr-input", attr: { rows: String(rows), placeholder } });
		t.value = value;
		t.addEventListener("input", () => this.saveSoon());
		return t;
	}

	private sourceNote(parent: HTMLElement, which: Embedded, name: string) {
		const own = this.ownNote(which);
		const line = parent.createDiv("pr-help pr-source");
		if (own) {
			line.appendText("Filled in from your ");
			this.quietLink(line, name, () => void this.app.workspace.getLeaf("tab").openFile(own));
			line.appendText(" note, which stays as it is. Changes here are saved in this retreat's note.");
		} else line.appendText(`Saved in this retreat's note and in your ${name} note, so it's here for your next retreat.`);
	}

	/** What the LifeTheme and values screens start from when this retreat's note has none yet (a note made from a template). */
	private async carried(): Promise<{ lifeTheme: string; coreValues: string[] }> {
		const from = this.file?.path ?? "";
		const theme = linkedNote(this.app, "lifeTheme", from);
		const values = linkedNote(this.app, "coreValues", from);
		const v = values ? parseCoreValuesNote(await this.app.vault.read(values)) : [];
		return {
			lifeTheme: (theme ? parseLifeThemeNote(await this.app.vault.read(theme)) : "") || this.data.lifeTheme,
			coreValues: v.length ? v : this.data.coreValues,
		};
	}

	private drawLifeTheme(body: HTMLElement) {
		this.field(body, "Your LifeTheme", "One sentence that captures what your life is about.");
		const t = this.textarea(body, this.r.lifeTheme, "To live a life of intentional impact, rooted in faith and family...", 3);
		if (!this.r.lifeTheme.trim()) void this.carried().then((c) => !t.value && c.lifeTheme && (t.value = c.lifeTheme));
		t.addClass("pr-short");
		this.sourceNote(body, "lifeTheme", "My LifeTheme");
		this.collect = () => {
			const v = t.value.trim();
			if (v === this.r.lifeTheme.trim()) return;
			this.r.lifeTheme = v;
			this.data.lifeTheme = v;
			this.plugin.saveSoon();
			this.queue((text) => setLifeTheme(text, v), () => this.syncEmbedded("lifeTheme"));
		};
	}

	private drawValues(body: HTMLElement) {
		this.field(body, "Your Core Values", "The principles you want to live by. Add as many as you need.");
		const list = body.createDiv("pr-values");
		const values = this.r.coreValues.some((v) => v.trim()) ? [...this.r.coreValues] : ["", "", ""];
		const read = () => Array.from(list.querySelectorAll<HTMLInputElement>("input")).map((x) => x.value);
		const draw = (focus?: number) => {
			list.empty();
			values.forEach((v, i) => {
				const row = list.createDiv("pr-value-row");
				const input = row.createEl("input", { cls: "pr-input", attr: { type: "text", placeholder: `Value ${i + 1}` } });
				input.value = v;
				input.addEventListener("input", () => {
					values[i] = input.value;
					this.saveSoon();
				});
				input.addEventListener("keydown", (e) => {
					if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.isComposing) {
						e.preventDefault();
						values.splice(i + 1, 0, "");
						draw(i + 1);
					}
				});
				if (values.length > 1) {
					const x = row.createEl("button", { cls: "pr-remove clickable-icon", text: "✕", attr: { "aria-label": `Remove value ${i + 1}` } });
					x.addEventListener("click", () => {
						values.splice(i, 1);
						draw();
						this.saveSoon();
					});
				}
				if (focus === i) window.setTimeout(() => input.focus(), 0);
			});
			if (focus !== undefined) list.scrollTop = list.scrollHeight;
		};
		draw();
		if (!this.r.coreValues.some((v) => v.trim()))
			void this.carried().then((c) => {
				if (!c.coreValues.length || read().some((v) => v.trim())) return;
				values.splice(0, values.length, ...c.coreValues);
				draw();
			});
		const add = body.createEl("button", { cls: "pr-add", text: "+ Add another value" });
		add.addEventListener("click", () => {
			values.splice(0, values.length, ...read());
			values.push("");
			draw(values.length - 1);
		});
		this.sourceNote(body, "coreValues", "My Core Values");
		this.collect = () => {
			const v = read();
			const clean = (a: string[]) => a.map((x) => x.trim()).filter(Boolean).join("\n");
			if (clean(v) === clean(this.r.coreValues)) return;
			this.r.coreValues = v;
			this.data.coreValues = v.map((x) => x.trim()).filter(Boolean);
			this.plugin.saveSoon();
			this.queue((text) => setCoreValues(text, v), () => this.syncEmbedded("coreValues"));
		};
	}

	private drawJournal(body: HTMLElement) {
		const grid = body.createDiv("pr-two pr-two-watch");
		const left = grid.createDiv("pr-watch");
		left.createDiv({ cls: "pr-caps", text: "As you review, watch for:" });
		const ul = left.createEl("ul");
		for (const p of REVIEW_PROMPTS) {
			const li = ul.createEl("li");
			li.createSpan({ cls: "pr-arrow", text: "→" });
			li.createSpan({ text: p });
		}
		const right = grid.createDiv("pr-col");
		this.field(right, "Notes & observations");
		const t = this.textarea(right, this.r.journalNotes, "What stood out as you reviewed your journal?", 8);
		right.createDiv({ cls: "pr-help", text: "Each line becomes a bullet in your note." });
		this.collect = () => {
			if (sameList(t.value, this.r.journalNotes)) return;
			const v = t.value;
			this.r.journalNotes = v;
			this.queue((text) => setJournal(text, v));
		};
	}

	private drawFuture(body: HTMLElement) {
		this.field(body, "A day in the life of future you");
		const t = this.textarea(body, this.r.idealFuture, "6:00 AM — I wake up naturally, without an alarm. I make coffee and...", 8);
		this.collect = () => {
			const v = t.value.trim();
			if (v === this.r.idealFuture.trim()) return;
			this.r.idealFuture = v;
			this.data.idealFuture = v;
			this.plugin.saveSoon();
			this.queue((text) => setIdealFuture(text, v));
		};
	}

	private drawArea(body: HTMLElement, area: WheelArea, index: number) {
		const labels = this.data.wheelLabels;
		const defaults = defaultWheelLabels();
		const grid = body.createDiv("pr-two pr-two-wheel");
		const left = grid.createDiv("pr-col");
		const right = grid.createDiv("pr-side");
		const nameRow = left.createDiv("pr-area-row");
		nameRow.createSpan("pr-dot").style.background = areaColor(index);
		const name = nameRow.createEl("input", { cls: "pr-area-name", attr: { type: "text", "aria-label": `Rename ${defaults[area]}`, title: "Click to rename this area" } });
		name.value = labels[area];
		let chosen = this.r.wheel[area].score;
		const scores = left.createDiv("pr-scores");
		const t = this.textarea(left, this.r.wheel[area].notes, `Notes on ${labels[area].toLowerCase()}...`, 3);
		right.createDiv({ cls: "pr-caps", text: "Your wheel" });
		const chart = right.createDiv("pr-chart");
		const reset = left.createEl("button", { cls: "pr-link", text: "Reset labels to defaults" });
		const redraw = () => {
			chart.empty();
			const s = WHEEL_AREAS.map((a) => (a.key === area ? chosen : this.r.wheel[a.key].score));
			const l = WHEEL_AREAS.map((a) => (a.key === area ? name.value.trim() || defaults[area] : labels[a.key]));
			drawWheel(chart, s, l, SIDE_WHEEL, index);
			reset.toggleClass("is-hidden", !WHEEL_AREAS.some((a) => (a.key === area ? name.value.trim() || defaults[area] : labels[a.key]) !== defaults[a.key]));
		};
		for (let n = 1; n <= 10; n++) {
			const b = scores.createEl("button", { cls: "pr-score" + (chosen === n ? " is-active" : ""), text: String(n), attr: { "aria-pressed": String(chosen === n) } });
			b.addEventListener("click", () => {
				chosen = chosen === n ? null : n;
				scores.querySelectorAll("button").forEach((x, k) => {
					x.toggleClass("is-active", chosen === k + 1);
					x.setAttr("aria-pressed", String(chosen === k + 1));
				});
				redraw();
				this.collect?.();
			});
		}
		let committed = labels[area];
		const commitLabel = () => {
			const v = name.value.trim() || defaults[area];
			name.value = v;
			if (v === committed) return;
			const previous = committed;
			committed = v;
			labels[area] = v;
			this.plugin.saveSoon();
			t.setAttr("placeholder", `Notes on ${v.toLowerCase()}...`);
			const score = chosen;
			const notes = t.value;
			this.r.wheel[area] = { score, notes };
			this.queue((text) => setChartLabels(setArea(setScore(text, area, score), area, { ...labels }, score, notes, previous), { ...labels }));
			redraw();
		};
		name.addEventListener("input", () => redraw());
		name.addEventListener("blur", commitLabel);
		name.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
				e.preventDefault();
				commitLabel();
				t.focus();
			}
		});
		reset.addEventListener("click", () => {
			const before = { ...labels };
			Object.assign(labels, defaults);
			name.value = defaults[area];
			committed = defaults[area];
			this.plugin.saveSoon();
			this.queue((text) => {
				let out = text;
				for (const a of WHEEL_AREAS) {
					const got = getArea(out, areaCandidates(a.key, before[a.key]));
					if (got.found) out = setArea(out, a.key, labels, got.score, got.notes, before[a.key]);
				}
				return setChartLabels(out, labels);
			});
			redraw();
		});
		redraw();
		this.collect = () => {
			const notes = t.value;
			const was = this.r.wheel[area];
			if (chosen === was.score && sameList(notes, was.notes)) return;
			const score = chosen;
			this.r.wheel[area] = { score, notes };
			this.queue((text) => setArea(setScore(text, area, score), area, { ...labels }, score, notes));
		};
	}

	private drawRetro(body: HTMLElement, q: RetroQuestion) {
		const h = body.createEl("h3", { cls: "pr-label" });
		h.appendText(q.ask[0]);
		if (q.ask[1]) h.createSpan({ cls: "pr-gradient", text: q.ask[1] });
		h.appendText(q.ask[2]);
		const t = this.textarea(body, this.r[q.field], q.placeholder, 6);
		body.createDiv({ cls: "pr-help", text: "Each line becomes a bullet in your note." });
		this.collect = () => {
			if (sameList(t.value, this.r[q.field])) return;
			const v = t.value;
			this.r[q.field] = v;
			this.queue((text) => setSub(text, q.heading, v));
		};
	}

	private drawGoal(body: HTMLElement, goal: 0 | 1) {
		const rated = WHEEL_AREAS.map((a, i) => ({ ...a, i, label: this.data.wheelLabels[a.key], score: this.r.wheel[a.key].score, notes: this.r.wheel[a.key].notes })).filter(
			(a) => a.score !== null,
		) as { key: WheelArea; i: number; label: string; score: number; notes: string }[];
		const lowest = [...rated].sort((a, b) => a.score - b.score).slice(0, 2);
		const grid = body.createDiv(lowest.length ? "pr-two pr-two-goal" : "pr-one");
		const left = grid.createDiv("pr-col");
		left.createDiv({ cls: "pr-caps", text: goal === 0 ? "Goal 1" : "Goal 2 (optional)" });
		const title = left.createEl("input", { cls: "pr-input", attr: { type: "text", placeholder: "Goal title (e.g. Launch the cohort)" } });
		title.value = this.r.goals[goal].title;
		title.addEventListener("input", () => this.saveSoon());
		const desc = this.textarea(left, this.r.goals[goal].description, "What does success look like? What's the first action?", 4);
		if (goal === 1) left.createDiv({ cls: "pr-help pr-italic", text: "The hardest part is restraint. Two is the maximum, not the target." });
		if (lowest.length) {
			const card = grid.createDiv("pr-side pr-lowest");
			card.createDiv({ cls: "pr-caps", text: "Your lowest-scoring areas" });
			lowest.forEach((a, k) => {
				const row = card.createDiv("pr-low");
				const top = row.createDiv("pr-low-top");
				const n = top.createSpan({ cls: "pr-low-name" });
				n.createSpan("pr-dot").style.background = areaColor(a.i);
				n.appendText(a.label);
				top.createSpan({ cls: "pr-low-score" + (k === 0 ? " pr-gradient" : ""), text: String(a.score) });
				if (a.notes.trim()) row.createDiv({ cls: "pr-low-notes", text: a.notes.split("\n").join(" · ") });
			});
			card.createDiv({ cls: "pr-help pr-italic", text: "The lowest area is usually where one focused goal can move the needle the most." });
		}
		this.collect = () => {
			const g = { title: title.value.trim(), description: desc.value.trim() };
			const was = this.r.goals[goal];
			if (g.title === was.title.trim() && g.description === was.description.trim()) return;
			this.r.goals[goal] = g;
			const goals = this.r.goals.map((x) => ({ ...x }));
			this.queue((text) => setGoals(text, goals));
		};
	}

	private drawWeek(body: HTMLElement) {
		const w = this.data.week;
		const model = { blocks: w.blocks, startHour: w.startHour, endHour: w.endHour, dayThemes: w.dayThemes };
		this.cal = new WeekCalendar(body, model, (what: WeekChange) => {
			w.blocks = model.blocks;
			w.dayThemes = model.dayThemes;
			w.startHour = model.startHour;
			w.endHour = model.endHour;
			this.plugin.saveSoon();
			if (what !== "range") this.weekSoon();
		});
		const row = this.cal.extra;
		const toggle = row.createEl("button", { cls: "pr-link", text: w.notes ? "− Hide notes" : "+ Add notes" });
		const copy = row.createEl("button", { cls: "pr-link", text: "Copy as Markdown", attr: { title: "Copy the schedule as Markdown for a My Ideal Week note" } });
		const status = row.createSpan({ cls: "pr-quiet-text pr-copied" });
		const notesBox = body.createDiv("pr-week-notes" + (w.notes ? "" : " is-hidden"));
		notesBox.createEl("h3", { cls: "pr-label", text: "Free-form notes" });
		const t = this.textarea(notesBox, w.notes, "Anything that doesn't fit on the calendar...", 2);
		t.addEventListener("input", () => {
			w.notes = t.value;
			this.plugin.saveSoon();
			this.weekSoon();
		});
		toggle.addEventListener("click", () => {
			const open = notesBox.hasClass("is-hidden");
			notesBox.toggleClass("is-hidden", !open);
			toggle.setText(open ? "− Hide notes" : "+ Add notes");
			if (open) t.focus();
		});
		copy.addEventListener("click", () => {
			later(async () => {
				const md = buildIdealWeekMarkdown(this.data.week.blocks, this.data.week.dayThemes);
				if (!md) {
					status.setText("Add a block first");
					return;
				}
				try {
					await navigator.clipboard.writeText(md);
					status.setText("Copied ✓");
				} catch {
					status.setText("Couldn't copy");
				}
				window.setTimeout(() => status.setText(""), 2500);
			});
		});
		this.collect = () => this.flushWeek();
	}

	/** The week goes into the note (and My Ideal Week) a moment after the last change. */
	private weekSoon() {
		if (this.weekTimer !== null) window.clearTimeout(this.weekTimer);
		this.weekTimer = window.setTimeout(() => {
			this.weekTimer = null;
			this.writeWeek();
		}, 700);
	}

	private flushWeek() {
		if (this.weekTimer === null) return;
		window.clearTimeout(this.weekTimer);
		this.weekTimer = null;
		this.writeWeek();
	}

	private writeWeek() {
		const w = this.data.week;
		const snapshot = { perfectWeekBlocks: w.blocks.map((b) => ({ ...b })), perfectWeekDayThemes: [...w.dayThemes], perfectWeek: w.notes };
		this.queue((text) => setWeek(text, snapshot), () => this.syncEmbedded("idealWeek"));
	}
}
