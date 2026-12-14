import { create } from "zustand";
import { useWorkflowStore } from "./workflowStore";
import { NODE_CATALOG_BY_TYPE } from "../lib/nodeCatalog";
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
  mode: ExecutionMode;
  logs: LogEntry[];
  run: (mode?: ExecutionMode) => Promise<void>;
  stop: () => void;
  clearLogs: () => void;
  push: (level: LogEntry["level"], message: string, nodeId?: string) => void;
}

let cancelRequested = false;

/**
 * Phase 1 execution: topological-order simulation.
 * All nodes in the seed catalog are `mocked` — results are labelled
 * simulation and nothing touches AutoCAD. The real engine arrives in
 * Phase 2 (Python) behind the same store contract.
 */
export const useExecutionStore = create<ExecutionState_>((set, get) => ({
  running: false,
  mode: "simulation",
  logs: [],

  run: async (mode) => {
    const wf = useWorkflowStore.getState();
    if (wf.nodes.length === 0) {
      get().push("warning", "Workflow is empty — nothing to execute.");
      return;
    }
    const execMode: ExecutionMode = mode ?? get().mode;
    cancelRequested = false;
    set({ running: true, mode: execMode });
    get().push("info", `Execution started (${execMode})`);

    // Kahn's algorithm over the DAG
    const indegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    for (const n of wf.nodes) {
      indegree.set(n.id, 0);
      adj.set(n.id, []);
    }
    for (const e of wf.edges) {
      adj.get(e.source)?.push(e.target);
      indegree.set(e.target, (indegree.get(e.target) ?? 0) + 1);
    }
    const queue = wf.nodes.filter((n) => indegree.get(n.id) === 0).map((n) => n.id);
    const order: string[] = [];
    while (queue.length) {
      const id = queue.shift()!;
      order.push(id);
      for (const t of adj.get(id) ?? []) {
        indegree.set(t, indegree.get(t)! - 1);
        if (indegree.get(t) === 0) queue.push(t);
      }
    }
    if (order.length !== wf.nodes.length) {
      get().push("error", "Workflow graph contains a cycle — execution aborted.");
      set({ running: false });
      return;
    }

    const nodeById = new Map(wf.nodes.map((n) => [n.id, n]));
    for (const id of order) {
      if (cancelRequested) break;
      const node = nodeById.get(id)!;
      const desc = NODE_CATALOG_BY_TYPE.get(node.data.nodeType);
      wf.setNodeState(id, "running");
      await new Promise((r) => setTimeout(r, 120)); // simulated latency
      if (cancelRequested) {
        wf.setNodeState(id, "cancelled");
        break;
      }
      const state: ExecutionState = desc?.mocked ? "warning" : "success";
      wf.setNodeState(
        id,
        state,
        desc?.mocked ? "simulation" : "ok"
      );
      get().push(
        desc?.mocked ? "warning" : "success",
        `${desc?.name ?? node.data.nodeType}: ${desc?.mocked ? "simulated (no backend)" : "done"}`,
        id
      );
    }
    get().push("info", cancelRequested ? "Execution cancelled." : "Execution finished.");
    set({ running: false });
  },

  stop: () => {
    cancelRequested = true;
  },

  clearLogs: () => set({ logs: [] }),

  push: (level, message, nodeId) => {
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      level,
      message,
      nodeId,
      ts: Date.now(),
    };
    set({ logs: [...get().logs.slice(-499), entry] });
  },
}));
