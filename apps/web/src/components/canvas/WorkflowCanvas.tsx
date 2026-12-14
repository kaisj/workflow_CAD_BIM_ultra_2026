import { useCallback, useMemo } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import KjlNode from "./KjlNode";
import { useCatalogStore } from "../../stores/catalogStore";
import { useWorkflowStore } from "../../stores/workflowStore";

const nodeTypes: NodeTypes = { kjlNode: KjlNode };

export default function WorkflowCanvas() {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const onNodesChange = useWorkflowStore((s) => s.onNodesChange);
  const onEdgesChange = useWorkflowStore((s) => s.onEdgesChange);
  const onConnect = useWorkflowStore((s) => s.onConnect);
  const selectNode = useWorkflowStore((s) => s.selectNode);
  const addNode = useWorkflowStore((s) => s.addNode);

  const onNodeClick = useCallback(
    (_: unknown, node: { id: string }) => selectNode(node.id),
    [selectNode]
  );
  const onPaneClick = useCallback(() => selectNode(null), [selectNode]);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const type = e.dataTransfer.getData("application/kjl-node-type");
      if (!type || !useCatalogStore.getState().byType.has(type)) return;
      const bounds = (e.currentTarget as HTMLElement).getBoundingClientRect();
      // position in flow coordinates approximated via screenToFlowPosition would
      // be better; store coordinates relative to pane for Phase 1.
      addNode(type, { x: e.clientX - bounds.left + 200, y: e.clientY - bounds.top + 100 });
    },
    [addNode]
  );

  const proOptions = useMemo(() => ({ hideAttribution: true }), []);

  return (
    <div className="h-full w-full bg-canvas" onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeClick={onNodeClick}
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
            n.data?.state === "error"
              ? "#e5534b"
              : n.data?.state === "success"
                ? "#3fb96f"
                : "#4f8cff"
          }
        />
      </ReactFlow>
    </div>
  );
}
