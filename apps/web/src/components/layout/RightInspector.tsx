import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  HelpCircle,
  Plus,
  Sliders,
  Trash2,
  X,
} from "lucide-react";
import { useCatalogStore } from "../../stores/catalogStore";
import { useWorkflowStore } from "../../stores/workflowStore";
import {
  EXECUTION_STATE_LABELS,
  SECURITY_LABELS,
  type ParameterSpec,
} from "../../lib/types";
import { categoryAccent } from "../../lib/nodeVisuals";
import { cn } from "../../lib/cn";

const NUMERIC_TYPES = new Set(["integer", "float", "number"]);
const INPUT_CLASS =
  "mt-1 w-full rounded-md border border-border-subtle bg-panel-alt px-2 py-1.5 text-[12px] text-text-primary outline-none focus:border-accent";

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
  const updateNode = useWorkflowStore((s) => s.updateNode);
  const updateNodeParams = useWorkflowStore((s) => s.updateNodeParams);
  const quickAddAfter = useWorkflowStore((s) => s.quickAddAfter);
  const selectNode = useWorkflowStore((s) => s.selectNode);
  const catalogNodes = useCatalogStore((s) => s.nodes);
  const catalogByType = useCatalogStore((s) => s.byType);

  const [showFlowHelp, setShowFlowHelp] = useState(false);

  const node = nodes.find((n) => n.id === selectedId);

  const desc = node ? catalogByType.get(node.data.nodeType) : undefined;
  const recommended = useMemo(() => {
    if (!node || !desc) return [];
    return catalogNodes
      .filter((d) => d.type !== desc.type && (d.inputs?.length ?? 0) > 0)
      .slice(0, 6);
  }, [catalogNodes, node, desc]);

  if (!node || !desc) {
    return (
      <aside className="flex h-full w-80 flex-col border-l border-border-subtle bg-panel xl:w-96">
        <div className="border-b border-border-subtle px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
          Inspecteur d'étape
        </div>
        <div className="flex flex-1 items-center justify-center p-4 text-center text-[11px] text-text-secondary">
          Sélectionnez un nœud pour inspecter ses paramètres, entrées et sorties.
        </div>
      </aside>
    );
  }

  const state = node.data.state;
  const disabled = !!node.data.disabled;
  const params = node.data.parameters ?? {};
  const accent = categoryAccent(desc.category);
  const firstOutput = desc.outputs[0]?.name ?? "out";

  const nodeLabel = (id: string) => nodes.find((n) => n.id === id)?.data.label ?? id;
  const incoming = edges.filter((e) => e.target === node.id);
  const outgoing = edges.filter((e) => e.source === node.id);

  return (
    <aside className="flex h-full w-80 flex-col border-l border-border-subtle bg-panel xl:w-96">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Sliders size={15} style={{ color: accent }} className="shrink-0" />
          <div className="min-w-0">
            <h3 className="truncate text-[13px] font-semibold text-text-primary">
              Inspecteur d'étape
            </h3>
            <p className="truncate text-[11px] text-text-secondary">{node.data.label}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowFlowHelp((p) => !p)}
            title="Contrat Entrée → Sortie et enchaînements conseillés"
            className={cn(
              "rounded-md p-1.5 transition-colors",
              showFlowHelp
                ? "bg-accent/15 text-accent"
                : "text-text-secondary hover:bg-panel-alt hover:text-text-primary"
            )}
          >
            <HelpCircle size={15} />
          </button>
          <button
            type="button"
            onClick={() => selectNode(null)}
            title="Fermer l'inspecteur"
            className="rounded-md p-1.5 text-text-secondary hover:bg-panel-alt hover:text-text-primary"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-5 overflow-y-auto p-4 text-[12px]">
        {/* Flow contract */}
        {showFlowHelp && (
          <div className="space-y-2 rounded-xl border border-accent/30 bg-panel-alt p-3 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-accent">
                Contrat de flux · {desc.name}
              </span>
              <button
                type="button"
                onClick={() => setShowFlowHelp(false)}
                className="text-text-secondary hover:text-text-primary"
              >
                ×
              </button>
            </div>
            <p className="text-text-secondary">
              <span className="font-semibold text-text-primary">Entrée : </span>
              {desc.inputs.length
                ? desc.inputs.map((p) => `${p.name} (${p.data_type})`).join(", ")
                : "aucune"}
            </p>
            <p className="text-text-secondary">
              <span className="font-semibold text-text-primary">Action : </span>
              {desc.description || desc.name}
            </p>
            <p className="text-text-secondary">
              <span className="font-semibold text-text-primary">Sortie : </span>
              {desc.outputs.length
                ? desc.outputs.map((p) => `${p.name} (${p.data_type})`).join(", ")
                : "aucune"}
            </p>
            <p className="border-t border-border-subtle/60 pt-1.5 text-text-secondary">
              <span className="font-semibold text-text-primary">Conseil : </span>
              {desc.description || "Connectez les sorties aux entrées compatibles."}
            </p>
            {recommended.length > 0 && (
              <div className="space-y-1.5 pt-1.5">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
                  Enchaînements recommandés :
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {recommended.map((d) => (
                    <button
                      key={d.type}
                      type="button"
                      onClick={() => quickAddAfter(node.id, firstOutput, d.type)}
                      className="flex items-center gap-1 rounded-md border border-border-subtle bg-panel px-2 py-1 text-[10.5px] font-medium text-text-primary transition-colors hover:border-accent"
                    >
                      <Plus size={11} style={{ color: categoryAccent(d.category) }} />
                      {d.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Identity */}
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-secondary">
              Nom de l'étape
            </label>
            <input
              value={node.data.label}
              onChange={(e) => updateNode(node.id, { label: e.target.value })}
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => updateNode(node.id, { disabled: !disabled })}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-[12px] font-medium transition-colors",
                disabled
                  ? "border-warning/50 bg-warning/10 text-warning"
                  : "border-border-subtle bg-panel-alt text-text-primary hover:border-accent"
              )}
            >
              {disabled ? <EyeOff size={13} /> : <Eye size={13} />}
              {disabled ? "Désactivée" : "Activée"}
            </button>

            <select
              value={node.data.onError ?? "stop"}
              onChange={(e) =>
                updateNode(node.id, {
                  onError: e.target.value === "continue" ? "continue" : "stop",
                })
              }
              title="Comportement si une erreur survient"
              className={INPUT_CLASS}
            >
              <option value="stop">Erreur : Arrêter</option>
              <option value="continue">Erreur : Continuer</option>
            </select>
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <span className="text-text-secondary">Sécurité</span>
            <span className="text-text-primary">{SECURITY_LABELS[desc.security_class]}</span>
          </div>
          {desc.mocked && (
            <div className="rounded-md bg-warning/10 p-1.5 text-[10px] text-warning">
              Maquette — ce nœud n'a pas encore de backend réel.
            </div>
          )}
        </div>

        {/* Connections */}
        <Section title={`Connexions (${incoming.length} in / ${outgoing.length} out)`}>
          {incoming.length === 0 && outgoing.length === 0 && (
            <div className="text-[11px] italic text-text-secondary/60">Aucune connexion</div>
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

        {/* Parameters */}
        <div className="border-t border-border-subtle/60 pt-4">
          <p className="mb-2 text-[11px] font-semibold text-text-primary">Paramètres</p>
          {(desc.parameters ?? []).length === 0 && (
            <div className="text-[11px] italic text-text-secondary/60">Aucun</div>
          )}
          <div className="space-y-2">
            {(desc.parameters ?? []).map((p) => {
              const current = params[p.name] ?? p.default ?? "";
              const display =
                current === undefined || current === null ? "" : String(current);
              return (
                <div key={p.name}>
                  <div className="flex justify-between text-text-secondary">
                    <span title={p.description}>{p.name}</span>
                    <span className="mono text-[10px]">{p.data_type}</span>
                  </div>
                  {p.options ? (
                    <select
                      className={INPUT_CLASS}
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
                      className={cn(INPUT_CLASS, "mono")}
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
          </div>
        </div>

        {/* Last result */}
        {state !== "idle" && (
          <div className="space-y-2 border-t border-border-subtle/60 pt-4">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-text-primary">Dernier résultat</span>
              <span
                className={cn(
                  "font-medium",
                  state === "success" && "text-success",
                  state === "error" && "text-danger",
                  state === "warning" && "text-warning",
                  state === "ready" && "text-text-secondary"
                )}
              >
                {EXECUTION_STATE_LABELS[state]}
              </span>
            </div>
            {state === "error" ? (
              <div className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 p-2.5 text-[12px] text-danger">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span className="break-words">{node.data.preview ?? "Erreur"}</span>
              </div>
            ) : (
              <div className="space-y-1.5 rounded-xl border border-border-subtle bg-panel-alt p-2.5 text-[12px] text-text-secondary">
                <p>{node.data.preview ?? EXECUTION_STATE_LABELS[state]}</p>
                {state === "skipped" && node.data.disabled && (
                  <p className="text-[10px] text-text-secondary/70">Nœud désactivé</p>
                )}
              </div>
            )}
          </div>
        )}

        {desc.description && (
          <Section title="Documentation">
            <p className="text-text-secondary">{desc.description}</p>
          </Section>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between border-t border-border-subtle px-4 py-3">
        <span className="mono truncate text-[10px] text-text-secondary">{node.id}</span>
        <button
          type="button"
          onClick={() => removeNode(node.id)}
          className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] font-medium text-danger transition-colors hover:bg-danger/15"
        >
          <Trash2 size={13} />
          Supprimer
        </button>
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
        {title}
      </div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}
