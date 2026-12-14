import { create } from "zustand";
import { api } from "../lib/api";
import { NODE_CATALOG_BY_TYPE } from "../lib/nodeCatalog";
import { useCatalogStore } from "./catalogStore";
import { useWorkflowStore } from "./workflowStore";
import type { ExecutionMode, ExecutionState } from "../lib/types";

export interface LogEntry {
  id: string;
  level: "info" | "success" | "warning" | "error";
  message: string;
  nodeId?: string;
  ts: number;
}

interface ExecutionState_ {
  running: boolean;
  jobId: string | null;
  mode: ExecutionMode;
  logs: LogEntry[];
  run: (mode?: ExecutionMode) => Promise<void>;
  stop: () => Promise<void>;
  clearLogs: () => void;
  push: (level: LogEntry["level"], message: string, nodeId?: string) => void;
}

const TERMINAL = new Set(["success", "error", "cancelled"]);
let pollTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Real execution: submits the workflow to the Python engine
 * (POST /v1/executions) and polls job status. Node states and outputs
 * are authoritative from the backend — nothing is simulated client-side.
 */
export const useExecutionStore = create<ExecutionState_>((set, get) => ({
  running: false,
  jobId: null,
  mode: "simulation",
  logs: [],

  run: async (mode) => {
    const wf = useWorkflowStore.getState();
    if (wf.nodes.length === 0) {
      get().push("warning", "Workflow is empty — nothing to execute.");
      return;
    }
    const execMode: ExecutionMode = mode ?? get().mode;
    set({ running: true });
    get().push("info", `Submitting execution to engine (${execMode})…`);

    try {
      const { job_id } = await api.submitExecution(wf.toWorkflowJson(), execMode);
      set({ jobId: job_id });
      get().push("info", `Job ${job_id} started`);
      startPolling(job_id, get, set);
    } catch (err) {
      set({ running: false });
      get().push("error", `Backend unreachable: ${(err as Error).message}`);
    }
  },

  stop: async () => {
    const jobId = get().jobId;
    if (jobId) {
      try {
        await api.cancelExecution(jobId);
        get().push("warning", `Cancellation requested for job ${jobId}`);
      } catch {
        /* job may already be finished */
      }
    }
    if (pollTimer) clearInterval(pollTimer);
    set({ running: false });
  },

  clearLogs: () => set({ logs: [] }),

  push: (level, message, nodeId) => {
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      level, message, nodeId, ts: Date.now(),
    };
    set({ logs: [...get().logs.slice(-499), entry] });
  },
}));

function startPolling(
  jobId: string,
  get: () => ExecutionState_,
  set: (p: Partial<ExecutionState_>) => void
) {
  if (pollTimer) clearInterval(pollTimer);
  const seenStates = new Map<string, string>();
  const seenLogs = new Set<string>();

  pollTimer = setInterval(async () => {
    try {
      const job = await api.getExecution(jobId);

      // node states → workflow store
      for (const [nodeId, ns] of Object.entries(job.node_states ?? {})) {
        if (seenStates.get(nodeId) !== ns.state) {
          seenStates.set(nodeId, ns.state);
          useWorkflowStore.getState().setNodeState(
            nodeId,
            ns.state as ExecutionState,
            ns.preview ?? undefined
          );
          const desc =
            useCatalogStore.getState().byType.get(
              useWorkflowStore.getState().nodes.find((n) => n.id === nodeId)?.data.nodeType ?? ""
            ) ?? NODE_CATALOG_BY_TYPE.get(
              useWorkflowStore.getState().nodes.find((n) => n.id === nodeId)?.data.nodeType ?? ""
            );
          if (ns.state === "error") {
            get().push("error", `${desc?.name ?? nodeId}: failed`, nodeId);
          } else if (ns.state === "success") {
            get().push("success", `${desc?.name ?? nodeId}: done`, nodeId);
          }
        }
      }

      // backend logs not already mirrored via node_state
      for (const l of job.logs ?? []) {
        const key = `${l.node_id ?? ""}|${l.message}|${l.level}`;
        if (!seenLogs.has(key)) {
          seenLogs.add(key);
          get().push(
            (l.level as LogEntry["level"]) ?? "info",
            l.message,
            l.node_id ?? undefined
          );
        }
      }

      // final results → previews
      for (const r of job.results ?? []) {
        if (r.preview && TERMINAL.has(r.state)) {
          useWorkflowStore.getState().setNodeState(r.node_id, r.state as ExecutionState, r.preview);
        }
      }

      if (TERMINAL.has(job.status)) {
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = null;
        set({ running: false, jobId: job.status === "success" ? jobId : get().jobId });
        if (job.status === "success") {
          get().push("success", `Execution ${jobId} finished`);
        } else if (job.status === "cancelled") {
          get().push("warning", `Execution ${jobId} cancelled`);
        } else {
          get().push("error", `Execution ${jobId} failed: ${job.error ?? "unknown error"}`);
        }
      }
    } catch {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
      set({ running: false });
      get().push("error", "Lost contact with backend while polling job");
    }
  }, 500);
}
