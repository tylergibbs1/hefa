import {
  type Region, type ResourceDeposit, type TerrainType, type Difficulty,
  type DifficultySettings, DIFFICULTY_SETTINGS,
  regionId, resourceId,
} from "./types.js";
import { SeededRng } from "./rng.js";
import { R } from "./data.js";

export function makeRegionId(x: number, y: number): string {
  return `region-${x}-${y}`;
}

function distance(x: number, y: number): number {
  return Math.abs(x) + Math.abs(y);
}

interface DepositSpec {
  resource: string;
  minAmount: number;
  maxAmount: number;
  /** Min distance from center to appear */
  minDistance: number;
}

const DEPOSIT_SPECS: DepositSpec[] = [
  { resource: "iron-ore",    minAmount: 30000, maxAmount: 120000, minDistance: 0 },
  { resource: "copper-ore",  minAmount: 20000, maxAmount: 80000,  minDistance: 0 },
  { resource: "coal",        minAmount: 15000, maxAmount: 60000,  minDistance: 0 },
  { resource: "stone",       minAmount: 10000, maxAmount: 40000,  minDistance: 0 },
  { resource: "crude-oil",   minAmount: 50000, maxAmount: 200000, minDistance: 3 },
  { resource: "uranium-ore", minAmount: 10000, maxAmount: 30000,  minDistance: 5 },
];

const TERRAIN_WEIGHTS: TerrainType[] = [
  "plains", "plains", "plains", "plains", // 40%
  "forest", "forest",                     // 20%
  "desert", "desert",                     // 20%
  "marshland",                            // 10%
  "mountains",                            // 10%
];

export function generateRegion(x: number, y: number, seed: number, difficulty: Difficulty): Region {
  const rng = new SeededRng(seed + x * 10007 + y * 100003);
  const diff = DIFFICULTY_SETTINGS[difficulty];
  const dist = distance(x, y);

  // Home region is always plains with guaranteed resources
  if (x === 0 && y === 0) {
    return {
      id: regionId(makeRegionId(0, 0)),
      x: 0, y: 0,
      discovered: true,
      terrain: "plains",
      deposits: [
        makeDeposit("iron-ore", 80000, 1.0, diff),
        makeDeposit("copper-ore", 40000, 1.0, diff),
        makeDeposit("coal", 30000, 1.0, diff),
        makeDeposit("stone", 20000, 1.0, diff),
        { resource: resourceId("water"), amount: Infinity, richness: 1.0 },
      ],
      pollution: 0,
      nestDensity: 0,
    };
  }

  // Terrain: lake chance at distance 2+
  let terrain: TerrainType;
  if (dist >= 2 && rng.chance(0.15)) {
    terrain = "lake";
  } else {
    terrain = TERRAIN_WEIGHTS[rng.int(0, TERRAIN_WEIGHTS.length - 1)];
  }

  // Generate deposits
  const deposits: ResourceDeposit[] = [];
  const richness = Math.min(2.0, 0.8 + dist * 0.15);

  for (const spec of DEPOSIT_SPECS) {
    if (dist < spec.minDistance) continue;

    // Probability for common resources
    let prob: number;
    if (spec.resource === "crude-oil" || spec.resource === "uranium-ore") {
      prob = 0.3;
    } else if (spec.resource === "stone") {
      prob = 0.3;
    } else {
      prob = 0.6;
    }

    if (rng.chance(prob)) {
      const baseAmount = rng.int(spec.minAmount, spec.maxAmount);
      const terrainMul = terrain === "mountains" ? 2.0 : 1.0;
      const amount = Math.round(baseAmount * diff.depositSizeMultiplier * terrainMul);
      const depositRichness = Math.min(2.0, richness + rng.float(-0.2, 0.2));
      deposits.push({
        resource: resourceId(spec.resource),
        amount,
        richness: Math.round(depositRichness * 100) / 100,
      });
    }
  }

  // Nest density increases with distance
  const nestDensity = Math.min(10, Math.floor(dist * 1.5));

  return {
    id: regionId(makeRegionId(x, y)),
    x, y,
    discovered: dist <= 1, // home + adjacent are discovered
    terrain,
    deposits,
    pollution: 0,
    nestDensity,
  };
}

function makeDeposit(resource: string, amount: number, richness: number, diff: DifficultySettings): ResourceDeposit {
  return {
    resource: resourceId(resource),
    amount: Math.round(amount * diff.depositSizeMultiplier),
    richness,
  };
}

/** Generate the initial map (home + all within radius 2) */
export function generateInitialMap(seed: number, difficulty: Difficulty): Map<string, Region> {
  const regions = new Map<string, Region>();

  // Generate regions in a radius of 3 (but only discover up to 1)
  for (let x = -3; x <= 3; x++) {
    for (let y = -3; y <= 3; y++) {
      if (distance(x, y) > 3) continue;
      const region = generateRegion(x, y, seed, difficulty);
      regions.set(makeRegionId(x, y), region);
    }
  }

  return regions;
}
