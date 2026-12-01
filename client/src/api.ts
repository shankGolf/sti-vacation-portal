export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { credentials: "include", ...init, headers });
  const text = await response.text();
  const data = text ? (JSON.parse(text) as { error?: string; details?: unknown }) : null;
  if (!response.ok) {
    if (
      response.status === 401 &&
      !path.startsWith("/api/auth/me") &&
      !path.includes("/decisions/") &&
      !window.location.pathname.startsWith("/login") &&
      !window.location.pathname.startsWith("/decide")
    ) {
      window.location.href = "/login";
    }
    throw new ApiError(data?.error || "Request failed.", response.status, data?.details);
  }
  return data as T;
}
