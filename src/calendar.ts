/**
 * The Ideal Week calendar, ported from the web app's WeekCalendar.tsx to plain DOM: drag on a day to block out
 * time, click a block to name it, recolor, duplicate or delete it, drag it to move (hold ⌥/Alt to drop a copy),
 * drag its edges to resize, give each day a theme, and set the visible hours. The grid scrolls inside its own
 * box, so the screen around it never has to.
 */
import { Platform } from "obsidian";
import { WeekBlock, newId } from "./state";
import { BLOCK_COLORS, WEEK_DAYS, colorFor, fmtHour } from "./week";

const SLOTS_PER_HOUR = 2;
const MOVE_THRESHOLD = 5;

export interface WeekModel {
	blocks: WeekBlock[];
	startHour: number;
	endHour: number;
	dayThemes: string[];
}

export type WeekChange = "blocks" | "themes" | "range" | "label";

type Gesture =
	| { kind: "create"; day: number; startSlot: number; endSlot: number; col: HTMLElement; preview: HTMLElement }
	| { kind: "move"; id: string; x: number; y: number; grab: number; duration: number; copy: boolean; moving: boolean; preview: { day: number; start: number; end: number } | null }
	| { kind: "resize"; id: string; day: number; edge: "top" | "bottom"; min: number; max: number };

export class WeekCalendar {
	readonly root: HTMLElement;
	private bar!: HTMLElement;
	private tabs!: HTMLElement;
	private frame!: HTMLElement;
	private grid!: HTMLElement;
	private empty!: HTMLElement;
	/** Room in the toolbar for the screen's own buttons. */
	extra!: HTMLElement;
	private picker = "purple";
	private editingId: string | null = null;
	private single = false;
	private day = 0;
	private gesture: Gesture | null = null;
	private blockBar: HTMLElement | null = null;
	private rangePop: HTMLElement | null = null;
	private ro: ResizeObserver;
	private scrolled = false;
	readonly slotH: number;
	/** The document of the window the calendar was made in, so its listeners come off the same one. */
	private doc: Document;

	constructor(
		parent: HTMLElement,
		private model: WeekModel,
		private changed: (what: WeekChange) => void,
		opts: { slotHeight?: number } = {},
	) {
		this.slotH = opts.slotHeight ?? 18;
		this.root = parent.createDiv("pr-cal");
		window.addEventListener("pointermove", this.onMove);
		window.addEventListener("pointerup", this.onUp);
		window.addEventListener("pointercancel", this.onUp);
		this.doc = parent.doc;
		this.doc.addEventListener("pointerdown", this.onDocDown, true);
		this.doc.addEventListener("keydown", this.onKey, true);
		this.ro = new ResizeObserver(() => {
			const single = this.root.clientWidth > 0 && this.root.clientWidth < 600;
			if (single !== this.single) {
				this.single = single;
				this.renderGrid();
			} else this.fitLabels();
			this.placeBlockBar();
		});
		this.render();
	}

	destroy() {
		window.removeEventListener("pointermove", this.onMove);
		window.removeEventListener("pointerup", this.onUp);
		window.removeEventListener("pointercancel", this.onUp);
		this.doc.removeEventListener("pointerdown", this.onDocDown, true);
		this.doc.removeEventListener("keydown", this.onKey, true);
		this.ro.disconnect();
		this.blockBar?.remove();
		this.root.remove();
	}

	private get total() {
		return (this.model.endHour - this.model.startHour) * SLOTS_PER_HOUR;
	}
	private slotToHour = (s: number) => this.model.startHour + s / SLOTS_PER_HOUR;
	private hourToSlot = (h: number) => Math.round((h - this.model.startHour) * SLOTS_PER_HOUR);
	private days = (): number[] => (this.single ? [this.day] : [0, 1, 2, 3, 4, 5, 6]);

	// ---------- drawing ----------

