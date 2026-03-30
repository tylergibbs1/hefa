import { useEffect, useRef, useMemo } from "react";
import * as d3 from "d3";
import type { GameNode, GameEdge } from "../types.js";
import { STATUS_COLORS, resourceColor } from "../colors.js";

interface Props {
  nodes: GameNode[];
  edges: GameEdge[];
  width: number;
  height: number;
  selectedRegion: string | null;
}

// Building type → shape
const SHAPE_MAP: Record<string, string> = {
  "burner-mining-drill": "diamond",
  "electric-mining-drill": "diamond",
  "pumpjack": "diamond",
  "offshore-pump": "diamond",
  "stone-furnace": "square",
  "electric-furnace": "square",
  "assembler-mk1": "circle",
  "assembler-mk2": "circle",
  "assembler-mk3": "circle",
  "chemical-plant": "hexagon",
  "oil-refinery": "hexagon",
  "boiler": "triangle",
  "steam-engine": "triangle",
  "solar-panel": "triangle",
  "nuclear-reactor": "triangle",
  "lab": "star",
  "gun-turret": "cross",
  "laser-turret": "cross",
  "wall": "square",
  "storage-chest": "square",
  "storage-tank": "square",
  "rocket-silo": "star",
};

interface SimNode extends d3.SimulationNodeDatum {
  id: string;
  data: GameNode;
  radius: number;
}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  data: GameEdge;
}

