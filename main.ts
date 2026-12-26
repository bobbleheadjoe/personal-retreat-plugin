import { App, MarkdownRenderChild, Notice, Plugin, PluginSettingTab, TAbstractFile } from "obsidian";
import type { Setting, SettingDefinitionItem } from "obsidian";
import { PluginData, mergeData } from "./src/data";
import { WHEEL_BLOCK, chartLabels, toScore } from "./src/note";
import { WHEEL_AREAS, quarterFor, quarterName } from "./src/state";
import { STEP_CONFIG } from "./src/steps";
import { playChime, remainingSec, timerStatus } from "./src/timer";
import { RetreatView, VIEW_TYPE } from "./src/view";
import { NOTE_WHEEL, drawWheel } from "./src/wheel";

export default class PersonalRetreatPlugin extends Plugin {
	data!: PluginData;
	/** The last Send to ObsiFocus link, for tests. */
	lastObsiFocusLink = "";
	/** Plays the timer chime. Swappable, so tests stay silent. */
	chime: () => void = playChime;
	private saveTimer: number | null = null;

	async onload() {
		this.data = mergeData(await this.loadData());
		this.registerView(VIEW_TYPE, (leaf) => new RetreatView(leaf, this));
		this.addRibbonIcon("compass", "Start my personal retreat", () => void this.start());
		this.addCommand({ id: "start", name: "Start my personal retreat", callback: () => void this.start() });
		this.addSettingTab(new RetreatSettingTab(this.app, this));
		this.registerMarkdownCodeBlockProcessor(WHEEL_BLOCK, (source, el, ctx) => {
			ctx.addChild(new WheelBlock(this.app, el, ctx.sourcePath, source));
		});
		this.registerInterval(window.setInterval(() => this.tick(), 1000));
		this.registerEvent(this.app.vault.on("rename", (f, old) => this.renamed(f, old)));
	}

	onunload() {
		if (this.saveTimer !== null) {
			window.clearTimeout(this.saveTimer);
			void this.saveData(this.data);
		}
	}

	/** Opens the retreat in its own tab, or brings it forward if it's already open. */
	async start(): Promise<RetreatView | null> {
		try {
			const open = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
			if (open) {
				await this.app.workspace.revealLeaf(open);
				return open.view as RetreatView;
			}
			const leaf = this.app.workspace.getLeaf("tab");
			await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { quarter: quarterName(quarterFor()) } });
			await this.app.workspace.revealLeaf(leaf);
			return leaf.view as RetreatView;
		} catch (e) {
			console.error("Personal Retreat: couldn't open", e);
			new Notice("Personal Retreat couldn't open. The developer console (Cmd+Option+I) has the details.");
			return null;
		}
	}

	saveSoon() {
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => {
			this.saveTimer = null;
			void this.saveData(this.data);
		}, 400);
	}

	/** Chimes once when a step's time is up, even if the retreat tab isn't in front. */
	private tick() {
		for (const p of Object.values(this.data.retreats)) {
			for (const [key, t] of Object.entries(p.timers)) {
				const step = Number(key);
				const cfg = STEP_CONFIG[step - 1];
				if (!cfg || p.notified[step]) continue;
				const total = cfg.durationMin * 60;
				if (timerStatus(t, total) !== "finished") continue;
				p.notified[step] = true;
				this.saveSoon();
				// Only right as it happens: not hours later when Obsidian opens again.
				if (-remainingSec(t, total) < 90) {
					this.chime();
					new Notice(`Time's up for step ${step}: ${cfg.title}.`, 8000);
				}
			}
		}
	}

	private renamed(f: TAbstractFile, old: string) {
		const d = this.data;
		let changed = false;
		if (d.retreats[old]) {
			d.retreats[f.path] = d.retreats[old];
			delete d.retreats[old];
			changed = true;
		}
		for (const k of ["lifeTheme", "coreValues", "idealWeek"] as const) {
			if (d.made[k] === old) {
				d.made[k] = f.path;
				changed = true;
			}
		}
		if (changed) this.saveSoon();
	}
}

/** The Wheel of Life in a retreat note: drawn from the note's score properties, redrawn when they change. */
class WheelBlock extends MarkdownRenderChild {
	constructor(
		private app: App,
		el: HTMLElement,
		private path: string,
		private source: string,
	) {
		super(el);
	}

	onload() {
		this.render();
		this.registerEvent(
			this.app.metadataCache.on("changed", (f) => {
				if (f.path === this.path) this.render();
			}),
		);
	}

	private render() {
		const file = this.app.vault.getFileByPath(this.path);
		const fm = file ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		const scores = WHEEL_AREAS.map((a) => toScore(fm?.[a.key]));
		this.containerEl.empty();
		const box = this.containerEl.createDiv("pr-wheel-block");
		drawWheel(box, scores, chartLabels(this.source), NOTE_WHEEL);
		if (scores.every((s) => s === null)) {
			box.createDiv({ cls: "pr-wheel-hint", text: "Rate each area in your retreat to fill in your wheel. The scores are saved in this note's properties." });
		}
	}
}

/** Mike's video of a whole Personal Retreat, start to finish. */
const WALKTHROUGH_URL = "https://www.youtube.com/watch?v=8KGkXrdVpoI";

/** The settings screen: there is nothing to set, only where to see a full retreat done. */
class RetreatSettingTab extends PluginSettingTab {
	constructor(app: App, plugin: PersonalRetreatPlugin) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				name: "Watch a full retreat",
				desc: "New to this? Mike walks through a whole Personal Retreat on YouTube, about an hour.",
				render: (setting: Setting) => {
					setting.addButton((b) => b.setButtonText("Watch on YouTube").setCta().onClick(() => window.open(WALKTHROUGH_URL, "_blank")));
				},
			},
		];
	}
}