	render() {
		this.root.empty();
		this.bar = this.root.createDiv("pr-cal-bar");
		this.bar.createSpan({ cls: "pr-cal-bar-label", text: "New block color:" });
		const swatches = this.bar.createDiv("pr-cal-swatches");
		for (const c of BLOCK_COLORS) {
			const b = swatches.createEl("button", { cls: "pr-swatch" + (c.key === this.picker ? " is-active" : ""), attr: { "aria-label": `Pick ${c.label}` } });
			b.style.background = c.bg;
			b.style.borderColor = c.border;
			b.addEventListener("click", () => {
				this.picker = c.key;
				swatches.querySelectorAll(".pr-swatch").forEach((x) => x.toggleClass("is-active", x === b));
			});
		}
		// The width is watched on the toolbar, not the whole calendar: redrawing the grid can change the calendar's
		// height, and a size callback must not resize the element it is watching.
		this.ro.disconnect();
		this.ro.observe(this.bar);
		this.extra = this.bar.createDiv("pr-cal-extra");
		const gear = this.bar.createEl("button", { cls: "pr-cal-gear clickable-icon", attr: { "aria-label": "Calendar settings" } });
		gear.setText("⚙");
		gear.addEventListener("click", () => (this.rangePop ? this.closeRange() : this.openRange(gear)));

		this.tabs = this.root.createDiv("pr-cal-tabs");
		this.frame = this.root.createDiv("pr-cal-frame");
		this.frame.addEventListener("scroll", () => this.placeBlockBar());
		this.grid = this.frame.createDiv("pr-cal-grid");
		this.empty = this.root.createDiv({
			cls: "pr-cal-empty",
			text: `${Platform.isMobile ? "Tap and drag" : "Click and drag"} on a day to block out time. Click an existing block to name it or remove it.`,
		});
		this.renderGrid();
	}

	renderGrid() {
		const top = this.frame.scrollTop;
		const { slotH } = this;
		this.grid.empty();
		this.tabs.empty();
		this.tabs.toggleClass("is-shown", this.single);
		if (this.single) {
			WEEK_DAYS.forEach((d, i) => {
				const t = this.tabs.createEl("button", { cls: "pr-cal-tab" + (i === this.day ? " is-active" : ""), text: d });
				if (this.model.blocks.some((b) => b.day === i)) t.createSpan("pr-cal-tab-dot");
				t.addEventListener("click", () => {
					this.day = i;
					this.renderGrid();
				});
			});
		}
		this.empty.toggleClass("is-shown", this.model.blocks.length === 0);
		const days = this.days();
		this.grid.classList.toggle("is-single", this.single);

		this.grid.createDiv("pr-cal-corner");
		for (const d of days) {
			const head = this.grid.createDiv("pr-cal-head");
			head.createDiv({ cls: "pr-cal-dayname", text: WEEK_DAYS[d] });
			// A theme wraps onto more lines instead of being cut. The wrapper holds the same text, which gives the field its height.
			const wrap = head.createDiv("pr-cal-themewrap");
			const theme = wrap.createEl("textarea", { cls: "pr-cal-theme", attr: { rows: "1", placeholder: "+ theme", maxlength: "24", "aria-label": `Theme for ${WEEK_DAYS[d]}` } });
			theme.value = this.model.dayThemes[d] ?? "";
			wrap.dataset.value = theme.value || "+ theme";
			theme.addEventListener("input", () => {
				if (/[\r\n]/.test(theme.value)) theme.value = theme.value.replace(/\s*[\r\n]+\s*/g, " ");
				wrap.dataset.value = theme.value || "+ theme";
				this.model.dayThemes[d] = theme.value;
				this.changed("themes");
			});
			theme.addEventListener("keydown", (e) => {
				if (e.key === "Enter" || e.key === "Escape") {
					e.preventDefault();
					theme.blur();
				}
			});
		}

		const height = this.total * slotH;
		const gutter = this.grid.createDiv("pr-cal-gutter");
		gutter.style.height = `${height}px`;
		for (let i = 0; i < this.model.endHour - this.model.startHour; i++) {
			const h = gutter.createDiv({ cls: "pr-cal-hour", text: fmtHour(this.model.startHour + i) });
			h.style.top = `${i * SLOTS_PER_HOUR * slotH + 2}px`;
		}

		for (const d of days) {
			const col = this.grid.createDiv("pr-cal-col");
			col.dataset.dayCol = String(d);
			col.style.height = `${height}px`;
			for (let i = 1; i < this.model.endHour - this.model.startHour; i++) {
				col.createDiv("pr-cal-line").style.top = `${i * SLOTS_PER_HOUR * slotH}px`;
			}
			col.addEventListener("pointerdown", (e) => this.startCreate(e, d, col));
			for (const b of this.model.blocks.filter((x) => x.day === d)) this.drawBlock(col, b);
			const g = this.gesture;
			if (g?.kind === "move" && g.copy && g.preview && g.preview.day === d) {
				const src = this.model.blocks.find((x) => x.id === g.id);
				const p = col.createDiv("pr-cal-preview");
				p.style.top = `${this.hourToSlot(g.preview.start) * slotH}px`;
				p.style.height = `${(this.hourToSlot(g.preview.end) - this.hourToSlot(g.preview.start)) * slotH}px`;
				p.style.background = colorFor(src?.color ?? this.picker).bg;
				p.style.borderColor = colorFor(src?.color ?? this.picker).border;
			}
		}

		if (!this.scrolled) {
			this.scrolled = true;
			const first = Math.min(7, ...this.model.blocks.map((b) => b.startHour));
			this.frame.scrollTop = Math.max(0, (this.hourToSlot(first) - 1) * slotH);
		} else this.frame.scrollTop = top;
		this.fitLabels();
		this.placeBlockBar();
	}

