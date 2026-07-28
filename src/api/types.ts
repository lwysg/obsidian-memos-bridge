// usememos REST API types (verified on 0.22.x / 0.24.x / 0.25.x / 0.29.x)

export type Visibility = "PRIVATE" | "PROTECTED" | "PUBLIC";
export type MemoState = "NORMAL" | "ARCHIVED";

/** Memo resource name. e.g. "memos/abc123" */
export type MemoName = string;

export interface User {
	name: string;
	username: string;
	displayName?: string;
	email?: string;
	role?: "OWNER" | "ADMIN" | "USER";
}

export interface Resource {
	name: string;            // e.g. "resources/xyz789"
	uid?: string;
	filename: string;
	externalLink?: string;
	type?: string;           // mime type
	size?: number;
	createTime?: string;     // ISO 8601
}

export interface Memo {
	name: MemoName;
	id?: string;
	content: string;
	visibility: Visibility;
	state: MemoState;
	pinned: boolean;
	createTime: string;       // ISO 8601, RFC 3339
	updateTime: string;       // ISO 8601
	displayTime?: string;     // optional override
	creator?: string;         // user name
	resources?: Resource[];
	tags?: string[];
	relations?: any[];
	property?: Record<string, any>;
}

export interface ListMemosResponse {
	memos: Memo[];
	nextPageToken?: string;
}

export interface ListResourcesResponse {
	resources: Resource[];
	nextPageToken?: string;
}

export interface PingResponse {
	version?: string;
	instanceUrl?: string;
	needsSetup?: boolean;
}

/** Per-memo remote state we persist for change detection. */
export interface RemoteMemoState {
	name: MemoName;
	updated: string;           // ISO 8601, RFC 3339 from updateTime
	content: string;
	visibility: Visibility;
	state: MemoState;
	pinned: boolean;
	tags: string[];
	resources: Resource[];
}

/** Per-file local state we persist alongside .md (in frontmatter). */
export interface LocalMemoFrontmatter {
	memos: MemoName;
	created: string;
	updated: string;
	visibility: Visibility;
	state: MemoState;
	pinned: boolean;
	tags: string[];
	synced_at: string;
	local_change: boolean;
}