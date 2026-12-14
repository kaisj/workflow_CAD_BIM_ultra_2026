import { useEffect } from "react";
import WorkflowCanvas from "./components/canvas/WorkflowCanvas";
import BottomPanel from "./components/layout/BottomPanel";
import LeftSidebar from "./components/layout/LeftSidebar";
import RightInspector from "./components/layout/RightInspector";
import TopBar from "./components/layout/TopBar";
import { useCatalogStore } from "./stores/catalogStore";
import { useUiStore } from "./stores/uiStore";
import { useWorkflowStore } from "./stores/workflowStore";

export default function App() {
  const theme = useUiStore((s) => s.theme);
  const leftOpen = useUiStore((s) => s.leftPanelOpen);
  const rightOpen = useUiStore((s) => s.rightPanelOpen);
  const togglePanel = useUiStore((s) => s.togglePanel);
  const undo = useWorkflowStore((s) => s.undo);
  const redo = useWorkflowStore((s) => s.redo);
  const removeNode = useWorkflowStore((s) => s.removeNode);
  const removeEdge = useWorkflowStore((s) => s.removeEdge);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const selectedEdgeId = useWorkflowStore((s) => s.selectedEdgeId);

  const loadCatalog = useCatalogStore((s) => s.load);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (e.key === "Delete") {
        if (selectedNodeId) removeNode(selectedNodeId);
        else if (selectedEdgeId) removeEdge(selectedEdgeId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, removeNode, removeEdge, selectedNodeId, selectedEdgeId]);

  return (
    <div className="flex h-full flex-col bg-app text-text-primary">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        {leftOpen && <LeftSidebar />}
        {!leftOpen && (
          <button
            onClick={() => togglePanel("left")}
            className="w-5 border-r border-border-subtle bg-panel text-[10px] text-text-secondary hover:text-text-primary"
          >
            ▸
          </button>
        )}
        <main className="min-w-0 flex-1">
          <WorkflowCanvas />
        </main>
        {rightOpen && <RightInspector />}
        {!rightOpen && (
          <button
            onClick={() => togglePanel("right")}
            className="w-5 border-l border-border-subtle bg-panel text-[10px] text-text-secondary hover:text-text-primary"
          >
            ◂
          </button>
        )}
      </div>
      <BottomPanel />
    </div>
  );
}
