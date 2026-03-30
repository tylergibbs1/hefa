// ── Branded ID Types ────────────────────────────────────────────────

export type ResourceId = string & { readonly __brand: unique symbol };
export type RecipeId = string & { readonly __brand: unique symbol };
export type RegionId = string & { readonly __brand: unique symbol };
export type NodeId = string & { readonly __brand: unique symbol };
export type EdgeId = string & { readonly __brand: unique symbol };
export type TechId = string & { readonly __brand: unique symbol };
export type BuildingTypeId = string & { readonly __brand: unique symbol };

export function resourceId(s: string): ResourceId { return s as ResourceId; }
export function recipeId(s: string): RecipeId { return s as RecipeId; }
export function regionId(s: string): RegionId { return s as RegionId; }
export function nodeId(s: string): NodeId { return s as NodeId; }
export function edgeId(s: string): EdgeId { return s as EdgeId; }
export function techId(s: string): TechId { return s as TechId; }
export function buildingTypeId(s: string): BuildingTypeId { return s as BuildingTypeId; }

// ── Terrain ─────────────────────────────────────────────────────────

export type TerrainType = "plains" | "forest" | "desert" | "marshland" | "mountains" | "lake";

export interface TerrainProperties {
  buildCostMultiplier: number;
  maxBuildings: number;
  pollutionAbsorption: number; // per tick
  buildable: boolean;
}

export const TERRAIN: Record<TerrainType, TerrainProperties> = {
  plains:    { buildCostMultiplier: 1.0, maxBuildings: 20, pollutionAbsorption: 0, buildable: true },
  forest:    { buildCostMultiplier: 1.3, maxBuildings: 15, pollutionAbsorption: 5, buildable: true },
  desert:    { buildCostMultiplier: 1.0, maxBuildings: 25, pollutionAbsorption: 0, buildable: true },
  marshland: { buildCostMultiplier: 1.5, maxBuildings: 10, pollutionAbsorption: 0, buildable: true },
  mountains: { buildCostMultiplier: 2.0, maxBuildings: 8,  pollutionAbsorption: 0, buildable: true },
  lake:      { buildCostMultiplier: Infinity, maxBuildings: 0, pollutionAbsorption: 0, buildable: false },
};

// ── Resources ───────────────────────────────────────────────────────

export interface ResourceAmount {
  resource: ResourceId;
  amount: number;
}

export type FluidId = ResourceId; // fluids are a subset of resources

export const FLUID_RESOURCES = new Set<string>([
  "crude-oil", "petroleum-gas", "light-oil", "heavy-oil", "water", "sulfuric-acid", "steam",
]);

export function isFluid(r: ResourceId): boolean {
  return FLUID_RESOURCES.has(r as string);
}

// ── Recipes ─────────────────────────────────────────────────────────

export type RecipeCategory = "smelting" | "crafting" | "chemistry" | "oil-processing" | "centrifuge";

export interface Recipe {
  id: RecipeId;
  name: string;
  category: RecipeCategory;
  inputs: ResourceAmount[];
  outputs: ResourceAmount[];
  /** Ticks at crafting_speed 1.0 */
  craftTime: number;
  /** Tech required to unlock, null = available from start */
  unlockedBy: TechId | null;
}

// ── Building Types ──────────────────────────────────────────────────

export type BuildingRole = "extractor" | "processor" | "power" | "science" | "defense" | "storage";

export interface BuildingType {
  id: BuildingTypeId;
  name: string;
  role: BuildingRole;
  /** Which recipe categories this building can run */
  allowedCategories: RecipeCategory[];
  /** Max number of distinct input resource types */
  maxInputTypes: number;
  /** Resources needed to construct */
  buildCost: ResourceAmount[];
  /** Power consumed per tick while active (0 = burner or no power) */
  powerDraw: number;
  /** Power generated per tick (generators only) */
  powerOutput: number;
  /** Whether this building burns fuel instead of using electric power */
  burner: boolean;
  /** Fuel consumption rate (energy units per tick) for burner buildings */
  fuelConsumption: number;
  /** Crafting speed multiplier */
  craftingSpeed: number;
  /** Health points */
  maxHealth: number;
  /** Pollution per tick while active */
  pollutionPerTick: number;
  /** Mining rate (items/tick at richness 1.0) for extractors */
  miningRate: number;
  /** Requires a deposit of this resource type (extractors) */
  extractsResource: ResourceId | null;
  /** Special: water extractor (infinite, requires lake region) */
  requiresLake: boolean;
  /** Tech required to unlock the building itself */
  unlockedBy: TechId | null;
  /** Turret stats (defense buildings) */
  turret?: {
    damage: number;
    attackSpeed: number; // attacks per tick
    usesAmmo: boolean;
    ammoPerAttack: number;
  };
  /** Wall: absorbs damage before buildings */
  wallHp?: number;
  /** Accumulator stats */
  accumulator?: {
    capacity: number;
    chargeRate: number;
    dischargeRate: number;
  };
  /** Energy storage for fluid buffers */
  fluidBufferCapacity: number;
  /** Item buffer capacity per slot */
  itemBufferCapacity: number;
}

// ── Map / Regions ───────────────────────────────────────────────────

export interface Coords {
  x: number;
  y: number;
}

export interface ResourceDeposit {
  resource: ResourceId;
  amount: number;
  richness: number; // 0.5 to 2.0
}

export interface Region {
  id: RegionId;
  x: number;
  y: number;
  discovered: boolean;
  terrain: TerrainType;
  deposits: ResourceDeposit[];
  pollution: number;
  nestDensity: number; // 0-10, for threat regions
}

