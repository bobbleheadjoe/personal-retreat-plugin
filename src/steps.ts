/**
 * The 8 steps, with the Retreat Planner web app's wording (personal-retreat/lib/steps.ts and the step screens),
 * and the screens each step is split into so every screen fits a small window without scrolling.
 */
import { RetroField, WHEEL_AREAS, WheelArea } from "./state";

export interface StepConfig {
	id: number;
	title: string;
	durationMin: number;
	prompt: string;
}

export const STEP_CONFIG: readonly StepConfig[] = [
	{
		id: 1,
		title: "Review Your Vision & Values",
		durationMin: 30,
		prompt:
			"Start by reconnecting with what's most important to you. Read through your LifeTheme — your one-sentence personal mission — and your core values. If you don't have these yet, take a few minutes to draft them now. The goal is to anchor this retreat in what you actually want your life to be about, not just the urgent stuff in front of you.",
	},
	{
		id: 2,
		title: "Review Your Journal Entries",
		durationMin: 60,
		prompt:
			"Look back through your journal entries from the last 90 days. You're looking for patterns, recurring themes, wins worth celebrating, and areas where the same problems keep showing up. Don't try to solve anything yet — just notice. Use the notes field below to jot down anything that stands out.",
	},
	{
		id: 3,
		title: "Review Your Ideal Future",
		durationMin: 30,
		prompt:
			"Picture a day in the life of the future you — five or ten years out, living the life you actually want. What does that day look like, hour by hour? Who are you with? What are you working on? Update or refine your description below. This is your north star for the next 90 days.",
	},
	{
		id: 4,
		title: "Wheel of Life",
		durationMin: 60,
		prompt:
			"Rate your current satisfaction in each of the 9 areas of your life on a scale of 1 to 10. Be honest — not aspirational, not pessimistic. The point is to see where you actually are right now. The chart updates as you go. The lowest area usually deserves your focus next quarter.",
	},
	{
		id: 5,
		title: "Retrospective: Looking Back",
		durationMin: 60,
		prompt:
			"Three questions about the last 90 days. Don't overthink — just dump everything that comes to mind into each prompt. You can refine later. Aim for quantity here; you'll filter in the next steps.",
	},
	{
		id: 6,
		title: "Retrospective: Looking Ahead",
		durationMin: 120,
		prompt:
			"Two hours feels like a lot, and that's the point. The first 90 minutes is your brain rehearsing what it already knew. The breakthroughs come after that, when you've forced yourself to keep thinking. List everything that comes to mind — even bad ideas. Don't cut this short.",
	},
	{
		id: 7,
		title: "Set Your Intentions",
		durationMin: 60,
		prompt:
			"Pick 1 or 2 goals for the next 90 days — no more. The lowest areas on your Wheel of Life are usually the right place to focus. Each goal should be specific enough that you'll know whether you hit it. Resist the urge to set five goals; that's how you end up hitting none.",
	},
	{
		id: 8,
		title: "Review & Revise Your Perfect Week",
		durationMin: 60,
		prompt:
			"What does an ideal week look like in service of these goals? Block out time for the things that matter most — exercise, deep work, family, the actions that move your goals forward. You don't need to schedule every task; just create the space.",
	},
];

export const TOTAL_STEPS = STEP_CONFIG.length;

/** The progress bar's labels (ProgressBar.tsx). */
export const SHORT_LABEL: Record<number, string> = {
	1: "Vision",
	2: "Journal",
	3: "Future",
	4: "Wheel",
	5: "Past",
	6: "Forward",
	7: "Goals",
	8: "Week",
};

/** Step 2's "As you review, watch for:" list. */
export const REVIEW_PROMPTS = [
	"Recurring themes — what keeps coming up?",
	"Wins — what went better than expected?",
	"Friction — where did the same problem show up more than once?",
	"People — who made the biggest impact on your last 90 days?",
	"Energy — what gave you energy, and what drained it?",
];

export interface RetroQuestion {
	field: RetroField;
	/** The question as the note's heading has it. */
	heading: string;
	/** Before and after the emphasized word, as the web app shows it ("What should I START doing?"). */
	ask: [string, string, string];
	placeholder: string;
}

export const RETRO_QUESTIONS: RetroQuestion[] = [
	{ field: "retroAccomplished", heading: "What did I accomplish?", ask: ["What did I accomplish?", "", ""], placeholder: "The things you actually shipped, completed, achieved..." },
	{ field: "retroWentWell", heading: "What went well?", ask: ["What went well?", "", ""], placeholder: "The wins, surprises, things that exceeded your expectations..." },
	{ field: "retroWentPoorly", heading: "What could have gone better?", ask: ["What could have gone better?", "", ""], placeholder: "Be honest. No one else sees this." },
	{ field: "retroStart", heading: "Start doing?", ask: ["What should I ", "START", " doing?"], placeholder: "Anything you've been thinking about but haven't pulled the trigger on..." },
	{ field: "retroStop", heading: "Stop doing?", ask: ["What should I ", "STOP", " doing?"], placeholder: "The hardest list. What's not paying off?" },
	{ field: "retroKeep", heading: "Keep doing?", ask: ["What should I ", "KEEP", " doing?"], placeholder: "The things that are working — protect them." },
];

export type Part =
	| { step: 1; kind: "lifeTheme" }
	| { step: 1; kind: "coreValues" }
	| { step: 2; kind: "journal" }
	| { step: 3; kind: "idealFuture" }
	| { step: 4; kind: "area"; area: WheelArea; index: number }
	| { step: 5 | 6; kind: "retro"; q: RetroQuestion }
	| { step: 7; kind: "goal"; goal: 0 | 1 }
	| { step: 8; kind: "week" };

/** Every screen of the retreat, in order. */
export const PARTS: Part[] = [
	{ step: 1, kind: "lifeTheme" },
	{ step: 1, kind: "coreValues" },
	{ step: 2, kind: "journal" },
	{ step: 3, kind: "idealFuture" },
	...WHEEL_AREAS.map((a, index): Part => ({ step: 4, kind: "area", area: a.key, index })),
	...RETRO_QUESTIONS.slice(0, 3).map((q): Part => ({ step: 5, kind: "retro", q })),
	...RETRO_QUESTIONS.slice(3).map((q): Part => ({ step: 6, kind: "retro", q })),
	{ step: 7, kind: "goal", goal: 0 },
	{ step: 7, kind: "goal", goal: 1 },
	{ step: 8, kind: "week" },
];

export const firstPartOf = (step: number): number => PARTS.findIndex((p) => p.step === step);
export const lastPartOf = (step: number): number => {
	let last = -1;
	PARTS.forEach((p, i) => {
		if (p.step === step) last = i;
	});
	return last;
};

/** "30m", "1h", "2h", "1h30m": the label in the middle of a stopped timer. */
export const fmtDuration = (durationMin: number): string => {
	if (durationMin < 60) return `${durationMin}m`;
	const h = Math.floor(durationMin / 60);
	const m = durationMin % 60;
	return m === 0 ? `${h}h` : `${h}h${m}m`;
};
