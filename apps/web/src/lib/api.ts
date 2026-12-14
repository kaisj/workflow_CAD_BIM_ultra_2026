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

export interface NodeDescriptorDto {
  type: string;
  name: string;
  description: string;
  category: string;
  security_class: string;
  inputs: unknown[];
  outputs: unknown[];
  parameters?: unknown[];
  mocked?: boolean;
}

export interface CadStatus {
  connected: boolean;
  cad_state: string;
  plugin_loaded: boolean;
  active_document: string;
  document_path: string;
  active_layer: string;
  selection_count: number;
  open_documents: unknown[];
  active_plugin_port: number;
  autocad_version: string;
  label?: string;
  instances: Array<{ port: number; label: string; is_selected: boolean }>;
  autocad_running: boolean;
  error: string;
}

export interface ExecutionJobStatus {
  job_id: string;
  status: "queued" | "running" | "success" | "error" | "cancelled" | "cancelling";
  node_states: Record<string, { state: string; preview?: string }>;
  results: Array<{
    node_id: string;
    node_type: string;
    state: string;
    outputs: Record<string, unknown>;
    error?: string | null;
    preview?: string | null;
  }>;
  logs: Array<{ level: string; message: string; node_id?: string | null }>;
  error?: string | null;
}

export const api = {
  health: () => request<HealthStatus>("/v1/health"),

  listNodes: (q = "") =>
    request<{ nodes: NodeDescriptorDto[] }>(`/v1/nodes${q ? `?q=${encodeURIComponent(q)}` : ""}`),

  connectors: () =>
    request<{ connectors: Array<{ id: string; available: boolean }> }>("/v1/connectors"),

  autocadStatus: (refresh = false) =>
    request<CadStatus>(`/v1/connectors/autocad/status${refresh ? "?refresh=1" : ""}`),

  selectCadInstance: (port: number | string) =>
    request<unknown>("/v1/connectors/autocad/select", {
      method: "POST",
      body: JSON.stringify({ port }),
    }),

  submitExecution: (workflow: Record<string, unknown>, mode: string) =>
    request<{ job_id: string; status: string }>("/v1/executions", {
      method: "POST",
      body: JSON.stringify({ workflow, mode }),
    }),

  getExecution: (jobId: string) =>
    request<ExecutionJobStatus>(`/v1/executions/${encodeURIComponent(jobId)}`),

  cancelExecution: (jobId: string) =>
    request<{ status: string }>(`/v1/executions/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    }),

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
