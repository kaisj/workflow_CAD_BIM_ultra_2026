import { useEffect, useState } from "react";
import {
  CircleDot,
  Moon,
  Play,
  Redo2,
  Save,
  Square,
  Sun,
  Undo2,
} from "lucide-react";
import { api, type CadStatus, type HealthStatus } from "../../lib/api";
import { useExecutionStore } from "../../stores/executionStore";
import { useUiStore, type ThemeName } from "../../stores/uiStore";
import { useWorkflowStore } from "../../stores/workflowStore";
import { cn } from "../../lib/cn";

const THEMES: { id: ThemeName; label: string; icon: React.ReactNode }[] = [
  { id: "dark", label: "Dark", icon: <Moon size={13} /> },
  { id: "light", label: "Light", icon: <Sun size={13} /> },
  { id: "contrast", label: "Contrast", icon: <CircleDot size={13} /> },
];

export default function TopBar() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [backendDown, setBackendDown] = useState(false);
  const [cad, setCad] = useState<CadStatus | null>(null);
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const executionMode = useUiStore((s) => s.executionMode);
  const setExecutionMode = useUiStore((s) => s.setExecutionMode);
  const running = useExecutionStore((s) => s.running);
  const run = useExecutionStore((s) => s.run);
  const stop = useExecutionStore((s) => s.stop);
  const canUndo = useWorkflowStore((s) => s.canUndo);
  const canRedo = useWorkflowStore((s) => s.canRedo);
  const undo = useWorkflowStore((s) => s.undo);
  const redo = useWorkflowStore((s) => s.redo);
  const toWorkflowJson = useWorkflowStore((s) => s.toWorkflowJson);
  const workflowId = useWorkflowStore((s) => s.workflowId);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const h = await api.health();
        if (alive) {
          setHealth(h);
          setBackendDown(false);
        }
      } catch {
        if (alive) setBackendDown(true);
      }
      try {
        const s = await api.autocadStatus();
        if (alive) setCad(s);
      } catch {
        if (alive) setCad(null);
      }
    };
    poll();
    const t = setInterval(poll, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const onSave = async () => {
    try {
      await api.saveWorkflow(workflowId, toWorkflowJson());
    } catch {
      /* surfaced via backend-down badge */
    }
  };

  return (
    <header className="flex h-11 items-center gap-2 border-b border-border-subtle bg-panel px-3">
      <span className="font-semibold tracking-tight">KJL Automation Studio</span>
      <span className="text-text-secondary">/</span>
      <span className="text-text-secondary">{workflowId}</span>

      <div className="mx-2 h-5 w-px bg-border-subtle" />

      <button
        onClick={onSave}
        className="flex items-center gap-1 rounded px-2 py-1 text-text-secondary hover:bg-panel-alt hover:text-text-primary"
        title="Save (Ctrl+S)"
      >
        <Save size={14} /> Save
      </button>
      <button
        onClick={undo}
        disabled={!canUndo}
        className="rounded p-1 text-text-secondary hover:bg-panel-alt disabled:opacity-30"
        title="Undo (Ctrl+Z)"
      >
        <Undo2 size={14} />
      </button>
      <button
        onClick={redo}
        disabled={!canRedo}
        className="rounded p-1 text-text-secondary hover:bg-panel-alt disabled:opacity-30"
        title="Redo (Ctrl+Y)"
      >
        <Redo2 size={14} />
      </button>

      <div className="mx-2 h-5 w-px bg-border-subtle" />

      <div className="flex rounded-md border border-border-subtle p-0.5 text-[11px]">
        {(["simulation", "manual"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setExecutionMode(m)}
            className={cn(
              "rounded px-2 py-0.5 capitalize",
              executionMode === m
                ? "bg-accent text-white"
                : "text-text-secondary hover:text-text-primary"
            )}
          >
            {m === "simulation" ? "Simulate" : "Real"}
          </button>
        ))}
      </div>

      {running ? (
        <button
          onClick={stop}
          className="flex items-center gap-1 rounded bg-danger px-2.5 py-1 text-white"
        >
          <Square size={12} /> Stop
        </button>
      ) : (
        <button
          onClick={() => run(executionMode === "simulation" ? "simulation" : "manual")}
          className="flex items-center gap-1 rounded bg-success px-2.5 py-1 text-white"
        >
          <Play size={12} /> Run
        </button>
      )}

      <div className="flex-1" />

      {/* Connector status */}
      <div
        className={cn(
          "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px]",
          backendDown ? "bg-danger/15 text-danger" : "bg-success/15 text-success"
        )}
        title={backendDown ? "Backend unreachable" : `Backend ${health?.version ?? ""}`}
      >
        <span
          className={cn(
            "h-2 w-2 rounded-full",
            backendDown ? "bg-danger" : "bg-success"
          )}
        />
        {backendDown ? "Backend offline" : "Backend online"}
      </div>
      <div
        className={cn(
          "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px]",
          cad?.connected ? "bg-success/15 text-success" : "bg-panel-alt text-text-secondary"
        )}
        title={
          cad?.connected
            ? `${cad.label ?? "AutoCAD"} ${cad.autocad_version} · ${cad.active_document || "no document"}`
            : cad?.error || "AutoCAD bridge not connected"
        }
      >
        <CircleDot
          size={11}
          className={cad?.connected ? "text-success" : "text-text-secondary"}
        />
        {cad?.connected
          ? `${cad.label ?? "AutoCAD"}${cad.active_document ? ` · ${cad.active_document}` : ""}`
          : cad?.autocad_running
            ? "AutoCAD: bridge offline"
            : "AutoCAD: not detected"}
      </div>

      <div className="mx-1 h-5 w-px bg-border-subtle" />

      {THEMES.map((t) => (
        <button
          key={t.id}
          onClick={() => setTheme(t.id)}
          title={t.label}
          className={cn(
            "rounded p-1.5",
            theme === t.id
              ? "bg-accent text-white"
              : "text-text-secondary hover:bg-panel-alt"
          )}
        >
          {t.icon}
        </button>
      ))}
    </header>
  );
}
