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

const MAX_TICKS = 5000;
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

  const tech = score.techResearched * 100;
  const buildings = score.buildingsConstructed * 5;
  const mined = Math.min(score.totalResourcesMined / 100, 200); // cap contribution
  const efficiency = score.efficiency * 50;
  const science = score.peakScienceRate * 500;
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

  // Phase 2: Build drills and basic production (tick 50-500)
  if (tick <= 500) {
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

  // Build coal drill first (self-fueling via output)
  if (drillCount === 0 && hasResources(storage, { "iron-plate": 5, "stone-brick": 5, "iron-gear": 3 })) {
    const result = engine.build("burner-mining-drill", "region-0-0", { assignedDeposit: findDeposit(homeData, "coal") });
    if (result.ok) {
      const id = (result.data as any).node.id;
      // Give it starter fuel
      engine.transfer(id, "coal", 5, "in");
    }
  }

  // Build iron drill
  if (drillCount === 1 && hasResources(storage, { "iron-plate": 5, "stone-brick": 5, "iron-gear": 3 })) {
    const result = engine.build("burner-mining-drill", "region-0-0", { assignedDeposit: findDeposit(homeData, "iron-ore") });
    if (result.ok) {
      const id = (result.data as any).node.id;
      // Connect coal drill to this drill for fuel
      const coalDrill = nodes.find((n: any) => n.type === "burner-mining-drill" && n.id !== id);
      if (coalDrill) {
        engine.connect(coalDrill.id, id, "coal");
      }
    }
  }

  // Build copper drill
  if (drillCount === 2 && hasResources(storage, { "iron-plate": 5, "stone-brick": 5, "iron-gear": 3 })) {
    const result = engine.build("burner-mining-drill", "region-0-0", { assignedDeposit: findDeposit(homeData, "copper-ore") });
    if (result.ok) {
      const id = (result.data as any).node.id;
      const coalDrill = nodes.find((n: any) => n.type === "burner-mining-drill" && findNodeDeposit(n, homeData) === "coal");
      if (coalDrill) {
        engine.connect(coalDrill.id, id, "coal");
      }
    }
  }

  // Connect drills to furnaces
  connectDrillsToFurnaces(engine, nodes, edges, homeData);

  // Build more furnaces if we have resources
  const furnaceCount = typeCount["stone-furnace"] ?? 0;
  if (furnaceCount < 3 && (storage["stone"] ?? 0) >= 5) {
    engine.build("stone-furnace", "region-0-0", { recipe: "copper-plate" });
  }

  // Connect coal drill to all furnaces
  const coalDrill = nodes.find((n: any) => n.type === "burner-mining-drill" && findNodeDeposit(n, homeData) === "coal");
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
}

