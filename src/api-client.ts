/**
 * Lightweight API client for PostStack endpoints not yet covered by the SDK.
 * Uses the same auth and base URL as the SDK instance.
 */
export class ApiClient {
	constructor(
		private readonly apiKey: string,
		private readonly baseUrl: string,
	) {}

	private get headers(): Record<string, string> {
		return {
			Authorization: `Bearer ${this.apiKey}`,
			'Content-Type': 'application/json',
		};
	}

	async get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
		const url = new URL(`${this.baseUrl}${path}`);
		if (params) {
			for (const [key, value] of Object.entries(params)) {
				if (value !== undefined) url.searchParams.set(key, String(value));
			}
		}
		const res = await fetch(url.toString(), { headers: this.headers });
		return this.handle<T>(res);
	}

	async post<T>(path: string, body?: unknown): Promise<T> {
		const init: RequestInit = {
			method: 'POST',
			headers: this.headers,
		};
		if (body !== undefined) init.body = JSON.stringify(body);
		const res = await fetch(`${this.baseUrl}${path}`, init);
		return this.handle<T>(res);
	}

	async patch<T>(path: string, body: unknown): Promise<T> {
		const res = await fetch(`${this.baseUrl}${path}`, {
			method: 'PATCH',
			headers: this.headers,
			body: JSON.stringify(body),
		});
		return this.handle<T>(res);
	}

	async delete<T>(path: string): Promise<T> {
		const res = await fetch(`${this.baseUrl}${path}`, {
			method: 'DELETE',
			headers: this.headers,
		});
		return this.handle<T>(res);
	}

	private async handle<T>(res: Response): Promise<T> {
		if (!res.ok) {
			const error = (await res.json().catch(() => ({ error: res.statusText }))) as {
				error?: string;
			};
			throw new Error(error.error ?? `API error: ${res.status}`);
		}
		return res.json() as Promise<T>;
	}
}
