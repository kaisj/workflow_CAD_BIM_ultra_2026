"""Workflow graph — parsed DAG with validation and topological order."""

from __future__ import annotations

from dataclasses import dataclass, field


class GraphError(ValueError):
    pass


@dataclass
class GraphNode:
    node_id: str
    type: str
    label: str = ""
    parameters: dict = field(default_factory=dict)
    disabled: bool = False
    on_error: str = "stop"  # "stop" | "continue"


@dataclass
class GraphEdge:
    id: str
    source_id: str
    source_port: str
    target_id: str
    target_port: str
    data_type: str | None = None


@dataclass
class WorkflowGraph:
    workflow_id: str
    name: str
    nodes: dict[str, GraphNode]
    edges: list[GraphEdge]
    variables: dict = field(default_factory=dict)

    @classmethod
    def from_dict(cls, wf: dict) -> "WorkflowGraph":
        nodes: dict[str, GraphNode] = {}
        for raw in wf.get("nodes", []):
            nid = raw.get("node_id") or raw.get("id")
            ntype = raw.get("type")
            if not nid or not ntype:
                raise GraphError("Node without node_id or type")
            nodes[nid] = GraphNode(
                node_id=nid,
                type=ntype,
                label=raw.get("label") or ntype,
                parameters=raw.get("parameters") or {},
                disabled=bool(raw.get("disabled")),
                on_error=str(raw.get("on_error") or raw.get("onError") or "stop"),
            )

        edges: list[GraphEdge] = []
        for raw in wf.get("connections", []):
            src = raw.get("source") or {}
            tgt = raw.get("target") or {}
            sid, tid = src.get("node_id"), tgt.get("node_id")
            if not sid or not tid:
                raise GraphError("Connection without source/target node_id")
            if sid not in nodes:
                raise GraphError(f"Connection source '{sid}' is not a node")
            if tid not in nodes:
                raise GraphError(f"Connection target '{tid}' is not a node")
            edges.append(GraphEdge(
                id=raw.get("id") or f"{sid}->{tid}",
                source_id=sid,
                source_port=src.get("port") or "out",
                target_id=tid,
                target_port=tgt.get("port") or "in",
                data_type=raw.get("data_type"),
            ))

        return cls(
            workflow_id=wf.get("id", "untitled"),
            name=wf.get("name", "Untitled"),
            nodes=nodes,
            edges=edges,
            variables=wf.get("variables") or {},
        )

    # ---------- topology ----------
    def topo_order(self) -> list[str]:
        """Kahn's algorithm. Raises GraphError on cycle."""
        indegree = {nid: 0 for nid in self.nodes}
        adj: dict[str, list[str]] = {nid: [] for nid in self.nodes}
        for e in self.edges:
            adj[e.source_id].append(e.target_id)
            indegree[e.target_id] += 1
        queue = [nid for nid, d in indegree.items() if d == 0]
        order: list[str] = []
        while queue:
            nid = queue.pop(0)
            order.append(nid)
            for tgt in adj[nid]:
                indegree[tgt] -= 1
                if indegree[tgt] == 0:
                    queue.append(tgt)
        if len(order) != len(self.nodes):
            raise GraphError("Workflow graph contains a cycle")
        return order

    def incoming(self, node_id: str) -> list[GraphEdge]:
        return [e for e in self.edges if e.target_id == node_id]

    def outgoing(self, node_id: str) -> list[GraphEdge]:
        return [e for e in self.edges if e.source_id == node_id]
