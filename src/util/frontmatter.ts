/**
 * Minimal YAML frontmatter parser & serializer.
 * Handles the shape we actually use: string, number, boolean, array of strings,
 * nested-key (single level), ISO date strings. Quoting is auto-applied.
 */

export type FmValue = string | number | boolean | string[];

export interface FmObject {
	[key: string]: FmValue;
}

export interface ParsedFrontmatter {
	[key: string]: FmValue;
}

export function parseFrontmatter(content: string): { fm: ParsedFrontmatter; body: string } {
	const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
	if (!m) return { fm: {}, body: content };
	const fm = parseYamlBlock(m[1]);
	const body = m[2] ?? "";
	return { fm, body };
}

export function serializeFrontmatter(fm: ParsedFrontmatter, body: string): string {
	const lines = ["---"];
	for (const [k, v] of Object.entries(fm)) {
		if (v === undefined || v === null) continue;
		if (Array.isArray(v)) {
			lines.push(`${k}:`);
			for (const item of v) {
				lines.push(`  - ${yamlScalarInline(item as string)}`);
			}
		} else {
			lines.push(`${k}: ${yamlScalar(v)}`);
		}
	}
	lines.push("---");
	// Ensure body starts with a newline so the rendered file is `---...\n---\n\nbody...`
	return lines.join("\n") + "\n" + (body.startsWith("\n") ? body : "\n" + body);
}

function parseYamlBlock(block: string): ParsedFrontmatter {
	const out: ParsedFrontmatter = {};
	const lines = block.split(/\r?\n/);
	let i = 0;
	while (i < lines.length) {
		const line = lines[i];
		if (!line.trim() || line.trim().startsWith("#")) {
			i++;
			continue;
		}
		const colon = line.indexOf(":");
		if (colon < 0) {
			i++;
			continue;
		}
		const key = line.slice(0, colon).trim();
		const rest = line.slice(colon + 1).trim();
		// Multi-line array under key: indented `- item` lines
		if (rest === "" && i + 1 < lines.length && /^\s+-\s+/.test(lines[i + 1])) {
			const items: string[] = [];
			i++;
			while (i < lines.length && /^\s+-\s+/.test(lines[i])) {
				items.push(parseScalar(lines[i].replace(/^\s+-\s+/, "")).toString());
				i++;
			}
			out[key] = items;
			continue;
		}
		// Nested-style "key:" with no value (empty rest) → treat as empty string
		if (rest === "") {
			out[key] = "";
			i++;
			continue;
		}
		out[key] = parseScalar(rest);
		i++;
	}
	return out;
}

function parseScalar(raw: string): FmValue {
	// Strip wrapping quotes
	let v = raw.trim();
	if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
		v = v.slice(1, -1);
	}
	if (v === "true") return true;
	if (v === "false") return false;
	if (v !== "" && !isNaN(Number(v))) return Number(v);
	return v;
}

function yamlScalar(v: FmValue): string {
	if (typeof v === "boolean") return String(v);
	if (typeof v === "number") return String(v);
	if (typeof v === "string") return yamlScalarInline(v);
	return JSON.stringify(v);
}

function yamlScalarInline(v: string): string {
	// Quote if contains YAML-significant characters
	if (v === "") return '""';
	if (/[:#\-?\n\r\t,"'`&*!|>%@\[\]{}]/.test(v) || /^(true|false|null|~|\d+(\.\d+)?)$/i.test(v)) {
		// Use double quotes; escape backslashes and quotes
		return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
	}
	return v;
}