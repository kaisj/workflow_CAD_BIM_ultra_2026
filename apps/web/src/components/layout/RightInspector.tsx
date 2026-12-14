import { useCatalogStore } from "../../stores/catalogStore";
import { useWorkflowStore } from "../../stores/workflowStore";
import {
  EXECUTION_STATE_LABELS,
  SECURITY_LABELS,
} from "../../lib/types";
import { cn } from "../../lib/cn";

export default function RightInspector() {
  const selectedId = useWorkflowStore((s) => s.selectedNodeId);
  const nodes = useWorkflowStore((s) => s.nodes);
  const removeNode = useWorkflowStore((s) => s.removeNode);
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

  return (
    <aside className="flex h-full w-72 flex-col border-l border-border-subtle bg-panel">
      <div className="border-b border-border-subtle px-3 py-2">
        <div className="text-[13px] font-semibold text-text-primary">
          {node.data.label}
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
          {desc?.mocked && (
            <div className="mt-1 rounded bg-warning/10 p-1.5 text-[10px] text-warning">
              Maquette — this node has no real backend yet.
            </div>
          )}
        </Section>

        {desc && (
          <>
            <Section title="Inputs">
              {desc.inputs.length === 0 && <Empty text="No inputs" />}
              {desc.inputs.map((p) => (
                <PortRow key={p.name} name={p.name} type={p.data_type} dir="in" required={p.required} />
              ))}
            </Section>
            <Section title="Outputs">
              {desc.outputs.length === 0 && <Empty text="No outputs" />}
              {desc.outputs.map((p) => (
                <PortRow key={p.name} name={p.name} type={p.data_type} dir="out" required={p.required} />
              ))}
            </Section>
            <Section title="Parameters">
              {(desc.parameters ?? []).length === 0 && <Empty text="None" />}
              {(desc.parameters ?? []).map((p) => (
                <div key={p.name} className="mb-2">
                  <div className="flex justify-between text-text-secondary">
                    <span>{p.name}</span>
                    <span className="mono text-[10px]">{p.data_type}</span>
                  </div>
                  {p.options ? (
                    <select
                      className="mt-1 w-full rounded border border-border-subtle bg-panel-alt px-1.5 py-1 text-text-primary"
                      defaultValue={String(p.default ?? p.options[0])}
                    >
                      {p.options.map((o) => (
                        <option key={o} value={o}>{o}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="mono mt-1 w-full rounded border border-border-subtle bg-panel-alt px-1.5 py-1 text-text-primary"
                      defaultValue={String(p.default ?? "")}
                      placeholder={p.description ?? ""}
                    />
                  )}
                </div>
              ))}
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
}: {
  name: string;
  type: string;
  dir: "in" | "out";
  required?: boolean;
}) {
  return (
    <div className="flex items-center justify-between rounded bg-panel-alt px-2 py-1">
      <span className="text-text-primary">
        {dir === "in" ? "←" : "→"} {name}
        {required === false && <span className="text-text-secondary">?</span>}
      </span>
      <span className="mono text-[10px] text-text-secondary">{type}</span>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="text-[11px] italic text-text-secondary/60">{text}</div>;
}
