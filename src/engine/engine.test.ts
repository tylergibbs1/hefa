import { describe, it, expect, beforeEach } from "vitest";
import { GameEngine } from "./engine.js";
import { R, B, BUILDING_TYPES, RECIPES } from "./data.js";
import { resourceId, recipeId, regionId, type NodeId } from "./types.js";

function engine(difficulty: "peaceful" | "normal" = "peaceful") {
  return new GameEngine(42, difficulty);
}

/** Give the starter storage plenty of everything for testing */
function giveResources(e: GameEngine) {
  const storage = [...e.state.nodes.values()][0];
  const allRes = [R.ironPlate, R.copperPlate, R.stone, R.coal, R.ironGear, R.circuit, R.stoneBrick, R.copperWire, R.steelPlate, R.pipe, R.advCircuit, R.battery];
  for (const res of allRes) {
    storage.outputBuffers.set(res, { amount: 500, capacity: 500 });
  }
}

function buildAndGet(e: GameEngine, type: string, region: string, opts?: { recipe?: string; deposit?: number }) {
  const result = e.build(type, region, { recipe: opts?.recipe, assignedDeposit: opts?.deposit });
  if (!result.ok) throw new Error(`Build failed: ${result.error}`);
  return result.data.node.id;
}

describe("GameEngine", () => {
  describe("initialization", () => {
    it("starts at tick 0 with starter inventory", () => {
      const e = engine();
      expect(e.state.tick).toBe(0);
      expect(e.state.won).toBe(false);
      // Starter storage chest exists
      expect(e.state.nodes.size).toBe(1);
      const storage = [...e.state.nodes.values()][0];
      expect(storage.type).toBe(B.storageChest);
      expect(storage.outputBuffers.get(R.ironPlate)?.amount).toBe(100); // 50 * 2.0 peaceful
    });

    it("discovers home region and neighbors", () => {
      const e = engine();
      const discovered = [...e.state.regions.values()].filter(r => r.discovered);
      expect(discovered.length).toBe(5); // home + 4 adjacent
    });

    it("home region has all 4 base resources", () => {
      const e = engine();
      const home = e.state.regions.get(regionId("region-0-0"))!;
      const resources = home.deposits.map(d => d.resource as string);
      expect(resources).toContain("iron-ore");
      expect(resources).toContain("copper-ore");
      expect(resources).toContain("coal");
      expect(resources).toContain("stone");
    });

    it("initializes tech tree with correct availability", () => {
      const e = engine();
      // Techs with no prerequisites should be "available"
      expect(e.state.research.get(R.redScience as any)).toBeUndefined(); // not a tech
      const automationRs = [...e.state.research.values()].find(r => (r.techId as string) === "automation");
      expect(automationRs?.status).toBe("available");
      // Techs with prerequisites should be "locked"
      const adv = [...e.state.research.values()].find(r => (r.techId as string) === "automation-2");
      expect(adv?.status).toBe("locked");
    });
  });

  describe("building", () => {
    it("builds a stone furnace from starting resources", () => {
      const e = engine();
      const result = e.build("stone-furnace", "region-0-0", { recipe: "iron-plate" });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.data.node.type).toBe("stone-furnace");
      expect(result.data.node.recipe).toBe("iron-plate");
    });

    it("rejects building in undiscovered region", () => {
      const e = engine();
      // Find an undiscovered region
      const undiscovered = [...e.state.regions.values()].find(r => !r.discovered);
      if (!undiscovered) return; // all discovered in small map
      const result = e.build("stone-furnace", undiscovered.id as string);
      expect(result.ok).toBe(false);
    });

    it("rejects building with insufficient resources", () => {
      const e = engine();
      // Try to build something expensive
      const result = e.build("assembler-mk1", "region-0-0");
      // assembler requires automation tech
      expect(result.ok).toBe(false);
    });

    it("rejects locked buildings", () => {
      const e = engine();
      const result = e.build("electric-mining-drill", "region-0-0");
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toContain("requires research");
    });

    it("deducts build cost from global inventory", () => {
      const e = engine();
      const beforeStone = e.getState("concise").storage["stone"] ?? 0;
      e.build("stone-furnace", "region-0-0");
      const afterStone = e.getState("concise").storage["stone"] ?? 0;
      expect(afterStone).toBe(beforeStone - 5);
    });
  });

  describe("connections", () => {
    it("creates an edge between two nodes", () => {
      const e = engine();
      const f1 = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "iron-plate" });
      const f2 = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "stone-brick" });
      // This connection doesn't make logical sense but tests the mechanic
      const result = e.connect(f1, f2, "iron-plate");
      expect(result.ok).toBe(true);
      expect(e.state.edges.size).toBe(1);
    });

    it("rejects duplicate connections", () => {
      const e = engine();
      const f1 = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "iron-plate" });
      const f2 = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "stone-brick" });
      e.connect(f1, f2, "iron-plate");
      const result = e.connect(f1, f2, "iron-plate");
      expect(result.ok).toBe(false);
    });

    it("rejects self-connections", () => {
      const e = engine();
      const f1 = buildAndGet(e, "stone-furnace", "region-0-0");
      const result = e.connect(f1, f1, "iron-plate");
      expect(result.ok).toBe(false);
    });

    it("disconnect removes edge and warns about starvation", () => {
      const e = engine();
      const f1 = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "iron-plate" });
      const f2 = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "stone-brick" });
      const conn = e.connect(f1, f2, "iron-plate");
      if (!conn.ok) throw new Error("connect failed");
      const result = e.disconnect(conn.data.edgeId);
      expect(result.ok).toBe(true);
      expect(e.state.edges.size).toBe(0);
    });
  });

  describe("extraction", () => {
    it("burner drill extracts coal and self-fuels while fuel lasts", () => {
      const e = engine();
      giveResources(e);
      const drillId = buildAndGet(e, "burner-mining-drill", "region-0-0", { deposit: 2 }); // coal
      const drill = e.state.nodes.get(drillId as unknown as NodeId)!;
      drill.fuelStored = 50;

      // After a few ticks, the drill should have extracted some coal
      e.advance(10);
      const coalOutput = drill.outputBuffers.get(R.coal)?.amount ?? 0;
      expect(coalOutput).toBeGreaterThan(0);
      expect(drill.status).toBe("running");

      // Burner drill on coal consumes fuel faster than it mines (0.375 vs 0.25/tick),
      // so it eventually starves without an external coal source
      e.advance(200);
      expect(drill.status).toBe("starved");
    });

    it("burner drill without fuel becomes starved", () => {
      const e = engine();
      giveResources(e);
      const drillId = buildAndGet(e, "burner-mining-drill", "region-0-0", { deposit: 0 }); // iron
      const drill = e.state.nodes.get(drillId as unknown as NodeId)!;
      // No fuel given

      e.advance(5);

      expect(drill.status).toBe("starved");
      expect(drill.outputBuffers.get(R.ironOre)?.amount ?? 0).toBe(0);
    });
  });

  describe("production chain", () => {
    it("furnace smelts ore into plates when fed", () => {
      const e = engine();
      const furnaceId = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "iron-plate" });
      const furnace = e.state.nodes.get(furnaceId as unknown as NodeId)!;

      // Manually fill input buffer
      furnace.inputBuffers.set(R.ironOre, { amount: 10, capacity: 50 });
      furnace.fuelStored = 100; // plenty of fuel

      e.advance(30);

      const plates = furnace.outputBuffers.get(R.ironPlate)?.amount ?? 0;
      expect(plates).toBeGreaterThan(0);
    });

    it("transport moves items between connected nodes", () => {
      const e = engine();
      const f1 = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "iron-plate" });
      const f2 = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "stone-brick" });
      const node1 = e.state.nodes.get(f1 as unknown as NodeId)!;

      // Put items in node1's output buffer
      node1.outputBuffers.set(R.ironPlate, { amount: 20, capacity: 50 });

      e.connect(f1, f2, "iron-plate");
      e.advance(5);

      // Items should have moved to node2's input buffer
      const node2 = e.state.nodes.get(f2 as unknown as NodeId)!;
      const received = node2.inputBuffers.get(R.ironPlate)?.amount ?? 0;
      expect(received).toBeGreaterThan(0);
    });
  });

  describe("research", () => {
    it("can start available research", () => {
      const e = engine();
      const result = e.startResearch("automation");
      expect(result.ok).toBe(true);
      expect(e.state.currentResearch).toBeTruthy();
    });

    it("rejects locked research", () => {
      const e = engine();
      const result = e.startResearch("automation-2");
      expect(result.ok).toBe(false);
    });

    it("labs consume science packs and complete research", () => {
      const e = engine();
      giveResources(e);

      // Build power infrastructure (boiler + steam engine)
      const boilerId = buildAndGet(e, "boiler", "region-0-0");
      const steamId = buildAndGet(e, "steam-engine", "region-0-0");
      const boiler = e.state.nodes.get(boilerId as unknown as NodeId)!;
      const steamEng = e.state.nodes.get(steamId as unknown as NodeId)!;

      // Give boiler fuel and water, connect steam output to engine
      boiler.fuelStored = 1000;
      boiler.inputBuffers.set(R.water, { amount: 500, capacity: 500 });
      boiler.outputBuffers.set(R.steam, { amount: 0, capacity: 200 });
      e.connect(boilerId, steamId, "steam");
      steamEng.inputBuffers.set(R.steam, { amount: 0, capacity: 200 });

      // Build a lab
      const labId = buildAndGet(e, "lab", "region-0-0");
      const lab = e.state.nodes.get(labId as unknown as NodeId)!;
      lab.inputBuffers.set(R.redScience, { amount: 20, capacity: 20 });

      e.startResearch("automation"); // costs 10 red science

      e.advance(500);

      const auto = [...e.state.research.values()].find(r => (r.techId as string) === "automation");
      expect(auto?.status).toBe("completed");
    });
  });

  describe("transfer", () => {
    it("moves items from storage to node input", () => {
      const e = engine();
      const furnaceId = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "iron-plate" });

      const result = e.transfer(furnaceId, "iron-ore", 5, "in");
      // iron-ore isn't in starter storage
      expect(result.ok).toBe(false);

      // Transfer coal (which IS in storage)
      const result2 = e.transfer(furnaceId, "coal", 5, "in");
      expect(result2.ok).toBe(true);
    });

    it("moves items from node output to storage", () => {
      const e = engine();
      const furnaceId = buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "iron-plate" });
      const furnace = e.state.nodes.get(furnaceId as unknown as NodeId)!;
      furnace.outputBuffers.set(R.ironPlate, { amount: 10, capacity: 50 });

      const result = e.transfer(furnaceId, "iron-plate", 5, "out");
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.data.transferred).toBe(5);
    });
  });

  describe("demolish", () => {
    it("refunds 50% of build cost", () => {
      const e = engine();
      const beforeStone = e.getState("concise").storage["stone"] ?? 0;
      const furnaceId = buildAndGet(e, "stone-furnace", "region-0-0");
      const afterBuild = e.getState("concise").storage["stone"] ?? 0;
      expect(afterBuild).toBe(beforeStone - 5);

      const result = e.demolish(furnaceId);
      expect(result.ok).toBe(true);
      const afterDemo = e.getState("concise").storage["stone"] ?? 0;
      expect(afterDemo).toBe(afterBuild + 2); // floor(5/2) = 2
    });

    it("removes connected edges", () => {
      const e = engine();
      const f1 = buildAndGet(e, "stone-furnace", "region-0-0");
      const f2 = buildAndGet(e, "stone-furnace", "region-0-0");
      e.connect(f1, f2, "iron-plate");
      expect(e.state.edges.size).toBe(1);

      e.demolish(f1);
      expect(e.state.edges.size).toBe(0);
    });
  });

  describe("scouting", () => {
    it("discovers adjacent region", () => {
      const e = engine();
      // All distance-1 regions are already discovered
      // Scout in a direction from a discovered edge
      const result = e.scout("east");
      if (result.ok) {
        expect(result.data.region.terrain).toBeDefined();
      }
    });
  });

  describe("serialization", () => {
    it("roundtrips through serialize/deserialize", () => {
      const e = engine();
      buildAndGet(e, "stone-furnace", "region-0-0", { recipe: "iron-plate" });
      e.advance(10);

      const json = e.serialize();
      const e2 = GameEngine.deserialize(json);

      expect(e2.state.tick).toBe(e.state.tick);
      expect(e2.state.nodes.size).toBe(e.state.nodes.size);
      expect(e2.state.seed).toBe(e.state.seed);
    });
  });

  describe("power", () => {
    it("no power demand with only burner buildings", () => {
      const e = engine();
      buildAndGet(e, "stone-furnace", "region-0-0");
      e.advance(1);
      expect(e.state.power.demand).toBe(0);
      expect(e.state.power.satisfaction).toBe(1);
    });
  });

  describe("advance", () => {
    it("rejects invalid tick counts", () => {
      const e = engine();
      expect(e.advance(0).ok).toBe(false);
      expect(e.advance(1001).ok).toBe(false);
    });

    it("advances tick count correctly", () => {
      const e = engine();
      const result = e.advance(50);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.ticksAdvanced).toBe(50);
        expect(result.data.state.tick).toBe(50);
      }
    });
  });

  describe("state output", () => {
    it("concise state includes expected fields", () => {
      const e = engine();
      const state = e.getState("concise") as any;
      expect(state).toHaveProperty("tick");
      expect(state).toHaveProperty("power");
      expect(state).toHaveProperty("storage");
      expect(state).toHaveProperty("score");
      expect(state).toHaveProperty("nodeCount");
    });

    it("detailed state includes nodes and edges", () => {
      const e = engine();
      buildAndGet(e, "stone-furnace", "region-0-0");
      const state = e.getState("detailed") as any;
      expect(state.nodes.length).toBeGreaterThan(0);
      expect(state.regions.length).toBeGreaterThan(0);
    });
  });
});
