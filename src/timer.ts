/**
 * The step timer (the web app's StepTimer.tsx): a ring that fills as the step's time runs. Tap a stopped ring
 * to start it; otherwise it opens the controls with the exact time left. Timers keep their state in the
 * plugin's data, so they carry on when you close the tab or Obsidian.
 */
import { fmtDuration } from "./steps";

export interface TimerState {
	/** When it was last started, while it runs. */
	startedAt: string | null;
	/** Seconds left at that start, or while paused. */
	pausedRemaining: number | null;
}

export type TimerStatus = "stopped" | "running" | "paused" | "finished";

export function remainingSec(t: TimerState | undefined, totalSec: number, now = Date.now()): number {
	if (!t) return totalSec;
	if (t.startedAt) return (t.pausedRemaining ?? totalSec) - (now - new Date(t.startedAt).getTime()) / 1000;
	return t.pausedRemaining ?? totalSec;
}

export function timerStatus(t: TimerState | undefined, totalSec: number, now = Date.now()): TimerStatus {
	if (!t || (!t.startedAt && t.pausedRemaining === null)) return "stopped";
	if (t.startedAt) return remainingSec(t, totalSec, now) > 0 ? "running" : "finished";
	return "paused";
}

export const fmtClock = (totalSec: number, useHours: boolean): string => {
	const s = Math.max(0, Math.floor(totalSec));
	if (useHours) {
		const h = Math.floor(s / 3600);
		const m = Math.floor((s % 3600) / 60);
		return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
	}
	return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

const SIZE = 50;
const STROKE = 4;
const RADIUS = (SIZE - STROKE) / 2;
const CIRC = 2 * Math.PI * RADIUS;
const NS = "http://www.w3.org/2000/svg";

const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element) => {
	const e = parent.doc.createElementNS(NS, tag);
	for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
	parent.appendChild(e);
	return e;
};

export interface TimerHost {
	get(): TimerState | undefined;
	set(t: TimerState | undefined): void;
}

let gradientId = 0;

export class TimerRing {
	readonly el: HTMLElement;
	private button: HTMLButtonElement;
	private progress: SVGCircleElement;
	private center: HTMLElement;
	private pop: HTMLElement | null = null;
	private totalSec: number;
	private useHours: boolean;
	private shown = "";
	private outside = (e: PointerEvent) => {
		if (!this.el.contains(e.target as Node)) this.close();
	};
	private key = (e: KeyboardEvent) => {
		if (e.key === "Escape") this.close();
	};

	constructor(
		parent: HTMLElement,
		private durationMin: number,
		private host: TimerHost,
	) {
		this.totalSec = durationMin * 60;
		this.useHours = durationMin > 60;
		this.el = parent.createDiv("pr-timer");
		this.button = this.el.createEl("button", { cls: "pr-timer-ring clickable-icon" });
		const svg = svgEl("svg", { width: SIZE, height: SIZE, viewBox: `0 0 ${SIZE} ${SIZE}`, "aria-hidden": "true" }, this.button);
		const id = `pr-timer-grad-${++gradientId}`;
		const grad = svgEl("linearGradient", { id, x1: 0, y1: 0, x2: 1, y2: 1 }, svgEl("defs", {}, svg));
		svgEl("stop", { offset: "0%", "stop-color": "#c322ff" }, grad);
		svgEl("stop", { offset: "100%", "stop-color": "#2469ff" }, grad);
		svgEl("circle", { cx: SIZE / 2, cy: SIZE / 2, r: RADIUS, fill: "none", class: "pr-timer-track", "stroke-width": STROKE }, svg);
		this.progress = svgEl(
			"circle",
			{
				cx: SIZE / 2,
				cy: SIZE / 2,
				r: RADIUS,
				fill: "none",
				stroke: `url(#${id})`,
				"stroke-width": STROKE,
				"stroke-linecap": "round",
				"stroke-dasharray": CIRC,
				transform: `rotate(-90 ${SIZE / 2} ${SIZE / 2})`,
				class: "pr-timer-progress",
			},
			svg,
		);
		this.center = this.button.createSpan("pr-timer-center");
		this.button.addEventListener("click", () => {
			if (timerStatus(this.host.get(), this.totalSec) === "stopped") {
				this.host.set({ startedAt: new Date().toISOString(), pausedRemaining: this.totalSec });
				this.update();
			} else if (this.pop) this.close();
			else this.open();
		});
		this.update();
	}

	status(): TimerStatus {
		return timerStatus(this.host.get(), this.totalSec);
	}

