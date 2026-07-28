export class MemosApiError extends Error {
	constructor(
		message: string,
		public readonly status: number,
		public readonly body?: string,
		public readonly cause?: unknown,
	) {
		super(message);
		this.name = "MemosApiError";
	}
}

export function isRetryable(err: unknown): boolean {
	if (err instanceof MemosApiError) {
		// 408 timeout, 429 rate limit, 5xx server error
		return err.status === 408 || err.status === 429 || (err.status >= 500 && err.status < 600);
	}
	// network errors are retryable
	return err instanceof TypeError;
}

export async function withRetry<T>(
	fn: () => Promise<T>,
	opts: { maxAttempts?: number; delay?: number; label?: string } = {},
): Promise<T> {
	const max = opts.maxAttempts ?? 3;
	const base = opts.delay ?? 1000;
	const label = opts.label ?? "request";
	let lastErr: unknown;
	for (let attempt = 1; attempt <= max; attempt++) {
		try {
			return await fn();
		} catch (e) {
			lastErr = e;
			if (!isRetryable(e) || attempt === max) throw e;
			const wait = base * Math.pow(2, attempt - 1); // 1s, 2s, 4s
			console.warn(`[memos-bridge] ${label} failed (attempt ${attempt}/${max}), retrying in ${wait}ms:`, e);
			await new Promise((r) => setTimeout(r, wait));
		}
	}
	throw lastErr;
}