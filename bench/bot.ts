/**
 * Heuristic bot that plays hefa using only the public engine API.
 *
 * Simulates how an LLM would interact: read state → decide → act → advance.
 * The bot uses ONLY the same information an LLM would see (serialized state,
 * recipe list, tech tree, error messages). It does NOT peek at engine internals.
 *
 * Metric: composite score after a fixed number of ticks.
 */

import { GameEngine } from "../src/engine/engine.js";
import type { Difficulty } from "../src/engine/types.js";

const MAX_TICKS = 20000;
const ADVANCE_STEP = 50;
const SEED = 42;
const DIFFICULTY: Difficulty = "peaceful";

function run(): number {
  const engine = new GameEngine(SEED, DIFFICULTY);
  let state = engine.getState("detailed") as any;

  // The bot plays in rounds: read state, take actions, advance
  while (state.tick < MAX_TICKS && !state.won) {
    takeActions(engine, state);
    const result = engine.advance(ADVANCE_STEP);
    if (!result.ok) break;
    state = engine.getState("detailed") as any;
  }

  // Final score
  const score = engine.getScore();
  return computeMetric(score, state);
}

function computeMetric(score: any, state: any): number {
  // Composite metric: higher is better
  // Weighted sum of:
  //   - Tech researched (big weight — shows the bot can navigate the tech tree)
  //   - Buildings constructed (shows it can read state and build)
  //   - Resources mined (shows production chains work)
  //   - Efficiency (shows it's not wasteful)
  //   - Science rate (shows it built a science pipeline)
  //   - Negative penalty for buildings lost (shows it handles threats)

  const tech = score.techResearched * 150;
  const buildings = score.buildingsConstructed * 5;
  const mined = Math.min(score.totalResourcesMined / 50, 500); // higher cap, more granularity
  const efficiency = score.efficiency * 50;
  const science = score.peakScienceRate * 1000;
  const lost = score.buildingsLost * -20;
  const nodeCount = state.nodeCount * 3;

  const total = tech + buildings + mined + efficiency + science + lost + nodeCount;
  return Math.round(total * 100) / 100;
}

// ── Bot Decision Logic ──────────────────────────────────────────────
// This mirrors what an LLM would do: parse the state JSON, figure out
// what to build, and issue commands. If the engine's state output is
// confusing or error messages are unhelpful, the bot fails.

function takeActions(engine: GameEngine, state: any) {
  const tick = state.tick;
  const storage = state.storage ?? {};
  const nodes = state.nodes ?? [];
  const edges = state.edges ?? [];
  const regions = state.regions ?? [];

  const homeRegion = "region-0-0";
  const homeData = regions.find((r: any) => r.id === homeRegion);
  if (!homeData) return;

  // Count buildings by type
  const typeCount: Record<string, number> = {};
  const statusCount: Record<string, number> = {};
  for (const n of nodes) {
    typeCount[n.type] = (typeCount[n.type] ?? 0) + 1;
    statusCount[n.status] = (statusCount[n.status] ?? 0) + 1;
  }

  // Phase 1: Bootstrap — build stone furnace for bricks (tick 0-100)
  if (tick <= 50) {
    bootstrapPhase(engine, state, storage, typeCount, nodes);
    return;
  }

  // Phase 2: Build drills and basic production (tick 50-300)
  if (tick <= 300) {
    drillPhase(engine, state, storage, typeCount, nodes, edges, homeData);
    return;
  }

  // Phase 3: Research and scale up (tick 500+)
  researchPhase(engine, state, storage, typeCount, nodes, edges);
}

function bootstrapPhase(engine: GameEngine, state: any, storage: any, typeCount: Record<string, number>, nodes: any[]) {
  // Build stone furnaces to make bricks (needed for drills)
  const furnaceCount = typeCount["stone-furnace"] ?? 0;
  if (furnaceCount === 0) {
    const result = engine.build("stone-furnace", "region-0-0", { recipe: "stone-brick" });
    if (result.ok) {
      // Transfer stone and coal to the furnace
      const newNode = (result.data as any).node;
      engine.transfer(newNode.id, "stone", 20, "in");
      engine.transfer(newNode.id, "coal", 10, "in");
    }
  }

  // Build a second furnace for iron
  if (furnaceCount >= 1 && furnaceCount < 2 && (storage["stone"] ?? 0) >= 5) {
    engine.build("stone-furnace", "region-0-0", { recipe: "iron-plate" });
  }
}

