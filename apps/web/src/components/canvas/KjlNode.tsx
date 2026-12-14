import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Circle,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  OctagonX,
  Plus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useCatalogStore } from "../../stores/catalogStore";
import { useWorkflowStore } from "../../stores/workflowStore";
import {
  EXECUTION_STATE_LABELS,
  SECURITY_LABELS,
  type ExecutionState,
  type SecurityClass,
} from "../../lib/types";
import {
  categoryAccent,
  configSummary,
  nodeIcon,
  portColor,
  portDotClass,
  quickAddCandidates,
} from "../../lib/nodeVisuals";
import type { KjlNode } from "../../stores/workflowStore";
import { cn } from "../../lib/cn";

const STATE_STYLE: Record<ExecutionState, { ring: string; icon: React.ReactNode }> = {
  idle: { ring: "border-border-subtle", icon: <Circle size={10} /> },
  ready: { ring: "border-accent", icon: <Circle size={10} /> },
  running: { ring: "border-accent animate-pulse", icon: <Loader2 size={10} className="animate-spin" /> },
  success: { ring: "border-success", icon: <CheckCircle2 size={10} className="text-success" /> },
  warning: { ring: "border-warning", icon: <AlertTriangle size={10} className="text-warning" /> },
  error: { ring: "border-danger", icon: <OctagonX size={10} className="text-danger" /> },
  skipped: { ring: "border-border-subtle opacity-60", icon: <Ban size={10} /> },
  waiting_for_user: { ring: "border-warning animate-pulse", icon: <Clock size={10} className="text-warning" /> },
  cancelled: { ring: "border-danger opacity-60", icon: <Ban size={10} className="text-danger" /> },
};

const SECURITY_ICON: Record<SecurityClass, React.ReactNode> = {
  read_only: <ShieldAlert size={10} className="text-success" />,
  write: <ShieldAlert size={10} className="text-accent" />,
  destructive: <ShieldAlert size={10} className="text-danger" />,
  external_file: <ShieldAlert size={10} className="text-warning" />,
  script: <ShieldAlert size={10} className="text-warning" />,
  native_code: <ShieldAlert size={10} className="text-danger" />,
};

