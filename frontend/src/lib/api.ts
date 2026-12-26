import type { ApiErrorPayload, HealthResponse } from "@/types/api";

const RAW_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "");

export class ApiRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
  }
}

export function getApiBaseUrl(): string {
  return RAW_BASE_URL || "(Vite proxy /api)";
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 8000, headers, ...fetchOptions } = options;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = RAW_BASE_URL ? `${RAW_BASE_URL}${normalizedPath}` : normalizedPath;

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...headers,
      },
    });

    if (!response.ok) {
      let message = `Request failed with status ${response.status}`;
      try {
        const body = (await response.json()) as ApiErrorPayload;
        if (body.detail) {
          message = body.detail;
        }
      } catch {
        // Ignore non-JSON error bodies
      }
      throw new ApiRequestError(message, response.status);
    }

    return (await response.json()) as T;
  } catch (err: unknown) {
    if (err instanceof ApiRequestError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiRequestError("Request timed out while contacting the backend API.", 408);
    }
    throw new ApiRequestError(
      err instanceof Error ? err.message : "Unable to reach the backend API.",
      0,
    );
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function fetchHealthStatus(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/api/v1/health");
}
