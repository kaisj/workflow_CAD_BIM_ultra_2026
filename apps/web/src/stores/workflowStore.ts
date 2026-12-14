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
}

export type KjlNode = Node<KjlNodeData>;

interface WorkflowState {
  workflowId: string;
  workflowName: string;
  nodes: KjlNode[];
  edges: Edge[];
  selectedNodeId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  _undo: { nodes: KjlNode[]; edges: Edge[] }[];
  _redo: { nodes: KjlNode[]; edges: Edge[] }[];

  onNodesChange: (changes: NodeChange<KjlNode>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (conn: Connection) => void;
  addNode: (nodeType: string, position: { x: number; y: number }) => void;
  removeNode: (nodeId: string) => void;
  selectNode: (id: string | null) => void;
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

    addNode: (nodeType, position) => {
      const desc = useCatalogStore.getState().byType.get(nodeType);
      if (!desc) return;
      pushHistory();
      const id = `${nodeType.replace(/[^a-z0-9]+/gi, "_")}_${Date.now().toString(36)}`;
      const node: KjlNode = {
        id,
        type: "kjlNode",
        position,
        data: {
          nodeType,
          label: desc.name,
          state: "idle",
        },
      };
      set({ nodes: [...get().nodes, node] });
    },

    removeNode: (nodeId) => {
      pushHistory();
      set({
        nodes: get().nodes.filter((n) => n.id !== nodeId),
        edges: get().edges.filter(
          (e) => e.source !== nodeId && e.target !== nodeId
        ),
        selectedNodeId: get().selectedNodeId === nodeId ? null : get().selectedNodeId,
      });
    },

    selectNode: (id) => set({ selectedNodeId: id }),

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
              parameters: n.parameters,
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