	private drawBlock(col: HTMLElement, b: WeekBlock) {
		const { slotH } = this;
		const c = colorFor(b.color);
		const top = this.hourToSlot(b.startHour) * slotH;
		const height = (this.hourToSlot(b.endHour) - this.hourToSlot(b.startHour)) * slotH;
		const editing = this.editingId === b.id;
		const g = this.gesture;
		const moving = g?.kind === "move" && g.moving && !g.copy && g.id === b.id;
		const el = col.createDiv("pr-cal-block" + (editing ? " is-editing" : "") + (moving ? " is-moving" : ""));
		el.dataset.blockId = b.id;
		el.style.top = `${top}px`;
		el.style.height = `${height}px`;
		el.style.background = c.bg;
		el.style.borderLeftColor = c.border;
		el.addEventListener("pointerdown", (e) => {
			e.stopPropagation();
			if (editing || e.button !== 0) return;
			this.gesture = { kind: "move", id: b.id, x: e.clientX, y: e.clientY, grab: e.clientY - el.getBoundingClientRect().top, duration: b.endHour - b.startHour, copy: e.altKey, moving: false, preview: null };
		});
		// Short blocks keep most of their height for moving: the grips shrink, and the top one goes away.
		const grip = height >= 30 ? 6 : height >= 16 ? 4 : 3;
		const grips: ("top" | "bottom")[] = height >= 24 ? ["top", "bottom"] : ["bottom"];
		for (const edge of grips) {
			const h = el.createDiv(`pr-cal-grip is-${edge}`);
			h.style.height = `${grip}px`;
			h.addEventListener("pointerdown", (e) => {
				e.stopPropagation();
				if (e.button !== 0) return;
				this.gesture = {
					kind: "resize",
					id: b.id,
					day: b.day,
					edge,
					min: edge === "top" ? this.model.startHour : b.startHour + 0.5,
					max: edge === "top" ? b.endHour - 0.5 : this.model.endHour,
				};
			});
		}
		const time = `${fmtHour(b.startHour)}–${fmtHour(b.endHour)}`;
		if (editing) {
			const input = el.createEl("input", { cls: "pr-cal-label-input", attr: { type: "text", placeholder: "Label", "aria-label": "Block label" } });
			input.value = b.label;
			input.addEventListener("pointerdown", (e) => e.stopPropagation());
			input.addEventListener("input", () => {
				b.label = input.value;
				this.changed("label");
			});
			input.addEventListener("keydown", (e) => {
				if (e.key === "Enter" || e.key === "Escape") {
					e.preventDefault();
					e.stopPropagation();
					this.stopEditing();
				}
			});
			el.createDiv({ cls: "pr-cal-time", text: time });
			window.setTimeout(() => input.focus(), 0);
		} else {
			el.createDiv({ cls: "pr-cal-label" + (b.label ? "" : " is-empty"), text: b.label || "Untitled" });
			el.createDiv({ cls: "pr-cal-time", text: time });
		}
		el.setAttr("aria-label", `${b.label || "Untitled block"}, ${time}`);
	}

	// ---------- gestures ----------

	private colAt(x: number, y: number): HTMLElement | null {
		const hit = this.root.doc.elementFromPoint(x, y);
		return (hit?.closest("[data-day-col]") as HTMLElement | null) ?? null;
	}

