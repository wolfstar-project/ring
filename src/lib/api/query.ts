import type { ApiRequest } from "@wolfstar/plugin-api";

/// Reads one query parameter of a request. A parameter sent more than once
/// answers its first value, and an absent one answers `null`.
export function readQuery(request: ApiRequest, name: string): string | null {
	const value = request.query[name];
	if (Array.isArray(value)) return value[0] ?? null;
	return value ?? null;
}