function KjlNodeView({ id, data, selected }: NodeProps<KjlNode>) {
  const desc = useCatalogStore((s) => s.byType.get(data.nodeType));
  const catalog = useCatalogStore((s) => s.nodes);
  const quickAddAfter = useWorkflowStore((s) => s.quickAddAfter);
  const toggleDisabled = useWorkflowStore((s) => s.toggleDisabled);
  const removeNode = useWorkflowStore((s) => s.removeNode);

  const [quickAddPort, setQuickAddPort] = useState<string | null>(null);
  const [quickAddQuery, setQuickAddQuery] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  // Close quick-add on Escape or outside click.
  useEffect(() => {
    if (quickAddPort === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setQuickAddPort(null);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setQuickAddPort(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onDown, true);
    };
  }, [quickAddPort]);

  const state = (data.state as ExecutionState) ?? "idle";
  const style = STATE_STYLE[state];
  const sec = desc?.security_class ?? "read_only";
  const accent = categoryAccent(desc?.category);
  const Icon = nodeIcon(data.nodeType, desc?.category);
  const disabled = !!data.disabled;

  const summary = useMemo(
    () => configSummary(data.parameters, desc?.parameters),
    [data.parameters, desc?.parameters]
  );

  const candidates = useMemo(() => {
    const q = quickAddQuery.trim().toLowerCase();
    const list = quickAddCandidates(catalog, data.nodeType);
    if (!q) return list.slice(0, 30);
    return list
      .filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.type.toLowerCase().includes(q) ||
          d.category.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [catalog, data.nodeType, quickAddQuery]);

  const openQuickAdd = (port: string) => {
    setQuickAddPort(port);
    setQuickAddQuery("");
  };

  return (
    <div
      className={cn(
        "group/node w-[248px] rounded-lg border bg-panel shadow-md transition-opacity",
        style.ring,
        selected && "ring-2 ring-accent",
        disabled && "opacity-55 saturate-50"
      )}
      style={{ borderTop: `3px solid ${accent}` }}
    >
      {/* Header */}
      <div className="flex items-center gap-1.5 px-2.5 pb-1 pt-1.5">
        <span className="text-text-secondary">{style.icon}</span>
        <span
          className="flex h-5 w-5 items-center justify-center rounded"
          style={{ backgroundColor: `${accent}22`, color: accent }}
        >
          <Icon size={12} />
        </span>
        <span className="flex-1 truncate font-medium text-text-primary" title={data.label}>
          {data.label}
        </span>
        <span title={SECURITY_LABELS[sec]}>{SECURITY_ICON[sec]}</span>
        {disabled && (
          <span className="rounded bg-panel-alt px-1 text-[9px] font-semibold uppercase text-text-secondary">
            Off
          </span>
        )}
        {desc?.mocked && (
          <span
            className="rounded bg-warning/15 px-1 text-[9px] font-semibold uppercase text-warning"
            title="Prototype — no real backend yet"
          >
            Maquette
          </span>
        )}
        {/* Hover actions */}
        <span className="hidden items-center gap-0.5 group-hover/node:flex">
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleDisabled(id);
            }}
            className="rounded p-0.5 text-text-secondary hover:bg-panel-alt hover:text-text-primary"
            title={disabled ? "Enable node" : "Disable node"}
          >
            {disabled ? <EyeOff size={11} /> : <Eye size={11} />}
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              removeNode(id);
            }}
            className="rounded p-0.5 text-text-secondary hover:bg-danger/20 hover:text-danger"
            title="Delete node"
          >
            <Trash2 size={11} />
          </button>
        </span>
      </div>

      {/* Ports */}
      <div className="px-1.5 pb-1">
        {(desc?.inputs ?? []).map((p) => (
          <div
            key={p.name}
            className="group/port flex items-center gap-1.5 rounded px-1 py-0.5 text-[11px] text-text-secondary hover:bg-panel-alt"
            title={p.description ?? `${p.data_type}${p.required ? " (required)" : ""}`}
          >
            <Handle
              type="target"
              position={Position.Left}
              id={p.name}
              className={cn("!h-2.5 !w-2.5 !border-0", portDotClass(p.data_type))}
              style={{ backgroundColor: portColor(p.data_type) }}
            />
            <span className="w-1.5 shrink-0 text-[8px] text-text-secondary/50">
              {p.required ? "●" : "○"}
            </span>
            <span className="truncate">{p.name}</span>
            <span className="mono ml-auto text-[9px] text-text-secondary/60">{p.data_type}</span>
          </div>
        ))}

        {(desc?.outputs ?? []).length > 0 && (
          <div className="mx-1 my-0.5 border-t border-border-subtle/60" />
        )}

        {(desc?.outputs ?? []).map((p) => (
          <div
            key={p.name}
            className="group/port relative flex items-center gap-1.5 rounded px-1 py-0.5 text-[11px] text-text-secondary hover:bg-panel-alt"
            title={p.description ?? p.data_type}
          >
            <span className="mono text-[9px] text-text-secondary/60">{p.data_type}</span>
            <span className="flex-1 truncate text-right">{p.name}</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (quickAddPort === p.name) setQuickAddPort(null);
                else openQuickAdd(p.name);
              }}
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-panel-alt text-text-secondary opacity-0 transition-opacity hover:border-accent hover:text-accent group-hover/port:opacity-100"
              title={`Quick-add node after ${p.name}`}
            >
              <Plus size={9} />
            </button>
            <Handle
              type="source"
              position={Position.Right}
              id={p.name}
              className={cn("!h-2.5 !w-2.5 !border-0", portDotClass(p.data_type))}
              style={{ backgroundColor: portColor(p.data_type) }}
            />

            {/* Quick-add menu */}
            {quickAddPort === p.name && (
              <div
                ref={menuRef}
                className="absolute right-0 top-6 z-50 w-56 rounded-md border border-border-subtle bg-panel-alt shadow-xl"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <div className="border-b border-border-subtle p-1.5">
                  <input
                    autoFocus
                    value={quickAddQuery}
                    onChange={(e) => setQuickAddQuery(e.target.value)}
                    placeholder="Search nodes…"
                    className="w-full rounded border border-border-subtle bg-panel px-1.5 py-1 text-[11px] text-text-primary outline-none focus:border-accent"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto p-1">
                  {candidates.length === 0 && (
                    <div className="px-2 py-3 text-center text-[10px] italic text-text-secondary">
                      No compatible node
                    </div>
                  )}
                  {candidates.map((d) => (
                    <button
                      key={d.type}
                      onClick={() => {
                        quickAddAfter(id, p.name, d.type);
                        setQuickAddPort(null);
                      }}
                      className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] text-text-primary hover:bg-panel"
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: categoryAccent(d.category) }}
                      />
                      <span className="flex-1 truncate">{d.name}</span>
                      <span className="mono text-[9px] text-text-secondary/60">
                        {d.inputs[0]?.data_type}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}

        {(desc?.inputs ?? []).length === 0 && (desc?.outputs ?? []).length === 0 && (
          <div className="px-1 py-1 text-[10px] italic text-text-secondary/60">
            No ports
          </div>
        )}
      </div>

      {/* Config summary + telemetry */}
      {(summary || data.preview || state !== "idle") && (
        <div className="border-t border-border-subtle/60 px-2.5 py-1.5">
          {summary && (
            <div className="mono truncate text-[10px] text-text-secondary" title={summary}>
              {summary}
            </div>
          )}
          {data.preview && (
            <div className="mono truncate text-[10px] text-accent" title={data.preview}>
              {data.preview}
            </div>
          )}
          <div className="mt-0.5 flex items-center justify-between text-[9px] uppercase tracking-wide text-text-secondary/70">
            <span>{EXECUTION_STATE_LABELS[state]}</span>
            {desc?.category && (
              <span className="normal-case tracking-normal">{desc.category}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(KjlNodeView);
