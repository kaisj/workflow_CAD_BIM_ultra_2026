import { useEffect, useRef } from "react";
import { Trash2 } from "lucide-react";
import { useExecutionStore } from "../../stores/executionStore";
import { useUiStore } from "../../stores/uiStore";
import { cn } from "../../lib/cn";

const LEVEL_STYLE = {
  info: "text-text-secondary",
  success: "text-success",
  warning: "text-warning",
  error: "text-danger",
} as const;

export default function BottomPanel() {
  const open = useUiStore((s) => s.bottomPanelOpen);
  const toggle = useUiStore((s) => s.togglePanel);
  const logs = useExecutionStore((s) => s.logs);
  const clearLogs = useExecutionStore((s) => s.clearLogs);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollTo({ top: bottomRef.current.scrollHeight });
  }, [logs.length]);

  if (!open) {
    return (
      <button
        onClick={() => toggle("bottom")}
        className="h-6 border-t border-border-subtle bg-panel text-[10px] text-text-secondary hover:text-text-primary"
      >
        Console ▴
      </button>
    );
  }

  return (
    <div className="flex h-40 flex-col border-t border-border-subtle bg-panel">
      <div className="flex items-center gap-2 border-b border-border-subtle px-2 py-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
          Console
        </span>
        <div className="flex-1" />
        <button onClick={clearLogs} className="text-text-secondary hover:text-text-primary" title="Clear">
          <Trash2 size={12} />
        </button>
        <button onClick={() => toggle("bottom")} className="text-[10px] text-text-secondary">
          ▾
        </button>
      </div>
      <div ref={bottomRef} className="mono flex-1 overflow-y-auto p-2 text-[11px]">
        {logs.length === 0 && (
          <div className="text-text-secondary/60">No output yet. Run a workflow to see logs.</div>
        )}
        {logs.map((l) => (
          <div key={l.id} className="flex gap-2 py-px">
            <span className="text-text-secondary/50">
              {new Date(l.ts).toLocaleTimeString()}
            </span>
            <span className={cn("uppercase", LEVEL_STYLE[l.level])}>{l.level}</span>
            <span className="text-text-primary">{l.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
