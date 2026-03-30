import { useEffect, useRef } from "react";
import * as d3 from "d3";
import type { GameRegion } from "../types.js";
import { TERRAIN_COLORS, resourceColor } from "../colors.js";

interface Props {
  regions: GameRegion[];
  width: number;
  height: number;
  selectedRegion: string | null;
  onSelectRegion: (id: string | null) => void;
}

const HEX_SIZE = 52;
const SQRT3 = Math.sqrt(3);

function hexCenter(x: number, y: number): [number, number] {
  const px = HEX_SIZE * 1.6 * x;
  const py = -HEX_SIZE * SQRT3 * y + (x % 2 !== 0 ? HEX_SIZE * SQRT3 / 2 : 0);
  return [px, py];
}

function hexPath(cx: number, cy: number, size: number): string {
  const points: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 6;
    points.push(`${cx + size * Math.cos(angle)},${cy + size * Math.sin(angle)}`);
  }
  return `M${points.join("L")}Z`;
}

export function RegionMap({ regions, width, height, selectedRegion, onSelectRegion }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const svg = d3.select(svgEl);
    svg.selectAll("*").remove();

    const g = svg.append("g");

    // Zoom
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.3, 4])
      .on("zoom", (event) => g.attr("transform", event.transform));
    d3.select(svgEl).call(zoom);

    // Center on (0,0)
    const centerX = width / 2;
    const centerY = height / 2;
    g.attr("transform", `translate(${centerX},${centerY})`);
    d3.select(svgEl).call(zoom.transform, d3.zoomIdentity.translate(centerX, centerY));

    // Draw regions
    const regionGroup = g.selectAll<SVGGElement, GameRegion>("g.region")
      .data(regions, d => d.id)
      .join("g")
      .attr("class", "region")
      .attr("transform", d => {
        const [cx, cy] = hexCenter(d.x, d.y);
        return `translate(${cx},${cy})`;
      })
      .style("cursor", "pointer")
      .on("click", (_, d) => {
        onSelectRegion(selectedRegion === d.id ? null : d.id);
      });

    // Hex background
    regionGroup.append("path")
      .attr("d", hexPath(0, 0, HEX_SIZE - 2))
      .attr("fill", d => TERRAIN_COLORS[d.terrain] ?? "#2d2d2d")
      .attr("stroke", d => d.id === selectedRegion ? "#f0f0f0" : "#3d4250")
      .attr("stroke-width", d => d.id === selectedRegion ? 2 : 1)
      .attr("opacity", 0.9);

    // Pollution overlay
    regionGroup.append("path")
      .attr("d", hexPath(0, 0, HEX_SIZE - 3))
      .attr("fill", d => {
        const p = Math.min(1, d.pollution / 100);
        return d3.interpolateRgb("#00000000", "#ef444488")(p);
      })
      .attr("pointer-events", "none");

    // Region label
    regionGroup.append("text")
      .attr("y", -HEX_SIZE * 0.35)
      .attr("text-anchor", "middle")
      .attr("fill", "#c5c8c6")
      .attr("font-size", 9)
      .attr("font-family", "monospace")
      .text(d => `(${d.x},${d.y})`);

    // Terrain label
    regionGroup.append("text")
      .attr("y", -HEX_SIZE * 0.18)
      .attr("text-anchor", "middle")
      .attr("fill", "#9ca3af")
      .attr("font-size", 7)
      .attr("font-family", "monospace")
      .text(d => d.terrain);

    // Building count
    regionGroup.append("text")
      .attr("y", HEX_SIZE * 0.05)
      .attr("text-anchor", "middle")
      .attr("fill", "#e5e7eb")
      .attr("font-size", 11)
      .attr("font-weight", "bold")
      .attr("font-family", "monospace")
      .text(d => d.buildings > 0 ? `${d.buildings}/${d.maxBuildings}` : "");

    // Resource dots
    regionGroup.each(function (d) {
      const group = d3.select(this);
      const deposits = d.deposits.slice(0, 4);
      const startX = -(deposits.length - 1) * 7;

      deposits.forEach((dep, i) => {
        group.append("circle")
          .attr("cx", startX + i * 14)
          .attr("cy", HEX_SIZE * 0.25)
          .attr("r", 4)
          .attr("fill", resourceColor(dep.resource))
          .attr("stroke", "#1a1e26")
          .attr("stroke-width", 0.5);
      });
    });

    // Nest density indicator (red border glow for threats)
    regionGroup.filter(d => d.nestDensity > 0)
      .append("path")
      .attr("d", hexPath(0, 0, HEX_SIZE + 1))
      .attr("fill", "none")
      .attr("stroke", d => d3.interpolateRgb("#fbbf2444", "#ef444488")(d.nestDensity / 10))
      .attr("stroke-width", d => Math.max(1, d.nestDensity / 3))
      .attr("pointer-events", "none");

    // Pollution value
    regionGroup.filter(d => d.pollution > 0.1)
      .append("text")
      .attr("y", HEX_SIZE * 0.42)
      .attr("text-anchor", "middle")
      .attr("fill", "#f87171")
      .attr("font-size", 7)
      .attr("font-family", "monospace")
      .text(d => `☁ ${d.pollution.toFixed(1)}`);

  }, [regions, width, height, selectedRegion, onSelectRegion]);

  return (
    <svg ref={svgRef} width={width} height={height} style={{ background: "#0d1117" }} />
  );
}
