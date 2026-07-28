/**
 * File path conventions (pure strings — no Obsidian API dependency so this
 * module is unit-testable):
 *   <syncFolder>/YYYY/MM/YYYY-MM-DDTHH-mm-ssZ__<shortId>.md
 *   <syncFolder>/.attachments/...
 *
 * shortId = memo name tail (memos/abc123 -> abc123)
 * ISO timestamp uses `:` -> `-` for filename safety.
 * "__" (double underscore) is the delimiter between ISO and short ID, since
 * ISO timestamps themselves contain `-` and a single `-` would be ambiguous.
 */

export function shortIdFromMemoName(name: string): string {
	const parts = name.split("/");
	return parts[parts.length - 1] || name;
}

export function memoNameFromBasename(base: string): string | null {
	// Format: <iso-with-dashes>__<shortId>
	// shortId = alphanumeric (a-z, A-Z, 0-9, -, _); must be at least 8 chars.
	const m = base.match(/__([A-Za-z0-9_-]+)$/);
	if (!m) return null;
	const tail = m[1];
	if (tail.length < 8 || !/^[A-Za-z0-9_-]+$/.test(tail)) return null;
	return `memos/${tail}`;
}

export function buildFilePath(
	syncFolder: string,
	createTimeIso: string,
	memoName: string,
): string {
	const d = new Date(createTimeIso);
	const yyyy = d.getUTCFullYear();
	const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
	const isoNoColons = createTimeIso.replace(/[:.]/g, "-"); // filename-safe
	const short = shortIdFromMemoName(memoName);
	return joinPath(syncFolder, yyyy.toString(), mm, `${isoNoColons}__${short}.md`);
}

export function attachmentPath(
	attachFolder: string,
	memoName: string,
	filename: string,
): string {
	const short = shortIdFromMemoName(memoName);
	// sanitize filename (remove path separators, keep unicode)
	const safe = filename.replace(/[\\/:*?"<>|]/g, "_");
	return joinPath(attachFolder, `memos_${short}_${safe}`);
}

export function parseMemoNameFromAttachmentPath(path: string): string | null {
	const base = path.split("/").pop() || "";
	const m = base.match(/^memos_([A-Za-z0-9_-]+)_/);
	if (!m) return null;
	return `memos/${m[1]}`;
}

/**
 * Lightweight path normalizer: trims slashes, collapses repeats, ensures
 * forward slashes. Not a full Obsidian normalizePath (no platform-specific
 * Windows backslash handling needed in tests).
 */
function joinPath(...parts: string[]): string {
	return parts
		.map((p, i) => (i === 0 ? p.replace(/\/+$/, "") : p.replace(/^\/+|\/+$/g, "")))
		.filter((p) => p.length > 0)
		.join("/");
}