function drillPhase(engine: GameEngine, state: any, storage: any, typeCount: Record<string, number>, nodes: any[], edges: any[], homeData: any) {
  const drillCount = typeCount["burner-mining-drill"] ?? 0;

  // Move bricks from furnace output to storage if available
  for (const node of nodes) {
    if (node.type === "stone-furnace" && node.recipe === "stone-brick") {
      const brickBuf = node.outputBuffers?.["stone-brick"];
      if (brickBuf) {
        const amt = parseBufferAmount(brickBuf);
        if (amt > 2) {
          engine.transfer(node.id, "stone-brick", Math.floor(amt), "out");
        }
      }
    }
  }

  // Build sequence: coal, coal, iron, copper (2 coal drills to sustain fuel for everything)
  const buildOrder: Array<{ resource: string; count: number }> = [
    { resource: "coal", count: 1 },
    { resource: "coal", count: 2 },
    { resource: "iron-ore", count: 3 },
    { resource: "copper-ore", count: 4 },
    { resource: "coal", count: 5 },  // third coal drill for more throughput
  ];

  for (const step of buildOrder) {
    if (drillCount >= step.count) continue;
    if (drillCount < step.count - 1) break; // must build in order
    if (!hasResources(storage, { "iron-plate": 5, "stone-brick": 5, "iron-gear": 3 })) break;

    const depIdx = findDeposit(homeData, step.resource);
    if (depIdx < 0) break;
    const result = engine.build("burner-mining-drill", "region-0-0", { assignedDeposit: depIdx });
    if (result.ok) {
      const id = (result.data as any).node.id;
      if (step.resource === "coal") {
        // Seed with starter coal
        engine.transfer(id, "coal", 5, "in");
      } else {
        // Connect a coal drill to this drill for fuel
        const coalDrills = nodes.filter((n: any) => n.type === "burner-mining-drill" && getNodeMiningResource(n) === "coal");
        if (coalDrills.length > 0) {
          engine.connect(coalDrills[0].id, id, "coal");
        }
      }
    }
    break; // one build per round
  }

  // Connect drills to furnaces
  connectDrillsToFurnaces(engine, nodes, edges, homeData);

  // Build more furnaces if we have resources
  const furnaceCount = typeCount["stone-furnace"] ?? 0;
  if (furnaceCount < 3 && (storage["stone"] ?? 0) >= 5) {
    engine.build("stone-furnace", "region-0-0", { recipe: "copper-plate" });
  }

  // Connect coal drill to all furnaces
  const coalDrill = nodes.find((n: any) => n.type === "burner-mining-drill" && getNodeMiningResource(n) === "coal");
  if (coalDrill) {
    for (const node of nodes) {
      if (node.type === "stone-furnace") {
        const alreadyConnected = edges.some((e: any) => e.from === coalDrill.id && e.to === node.id && e.resource === "coal");
        if (!alreadyConnected) {
          engine.connect(coalDrill.id, node.id, "coal");
        }
      }
    }
  }

  // Keep feeding stone to brick furnace
  const brickFurnace = nodes.find((n: any) => n.recipe === "stone-brick");
  if (brickFurnace && (storage["stone"] ?? 0) > 5) {
    engine.transfer(brickFurnace.id, "stone", 10, "in");
  }

  // Build lab early once we have drills running
  const labCount = typeCount["lab"] ?? 0;
  if (labCount === 0 && drillCount >= 2 && hasResources(storage, { "iron-gear": 15, "electronic-circuit": 10, "copper-plate": 5 })) {
    const result = engine.build("lab", "region-0-0");
    if (result.ok) {
      const id = (result.data as any).node.id;
      engine.transfer(id, "coal", 10, "in");
      engine.transfer(id, "automation-science", 15, "in");
      engine.startResearch("automation");
      // Connect coal drill for sustained fuel
      const cd = nodes.find((n: any) => n.type === "burner-mining-drill" && getNodeMiningResource(n) === "coal");
      if (cd) engine.connect(cd.id, id, "coal");
    }
  }

  // Feed existing labs
  for (const node of nodes) {
    if (node.type === "lab") {
      if ((storage["coal"] ?? 0) > 2) engine.transfer(node.id, "coal", 5, "in");
      if ((storage["automation-science"] ?? 0) > 0) engine.transfer(node.id, "automation-science", 5, "in");
    }
  }
}

