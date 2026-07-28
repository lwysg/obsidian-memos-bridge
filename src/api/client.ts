import { requestUrl, RequestUrlParam } from "obsidian";
import {
	Memo,
	MemoName,
	Resource,
	User,
	Visibility,
	MemoState,
	ListMemosResponse,
	ListResourcesResponse,
	PingResponse,
} from "./types";
import { MemosApiError, withRetry } from "./errors";

/**
 * Pure-REST client for usememos. Uses Obsidian's `requestUrl` which bypasses
 * browser CORS (Electron under the hood), so we don't need a proxy.
 *
 * Verified wire format against memos 0.22.x / 0.24.x / 0.25.x / 0.29.x.
 * IMPORTANT: create/patch memos take a FLAT body, NOT nested under `memo: {...}`
 * even though the .proto says so. The server silently drops nested content.
 */
export class MemosClient {
	private baseUrl: string;
	private token: string;

	constructor(baseUrl: string, token: string = "") {
		this.baseUrl = baseUrl.replace(/\/+$/, "");
		this.token = token;
	}

	setToken(token: string): void {
		this.token = token;
	}

	getToken(): string {
		return this.token;
	}

	/** Send a JSON request and parse the JSON response. */
	private async req<T>(
		method: "GET" | "POST" | "PATCH" | "DELETE",
		path: string,
		body?: any,
		query?: Record<string, string | number | undefined>,
		extraHeaders?: Record<string, string>,
	): Promise<T> {
		const qs = query
			? "?" +
				Object.entries(query)
					.filter(([_, v]) => v !== undefined && v !== "")
					.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
					.join("&")
			: "";

		const headers: Record<string, string> = {
			Accept: "application/json",
			...(extraHeaders || {}),
		};
		if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
		if (body !== undefined) headers["Content-Type"] = "application/json";

		const url = `${this.baseUrl}${path}${qs}`;
		const params: RequestUrlParam = {
			url,
			method,
			headers,
			throw: false,
		};
		if (body !== undefined) {
			params.body = JSON.stringify(body);
		}

		const resp = await requestUrl(params);

		// 204 No Content
		if (resp.status === 204) return undefined as unknown as T;

		const text = resp.text ?? "";
		if (resp.status < 200 || resp.status >= 300) {
			throw new MemosApiError(
				`memos ${method} ${path} -> ${resp.status}`,
				resp.status,
				text.slice(0, 500),
			);
		}
		if (!text) return undefined as unknown as T;
		try {
			return JSON.parse(text) as T;
		} catch (e) {
			throw new MemosApiError(
				`memos ${method} ${path} returned non-JSON`,
				resp.status,
				text.slice(0, 500),
				e,
			);
		}
	}

	// -------------------- auth --------------------

	/** Username/password signin. Returns the access token. */
	async signin(username: string, password: string): Promise<{ token: string; user: User }> {
		const resp = await this.req<{ user: User; accessToken?: string; access_token?: string }>(
			"POST",
			"/api/v1/auth/signin",
			{ username, password },
		);
		const tok = resp.accessToken || resp.access_token;
		if (!tok) throw new MemosApiError("signin returned no token", 401);
		return { token: tok, user: resp.user };
	}

	async me(): Promise<User> {
		const r = await this.req<{ user?: User } | User>("GET", "/api/v1/auth/me");
		const u = (r as any).user ?? (r as User);
		return u;
	}

	async ping(): Promise<PingResponse> {
		return this.req<PingResponse>("GET", "/api/v1/ping");
	}

	// -------------------- memos --------------------

	async listMemos(opts: {
		pageSize?: number;
		pageToken?: string;
		filter?: string;
		orderBy?: string;
	} = {}): Promise<ListMemosResponse> {
		return withRetry(
			() =>
				this.req<ListMemosResponse>("GET", "/api/v1/memos", undefined, {
					pageSize: opts.pageSize ?? 100,
					pageToken: opts.pageToken,
					filter: opts.filter,
					orderBy: opts.orderBy,
				}),
			{ label: "listMemos" },
		);
	}

