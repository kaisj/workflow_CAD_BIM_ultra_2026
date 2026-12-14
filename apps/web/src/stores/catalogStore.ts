import { create } from "zustand";
import { NODE_CATALOG } from "../lib/nodeCatalog";
import type { NodeDescriptor } from "../lib/types";

interface CatalogState {
  nodes: NodeDescriptor[];
  byType: Map<string, NodeDescriptor>;
  loaded: boolean;
  source: "backend" | "seed";
  load: () => Promise<void>;
  search: (query: string) => NodeDescriptor[];
}

function index(nodes: NodeDescriptor[]) {
  return new Map(nodes.map((n) => [n.type, n]));
}

export const useCatalogStore = create<CatalogState>((set, get) => ({
  nodes: NODE_CATALOG,
  byType: index(NODE_CATALOG),
  loaded: false,
  source: "seed",

  load: async () => {
    try {
      const resp = await fetch("/v1/nodes");
      if (!resp.ok) throw new Error("catalog unavailable");
      const body = (await resp.json()) as { nodes: NodeDescriptor[] };
      if (body.nodes?.length) {
        set({ nodes: body.nodes, byType: index(body.nodes), loaded: true, source: "backend" });
        return;
      }
    } catch {
      /* backend offline — keep seed catalog */
    }
    set({ loaded: true, source: "seed" });
  },

  search: (query: string) => {
    const q = query.trim().toLowerCase();
    const list = get().nodes;
    if (!q) return list;
    return list.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.type.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        (d.aliases ?? []).some((a) => a.toLowerCase().includes(q))
    );
  },
}));
