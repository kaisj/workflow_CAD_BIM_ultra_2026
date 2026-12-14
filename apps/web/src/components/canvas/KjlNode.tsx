import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  OctagonX,
  ShieldAlert,
} from "lucide-react";
import { useCatalogStore } from "../../stores/catalogStore";
import {
  EXECUTION_STATE_LABELS,
  SECURITY_LABELS,
  type ExecutionState,
  type SecurityClass,
} from "../../lib/types";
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

function KjlNodeView({ data, selected }: NodeProps<KjlNode>) {
  const desc = useCatalogStore((s) => s.byType.get(data.nodeType));
  const state = (data.state as ExecutionState) ?? "idle";
  const style = STATE_STYLE[state];
  const sec = desc?.security_class ?? "read_only";

  return (
    <div
      className={cn(
        "min-w-[180px] rounded-lg border bg-panel shadow-md",
        style.ring,
        selected && "ring-2 ring-accent"
      )}
    >
      <div className="flex items-center gap-1.5 border-b border-border-subtle px-2.5 py-1.5">
        <span className="text-text-secondary">{style.icon}</span>
        <span className="flex-1 truncate font-medium text-text-primary">
          {data.label}
        </span>
        <span title={SECURITY_LABELS[sec]}>{SECURITY_ICON[sec]}</span>
        {desc?.mocked && (
          <span
            className="rounded bg-warning/15 px-1 text-[9px] font-semibold uppercase text-warning"
            title="Prototype — no real backend yet"
          >
            Maquette
          </span>
        )}
      </div>

      <div className="px-2.5 py-1.5">
        {(desc?.inputs ?? []).map((p) => (
          <div key={p.name} className="flex items-center gap-1.5 py-0.5 text-[11px] text-text-secondary">
            <Handle
              type="target"
              position={Position.Left}
              id={p.name}
              className="!bg-[var(--port,#8b949e)]"
              style={{ ["--port" as string]: `var(--port-${p.data_type.replace(/_/g, "-")}, #8b949e)` }}
            />
            <span className="truncate">{p.name}</span>
          </div>
        ))}
        {(desc?.outputs ?? []).map((p) => (
          <div key={p.name} className="flex items-center justify-end gap-1.5 py-0.5 text-[11px] text-text-secondary">
            <span className="truncate">{p.name}</span>
            <Handle
              type="source"
              position={Position.Right}
              id={p.name}
              className="!bg-[var(--port,#8b949e)]"
              style={{ ["--port" as string]: `var(--port-${p.data_type.replace(/_/g, "-")}, #8b949e)` }}
            />
          </div>
        ))}
        {data.preview && (
          <div className="mono mt-1 truncate text-[10px] text-text-secondary">
            {data.preview}
          </div>
        )}
        <div className="mt-1 text-[9px] uppercase tracking-wide text-text-secondary/70">
          {EXECUTION_STATE_LABELS[state]}
        </div>
      </div>
    </div>
  );
}

export default memo(KjlNodeView);
