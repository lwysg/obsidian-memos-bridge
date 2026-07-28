// Standalone smoke tests for the frontmatter + mapper utilities.
// Run via: npx tsx test/smoke.ts

import { parseFrontmatter, serializeFrontmatter } from "../src/util/frontmatter";
import {
	memoNameFromBasename,
	buildFilePath,
	attachmentPath,
	parseMemoNameFromAttachmentPath,
} from "../src/vault/layout";

let failed = 0;
let passed = 0;

function expect<T>(label: string, actual: T, expected: T): void {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) {
		passed++;
		console.log(`  ✓ ${label}`);
	} else {
		failed++;
		console.log(`  ✗ ${label}`);
		console.log(`      expected: ${e}`);
		console.log(`      actual:   ${a}`);
	}
}

console.log("[frontmatter] parse + serialize round-trip");
{
	const src = `---
memos: memos/abc123
created: 2026-07-28T13:42:15Z
updated: 2026-07-28T13:42:15Z
visibility: PRIVATE
state: NORMAL
pinned: false
tags:
  - work
  - urgent
synced_at: 2026-07-28T14:00:00Z
local_change: true
---
Hello world!`;

	const { fm, body } = parseFrontmatter(src);
	expect("name", fm.memos, "memos/abc123");
	expect("visibility", fm.visibility, "PRIVATE");
	expect("pinned (bool)", fm.pinned, false);
	expect("tags length", (fm.tags as string[]).length, 2);
	expect("tags[0]", (fm.tags as string[])[0], "work");
	expect("body trim", body.trim(), "Hello world!");

	const out = serializeFrontmatter(fm, body);
	expect("round-trip starts with ---", out.startsWith("---"), true);
	expect("round-trip contains body", out.includes("Hello world!"), true);
	expect("round-trip re-parses equal", parseFrontmatter(out).fm.memos, "memos/abc123");
}

console.log("[frontmatter] quoting values with special chars");
{
	const fm = { title: "has: colon", empty: "", num: 42, bool: true, tags: ["a", "b/c"] };
	const body = "x";
	const out = serializeFrontmatter(fm, body);
	const parsed = parseFrontmatter(out).fm;
	expect("colon quoted", parsed.title, "has: colon");
	expect("empty string", parsed.empty, "");
	expect("number", parsed.num, 42);
	expect("boolean", parsed.bool, true);
	expect("tags round-trip", parsed.tags, ["a", "b/c"]);
}

console.log("[layout] memoNameFromBasename");
{
	expect("happy", memoNameFromBasename("2026-07-28T13-42-15Z__abc123def"), "memos/abc123def");
	expect("too short", memoNameFromBasename("2026-07-28T13-42-15Z__abc"), null);
	expect("no delim", memoNameFromBasename("daily-note"), null);
}

console.log("[layout] buildFilePath");
{
	const p = buildFilePath("Memos", "2026-07-28T13:42:15Z", "memos/abc123");
	expect("path contains YYYY/MM", p.includes("/2026/07/"), true);
	expect("path ends with .md", p.endsWith(".md"), true);
	expect("path contains __ short id", p.includes("__abc123.md"), true);
	expect("path no ambiguous -", !/-abc123\.md$/.test(p), true);
}

console.log("[layout] attachmentPath");
{
	const p = attachmentPath("Memos/.attachments", "memos/abc123", "pic.png");
	expect("path starts with folder", p.startsWith("Memos/.attachments/"), true);
	expect("path contains short id", p.includes("_abc123_"), true);
	expect("filename safe", p.includes("pic.png"), true);
}

console.log("[layout] parseMemoNameFromAttachmentPath");
{
	expect("happy", parseMemoNameFromAttachmentPath("Memos/.attachments/memos_abc123_pic.png"), "memos/abc123");
	expect("nope", parseMemoNameFromAttachmentPath("random/file.png"), null);
}

console.log("\n=== smoke summary ===");
console.log(`  passed: ${passed}`);
console.log(`  failed: ${failed}`);
process.exit(failed > 0 ? 1 : 0);