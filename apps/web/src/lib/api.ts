/** Typed client for the local backend (/v1). All API access goes through here. */

export interface HealthStatus {
  status: string;
  service: string;
  version: string;
  python: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    throw new ApiError(resp.status, body?.error?.code ?? "http_error", body?.error?.message ?? resp.statusText);
  }
  return resp.json() as Promise<T>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

export const api = {
  health: () => request<HealthStatus>("/v1/health"),

  listWorkflows: () =>
    request<{ workflows: string[] }>("/v1/workflows"),

  getWorkflow: (id: string) =>
    request<Record<string, unknown>>(`/v1/workflows/${encodeURIComponent(id)}`),

  saveWorkflow: (id: string, workflow: Record<string, unknown>) =>
    request<{ id: string; saved: boolean }>(`/v1/workflows/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(workflow),
    }),
};