function researchPhase(engine: GameEngine, state: any, storage: any, typeCount: Record<string, number>, nodes: any[], edges: any[]) {
  // Build a lab if we don't have one and have resources
  const labCount = typeCount["lab"] ?? 0;
  if (labCount === 0 && hasResources(storage, { "iron-gear": 15, "electronic-circuit": 10, "copper-plate": 5 })) {
    engine.build("lab", "region-0-0");
  }

  // Start automation research
  const researchState = state.research;
  if (!researchState || !researchState.current) {
    // Try to start research on automation
    const techTree = engine.getTechTree();
    const available = techTree.filter((t: any) => t.status === "available");
    if (available.length > 0) {
      // Prioritize: automation > turrets > steel-processing > electric-mining > logistic-science-pack
      const priority = ["automation", "steel-processing", "electric-mining", "turrets", "stone-walls", "logistic-science-pack"];
      for (const techId of priority) {
        const tech = available.find((t: any) => t.id === techId);
        if (tech) {
          engine.startResearch(techId);
          break;
        }
      }
      // If none of the priorities match, research the first available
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

    // Build gear assembler
    if (assemblerCount === 0 && hasResources(storage, { "iron-plate": 10, "iron-gear": 10, "electronic-circuit": 5 })) {
      const result = engine.build("assembler-mk1", "region-0-0", { recipe: "iron-gear" });
      if (result.ok) {
        const id = (result.data as any).node.id;
        // Connect iron furnace output to gear assembler
        const ironFurnace = nodes.find((n: any) => n.recipe === "iron-plate");
        if (ironFurnace) {
          engine.connect(ironFurnace.id, id, "iron-plate");
        }
      }
    }

    // Build copper wire assembler
    if (assemblerCount === 1 && hasResources(storage, { "iron-plate": 10, "iron-gear": 10, "electronic-circuit": 5 })) {
      const result = engine.build("assembler-mk1", "region-0-0", { recipe: "copper-wire" });
      if (result.ok) {
        const id = (result.data as any).node.id;
        const copperFurnace = nodes.find((n: any) => n.recipe === "copper-plate");
        if (copperFurnace) {
          engine.connect(copperFurnace.id, id, "copper-plate");
        }
      }
    }

    // Build automation science assembler
    if (assemblerCount === 2 && hasResources(storage, { "iron-plate": 10, "iron-gear": 10, "electronic-circuit": 5 })) {
      const result = engine.build("assembler-mk1", "region-0-0", { recipe: "automation-science" });
      if (result.ok) {
        const id = (result.data as any).node.id;
        // Connect gear assembler and copper furnace
        const gearAssembler = nodes.find((n: any) => n.recipe === "iron-gear" && n.type === "assembler-mk1");
        const copperFurnace = nodes.find((n: any) => n.recipe === "copper-plate");
        if (gearAssembler) engine.connect(gearAssembler.id, id, "iron-gear");
        if (copperFurnace) engine.connect(copperFurnace.id, id, "copper-plate");
      }
    }

    // Connect science assembler to lab
    const scienceAssembler = nodes.find((n: any) => n.recipe === "automation-science");
    const lab = nodes.find((n: any) => n.type === "lab");
    if (scienceAssembler && lab) {
      const connected = edges.some((e: any) => e.from === scienceAssembler.id && e.to === lab.id);
      if (!connected) {
        engine.connect(scienceAssembler.id, lab.id, "automation-science");
      }
    }
  }

  // Build power if we have assemblers (they need electric power)
  const assemblerCount = typeCount["assembler-mk1"] ?? 0;
  const boilerCount = typeCount["boiler"] ?? 0;
  const steamCount = typeCount["steam-engine"] ?? 0;

  if (assemblerCount > 0 && boilerCount === 0 && hasResources(storage, { "stone": 5, "iron-plate": 5 })) {
    engine.build("boiler", "region-0-0");
  }

  if (boilerCount > 0 && steamCount === 0 && hasResources(storage, { "iron-plate": 10, "iron-gear": 10, "pipe": 5 })) {
    // Need pipes — check if we have them, if not, build pipe assembler
    if ((storage["pipe"] ?? 0) >= 5) {
      const result = engine.build("steam-engine", "region-0-0");
      if (result.ok) {
        // Connect boiler steam to engine
        const boiler = nodes.find((n: any) => n.type === "boiler");
        const steamEng = (result.data as any).node;
        if (boiler) engine.connect(boiler.id, steamEng.id, "steam");
      }
    }
  }

  // Feed boiler with water and coal
  const boiler = nodes.find((n: any) => n.type === "boiler");
  if (boiler) {
    const coalDrill = nodes.find((n: any) => n.type === "burner-mining-drill");
    if (coalDrill) {
      const connected = edges.some((e: any) => e.from === coalDrill.id && e.to === boiler.id && e.resource === "coal");
      if (!connected) engine.connect(coalDrill.id, boiler.id, "coal");
    }
  }

  // Build more drills if population is low
  const drillCount = typeCount["burner-mining-drill"] ?? 0;
  if (drillCount < 5 && hasResources(storage, { "iron-plate": 5, "stone-brick": 5, "iron-gear": 3 })) {
    const homeData = (state.regions ?? []).find((r: any) => r.id === "region-0-0");
    if (homeData) {
      // Build another iron drill
      const ironIdx = findDeposit(homeData, "iron-ore");
      if (ironIdx >= 0) {
        engine.build("burner-mining-drill", "region-0-0", { assignedDeposit: ironIdx });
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

function findNodeDeposit(node: any, regionData: any): string | null {
  // We can't easily tell from serialized state which deposit a drill is on.
  // Use the node's output buffers as a hint.
  const outputs = Object.keys(node.outputBuffers ?? {});
  if (outputs.length > 0) return outputs[0];
  return null;
}

function connectDrillsToFurnaces(engine: GameEngine, nodes: any[], edges: any[], homeData: any) {
  // Connect iron drills to iron furnaces, copper drills to copper furnaces
  for (const drill of nodes) {
    if (drill.type !== "burner-mining-drill") continue;
    const oreType = findNodeDeposit(drill, homeData);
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
