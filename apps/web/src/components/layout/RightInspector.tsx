import { useCatalogStore } from "../../stores/catalogStore";
import { useWorkflowStore } from "../../stores/workflowStore";
import {
  EXECUTION_STATE_LABELS,
  SECURITY_LABELS,
  type ParameterSpec,
} from "../../lib/types";
import { cn } from "../../lib/cn";
import { Eye, EyeOff } from "lucide-react";

const NUMERIC_TYPES = new Set(["integer", "float", "number"]);

function parseParamValue(spec: ParameterSpec, raw: string): unknown {
  if (raw === "") return "";
  if (NUMERIC_TYPES.has(spec.data_type as string)) {
    const n = Number(raw);
    return Number.isNaN(n) ? raw : spec.data_type === "integer" ? Math.trunc(n) : n;
  }
  if (spec.data_type === "boolean") return raw === "true" || raw === "1";
  return raw;
}

export default function RightInspector() {
  const selectedId = useWorkflowStore((s) => s.selectedNodeId);
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const removeNode = useWorkflowStore((s) => s.removeNode);
  const updateNodeParams = useWorkflowStore((s) => s.updateNodeParams);
  const toggleDisabled = useWorkflowStore((s) => s.toggleDisabled);
  const catalogByType = useCatalogStore((s) => s.byType);

  const node = nodes.find((n) => n.id === selectedId);
  if (!node) {
    return (
      <aside className="flex h-full w-72 flex-col border-l border-border-subtle bg-panel">
        <div className="border-b border-border-subtle px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
          Inspector
        </div>
        <div className="flex flex-1 items-center justify-center p-4 text-center text-[11px] text-text-secondary">
          Select a node to inspect its parameters, inputs and outputs.
        </div>
      </aside>
    );
  }

  const desc = catalogByType.get(node.data.nodeType);
  const state = node.data.state;
  const disabled = !!node.data.disabled;
  const params = node.data.parameters ?? {};

  const nodeLabel = (id: string) => nodes.find((n) => n.id === id)?.data.label ?? id;
  const incoming = edges.filter((e) => e.target === node.id);
  const outgoing = edges.filter((e) => e.source === node.id);

  return (
    <aside className="flex h-full w-72 flex-col border-l border-border-subtle bg-panel">
      <div className="border-b border-border-subtle px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="truncate text-[13px] font-semibold text-text-primary">
            {node.data.label}
          </div>
          <button
            onClick={() => toggleDisabled(node.id)}
            className={cn(
              "flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px]",
              disabled
                ? "bg-panel-alt text-text-secondary hover:text-text-primary"
                : "bg-accent/15 text-accent hover:bg-accent/25"
            )}
            title={disabled ? "Enable node" : "Disable node (skipped at execution)"}
          >
            {disabled ? <EyeOff size={11} /> : <Eye size={11} />}
            {disabled ? "Disabled" : "Enabled"}
          </button>
        </div>
        <div className="mono text-[10px] text-text-secondary">{node.data.nodeType}</div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 text-[12px]">
        <Section title="Status">
          <div className="flex items-center justify-between">
            <span className="text-text-secondary">State</span>
            <span
              className={cn(
                "font-medium",
                state === "success" && "text-success",
                state === "error" && "text-danger",
                state === "warning" && "text-warning",
                (state === "idle" || state === "ready") && "text-text-secondary"
              )}
            >
              {EXECUTION_STATE_LABELS[state]}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-secondary">Security</span>
            <span className="text-text-primary">
              {desc ? SECURITY_LABELS[desc.security_class] : "—"}
            </span>
          </div>
          {node.data.preview && (
            <div className="mono mt-1 truncate text-[10px] text-accent" title={node.data.preview}>
              {node.data.preview}
            </div>
          )}
          {desc?.mocked && (
            <div className="mt-1 rounded bg-warning/10 p-1.5 text-[10px] text-warning">
              Maquette — this node has no real backend yet.
            </div>
          )}
        </Section>

        <Section title={`Connections (${incoming.length} in / ${outgoing.length} out)`}>
          {incoming.length === 0 && outgoing.length === 0 && (
            <Empty text="No connections" />
          )}
          {incoming.map((e) => (
            <div
              key={e.id}
              className="flex items-center gap-1 rounded bg-panel-alt px-2 py-1 text-[11px]"
            >
              <span className="text-accent">←</span>
              <span className="flex-1 truncate text-text-primary">{nodeLabel(e.source)}</span>
              <span className="mono text-[9px] text-text-secondary">
                {e.sourceHandle ?? "out"} → {e.targetHandle ?? "in"}
              </span>
            </div>
          ))}
          {outgoing.map((e) => (
            <div
              key={e.id}
              className="flex items-center gap-1 rounded bg-panel-alt px-2 py-1 text-[11px]"
            >
              <span className="text-accent">→</span>
              <span className="flex-1 truncate text-text-primary">{nodeLabel(e.target)}</span>
              <span className="mono text-[9px] text-text-secondary">
                {e.sourceHandle ?? "out"} → {e.targetHandle ?? "in"}
              </span>
            </div>
          ))}
        </Section>

        {desc && (
          <>
            <Section title="Inputs">
              {desc.inputs.length === 0 && <Empty text="No inputs" />}
              {desc.inputs.map((p) => (
                <PortRow key={p.name} name={p.name} type={p.data_type} dir="in" required={p.required} connected={incoming.some((e) => e.targetHandle === p.name)} />
              ))}
            </Section>
            <Section title="Outputs">
              {desc.outputs.length === 0 && <Empty text="No outputs" />}
              {desc.outputs.map((p) => (
                <PortRow key={p.name} name={p.name} type={p.data_type} dir="out" required={p.required} connected={outgoing.some((e) => e.sourceHandle === p.name)} />
              ))}
            </Section>
            <Section title="Parameters">
              {(desc.parameters ?? []).length === 0 && <Empty text="None" />}
              {(desc.parameters ?? []).map((p) => {
                const current = params[p.name] ?? p.default ?? "";
                const display =
                  current === undefined || current === null ? "" : String(current);
                return (
                  <div key={p.name} className="mb-2">
                    <div className="flex justify-between text-text-secondary">
                      <span title={p.description}>{p.name}</span>
                      <span className="mono text-[10px]">{p.data_type}</span>
                    </div>
                    {p.options ? (
                      <select
                        className="mt-1 w-full rounded border border-border-subtle bg-panel-alt px-1.5 py-1 text-text-primary"
                        value={display}
                        onChange={(e) =>
                          updateNodeParams(node.id, { [p.name]: e.target.value })
                        }
                      >
                        {p.options.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="mono mt-1 w-full rounded border border-border-subtle bg-panel-alt px-1.5 py-1 text-text-primary"
                        value={display}
                        placeholder={p.description ?? ""}
                        onChange={(e) =>
                          updateNodeParams(node.id, {
                            [p.name]: parseParamValue(p, e.target.value),
                          })
                        }
                      />
                    )}
                  </div>
                );
              })}
            </Section>
            {desc.description && (
              <Section title="Documentation">
                <p className="text-text-secondary">{desc.description}</p>
              </Section>
            )}
          </>
        )}
      </div>

      <div className="border-t border-border-subtle p-2">
        <button
          onClick={() => removeNode(node.id)}
          className="w-full rounded bg-danger/15 py-1.5 text-danger hover:bg-danger/25"
        >
          Delete node
        </button>
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
        {title}
      </div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function PortRow({
  name,
  type,
  dir,
  required,
  connected,
}: {
  name: string;
  type: string;
  dir: "in" | "out";
  required?: boolean;
  connected?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between rounded px-2 py-1",
        connected ? "bg-accent/10" : "bg-panel-alt"
      )}
    >
      <span className="text-text-primary">
        {dir === "in" ? "←" : "→"} {name}
        {required === false && <span className="text-text-secondary">?</span>}
        {connected && <span className="ml-1 text-[9px] text-accent">●</span>}
      </span>
      <span className="mono text-[10px] text-text-secondary">{type}</span>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="text-[11px] italic text-text-secondary/60">{text}</div>;
}
