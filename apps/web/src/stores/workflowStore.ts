import { create } from "zustand";
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { useCatalogStore } from "./catalogStore";
import type { ExecutionState } from "../lib/types";

export interface KjlNodeData extends Record<string, unknown> {
  nodeType: string;
  label: string;
  state: ExecutionState;
  preview?: string;
  disabled?: boolean;
  onError?: "stop" | "continue";
  parameters?: Record<string, unknown>;
}

export type KjlNode = Node<KjlNodeData>;

interface WorkflowState {
  workflowId: string;
  workflowName: string;
  nodes: KjlNode[];
  edges: Edge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  _undo: { nodes: KjlNode[]; edges: Edge[] }[];
  _redo: { nodes: KjlNode[]; edges: Edge[] }[];

  onNodesChange: (changes: NodeChange<KjlNode>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (conn: Connection) => void;
  addNode: (nodeType: string, position: { x: number; y: number }) => void;
  addNodeAt: (nodeType: string, position: { x: number; y: number }) => string | null;
  quickAddAfter: (sourceId: string, sourceHandle: string, targetType: string) => void;
  updateNodeParams: (nodeId: string, parameters: Record<string, unknown>) => void;
  updateNode: (nodeId: string, patch: Partial<KjlNodeData>) => void;
  toggleDisabled: (nodeId: string) => void;
  autoLayout: () => void;
  removeNode: (nodeId: string) => void;
  selectNode: (id: string | null) => void;
  selectEdge: (id: string | null) => void;
  removeEdge: (edgeId: string) => void;
  setNodeState: (nodeId: string, state: ExecutionState, preview?: string) => void;
  undo: () => void;
  redo: () => void;
  toWorkflowJson: () => Record<string, unknown>;
  loadWorkflowJson: (wf: Record<string, unknown>) => void;
}

const HISTORY_LIMIT = 60;

function snapshot(nodes: KjlNode[], edges: Edge[]) {
  return {
    nodes: structuredClone(nodes),
    edges: structuredClone(edges),
  };
}

export const useWorkflowStore = create<WorkflowState>((set, get) => {
  const pushHistory = () => {
    const { nodes, edges, _undo } = get();
    const undo = [..._undo, snapshot(nodes, edges)].slice(-HISTORY_LIMIT);
    set({ _undo: undo, _redo: [], canUndo: undo.length > 0, canRedo: false });
  };

  return {
    workflowId: "untitled",
    workflowName: "Untitled workflow",
    nodes: [],
    edges: [],
    selectedNodeId: null,
    selectedEdgeId: null,
    canUndo: false,
    canRedo: false,
    _undo: [],
    _redo: [],

    onNodesChange: (changes) => {
      set({ nodes: applyNodeChanges(changes, get().nodes) });
    },

    onEdgesChange: (changes) => {
      set({ edges: applyEdgeChanges(changes, get().edges) });
    },

    onConnect: (conn) => {
      pushHistory();
      set({ edges: addEdge({ ...conn, animated: false }, get().edges) });
    },

    addNodeAt: (nodeType, position) => {
      const desc = useCatalogStore.getState().byType.get(nodeType);
      if (!desc) return null;
      pushHistory();
      const id = `${nodeType.replace(/[^a-z0-9]+/gi, "_")}_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
      const node: KjlNode = {
        id,
        type: "kjlNode",
        position,
        data: {
          nodeType,
          label: desc.name,
          state: "idle",
          parameters: {},
        },
      };
      set({ nodes: [...get().nodes, node] });
      return id;
    },

    addNode: (nodeType, position) => {
      get().addNodeAt(nodeType, position);
    },

    quickAddAfter: (sourceId, sourceHandle, targetType) => {
      const { nodes, edges } = get();
      const source = nodes.find((n) => n.id === sourceId);
      const desc = useCatalogStore.getState().byType.get(targetType);
      if (!source || !desc) return;
      // Prefer the first required input, else the first input port.
      const targetPort =
        desc.inputs.find((p) => p.required)?.name ?? desc.inputs[0]?.name;
      if (!targetPort) return;
      // Offset below-right of the source, nudged down per existing sibling.
      const siblings = edges.filter((e) => e.source === sourceId).length;
      const newId = get().addNodeAt(targetType, {
        x: source.position.x + 300,
        y: source.position.y + siblings * 60 + 40,
      });
      if (!newId) return;
      get().onConnect({
        source: sourceId,
        sourceHandle,
        target: newId,
        targetHandle: targetPort,
      });
    },

    updateNode: (nodeId, patch) =>
      set({
        nodes: get().nodes.map((n) =>
          n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
        ),
      }),

    updateNodeParams: (nodeId, parameters) =>
      set({
        nodes: get().nodes.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, parameters: { ...n.data.parameters, ...parameters } } }
            : n
        ),
      }),

    toggleDisabled: (nodeId) =>
      set({
        nodes: get().nodes.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, disabled: !n.data.disabled } }
            : n
        ),
      }),

    autoLayout: () => {
      const { nodes, edges } = get();
      if (!nodes.length) return;
      pushHistory();
      const adj = new Map<string, string[]>();
      const indeg = new Map<string, number>();
      const depth = new Map<string, number>();
      nodes.forEach((n) => {
        adj.set(n.id, []);
        indeg.set(n.id, 0);
        depth.set(n.id, 0);
      });
      edges.forEach((e) => {
        adj.get(e.source)?.push(e.target);
        indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
      });
      // Kahn topo; depth = longest path from a source.
      const queue = nodes.filter((n) => !indeg.get(n.id)).map((n) => n.id);
      const din = new Map(indeg);
      const seen = new Set<string>();
      while (queue.length) {
        const id = queue.shift()!;
        seen.add(id);
        for (const t of adj.get(id) ?? []) {
          depth.set(t, Math.max(depth.get(t) ?? 0, (depth.get(id) ?? 0) + 1));
          const d = (din.get(t) ?? 1) - 1;
          din.set(t, d);
          if (d === 0) queue.push(t);
        }
      }
      // Cyclic leftovers keep depth 0 but are pushed to the last column.
      const maxDepth = Math.max(0, ...nodes.map((n) => depth.get(n.id) ?? 0));
      nodes.forEach((n) => {
        if (!seen.has(n.id)) depth.set(n.id, maxDepth + 1);
      });
      const byDepth = new Map<number, KjlNode[]>();
      nodes.forEach((n) => {
        const d = depth.get(n.id) ?? 0;
        const col = byDepth.get(d) ?? [];
        col.push(n);
        byDepth.set(d, col);
      });
      const positioned = nodes.map((n) => {
        const col = byDepth.get(depth.get(n.id) ?? 0)!;
        const idx = col.indexOf(n);
        return {
          ...n,
          position: { x: (depth.get(n.id) ?? 0) * 360, y: idx * 180 - ((col.length - 1) * 180) / 2 },
        };
      });
      set({ nodes: positioned });
    },

    removeNode: (nodeId) => {
      pushHistory();
      set({
        nodes: get().nodes.filter((n) => n.id !== nodeId),
        edges: get().edges.filter(
          (e) => e.source !== nodeId && e.target !== nodeId
        ),
        selectedNodeId:
          get().selectedNodeId === nodeId ? null : get().selectedNodeId,
        selectedEdgeId: get().selectedEdgeId?.includes(nodeId) ? null : get().selectedEdgeId,
      });
    },

    selectNode: (id) => set({ selectedNodeId: id, selectedEdgeId: id ? null : get().selectedEdgeId }),

    selectEdge: (id) => set({ selectedEdgeId: id, selectedNodeId: id ? null : get().selectedNodeId }),

    removeEdge: (edgeId) => {
      pushHistory();
      set({
        edges: get().edges.filter((e) => e.id !== edgeId),
        selectedEdgeId: get().selectedEdgeId === edgeId ? null : get().selectedEdgeId,
      });
    },

    setNodeState: (nodeId, state, preview) =>
      set({
        nodes: get().nodes.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, state, preview: preview ?? n.data.preview } }
            : n
        ),
      }),

    undo: () => {
      const { _undo, nodes, edges } = get();
      if (!_undo.length) return;
      const prev = _undo[_undo.length - 1];
      set({
        _undo: _undo.slice(0, -1),
        _redo: [...get()._redo, snapshot(nodes, edges)],
        nodes: prev.nodes,
        edges: prev.edges,
        canUndo: _undo.length - 1 > 0,
        canRedo: true,
      });
    },

    redo: () => {
      const { _redo, nodes, edges } = get();
      if (!_redo.length) return;
      const next = _redo[_redo.length - 1];
      set({
        _redo: _redo.slice(0, -1),
        _undo: [...get()._undo, snapshot(nodes, edges)],
        nodes: next.nodes,
        edges: next.edges,
        canUndo: true,
        canRedo: _redo.length - 1 > 0,
      });
    },

    toWorkflowJson: () => {
      const { workflowId, workflowName, nodes, edges } = get();
      return {
        id: workflowId,
        name: workflowName,
        format_version: "1.0",
        nodes: nodes.map((n) => ({
          node_id: n.id,
          type: n.data.nodeType,
          label: n.data.label,
          position: n.position,
          state: n.data.state,
          disabled: !!n.data.disabled,
          on_error: n.data.onError ?? "stop",
          parameters: n.data.parameters ?? {},
        })),
        connections: edges.map((e) => ({
          id: e.id,
          source: { node_id: e.source, port: e.sourceHandle ?? "out" },
          target: { node_id: e.target, port: e.targetHandle ?? "in" },
        })),
      };
    },

    loadWorkflowJson: (wf) => {
      const rawNodes = (wf.nodes as Array<Record<string, unknown>>) ?? [];
      const rawConns = (wf.connections as Array<Record<string, unknown>>) ?? [];
      pushHistory();
      set({
        workflowId: (wf.id as string) ?? "untitled",
        workflowName: (wf.name as string) ?? "Untitled workflow",
        nodes: rawNodes.map((n) => {
          const nodeType = (n.type as string) ?? "unknown";
          const desc = useCatalogStore.getState().byType.get(nodeType);
          const pos = (n.position as { x: number; y: number }) ?? { x: 0, y: 0 };
          return {
            id: n.node_id as string,
            type: "kjlNode",
            position: pos,
            data: {
              nodeType,
              label: (n.label as string) ?? desc?.name ?? nodeType,
              state: (n.state as ExecutionState) ?? "idle",
              disabled: !!n.disabled,
              onError: (n.on_error as "stop" | "continue") ?? "stop",
              parameters: (n.parameters as Record<string, unknown>) ?? {},
            },
          };
        }),
        edges: rawConns.map((c) => {
          const src = c.source as { node_id: string; port: string };
          const tgt = c.target as { node_id: string; port: string };
          return {
            id: c.id as string,
            source: src.node_id,
            target: tgt.node_id,
            sourceHandle: src.port,
            targetHandle: tgt.port,
          };
        }),
      });
    },
  };
});
