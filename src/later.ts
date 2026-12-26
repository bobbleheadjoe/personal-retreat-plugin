/**
 * Starts an async handler from a place that can't wait for it, such as a DOM event listener.
 * The handler is passed in rather than called on the spot on purpose: called on the spot, the
 * build's minifier may make it return its last expression, and if that is an Obsidian component
 * (they have a `then` method) the promise never settles and the app hangs.
 */
export function later(run: () => Promise<void>): void {
	void run();
}