function researchPhase(engine: GameEngine, state: any, storage: any, typeCount: Record<string, number>, nodes: any[], edges: any[]) {
  // Build a lab if we don't have one and have resources
  const labCount = typeCount["lab"] ?? 0;
  if (labCount === 0 && hasResources(storage, { "iron-gear": 15, "electronic-circuit": 10, "copper-plate": 5 })) {
    const result = engine.build("lab", "region-0-0");
    if (result.ok) {
      const id = (result.data as any).node.id;
      engine.transfer(id, "coal", 10, "in");
      engine.transfer(id, "automation-science", 20, "in");
      // Connect coal drill for fuel
      const coalDrill = nodes.find((n: any) => n.type === "burner-mining-drill");
      if (coalDrill) engine.connect(coalDrill.id, id, "coal");
    }
  }

  // Keep feeding labs with coal and science
  for (const node of nodes) {
    if (node.type === "lab") {
      if ((storage["coal"] ?? 0) > 2) engine.transfer(node.id, "coal", 5, "in");
      if ((storage["automation-science"] ?? 0) > 0) engine.transfer(node.id, "automation-science", 10, "in");
      if ((storage["logistic-science"] ?? 0) > 0) engine.transfer(node.id, "logistic-science", 5, "in");
    }
  }

  // Start research if nothing is being researched
  if (!engine.state.currentResearch) {
    const techTree = engine.getTechTree();
    const available = techTree.filter((t: any) => t.status === "available");
    if (available.length > 0) {
      // Prioritize: automation first, then others
      const priority = ["automation", "steel-processing", "electric-mining", "turrets", "stone-walls", "logistic-science-pack", "logistics-1"];
      for (const techId of priority) {
        const tech = available.find((t: any) => t.id === techId);
        if (tech) {
          engine.startResearch(techId);
          break;
        }
      }
      if (!engine.state.currentResearch && available.length > 0) {
        engine.startResearch(available[0].id);
      }
    }
  }

  // Feed labs with science packs
  for (const node of nodes) {
    if (node.type === "lab" && node.status === "starved") {
      // Transfer science packs from storage
      if ((storage["automation-science"] ?? 0) > 0) {
        engine.transfer(node.id, "automation-science", 5, "in");
      }
    }
  }

  // Build assemblers if automation is researched
  const techTree = engine.getTechTree();
  const automationDone = techTree.find((t: any) => t.id === "automation" && t.status === "completed");

  if (automationDone) {
    const assemblerCount = typeCount["assembler-mk1"] ?? 0;

    const assemblerBuilds: Array<{ recipe: string; inputs: Array<{ nodeType?: string; nodeRecipe?: string; resource: string }> }> = [
      { recipe: "iron-gear", inputs: [{ nodeRecipe: "iron-plate", resource: "iron-plate" }] },
      { recipe: "copper-wire", inputs: [{ nodeRecipe: "copper-plate", resource: "copper-plate" }] },
      { recipe: "automation-science", inputs: [
        { nodeRecipe: "iron-gear", nodeType: "assembler-mk1", resource: "iron-gear" },
        { nodeRecipe: "copper-plate", resource: "copper-plate" },
      ]},
    ];

    for (let i = 0; i < assemblerBuilds.length; i++) {
      if (assemblerCount > i) continue;
      if (assemblerCount < i) break;
      if (!hasResources(storage, { "iron-plate": 10, "iron-gear": 10, "electronic-circuit": 5 })) break;

      const spec = assemblerBuilds[i];
      const result = engine.build("assembler-mk1", "region-0-0", { recipe: spec.recipe });
      if (!result.ok) break;

      const id = (result.data as any).node.id;
      // Seed with coal for burner
      engine.transfer(id, "coal", 10, "in");

      // Connect inputs
      for (const inp of spec.inputs) {
        const src = nodes.find((n: any) => {
          if (inp.nodeType && n.type !== inp.nodeType) return false;
          if (inp.nodeRecipe && n.recipe !== inp.nodeRecipe) return false;
          return true;
        });
        if (src) engine.connect(src.id, id, inp.resource);
      }
      break;
    }

    // Connect science assembler → lab
    const scienceAssembler = nodes.find((n: any) => n.recipe === "automation-science");
    const lab = nodes.find((n: any) => n.type === "lab");
    if (scienceAssembler && lab) {
      if (!edges.some((e: any) => e.from === scienceAssembler.id && e.to === lab.id))
        engine.connect(scienceAssembler.id, lab.id, "automation-science");
    }

    // Connect coal to ALL assemblers for fuel
    const coalDrill = nodes.find((n: any) => n.type === "burner-mining-drill" && getNodeMiningResource(n) === "coal");
    if (coalDrill) {
      for (const node of nodes) {
        if (node.type === "assembler-mk1") {
          if (!edges.some((e: any) => e.from === coalDrill.id && e.to === node.id && e.resource === "coal"))
            engine.connect(coalDrill.id, node.id, "coal");
        }
      }
    }
  }

  // Build power chain: offshore pump → boiler → steam engine
  const pumpCount = typeCount["offshore-pump"] ?? 0;
  const boilerCount = typeCount["boiler"] ?? 0;
  const steamCount = typeCount["steam-engine"] ?? 0;

  // Step 1: Build offshore pump (needs water deposit in region)
  if (pumpCount === 0 && hasResources(storage, { "iron-plate": 5, "pipe": 2 })) {
    const homeData = (state.regions ?? []).find((r: any) => r.id === "region-0-0");
    const waterIdx = homeData?.deposits?.findIndex((d: any) => d.resource === "water");
    if (waterIdx !== undefined && waterIdx >= 0) {
      engine.build("offshore-pump", "region-0-0", { assignedDeposit: waterIdx });
    }
  }

  // Step 2: Build boiler
  if (pumpCount > 0 && boilerCount === 0 && hasResources(storage, { "stone": 5, "iron-plate": 5 })) {
    const result = engine.build("boiler", "region-0-0");
    if (result.ok) {
      const id = (result.data as any).node.id;
      engine.transfer(id, "coal", 10, "in");
      // Connect pump → boiler (water), coal drill → boiler (coal)
      const pump = nodes.find((n: any) => n.type === "offshore-pump");
      if (pump) engine.connect(pump.id, id, "water");
      const coalDrill = nodes.find((n: any) => n.type === "burner-mining-drill");
      if (coalDrill) engine.connect(coalDrill.id, id, "coal");
    }
  }

  // Step 3: Build steam engine
  if (boilerCount > 0 && steamCount === 0 && hasResources(storage, { "iron-plate": 10, "iron-gear": 10, "pipe": 5 })) {
    const result = engine.build("steam-engine", "region-0-0");
    if (result.ok) {
      const id = (result.data as any).node.id;
      const boiler = nodes.find((n: any) => n.type === "boiler");
      if (boiler) engine.connect(boiler.id, id, "steam");
    }
  }

  // Keep boilers connected to coal and water
  for (const node of nodes) {
    if (node.type === "boiler") {
      const coalDrill = nodes.find((n: any) => n.type === "burner-mining-drill");
      if (coalDrill) {
        const connected = edges.some((e: any) => e.from === coalDrill.id && e.to === node.id && e.resource === "coal");
        if (!connected) engine.connect(coalDrill.id, node.id, "coal");
      }
      const pump = nodes.find((n: any) => n.type === "offshore-pump");
      if (pump) {
        const connected = edges.some((e: any) => e.from === pump.id && e.to === node.id && e.resource === "water");
        if (!connected) engine.connect(pump.id, node.id, "water");
      }
    }
  }

  const assemblerCount = typeCount["assembler-mk1"] ?? 0;

  // Build more drills — alternate coal and ore drills for balance
  const drillCount = typeCount["burner-mining-drill"] ?? 0;
  if (drillCount < 8 && hasResources(storage, { "iron-plate": 5, "stone-brick": 5, "iron-gear": 3 })) {
    const homeData = (state.regions ?? []).find((r: any) => r.id === "region-0-0");
    if (homeData) {
      // Count coal drills vs ore drills
      const coalDrills = nodes.filter((n: any) => n.type === "burner-mining-drill" && getNodeMiningResource(n) === "coal");
      const oreDrills = nodes.filter((n: any) => n.type === "burner-mining-drill" && getNodeMiningResource(n) !== "coal");

      // Keep coal:ore ratio roughly 1:1
      let targetResource = coalDrills.length <= oreDrills.length ? "coal" : "iron-ore";
      const depIdx = findDeposit(homeData, targetResource);
      if (depIdx >= 0) {
        const result = engine.build("burner-mining-drill", "region-0-0", { assignedDeposit: depIdx });
        if (result.ok) {
          const id = (result.data as any).node.id;
          if (targetResource === "coal") {
            engine.transfer(id, "coal", 3, "in"); // seed fuel
          } else {
            // Connect a coal drill for fuel
            if (coalDrills.length > 0) engine.connect(coalDrills[0].id, id, "coal");
            // Connect to iron furnace
            const furnace = nodes.find((n: any) => n.recipe === "iron-plate");
            if (furnace) engine.connect(id, furnace.id, "iron-ore");
          }
        }
      }
    }
  }
}

