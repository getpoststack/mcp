/**
 * Lightweight API client for PostStack endpoints not yet covered by the SDK.
 * Uses the same auth and base URL as the SDK instance, and mirrors the SDK's
 * reliability behaviour — a per-request timeout, retries on transient failures,
 * a User-Agent, and errors that preserve the HTTP status — so tools backed by
 * this fallback aren't less robust than SDK-backed ones (an agent mid-turn
 * must not hang forever on a stalled connection).
 */

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;
const BASE_RETRY_DELAY_MS = 250;

/** Error thrown by the fallback client; preserves the HTTP status code. */
export class ApiClientError extends Error {
	constructor(
		public readonly statusCode: number,
		message: string,
	) {
		super(message);
		this.name = 'ApiClientError';
	}
}

function shouldRetryStatus(status: number): boolean {
	return status === 408 || status === 429 || status >= 500;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Full-jitter exponential backoff — pick uniformly in [0, delay). Mirrors the
 * SDK's jitter() (client.ts) so many MCP-backed agents retrying a shared
 * 429/5xx don't fire in lockstep and stampede an already-struggling endpoint.
 */
const jitter = (delayMs: number): number => Math.floor(Math.random() * delayMs);

export class ApiClient {
	constructor(
		private readonly apiKey: string,
		private readonly baseUrl: string,
		private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
		private readonly maxRetries: number = DEFAULT_MAX_RETRIES,
	) {}

	private get headers(): Record<string, string> {
		return {
			Authorization: `Bearer ${this.apiKey}`,
			'Content-Type': 'application/json',
			'User-Agent': 'PostStack-MCP/fallback',
		};
	}

	async get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
		const url = new URL(`${this.baseUrl}${path}`);
		if (params) {
			for (const [key, value] of Object.entries(params)) {
				if (value !== undefined) url.searchParams.set(key, String(value));
			}
		}
		return this.request<T>('GET', url.toString());
	}

	async post<T>(path: string, body?: unknown): Promise<T> {
		return this.request<T>(
			'POST',
			`${this.baseUrl}${path}`,
			body !== undefined ? JSON.stringify(body) : undefined,
		);
	}

	async patch<T>(path: string, body: unknown): Promise<T> {
		return this.request<T>('PATCH', `${this.baseUrl}${path}`, JSON.stringify(body));
	}

	async delete<T>(path: string): Promise<T> {
		return this.request<T>('DELETE', `${this.baseUrl}${path}`);
	}

	private async request<T>(method: string, url: string, body?: string): Promise<T> {
		let lastError: unknown;
		for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
			try {
				const init: RequestInit = {
					method,
					headers: this.headers,
					signal: AbortSignal.timeout(this.timeoutMs),
				};
				if (body !== undefined) init.body = body;
				const res = await fetch(url, init);

				if (!res.ok && shouldRetryStatus(res.status) && attempt < this.maxRetries) {
					await res.text().catch(() => undefined); // drain so the socket frees
					await sleep(jitter(BASE_RETRY_DELAY_MS * 2 ** attempt));
					continue;
				}
				if (!res.ok) {
					const err = (await res.json().catch(() => ({ error: res.statusText }))) as {
						error?: string;
					};
					throw new ApiClientError(res.status, err.error ?? `API error: ${res.status}`);
				}
				return res.json() as Promise<T>;
			} catch (error: unknown) {
				// A definitive HTTP error (4xx/non-retryable) — surface immediately.
				if (error instanceof ApiClientError) throw error;
				// Network error or timeout — retry if budget remains.
				lastError = error;
				if (attempt < this.maxRetries) {
					await sleep(jitter(BASE_RETRY_DELAY_MS * 2 ** attempt));
					continue;
				}
				throw error;
			}
		}
		throw lastError;
	}
}