	private startCreate(e: PointerEvent, day: number, col: HTMLElement) {
		if (e.button !== 0) return;
		if (this.editingId) {
			this.stopEditing();
			return;
		}
		const y = e.clientY - col.getBoundingClientRect().top;
		const slot = Math.max(0, Math.min(this.total - 1, Math.floor(y / this.slotH)));
		const preview = col.createDiv("pr-cal-preview");
		this.gesture = { kind: "create", day, startSlot: slot, endSlot: slot + 1, col, preview };
		this.drawPreview();
		try {
			col.setPointerCapture(e.pointerId);
		} catch {
			// a synthetic event has no pointer to capture
		}
		e.preventDefault();
	}

	private drawPreview() {
		const g = this.gesture;
		if (g?.kind !== "create") return;
		const c = colorFor(this.picker);
		g.preview.style.top = `${Math.min(g.startSlot, g.endSlot) * this.slotH}px`;
		g.preview.style.height = `${Math.abs(g.endSlot - g.startSlot) * this.slotH}px`;
		g.preview.style.background = c.bg;
		g.preview.style.borderColor = c.border;
	}

	private onMove = (e: PointerEvent) => {
		const g = this.gesture;
		if (!g) return;
		if (g.kind === "create") {
			const y = e.clientY - g.col.getBoundingClientRect().top;
			const slot = Math.max(1, Math.min(this.total, Math.ceil(y / this.slotH)));
			g.endSlot = Math.max(slot, g.startSlot + 1);
			this.drawPreview();
			return;
		}
		if (g.kind === "resize") {
			const col = this.grid.querySelector<HTMLElement>(`[data-day-col="${g.day}"]`);
			const b = this.model.blocks.find((x) => x.id === g.id);
			if (!col || !b) return;
			const y = e.clientY - col.getBoundingClientRect().top;
			const slot = Math.max(0, Math.min(this.total, Math.round(y / this.slotH)));
			const hour = Math.max(g.min, Math.min(g.max, this.slotToHour(slot)));
			if (g.edge === "top") b.startHour = hour;
			else b.endHour = hour;
			this.renderGrid();
			return;
		}
		const dx = e.clientX - g.x;
		const dy = e.clientY - g.y;
		if (!g.moving && Math.sqrt(dx * dx + dy * dy) < MOVE_THRESHOLD) return;
		g.moving = true;
		const col = this.colAt(e.clientX, e.clientY);
		if (!col) return;
		const day = Number(col.dataset.dayCol);
		const y = e.clientY - col.getBoundingClientRect().top - g.grab;
		const slot = Math.max(0, Math.min(this.total, Math.round(y / this.slotH)));
		let start = this.slotToHour(slot);
		let end = start + g.duration;
		if (start < this.model.startHour) {
			start = this.model.startHour;
			end = start + g.duration;
		}
		if (end > this.model.endHour) {
			end = this.model.endHour;
			start = end - g.duration;
		}
		if (g.copy) g.preview = { day, start, end };
		else {
			const b = this.model.blocks.find((x) => x.id === g.id);
			if (b) Object.assign(b, { day, startHour: start, endHour: end });
		}
		this.renderGrid();
	};

	private onUp = () => {
		const g = this.gesture;
		if (!g) return;
		this.gesture = null;
		if (g.kind === "create") {
			g.preview.remove();
			const start = this.slotToHour(Math.min(g.startSlot, g.endSlot));
			const end = this.slotToHour(Math.max(g.startSlot, g.endSlot));
			if (end > start) {
				const block: WeekBlock = { id: newId(), day: g.day, startHour: start, endHour: end, label: "", color: this.picker };
				this.model.blocks.push(block);
				this.editingId = block.id;
				this.renderGrid();
				this.changed("blocks");
			}
			return;
		}
		if (g.kind === "resize") {
			this.renderGrid();
			this.changed("blocks");
			return;
		}
		if (g.copy && g.moving && g.preview) {
			const src = this.model.blocks.find((x) => x.id === g.id);
			if (src) this.model.blocks.push({ id: newId(), day: g.preview.day, startHour: g.preview.start, endHour: g.preview.end, label: src.label, color: src.color });
			this.renderGrid();
			this.changed("blocks");
		} else if (!g.moving) {
			this.editingId = g.id;
			this.renderGrid();
		} else {
			this.renderGrid();
			this.changed("blocks");
		}
	};

