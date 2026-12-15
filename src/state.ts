/**
 * The retreat's data, in the same shape and with the same names as the Retreat Planner web app
 * (personal-retreat/lib/store.ts), so the note it writes lines up with the web app's Obsidian export.
 */

export type WheelArea = "spirit" | "mind" | "body" | "friends" | "family" | "significantOther" | "work" | "mission" | "money";

export const WHEEL_AREAS: { key: WheelArea; label: string }[] = [
	{ key: "spirit", label: "Spirit" },
	{ key: "mind", label: "Mind" },
	{ key: "body", label: "Body" },
	{ key: "friends", label: "Friends" },
	{ key: "family", label: "Family" },
	{ key: "significantOther", label: "Significant Other" },
	{ key: "work", label: "Career / Work" },
	{ key: "mission", label: "Mission" },
	{ key: "money", label: "Money" },
];

/** Other ways a label is written in older retreat notes (the Personal Retreat template). */
export const LABEL_ALIASES: Partial<Record<WheelArea, string[]>> = {
	work: ["Career/Work", "Career", "Work"],
	significantOther: ["Spouse"],
};

export type WheelLabels = Record<WheelArea, string>;

export const defaultWheelLabels = (): WheelLabels =>
	WHEEL_AREAS.reduce((acc, a) => {
		acc[a.key] = a.label;
		return acc;
	}, {} as WheelLabels);

export interface Goal {
	title: string;
	description: string;
}

export interface WeekBlock {
	id: string;
	/** 0 = Monday … 6 = Sunday */
	day: number;
	/** 0–23, in half-hour steps */
	startHour: number;
	/** exclusive, after startHour */
	endHour: number;
	label: string;
	/** A swatch key from BLOCK_COLORS */
	color: string;
}

export type RetroField = "retroAccomplished" | "retroWentWell" | "retroWentPoorly" | "retroStart" | "retroStop" | "retroKeep";

/** Everything one retreat note holds. */
export interface Retreat {
	retreatDate: string;
	lifeTheme: string;
	coreValues: string[];
	journalNotes: string;
	idealFuture: string;
	/** A score is null until it's rated (the web app starts every slider at 5; here nothing is filled in for you). */
	wheel: Record<WheelArea, { score: number | null; notes: string }>;
	wheelLabels: WheelLabels;
	retroAccomplished: string;
	retroWentWell: string;
	retroWentPoorly: string;
	retroStart: string;
	retroStop: string;
	retroKeep: string;
	/** Always two here: Goal 1 and the optional Goal 2. Empty ones aren't written to the note. */
	goals: Goal[];
	perfectWeek: string;
	perfectWeekBlocks: WeekBlock[];
	perfectWeekDayThemes: string[];
}

export const emptyWheel = (): Retreat["wheel"] =>
	WHEEL_AREAS.reduce(
		(acc, a) => {
			acc[a.key] = { score: null, notes: "" };
			return acc;
		},
		{} as Retreat["wheel"],
	);

export const emptyThemes = (): string[] => ["", "", "", "", "", "", ""];

export function emptyRetreat(date: string): Retreat {
	return {
		retreatDate: date,
		lifeTheme: "",
		coreValues: ["", "", ""],
		journalNotes: "",
		idealFuture: "",
		wheel: emptyWheel(),
		wheelLabels: defaultWheelLabels(),
		retroAccomplished: "",
		retroWentWell: "",
		retroWentPoorly: "",
		retroStart: "",
		retroStop: "",
		retroKeep: "",
		goals: [
			{ title: "", description: "" },
			{ title: "", description: "" },
		],
		perfectWeek: "",
		perfectWeekBlocks: [],
		perfectWeekDayThemes: emptyThemes(),
	};
}

export const newId = (): string =>
	typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 10);

/** The local date as YYYY-MM-DD. */
export function isoDate(d = new Date()): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface Quarter {
	year: number;
	number: number;
}

export const quarterName = (q: Quarter): string => `${q.year} Q${q.number}`;

export const nextQuarter = (q: Quarter): Quarter => (q.number === 4 ? { year: q.year + 1, number: 1 } : { year: q.year, number: q.number + 1 });

/**
 * The quarter a retreat held on `date` plans: its own quarter, or the next one in a quarter's last three weeks.
 * The same rule ObsiFocus uses when a retreat is sent to it, so both name the note the same way.
 */
export function quarterFor(date = new Date()): Quarter {
	const own = { year: date.getFullYear(), number: Math.floor(date.getMonth() / 3) + 1 };
	const end = new Date(own.year, own.number * 3, 0); // last day of the quarter
	const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
	const daysLeft = Math.round((end.getTime() - day.getTime()) / 86400000);
	return daysLeft < 21 ? nextQuarter(own) : own;
}

export function ownQuarter(date = new Date()): Quarter {
	return { year: date.getFullYear(), number: Math.floor(date.getMonth() / 3) + 1 };
}
