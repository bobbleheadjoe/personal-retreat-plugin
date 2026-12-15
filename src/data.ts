/** What the plugin keeps between sessions, in its data.json (like the web app's localStorage). */
import { WeekBlock, WheelLabels, defaultWheelLabels, emptyThemes } from "./state";
import { TimerState } from "./timer";

/** Progress through one retreat, keyed by its note's path. The answers themselves live in the note. */
export interface RetreatProgress {
	date: string;
	part: number;
	completedSteps: number[];
	timers: Record<number, TimerState>;
	/** Finished timers that have already chimed. */
	notified: Record<number, boolean>;
	breakShown: boolean;
	finished: boolean;
}

export interface WeekData {
	blocks: WeekBlock[];
	startHour: number;
	endHour: number;
	dayThemes: string[];
	/** The free-form notes under the calendar. */
	notes: string;
}

export interface PluginData {
	/** Carried from one retreat to the next, as the web app does. */
	lifeTheme: string;
	coreValues: string[];
	idealFuture: string;
	week: WeekData;
	wheelLabels: WheelLabels;
	/** The embedded notes this plugin created, so it only ever updates its own and never someone else's. */
	made: { lifeTheme?: string; coreValues?: string; idealWeek?: string };
	retreats: Record<string, RetreatProgress>;
}

export const defaultData = (): PluginData => ({
	lifeTheme: "",
	coreValues: [],
	idealFuture: "",
	week: { blocks: [], startHour: 6, endHour: 22, dayThemes: emptyThemes(), notes: "" },
	wheelLabels: defaultWheelLabels(),
	made: {},
	retreats: {},
});

export function mergeData(saved: unknown): PluginData {
	const d = defaultData();
	const s = (saved ?? {}) as Partial<PluginData>;
	return {
		...d,
		...s,
		week: { ...d.week, ...(s.week ?? {}), dayThemes: [...(s.week?.dayThemes ?? []), ...emptyThemes()].slice(0, 7) },
		wheelLabels: { ...d.wheelLabels, ...(s.wheelLabels ?? {}) },
		made: { ...(s.made ?? {}) },
		retreats: { ...(s.retreats ?? {}) },
	};
}

export const newProgress = (date: string): RetreatProgress => ({ date, part: 0, completedSteps: [], timers: {}, notified: {}, breakShown: false, finished: false });