	update() {
		const t = this.host.get();
		const status = timerStatus(t, this.totalSec);
		const remaining = remainingSec(t, this.totalSec);
		const elapsed = Math.max(0, this.totalSec - Math.max(0, remaining));
		const progress = status === "stopped" ? 0 : Math.min(1, elapsed / this.totalSec);
		this.progress.setAttribute("stroke-dashoffset", String(CIRC * (1 - progress)));
		this.progress.classList.toggle("is-stopped", status === "stopped");
		const label =
			status === "stopped"
				? `Start ${fmtDuration(this.durationMin)} timer for this step`
				: status === "running"
					? `${fmtClock(remaining, this.useHours)} remaining. Show timer controls.`
					: status === "paused"
						? `Paused, ${fmtClock(remaining, this.useHours)} remaining. Show timer controls.`
						: "Timer finished. Show timer controls.";
		this.button.setAttr("aria-label", label);
		this.el.dataset.status = status;
		if (this.shown !== status) {
			this.shown = status;
			this.center.empty();
			if (status === "stopped") this.center.setText(fmtDuration(this.durationMin));
			else if (status === "finished") this.center.createSpan({ cls: "pr-timer-done", text: "✓" });
			else if (status === "paused") this.center.createSpan({ cls: "pr-timer-paused", text: "❚❚" });
		}
		if (this.pop) this.fillPop();
	}

	/** The document the open pop-up listens on, so its listeners come off the same one. */
	private popDoc: Document | null = null;

	private open() {
		this.pop = this.el.createDiv("pr-timer-pop");
		this.fillPop();
		this.popDoc = this.el.doc;
		this.popDoc.addEventListener("pointerdown", this.outside, true);
		this.popDoc.addEventListener("keydown", this.key, true);
	}

	close() {
		this.pop?.remove();
		this.pop = null;
		this.popDoc?.removeEventListener("pointerdown", this.outside, true);
		this.popDoc?.removeEventListener("keydown", this.key, true);
		this.popDoc = null;
	}

	private popState = "";

	private fillPop() {
		if (!this.pop) return;
		const t = this.host.get();
		const status = timerStatus(t, this.totalSec);
		const remaining = remainingSec(t, this.totalSec);
		const time = this.pop.querySelector(".pr-timer-time");
		if (this.popState === status && time) {
			time.setText(fmtClock(remaining, this.useHours));
			return;
		}
		this.popState = status;
		this.pop.empty();
		const row = this.pop.createDiv("pr-timer-row");
		row.createSpan({ cls: "pr-timer-state", text: status === "finished" ? "Finished" : status === "paused" ? "Paused" : status === "running" ? "Remaining" : "Ready" });
		row.createSpan({ cls: "pr-timer-time", text: fmtClock(remaining, this.useHours) });
		const buttons = this.pop.createDiv("pr-timer-buttons");
		const add = (text: string, cta: boolean, fn: () => void) => {
			const b = buttons.createEl("button", { text, cls: cta ? "mod-cta" : "" });
			b.addEventListener("click", () => {
				fn();
				this.close();
				this.update();
			});
		};
		const now = () => new Date().toISOString();
		if (status === "stopped" || status === "paused") add(status === "paused" ? "Resume" : "Start", true, () => this.host.set({ startedAt: now(), pausedRemaining: t?.pausedRemaining ?? this.totalSec }));
		if (status === "running") add("Pause", false, () => this.host.set({ startedAt: null, pausedRemaining: remainingSec(this.host.get(), this.totalSec) }));
		if (status === "finished") add("Restart", true, () => this.host.set({ startedAt: now(), pausedRemaining: this.totalSec }));
		if (status !== "stopped") add("Reset", false, () => this.host.set(undefined));
	}

	destroy() {
		this.close();
		this.el.remove();
	}
}

/** A soft two-note chime, made on the spot so the plugin needs no sound file. */
export function playChime() {
	try {
		const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
		const ctx = new Ctx();
		const now = ctx.currentTime;
		[
			[659.25, 0],
			[880, 0.22],
		].forEach(([freq, delay]) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = "sine";
			osc.frequency.value = freq;
			gain.gain.setValueAtTime(0, now + delay);
			gain.gain.linearRampToValueAtTime(0.18, now + delay + 0.02);
			gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 1.6);
			osc.connect(gain).connect(ctx.destination);
			osc.start(now + delay);
			osc.stop(now + delay + 1.7);
		});
		window.setTimeout(() => void ctx.close(), 2200);
	} catch (e) {
		console.warn("Personal Retreat: couldn't play the timer chime", e);
	}
}
