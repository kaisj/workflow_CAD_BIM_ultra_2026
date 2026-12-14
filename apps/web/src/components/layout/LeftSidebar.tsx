import { useMemo, useState } from "react";
import { Search, Star } from "lucide-react";
import { useCatalogStore } from "../../stores/catalogStore";
import { useWorkflowStore } from "../../stores/workflowStore";
import { SECURITY_LABELS } from "../../lib/types";
import { cn } from "../../lib/cn";

export default function LeftSidebar() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const addNode = useWorkflowStore((s) => s.addNode);
  const catalogSource = useCatalogStore((s) => s.source);
  const allNodes = useCatalogStore((s) => s.nodes);
  const search = useCatalogStore((s) => s.search);

  const results = useMemo(() => {
    let list = search(query);
    if (category) list = list.filter((n) => n.category === category);
    return list;
  }, [query, category, search, allNodes]);

  const categories = useMemo(
    () => [...new Set(allNodes.map((n) => n.category))].sort(),
    [allNodes]
  );

  const onDragStart = (e: React.DragEvent, type: string) => {
    e.dataTransfer.setData("application/kjl-node-type", type);
    e.dataTransfer.effectAllowed = "move";
  };

  const onDoubleClick = (type: string) => {
    addNode(type, { x: 200 + Math.random() * 200, y: 150 + Math.random() * 200 });
  };

  return (
    <aside className="flex h-full w-64 flex-col border-r border-border-subtle bg-panel">
      <div className="border-b border-border-subtle p-2">
        <div className="flex items-center gap-1.5 rounded-md bg-panel-alt px-2 py-1.5">
          <Search size={13} className="text-text-secondary" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search nodes…"
            className="w-full bg-transparent text-text-primary outline-none placeholder:text-text-secondary"
          />
        </div>
        <div className="mt-1.5 flex items-center justify-between">
          <div className="flex flex-wrap gap-1">
            <button
              onClick={() => setCategory(null)}
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px]",
                !category ? "bg-accent text-white" : "bg-panel-alt text-text-secondary"
              )}
            >
              All
            </button>
            {categories.slice(0, 8).map((c) => (
              <button
                key={c}
                onClick={() => setCategory(category === c ? null : c)}
                className={cn(
                  "rounded px-1.5 py-0.5 text-[10px]",
                  category === c ? "bg-accent text-white" : "bg-panel-alt text-text-secondary"
                )}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-1 text-[9px] uppercase tracking-wide text-text-secondary/60">
          {catalogSource === "backend" ? "Engine catalog" : "Offline seed catalog"} · {allNodes.length} nodes
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5">
        {results.map((n) => (
          <div
            key={n.type}
            draggable
            onDragStart={(e) => onDragStart(e, n.type)}
            onDoubleClick={() => onDoubleClick(n.type)}
            className="group mb-1 flex cursor-grab items-start gap-2 rounded-md border border-transparent px-2 py-1.5 hover:border-border-subtle hover:bg-panel-alt active:cursor-grabbing"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12px] font-medium text-text-primary">
                  {n.name}
                </span>
                {n.mocked && (
                  <span className="rounded bg-warning/15 px-1 text-[9px] text-warning">
                    mock
                  </span>
                )}
              </div>
              <div className="truncate text-[10px] text-text-secondary">
                {n.category} · {SECURITY_LABELS[n.security_class]}
              </div>
            </div>
            <button
              onClick={() =>
                setFavorites((f) => {
                  const next = new Set(f);
                  next.has(n.type) ? next.delete(n.type) : next.add(n.type);
                  return next;
                })
              }
              className={cn(
                "opacity-0 group-hover:opacity-100",
                favorites.has(n.type) && "opacity-100 text-warning"
              )}
              title="Favorite"
            >
              <Star size={12} fill={favorites.has(n.type) ? "currentColor" : "none"} />
            </button>
          </div>
        ))}
        {results.length === 0 && (
          <div className="p-4 text-center text-[11px] text-text-secondary">
            No node matches « {query} ».
          </div>
        )}
      </div>
    </aside>
  );
}