	async getMemo(name: MemoName): Promise<Memo> {
		return withRetry(() => this.req<Memo>("GET", `/api/v1/${name}`), { label: "getMemo" });
	}

	async createMemo(input: {
		content: string;
		visibility?: Visibility;
		state?: MemoState;
		pinned?: boolean;
		tags?: string[];
	}): Promise<Memo> {
		return withRetry(
			() =>
				this.req<Memo>("POST", "/api/v1/memos", {
					content: input.content,
					visibility: input.visibility || "PRIVATE",
					state: input.state || "NORMAL",
					pinned: !!input.pinned,
				}),
			{ label: "createMemo" },
		);
	}

	async patchMemo(
		name: MemoName,
		input: {
			content?: string;
			visibility?: Visibility;
			state?: MemoState;
			pinned?: boolean;
		},
	): Promise<Memo> {
		return withRetry(
			() =>
				this.req<Memo>("PATCH", `/api/v1/${name}`, {
					name,
					content: input.content,
					visibility: input.visibility,
					state: input.state,
					pinned: input.pinned,
				}),
			{ label: "patchMemo" },
		);
	}

	async deleteMemo(name: MemoName, force = false): Promise<void> {
		await withRetry(
			() => this.req<void>("DELETE", `/api/v1/${name}`, undefined, { force: force ? "true" : undefined }),
			{ label: "deleteMemo" },
		);
	}

	async archiveMemo(name: MemoName, archived = true): Promise<Memo> {
		return this.patchMemo(name, { state: archived ? "ARCHIVED" : "NORMAL" });
	}

	// -------------------- resources --------------------

	async listResources(opts: { pageSize?: number; pageToken?: string } = {}): Promise<ListResourcesResponse> {
		return withRetry(
			() =>
				this.req<ListResourcesResponse>("GET", "/api/v1/resources", undefined, {
					pageSize: opts.pageSize ?? 100,
					pageToken: opts.pageToken,
				}),
			{ label: "listResources" },
		);
	}

	async getResourceBinary(name: string): Promise<ArrayBuffer> {
		const url = `${this.baseUrl}/api/v1/${name}/binary`;
		const resp = await requestUrl({
			url,
			method: "GET",
			headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
			throw: false,
		});
		if (resp.status < 200 || resp.status >= 300) {
			throw new MemosApiError(
				`getResourceBinary ${name} -> ${resp.status}`,
				resp.status,
				resp.text?.slice(0, 200),
			);
		}
		return resp.arrayBuffer;
	}

	async createResource(input: {
		filename: string;
		content: ArrayBuffer | Uint8Array;
		type: string;
		externalLink?: string;
	}): Promise<Resource> {
		const bytes = input.content instanceof Uint8Array ? input.content : new Uint8Array(input.content);
		const b64 = bytesToBase64(bytes);
		return withRetry(
			() =>
				this.req<Resource>("POST", "/api/v1/resources", {
					filename: input.filename,
					type: input.type,
					content: b64,
					externalLink: input.externalLink,
				}),
			{ label: "createResource" },
		);
	}
}

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function bytesToBase64(bytes: Uint8Array): string {
	let out = "";
	const len = bytes.length;
	let i = 0;
	for (; i < len; i += 3) {
		const b1 = bytes[i];
		const b2 = i + 1 < len ? bytes[i + 1] : 0;
		const b3 = i + 2 < len ? bytes[i + 2] : 0;
		out += B64_ALPHABET[b1 >> 2];
		out += B64_ALPHABET[((b1 & 3) << 4) | (b2 >> 4)];
		out += i + 1 < len ? B64_ALPHABET[((b2 & 15) << 2) | (b3 >> 6)] : "=";
		out += i + 2 < len ? B64_ALPHABET[b3 & 63] : "=";
	}
	return out;
}