	private onDocDown = (e: PointerEvent) => {
		const t = e.target as HTMLElement | null;
		if (this.rangePop && t && !t.closest(".pr-cal-range") && !t.closest(".pr-cal-gear")) this.closeRange();
		if (!this.editingId || !t) return;
		if (t.closest(`[data-block-id="${this.editingId}"]`) || t.closest(".pr-cal-blockbar")) return;
		// A press on the grid itself only ends editing (handled in startCreate), so it doesn't also draw a block.
		if (t.closest(".pr-cal-col") && this.root.contains(t)) return;
		this.stopEditing();
	};

	private onKey = (e: KeyboardEvent) => {
		if (e.key !== "Escape") return;
		if (this.gesture?.kind === "create") {
			this.gesture.preview.remove();
			this.gesture = null;
		}
		if (this.rangePop) this.closeRange();
		if (this.editingId) this.stopEditing();
	};

	stopEditing() {
		this.editingId = null;
		this.renderGrid();
		this.changed("blocks");
	}

	/**
	 * Names wrap onto more lines instead of being cut. A block shows as many lines of its name as its height
	 * holds (only then does a name end in "…"), and its time when that still fits under the name. Sizes are
	 * measured, so this holds for any theme and font, and it runs again whenever the calendar's width changes.
	 */
	private fitLabels() {
		if (!this.grid || !this.root.isConnected || !this.root.clientWidth) return;
		const blocks = Array.from(this.grid.querySelectorAll<HTMLElement>(".pr-cal-block")).map((el) => ({
			el,
			label: el.querySelector<HTMLElement>(".pr-cal-label, .pr-cal-label-input"),
			time: el.querySelector<HTMLElement>(".pr-cal-time"),
		}));
		for (const b of blocks) {
			b.label?.removeClass("is-clamped");
			b.time?.removeClass("is-hidden");
		}
		const sizes = blocks.map(({ el, label, time }) => {
			if (!label) return null;
			const cs = getComputedStyle(el);
			const room = el.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
			const ls = getComputedStyle(label);
			const line = parseFloat(ls.lineHeight) || (parseFloat(ls.fontSize) || 13) * 1.25;
			return { room, line, name: label.offsetHeight, time: time?.offsetHeight ?? 0 };
		});
		blocks.forEach(({ label, time }, i) => {
			const m = sizes[i];
			if (!label || !m) return;
			const fits = Math.max(1, Math.floor((m.room + 0.5) / m.line));
			if (Math.round(m.name / m.line) > fits) {
				label.style.setProperty("--lines", String(fits));
				label.addClass("is-clamped");
				time?.addClass("is-hidden");
			} else if (m.name + m.time > m.room + 0.5) time?.addClass("is-hidden");
		});
	}

	// ---------- the editing toolbar over a block ----------

	private placeBlockBar() {
		const id = this.editingId ?? "";
		const blockEl = id ? this.grid?.querySelector<HTMLElement>(`[data-block-id="${id}"]`) : null;
		const b = id ? this.model.blocks.find((x) => x.id === id) : null;
		if (!blockEl || !b) {
			this.blockBar?.remove();
			this.blockBar = null;
			return;
		}
		if (!this.blockBar || this.blockBar.dataset.for !== id) {
			this.blockBar?.remove();
			this.blockBar = this.root.createDiv("pr-cal-blockbar");
			this.blockBar.dataset.for = id;
			this.fillBlockBar(b);
		}
		// Placed inside the calendar itself (not the window), over the block and never wider than the calendar,
		// so the edge of the pane can't cut it off. On a narrow calendar its buttons wrap.
		const r = blockEl.getBoundingClientRect();
		const bar = this.blockBar;
		const root = this.root.getBoundingClientRect();
		const frame = this.frame.getBoundingClientRect();
		const w = bar.offsetWidth;
		const h = bar.offsetHeight;
		const left = Math.max(0, Math.min(root.width - w, r.left + r.width / 2 - w / 2 - root.left));
		let top = r.top - h - 6;
		if (top < frame.top) top = r.bottom + 6;
		top = Math.max(frame.top, Math.min(frame.bottom - h, top));
		bar.style.left = `${left}px`;
		bar.style.top = `${top - root.top}px`;
	}