// ── Production Graph ────────────────────────────────────────────────

export type NodeStatus = "running" | "idle" | "starved" | "blocked" | "disabled" | "destroyed";

export interface ProductionNode {
  id: NodeId;
  type: BuildingTypeId;
  region: RegionId;
  recipe: RecipeId | null;
  /** Which deposit this extractor is assigned to (index into region.deposits) */
  assignedDeposit: number | null;
  inputBuffers: Map<ResourceId, { amount: number; capacity: number }>;
  outputBuffers: Map<ResourceId, { amount: number; capacity: number }>;
  status: NodeStatus;
  health: number;
  maxHealth: number;
  /** Progress through current craft cycle: 0.0 to 1.0 */
  craftProgress: number;
  /** Fuel stored (for burner buildings) */
  fuelStored: number;
  /** Accumulator charge (for accumulators) */
  accumulatorCharge: number;
  /** Ammo stored (for gun turrets) */
  ammoStored: number;
  /** For rocket silo: rocket parts loaded */
  rocketPartsLoaded: number;
  /** For rocket silo: satellite loaded */
  satelliteLoaded: boolean;
  /** For rocket silo: launch countdown ticks remaining (-1 = not launching) */
  launchCountdown: number;
}

export interface ProductionEdge {
  id: EdgeId;
  sourceNode: NodeId;
  destNode: NodeId;
  resource: ResourceId;
  throughputLimit: number;
  priority: number; // 1 (highest) to 10 (lowest), default 5
  transportDelay: number; // ticks
  /** Items/fluid in transit */
  inTransit: Array<{ amount: number; arrivesAtTick: number }>;
  /** Actual flow last tick */
  currentFlow: number;
}

// ── Tech Tree ───────────────────────────────────────────────────────

export interface Technology {
  id: TechId;
  name: string;
  cost: ResourceAmount[]; // science packs required (total)
  prerequisites: TechId[];
  unlocks: {
    recipes?: RecipeId[];
    buildings?: BuildingTypeId[];
    bonuses?: string[]; // e.g., "throughput-25"
  };
  repeatable: boolean;
}

export type ResearchStatus = "locked" | "available" | "in_progress" | "completed";

export interface ResearchState {
  techId: TechId;
  status: ResearchStatus;
  /** For repeatable techs */
  level: number;
  /** Accumulated science packs toward completion (fractional) */
  accumulated: Map<ResourceId, number>;
}

// ── Power ───────────────────────────────────────────────────────────

export interface PowerState {
  supply: number;
  demand: number;
  satisfaction: number;
  accumulatorCharge: number;
  accumulatorCapacity: number;
}

// ── Scoring ─────────────────────────────────────────────────────────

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

// ── Difficulty ──────────────────────────────────────────────────────

export type Difficulty = "peaceful" | "easy" | "normal" | "hard" | "deathworld";

export interface DifficultySettings {
  depositSizeMultiplier: number;
  attackFrequencyMultiplier: number;
  attackScalingMultiplier: number;
  startingInventoryMultiplier: number;
}

export const DIFFICULTY_SETTINGS: Record<Difficulty, DifficultySettings> = {
  peaceful:   { depositSizeMultiplier: 1.5,  attackFrequencyMultiplier: 0,   attackScalingMultiplier: 0,   startingInventoryMultiplier: 2.0 },
  easy:       { depositSizeMultiplier: 1.25, attackFrequencyMultiplier: 0.5, attackScalingMultiplier: 0.5, startingInventoryMultiplier: 1.5 },
  normal:     { depositSizeMultiplier: 1.0,  attackFrequencyMultiplier: 1.0, attackScalingMultiplier: 1.0, startingInventoryMultiplier: 1.0 },
  hard:       { depositSizeMultiplier: 0.75, attackFrequencyMultiplier: 1.5, attackScalingMultiplier: 1.5, startingInventoryMultiplier: 0.75 },
  deathworld: { depositSizeMultiplier: 0.5,  attackFrequencyMultiplier: 2.0, attackScalingMultiplier: 2.0, startingInventoryMultiplier: 0.5 },
};

// ── Game State ──────────────────────────────────────────────────────

export interface GameState {
  tick: number;
  seed: number;
  difficulty: Difficulty;
  regions: Map<RegionId, Region>;
  nodes: Map<NodeId, ProductionNode>;
  edges: Map<EdgeId, ProductionEdge>;
  research: Map<TechId, ResearchState>;
  /** Current research target */
  currentResearch: TechId | null;
  power: PowerState;
  nextId: number;
  log: string[];
  won: boolean;
  /** Cumulative stats for scoring */
  stats: {
    totalResourcesMined: number;
    totalResourcesWasted: number;
    peakScienceRate: number;
    buildingsConstructed: number;
    buildingsLost: number;
  };
  /** Logistics tech level (affects throughput and transport cost) */
  logisticsLevel: number;
  /** Mining productivity level (repeatable tech) */
  miningProductivityLevel: number;
  /** Turret damage level (repeatable tech) */
  turretDamageLevel: number;
}

// ── Result Types ────────────────────────────────────────────────────

export interface CommandResult<T = unknown> {
  ok: true;
  data: T;
}

export interface CommandError {
  ok: false;
  error: string;
  suggestion?: string;
}

export type Result<T = unknown> = CommandResult<T> | CommandError;

export function ok<T>(data: T): CommandResult<T> {
  return { ok: true, data };
}

export function err(error: string, suggestion?: string): CommandError {
  return { ok: false, error, suggestion };
}
