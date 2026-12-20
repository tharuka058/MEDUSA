import { useMemo } from "react";
import { Background, Controls, Position, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

export type Incident = {
  id: string; title: string; incident_type: string; occurred_at: string | null; created_at?: string; platform: string | null;
  evidence_ids: string[]; reviewed_findings: { run_id: string; category: string }[];
};
export type Entity = { id: string; incident_id: string | null; display_label: string; platform: string | null };
export type Relationship = {
  id: string; source_incident_id: string; target_incident_id: string; relationship_type: string;
  provenance_source: string; confirmation_state: string; explanation: string; limitations: string;
  rule_version: string | null; workflow_version: string | null; created_at: string; reviewed_at: string | null;
  supporting_records: Record<string, string[]>; stale_support: boolean;
};

export function words(value: string) { return value.replace(/_/g, " "); }

export function TimelineGraph({ incidents, entities, relationships, selectIncident, selectRelationship }: {
  incidents: Incident[]; entities: Entity[]; relationships: Relationship[];
  selectIncident: (id: string) => void; selectRelationship: (id: string) => void;
}) {
  const layout = useMemo(() => {
    const observations = new Map<string, number>();
    for (const entity of entities) {
      if (entity.incident_id) observations.set(entity.incident_id, (observations.get(entity.incident_id) ?? 0) + 1);
    }
    const rowHeights: number[] = [];
    incidents.forEach((incident, index) => {
      const row = Math.floor(index / 4);
      rowHeights[row] = Math.max(rowHeights[row] ?? 220, 118 + Math.ceil((observations.get(incident.id) ?? 0) / 2) * 32);
    });
    const rowOffsets = rowHeights.map((_, index) => rowHeights.slice(0, index).reduce((sum, height) => sum + height, 0));
    const positions = new Map(incidents.map((row, index) => [row.id, {
      x: (index % 4) * 285, y: rowOffsets[Math.floor(index / 4)],
    }]));
    const nodes: Node[] = incidents.map((row) => ({
      id: row.id, position: positions.get(row.id)!, sourcePosition: Position.Right, targetPosition: Position.Left,
      data: { label: row.title }, className: "chain-incident-node", ariaLabel: `Inspect incident: ${row.title}`,
    }));
    const edges: Edge[] = relationships.map((row) => ({
      id: row.id, source: row.source_incident_id, target: row.target_incident_id,
      label: words(row.relationship_type), ariaLabel: `Inspect ${words(row.relationship_type)}: ${row.confirmation_state}`,
      style: { stroke: row.confirmation_state === "rejected" ? "#897681" : "#c2185b",
        strokeWidth: 2, strokeDasharray: row.confirmation_state === "confirmed" ? undefined :
          row.confirmation_state === "rejected" ? "2 5" : "7 5" },
    }));
    const counts = new Map<string, number>();
    for (const entity of entities) {
      if (!entity.incident_id || !positions.has(entity.incident_id)) continue;
      const point = positions.get(entity.incident_id)!;
      const index = counts.get(entity.incident_id) ?? 0;
      counts.set(entity.incident_id, index + 1);
      nodes.push({
        id: entity.id, position: { x: point.x + (index % 2) * 110, y: point.y + 76 + Math.floor(index / 2) * 32 },
        data: { label: entity.display_label }, className: "chain-entity-node",
        ariaLabel: `${entity.display_label}; inspect associated incident`,
      });
      edges.push({
        id: `observation-${entity.id}`, source: entity.incident_id, target: entity.id,
        selectable: false, focusable: false, style: { stroke: "#a27891", strokeDasharray: "2 4" },
      });
    }
    return { nodes, edges };
  }, [incidents, entities, relationships]);

  return <div className="chain-flow" role="region" aria-label="Interactive incident graph">
    <ReactFlow nodes={layout.nodes} edges={layout.edges} fitView minZoom={0.08} maxZoom={2}
      nodesDraggable={false} nodesConnectable={false} deleteKeyCode={null} onlyRenderVisibleElements
      onNodeClick={(_, node) => selectIncident(entities.find((item) => item.id === node.id)?.incident_id ?? node.id)}
      onEdgeClick={(_, edge) => { if (!edge.id.startsWith("observation-")) selectRelationship(edge.id); }}>
      <Background color="#e5b7ca" /><Controls showInteractive={false} />
    </ReactFlow>
  </div>;
}
