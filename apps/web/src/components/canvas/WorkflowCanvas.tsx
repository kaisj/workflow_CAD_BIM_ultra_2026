import { useCallback, useMemo } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type IsValidConnection,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize, Network, Waypoints } from "lucide-react";
import KjlNode from "./KjlNode";
import { useCatalogStore } from "../../stores/catalogStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkflowStore } from "../../stores/workflowStore";
import type { ExecutionState } from "../../lib/types";

const nodeTypes: NodeTypes = { kjlNode: KjlNode };

type EdgeVisual = "idle" | "active" | "success" | "error" | "skipped";

const EDGE_COLORS: Record<EdgeVisual, string> = {
  idle: "#6e7681",
  active: "#4f8cff",
  success: "#3fb96f",
  error: "#e5534b",
  skipped: "#6e7681",
};

function deriveEdgeVisual(
  sourceState: ExecutionState | undefined,
  targetState: ExecutionState | undefined
): EdgeVisual {
  const states = [sourceState, targetState].filter(Boolean) as ExecutionState[];
  if (states.includes("running")) return "active";
  if (states.includes("error") || states.includes("cancelled")) return "error";
  if (states.includes("warning")) return "active";
  if (states.includes("skipped")) return "skipped";
  if (states.includes("success")) return "success";
  return "idle";
}

function CanvasInner() {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const onNodesChange = useWorkflowStore((s) => s.onNodesChange);
  const onEdgesChange = useWorkflowStore((s) => s.onEdgesChange);
  const onConnect = useWorkflowStore((s) => s.onConnect);
  const selectNode = useWorkflowStore((s) => s.selectNode);
  const selectEdge = useWorkflowStore((s) => s.selectEdge);
  const selectedEdgeId = useWorkflowStore((s) => s.selectedEdgeId);
  const addNodeAt = useWorkflowStore((s) => s.addNodeAt);
  const autoLayout = useWorkflowStore((s) => s.autoLayout);

  const routingMode = useUiStore((s) => s.routingMode);
  const setRoutingMode = useUiStore((s) => s.setRoutingMode);

  const { screenToFlowPosition, fitView } = useReactFlow();

  const onNodeClick = useCallback(
    (_: unknown, node: { id: string }) => selectNode(node.id),
    [selectNode]
  );
  const onEdgeClick = useCallback(
    (_: unknown, edge: Edge) => selectEdge(edge.id),
    [selectEdge]
  );
  const onPaneClick = useCallback(() => {
    selectNode(null);
    selectEdge(null);
  }, [selectNode, selectEdge]);

  const isValidConnection: IsValidConnection = useCallback(
    (conn: Connection | Edge) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return false;
      const { edges: currentEdges, nodes: currentNodes } = useWorkflowStore.getState();
      // No duplicate wires between the same port pair.
      const dup = currentEdges.some(
        (e) =>
          e.source === conn.source &&
          e.target === conn.target &&
          (e.sourceHandle ?? "out") === (conn.sourceHandle ?? "out") &&
          (e.targetHandle ?? "in") === (conn.targetHandle ?? "in")
      );
      if (dup) return false;
      // Do not wire into a disabled node.
      const target = currentNodes.find((n) => n.id === conn.target);
      if (target?.data.disabled) return false;
      return true;
    },
    []
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const type = e.dataTransfer.getData("application/kjl-node-type");
      if (!type || !useCatalogStore.getState().byType.has(type)) return;
      const position = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      addNodeAt(type, { x: position.x - 124, y: position.y - 30 });
    },
    [addNodeAt, screenToFlowPosition]
  );

  const styledEdges = useMemo<Edge[]>(() => {
    const stateById = new Map(nodes.map((n) => [n.id, n.data.state as ExecutionState | undefined]));
    return edges.map((e) => {
      const visual = deriveEdgeVisual(stateById.get(e.source), stateById.get(e.target));
      const isSelected = e.id === selectedEdgeId;
      return {
        ...e,
        type: routingMode === "orthogonal" ? "step" : "default",
        animated: visual === "active",
        selected: isSelected,
        style: {
          stroke: isSelected ? "#4f8cff" : EDGE_COLORS[visual],
          strokeWidth: isSelected ? 2.5 : 1.5,
          strokeDasharray: visual === "skipped" ? "6 4" : undefined,
          opacity: visual === "idle" ? 0.75 : 1,
        },
      };
    });
  }, [edges, nodes, routingMode, selectedEdgeId]);

  const proOptions = useMemo(() => ({ hideAttribution: true }), []);

  return (
    <div className="relative h-full w-full bg-canvas" onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
      <ReactFlow
        nodes={nodes}
        edges={styledEdges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        onNodeClick={onNodeClick}
        onEdgeClick={onEdgeClick}
        onPaneClick={onPaneClick}
        fitView
        proOptions={proOptions}
        colorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
        <Controls position="bottom-left" />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(n) =>
            n.data?.disabled
              ? "#6e7681"
              : n.data?.state === "error"
                ? "#e5534b"
                : n.data?.state === "success"
                  ? "#3fb96f"
                  : "#4f8cff"
          }
        />
        <Panel position="bottom-center">
          <div className="flex items-center gap-1 rounded-md border border-border-subtle bg-panel/90 px-1 py-1 shadow-lg backdrop-blur">
            <button
              onClick={() => setRoutingMode(routingMode === "bezier" ? "orthogonal" : "bezier")}
              className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-text-secondary hover:bg-panel-alt hover:text-text-primary"
              title="Toggle edge routing (bezier / orthogonal)"
            >
              <Waypoints size={12} />
              {routingMode === "bezier" ? "Courbes" : "Orthogonal"}
            </button>
            <button
              onClick={autoLayout}
              className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-text-secondary hover:bg-panel-alt hover:text-text-primary"
              title="Auto-arrange nodes (DAG layers)"
            >
              <Network size={12} />
              Organiser
            </button>
            <button
              onClick={() => fitView({ padding: 0.2 })}
              className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-text-secondary hover:bg-panel-alt hover:text-text-primary"
              title="Fit view"
            >
              <Maximize size={12} />
            </button>
          </div>
        </Panel>
      </ReactFlow>
    </div>
  );
}

export default function WorkflowCanvas() {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  );
}