export function ProductionGraph({ nodes, edges, width, height, selectedRegion }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<d3.Simulation<SimNode, SimLink> | null>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const linksRef = useRef<SimLink[]>([]);
  const transformRef = useRef(d3.zoomIdentity);
  const animFrameRef = useRef(0);

  const filteredNodes = useMemo(() => {
    if (!selectedRegion) return nodes;
    return nodes.filter(n => n.region === selectedRegion);
  }, [nodes, selectedRegion]);

  const filteredNodeIds = useMemo(() => new Set(filteredNodes.map(n => n.id)), [filteredNodes]);

  const filteredEdges = useMemo(() => {
    return edges.filter(e => filteredNodeIds.has(e.from) && filteredNodeIds.has(e.to));
  }, [edges, filteredNodeIds]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Scale for retina
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.scale(dpr, dpr);

    // Build / update simulation nodes (preserve positions for existing nodes)
    const oldMap = new Map(nodesRef.current.map(n => [n.id, n]));
    const simNodes: SimNode[] = filteredNodes.map(n => {
      const existing = oldMap.get(n.id);
      const hasOutput = Object.keys(n.outputBuffers).length > 0;
      const radius = hasOutput ? 12 : 8;
      if (existing) {
        existing.data = n;
        existing.radius = radius;
        return existing;
      }
      return { id: n.id, data: n, radius, x: width / 2 + (Math.random() - 0.5) * 200, y: height / 2 + (Math.random() - 0.5) * 200 };
    });
    nodesRef.current = simNodes;

    const nodeMap = new Map(simNodes.map(n => [n.id, n]));
    const simLinks: SimLink[] = filteredEdges
      .map(e => {
        const source = nodeMap.get(e.from);
        const target = nodeMap.get(e.to);
        if (!source || !target) return null;
        return { source, target, data: e } as SimLink;
      })
      .filter((l): l is SimLink => l !== null);
    linksRef.current = simLinks;

    // Create or update simulation
    if (simRef.current) {
      simRef.current.nodes(simNodes);
      (simRef.current.force("link") as d3.ForceLink<SimNode, SimLink>)?.links(simLinks);
      simRef.current.alpha(0.3).restart();
    } else {
      simRef.current = d3.forceSimulation(simNodes)
        .force("link", d3.forceLink(simLinks).id((d: any) => d.id).distance(60).strength(0.5))
        .force("charge", d3.forceManyBody().strength(-150).distanceMax(300))
        .force("center", d3.forceCenter(width / 2, height / 2).strength(0.05))
        .force("collision", d3.forceCollide<SimNode>().radius(d => d.radius + 4))
        .alphaDecay(0.02)
        .on("tick", () => {}); // we render in our own loop
    }

    // Zoom behavior
    const zoomBehavior = d3.zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([0.2, 5])
      .on("zoom", (event) => {
        transformRef.current = event.transform;
      });

    d3.select(canvas).call(zoomBehavior);

    // Drag behavior
    d3.select(canvas).call(
      d3.drag<HTMLCanvasElement, unknown>()
        .subject((event) => {
          const [x, y] = transformRef.current.invert([event.x, event.y]);
          for (const node of simNodes) {
            const dx = (node.x ?? 0) - x;
            const dy = (node.y ?? 0) - y;
            if (dx * dx + dy * dy < (node.radius + 5) ** 2) {
              return node;
            }
          }
          return null;
        })
        .on("start", (event) => {
          if (!event.subject) return;
          if (!event.active) simRef.current?.alphaTarget(0.3).restart();
          event.subject.fx = event.subject.x;
          event.subject.fy = event.subject.y;
        })
        .on("drag", (event) => {
          if (!event.subject) return;
          const [x, y] = transformRef.current.invert([event.x, event.y]);
          event.subject.fx = x;
          event.subject.fy = y;
        })
        .on("end", (event) => {
          if (!event.subject) return;
          if (!event.active) simRef.current?.alphaTarget(0);
          event.subject.fx = null;
          event.subject.fy = null;
        }) as any
    );

    // Render loop
    let dashOffset = 0;

    function render() {
      if (!ctx) return;
      const t = transformRef.current;

      ctx.save();
      ctx.clearRect(0, 0, width, height);
      ctx.translate(t.x, t.y);
      ctx.scale(t.k, t.k);

      dashOffset -= 0.5;

      // Draw edges
      for (const link of linksRef.current) {
        const source = link.source as SimNode;
        const target = link.target as SimNode;
        if (source.x == null || target.x == null) continue;

        const flow = link.data.flow;
        const maxThroughput = link.data.throughput || 1;
        const thickness = Math.max(1, (flow / maxThroughput) * 4);

        ctx.beginPath();
        ctx.moveTo(source.x, source.y!);
        ctx.lineTo(target.x, target.y!);
        ctx.strokeStyle = resourceColor(link.data.resource);
        ctx.globalAlpha = flow > 0 ? 0.8 : 0.2;
        ctx.lineWidth = thickness;

        // Animated dashes for active flow
        if (flow > 0) {
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = dashOffset;
        } else {
          ctx.setLineDash([2, 4]);
        }

        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Draw nodes
      for (const node of nodesRef.current) {
        if (node.x == null || node.y == null) continue;

        const r = node.radius;
        const statusColor = STATUS_COLORS[node.data.status] ?? "#6b7280";
        const shape = SHAPE_MAP[node.data.type] ?? "circle";

        // Glow for running nodes
        if (node.data.status === "running") {
          ctx.beginPath();
          ctx.arc(node.x, node.y, r + 4, 0, Math.PI * 2);
          ctx.fillStyle = statusColor;
          ctx.globalAlpha = 0.15;
          ctx.fill();
          ctx.globalAlpha = 1;
        }

        // Node body
        ctx.beginPath();
        if (shape === "circle") {
          ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        } else if (shape === "square") {
          ctx.rect(node.x - r, node.y - r, r * 2, r * 2);
        } else if (shape === "diamond") {
          ctx.moveTo(node.x, node.y - r);
          ctx.lineTo(node.x + r, node.y);
          ctx.lineTo(node.x, node.y + r);
          ctx.lineTo(node.x - r, node.y);
          ctx.closePath();
        } else if (shape === "triangle") {
          ctx.moveTo(node.x, node.y - r);
          ctx.lineTo(node.x + r, node.y + r * 0.7);
          ctx.lineTo(node.x - r, node.y + r * 0.7);
          ctx.closePath();
        } else if (shape === "hexagon") {
          for (let i = 0; i < 6; i++) {
            const angle = (Math.PI / 3) * i - Math.PI / 6;
            const px = node.x + r * Math.cos(angle);
            const py = node.y + r * Math.sin(angle);
            i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
          }
          ctx.closePath();
        } else if (shape === "star") {
          for (let i = 0; i < 5; i++) {
            const outerAngle = (Math.PI * 2 / 5) * i - Math.PI / 2;
            const innerAngle = outerAngle + Math.PI / 5;
            ctx.lineTo(node.x + r * Math.cos(outerAngle), node.y + r * Math.sin(outerAngle));
            ctx.lineTo(node.x + r * 0.5 * Math.cos(innerAngle), node.y + r * 0.5 * Math.sin(innerAngle));
          }
          ctx.closePath();
        } else if (shape === "cross") {
          const w = r * 0.35;
          ctx.moveTo(node.x - w, node.y - r);
          ctx.lineTo(node.x + w, node.y - r);
          ctx.lineTo(node.x + w, node.y - w);
          ctx.lineTo(node.x + r, node.y - w);
          ctx.lineTo(node.x + r, node.y + w);
          ctx.lineTo(node.x + w, node.y + w);
          ctx.lineTo(node.x + w, node.y + r);
          ctx.lineTo(node.x - w, node.y + r);
          ctx.lineTo(node.x - w, node.y + w);
          ctx.lineTo(node.x - r, node.y + w);
          ctx.lineTo(node.x - r, node.y - w);
          ctx.lineTo(node.x - w, node.y - w);
          ctx.closePath();
        }

        ctx.fillStyle = statusColor;
        ctx.fill();
        ctx.strokeStyle = "#1a1e26";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Label
        if (t.k > 0.6) {
          const label = node.data.recipeName ?? node.data.typeName;
          ctx.font = `${Math.max(8, 10 / t.k * 0.8)}px monospace`;
          ctx.fillStyle = "#c5c8c6";
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillText(label, node.x, node.y + r + 3);

          // Node ID
          ctx.font = `${Math.max(6, 8 / t.k * 0.8)}px monospace`;
          ctx.fillStyle = "#6b7280";
          ctx.fillText(node.data.id, node.x, node.y + r + 14);
        }
      }

      ctx.restore();
      animFrameRef.current = requestAnimationFrame(render);
    }

    animFrameRef.current = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animFrameRef.current);
    };
  }, [filteredNodes, filteredEdges, width, height]);

  // Cleanup simulation on unmount
  useEffect(() => {
    return () => {
      simRef.current?.stop();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height, display: "block", cursor: "grab" }}
    />
  );
}
