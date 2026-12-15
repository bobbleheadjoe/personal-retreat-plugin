/** Finding and making the notes in the vault. */
import { App, TFile, TFolder, normalizePath } from "obsidian";

export const FOLDER = "Personal Retreats";

export const EMBEDDED = {
	lifeTheme: "My LifeTheme",
	coreValues: "My Core Values",
	idealWeek: "My Ideal Week",
} as const;
export type Embedded = keyof typeof EMBEDDED;

/** This quarter's retreat note, wherever it is: in the Personal Retreats folder first, or anywhere by name. */
export function findRetreatNote(app: App, name: string): TFile | null {
	const exact = app.vault.getFileByPath(normalizePath(`${FOLDER}/${name}.md`));
	if (exact) return exact;
	return app.vault.getMarkdownFiles().find((f) => f.basename === name) ?? null;
}

async function ensureFolder(app: App) {
	if (!(app.vault.getAbstractFileByPath(FOLDER) instanceof TFolder)) await app.vault.createFolder(FOLDER);
}

export async function createRetreatNote(app: App, name: string, text: string): Promise<TFile> {
	await ensureFolder(app);
	return app.vault.create(normalizePath(`${FOLDER}/${name}.md`), text);
}

/** The note a `[[My LifeTheme]]` link in the retreat note would open, if there is one. */
export function linkedNote(app: App, which: Embedded, from: string): TFile | null {
	return app.metadataCache.getFirstLinkpathDest(EMBEDDED[which], from);
}

export async function createEmbedded(app: App, which: Embedded, text: string): Promise<TFile> {
	await ensureFolder(app);
	return app.vault.create(normalizePath(`${FOLDER}/${EMBEDDED[which]}.md`), text);
}