	private fillBlockBar(b: WeekBlock) {
		const bar = this.blockBar!;
		bar.empty();
		for (const c of BLOCK_COLORS) {
			const s = bar.createEl("button", { cls: "pr-swatch" + (b.color === c.key ? " is-active" : ""), attr: { "aria-label": c.label } });
			s.style.background = c.bg;
			s.style.borderColor = c.border;
			s.addEventListener("click", () => {
				b.color = c.key;
				this.fillBlockBar(b);
				this.renderGrid();
				this.changed("blocks");
			});
		}
		bar.createDiv("pr-cal-sep");
		const dup = bar.createEl("button", { cls: "pr-cal-barbtn", text: "⧉", attr: { "aria-label": "Duplicate block", title: "Duplicate (or ⌥-drag the block)" } });
		dup.addEventListener("click", () => {
			// Right after the original; if that runs past the visible hours, the same time the next day.
			const duration = b.endHour - b.startHour;
			let day = b.day;
			let start = b.endHour;
			let end = start + duration;
			if (end > this.model.endHour) {
				day = (b.day + 1) % 7;
				start = b.startHour;
				end = b.endHour;
			}
			this.model.blocks.push({ id: newId(), day, startHour: start, endHour: end, label: b.label, color: b.color });
			this.editingId = null;
			this.renderGrid();
			this.changed("blocks");
		});
		const del = bar.createEl("button", { cls: "pr-cal-barbtn mod-warning", text: "✕", attr: { "aria-label": "Delete block" } });
		del.addEventListener("click", () => {
			this.model.blocks = this.model.blocks.filter((x) => x.id !== b.id);
			this.editingId = null;
			this.renderGrid();
			this.changed("blocks");
		});
		const done = bar.createEl("button", { cls: "pr-cal-barbtn", text: "Done" });
		done.addEventListener("click", () => this.stopEditing());
	}

	/** The blocks, as they are now (deleting replaces the array). */
	get blocks(): WeekBlock[] {
		return this.model.blocks;
	}

	// ---------- visible hours ----------

	private openRange(gear: HTMLElement) {
		const pop = this.bar.createDiv("pr-cal-range");
		this.rangePop = pop;
		pop.style.top = `${gear.offsetTop + gear.offsetHeight + 6}px`;
		pop.createDiv({ cls: "pr-cal-range-title", text: "Visible time range" });
		const row = (label: string) => {
			const r = pop.createEl("label", { cls: "pr-cal-range-row" });
			r.createSpan({ text: label });
			return r.createEl("select", { cls: "dropdown" });
		};
		const start = row("Start");
		for (let h = 0; h <= 22; h++) start.createEl("option", { text: fmtHour(h), value: String(h) });
		const end = row("End");
		for (let h = 1; h <= 23; h++) end.createEl("option", { text: fmtHour(h), value: String(h) });
		const sync = () => {
			start.value = String(this.model.startHour);
			end.value = String(this.model.endHour);
			Array.from(end.options).forEach((o) => (o.disabled = Number(o.value) <= this.model.startHour));
		};
		sync();
		const set = (s: number, e: number) => {
			this.model.startHour = s;
			this.model.endHour = e;
			sync();
			this.renderGrid();
			this.changed("range");
		};
		start.addEventListener("change", () => set(Number(start.value), Math.max(this.model.endHour, Number(start.value) + 1)));
		end.addEventListener("change", () => set(Math.min(this.model.startHour, Number(end.value) - 1), Number(end.value)));
		const reset = pop.createEl("button", { cls: "pr-link", text: "Reset to 6a–10p" });
		reset.addEventListener("click", () => set(6, 22));
		const clear = pop.createEl("button", { cls: "pr-link pr-danger", text: "Clear calendar" });
		let armed = false;
		clear.addEventListener("click", () => {
			if (!armed) {
				armed = true;
				clear.setText("Clear every block and day theme? Click again");
				window.setTimeout(() => {
					armed = false;
					clear.setText("Clear calendar");
				}, 4000);
				return;
			}
			this.model.blocks = [];
			this.model.dayThemes = ["", "", "", "", "", "", ""];
			this.editingId = null;
			this.closeRange();
			this.renderGrid();
			this.changed("blocks");
			this.changed("themes");
		});
	}

	private closeRange() {
		this.rangePop?.remove();
		this.rangePop = null;
	}
}
