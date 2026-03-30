// Resource colors (inspired by Factorio's palette)
export const RESOURCE_COLORS: Record<string, string> = {
  "iron-ore": "#8b9bb4",
  "copper-ore": "#d4874e",
  "coal": "#3d3d3d",
  "stone": "#b5a78a",
  "crude-oil": "#1a1a2e",
  "uranium-ore": "#4ade80",
  "water": "#4a9eff",
  "iron-plate": "#a8b8d0",
  "copper-plate": "#e8a05c",
  "steel-plate": "#7a8a9e",
  "stone-brick": "#c4b090",
  "petroleum-gas": "#9333ea",
  "light-oil": "#fbbf24",
  "heavy-oil": "#92400e",
  "steam": "#e0e0e0",
  "iron-gear": "#6b7b94",
  "copper-wire": "#f0a050",
  "electronic-circuit": "#22c55e",
  "pipe": "#6b7280",
  "advanced-circuit": "#ef4444",
  "processing-unit": "#3b82f6",
  "engine-unit": "#9ca3af",
  "electric-engine-unit": "#60a5fa",
  "battery": "#a855f7",
  "plastic": "#f0f0f0",
  "sulfur": "#eab308",
  "sulfuric-acid": "#facc15",
  "ammo": "#fbbf24",
  "automation-science": "#ef4444",
  "logistic-science": "#22c55e",
  "chemical-science": "#3b82f6",
  "production-science": "#a855f7",
  "utility-science": "#eab308",
  "rocket-part": "#f97316",
  "satellite": "#06b6d4",
  "low-density-structure": "#fde68a",
  "rocket-fuel": "#f97316",
  "flying-robot-frame": "#67e8f9",
  "rocket-control-unit": "#c084fc",
};

export const STATUS_COLORS: Record<string, string> = {
  running: "#22c55e",
  idle: "#6b7280",
  starved: "#eab308",
  blocked: "#f97316",
  disabled: "#4b5563",
  destroyed: "#ef4444",
};

export const TERRAIN_COLORS: Record<string, string> = {
  plains: "#2d4a2d",
  forest: "#1a3d1a",
  desert: "#5c4a2a",
  marshland: "#2a3d3d",
  mountains: "#4a4a5c",
  lake: "#1a3a5c",
};

export function resourceColor(resource: string): string {
  return RESOURCE_COLORS[resource] ?? "#9ca3af";
}
