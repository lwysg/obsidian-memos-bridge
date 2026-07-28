// Minimal logger — wraps console with plugin-prefixed names.

const PREFIX = "[memos-bridge]";

function fmt(args: unknown[]): unknown[] {
	return [PREFIX, ...args];
}

export const log = {
	debug(...args: unknown[]): void {
		// eslint-disable-next-line no-console
		console.debug(...fmt(args));
	},
	info(...args: unknown[]): void {
		// eslint-disable-next-line no-console
		console.info(...fmt(args));
	},
	warn(...args: unknown[]): void {
		// eslint-disable-next-line no-console
		console.warn(...fmt(args));
	},
	error(...args: unknown[]): void {
		// eslint-disable-next-line no-console
		console.error(...fmt(args));
	},
};