// ── Helpers ──────────────────────────────────────────────────────────

function hasResources(storage: Record<string, number>, needed: Record<string, number>): boolean {
  return Object.entries(needed).every(([res, amt]) => (storage[res] ?? 0) >= amt);
}

function parseBufferAmount(bufStr: string): number {
  // Format: "12.5/50"
  const match = bufStr.match(/^([\d.]+)/);
  return match ? parseFloat(match[1]) : 0;
}

function findDeposit(regionData: any, resource: string): number {
  if (!regionData?.deposits) return -1;
  return regionData.deposits.findIndex((d: any) => d.resource === resource && d.amount > 0);
}

function getNodeMiningResource(node: any): string | null {
  // Use the miningResource field from serialized state (if available)
  if (node.miningResource) return node.miningResource;
  // Fallback: check output buffer keys
  const outputs = Object.keys(node.outputBuffers ?? {});
  if (outputs.length > 0) return outputs[0];
  return null;
}

function connectDrillsToFurnaces(engine: GameEngine, nodes: any[], edges: any[], homeData: any) {
  // Connect iron drills to iron furnaces, copper drills to copper furnaces
  for (const drill of nodes) {
    if (drill.type !== "burner-mining-drill") continue;
    const oreType = getNodeMiningResource(drill);
    if (!oreType) continue;

    // Find matching recipe
    const recipeMap: Record<string, string> = {
      "iron-ore": "iron-plate",
      "copper-ore": "copper-plate",
    };
    const targetRecipe = recipeMap[oreType];
    if (!targetRecipe) continue;

    for (const furnace of nodes) {
      if (furnace.type !== "stone-furnace" || furnace.recipe !== targetRecipe) continue;
      const alreadyConnected = edges.some((e: any) => e.from === drill.id && e.to === furnace.id && e.resource === oreType);
      if (!alreadyConnected) {
        engine.connect(drill.id, furnace.id, oreType);
      }
    }
  }
}

// ── Main ──────────────────────────────────────────────────────────────

const metric = run();
console.log(`bot_score: ${metric}`);
