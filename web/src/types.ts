// Shared types between server messages and visualization components

export interface GameNode {
  id: string;
  type: string;
  typeName: string;
  region: string;
  recipe: string | null;
  recipeName: string | null;
  status: "running" | "idle" | "starved" | "blocked" | "disabled" | "destroyed";
  health: string;
  craftProgress: string | null;
  inputBuffers: Record<string, string>;
  outputBuffers: Record<string, string>;
  fuel?: number;
  ammo?: number;
  charge?: string;
  rocketParts?: string;
  satellite?: boolean;
  launchCountdown?: number;
}

export interface GameEdge {
  id: string;
  from: string;
  to: string;
  resource: string;
  throughput: number;
  priority: number;
  delay: number;
  flow: number;
  inTransit: number;
}

export interface GameRegion {
  id: string;
  x: number;
  y: number;
  terrain: string;
  deposits: Array<{ resource: string; amount: number; richness: number }>;
  pollution: number;
  nestDensity: number;
  buildings: number;
  maxBuildings: number;
}

export interface ResearchEntry {
  id: string;
  name: string;
  status: string;
  level: number;
  progress: Record<string, number>;
}

export interface PowerState {
  supply: number;
  demand: number;
  satisfaction: number;
  accumulatorCharge: number;
  accumulatorCapacity: number;
}

export interface Score {
  ticksToLaunch: number | null;
  totalResourcesMined: number;
  totalResourcesWasted: number;
  peakScienceRate: number;
  buildingsConstructed: number;
  buildingsLost: number;
  techResearched: number;
  efficiency: number;
  composite: number;
}

export interface GameState {
  tick: number;
  won: boolean;
  power: PowerState;
  productionRates: Record<string, number>;
  consumptionRates: Record<string, number>;
  netRates: Record<string, number>;
  bottlenecks: string[];
  storage: Record<string, number>;
  research: { current: string; progressPct: number; etaTicks: number | null } | null;
  threats: Record<string, string>;
  alerts: string[];
  score: Score;
  nodeCount: number;
  edgeCount: number;
  regionsDiscovered: number;
  // Detailed fields
  regions?: GameRegion[];
  nodes?: GameNode[];
  edges?: GameEdge[];
  research_tree?: ResearchEntry[];
}

export interface HistoryPoint {
  tick: number;
  summary: {
    nodeCount: number;
    power: PowerState;
    productionRates: Record<string, number>;
    score: Score;
  };
}
