import {
  type GameState, type ProductionNode, type ProductionEdge, type Region,
  type ResearchState, type PowerState, type Recipe, type BuildingType,
  type ResourceId, type RecipeId, type RegionId, type NodeId, type EdgeId,
  type TechId, type BuildingTypeId, type ResourceAmount, type Result,
  type Difficulty, type Score,
  TERRAIN, DIFFICULTY_SETTINGS, FLUID_RESOURCES, isFluid,
  resourceId, nodeId, edgeId, regionId, ok, err,
} from "./types.js";
import { RECIPES, BUILDING_TYPES, TECHNOLOGIES, FUEL_VALUES, R, B } from "./data.js";
import { generateInitialMap, generateRegion, makeRegionId } from "./mapgen.js";
import { SeededRng } from "./rng.js";

export class GameEngine {
  state: GameState;

  constructor(seed = 1, difficulty: Difficulty = "normal") {
    const diff = DIFFICULTY_SETTINGS[difficulty];
    const regionMap = generateInitialMap(seed, difficulty);
    const regions = new Map<RegionId, Region>();
    for (const [k, v] of regionMap) regions.set(v.id, v);

    const research = new Map<TechId, ResearchState>();
    for (const tech of Object.values(TECHNOLOGIES)) {
      const prereqsMet = tech.prerequisites.length === 0;
      research.set(tech.id, {
        techId: tech.id,
        status: prereqsMet ? "available" : "locked",
        level: 0,
        accumulated: new Map(),
      });
    }

    this.state = {
      tick: 0,
      seed,
      difficulty,
      regions,
      nodes: new Map(),
      edges: new Map(),
      research,
      currentResearch: null,
      power: { supply: 0, demand: 0, satisfaction: 1, accumulatorCharge: 0, accumulatorCapacity: 0 },
      nextId: 1,
      log: [],
      won: false,
      stats: { totalResourcesMined: 0, totalResourcesWasted: 0, peakScienceRate: 0, buildingsConstructed: 0, buildingsLost: 0 },
      logisticsLevel: 0,
      miningProductivityLevel: 0,
      turretDamageLevel: 0,
    };

    // Starter inventory stored in a virtual storage (we use global inventory concept)
    // Actually per spec, building costs come from output buffers + storage chests
    // We'll create an implicit "starter chest" with starting resources
    // For simplicity, we create a storage chest automatically
    this.createStarterStorage(diff.startingInventoryMultiplier);
  }

  private createStarterStorage(mul: number) {
    // Place a free storage chest in home region with starting resources
    const id = this.genNodeId();
    const bt = BUILDING_TYPES[B.storageChest as string];
    const node: ProductionNode = {
      id, type: B.storageChest, region: regionId(makeRegionId(0, 0)),
      recipe: null, assignedDeposit: null,
      inputBuffers: new Map(),
      outputBuffers: new Map(),
      status: "idle",
      health: bt.maxHealth, maxHealth: bt.maxHealth,
      craftProgress: 0, fuelStored: 0, accumulatorCharge: 0, ammoStored: 0,
      rocketPartsLoaded: 0, satelliteLoaded: false, launchCountdown: -1,
    };

    // Starting resources go into the output buffer (available for building)
    const items: [ResourceId, number][] = [
      [R.ironPlate, Math.round(80 * mul)],
      [R.copperPlate, Math.round(50 * mul)],
      [R.stone, Math.round(30 * mul)],
      [R.stoneBrick, Math.round(20 * mul)],
      [R.coal, Math.round(20 * mul)],
      [R.ironGear, Math.round(30 * mul)],
      [R.copperWire, Math.round(20 * mul)],
      [R.circuit, Math.round(15 * mul)],
      [R.pipe, Math.round(10 * mul)],
      [R.redScience, Math.round(60 * mul)],
    ];
    for (const [res, amt] of items) {
      node.outputBuffers.set(res, { amount: amt, capacity: bt.itemBufferCapacity });
    }

    this.state.nodes.set(id, node);
  }

  // ── ID Generation ───────────────────────────────────────────────

  private genNodeId(): NodeId {
    return nodeId(`n${this.state.nextId++}`);
  }

  private genEdgeId(): EdgeId {
    return edgeId(`e${this.state.nextId++}`);
  }

  // ── Global Inventory ────────────────────────────────────────────
  // Per spec: "all items sitting in any output buffer or storage chest"

  private getGlobalInventory(): Map<ResourceId, number> {
    const totals = new Map<ResourceId, number>();
    for (const node of this.state.nodes.values()) {
      if (node.status === "destroyed") continue;
      for (const [res, buf] of node.outputBuffers) {
        totals.set(res, (totals.get(res) ?? 0) + buf.amount);
      }
    }
    return totals;
  }

  private getGlobalAmount(res: ResourceId): number {
    let total = 0;
    for (const node of this.state.nodes.values()) {
      if (node.status === "destroyed") continue;
      total += node.outputBuffers.get(res)?.amount ?? 0;
    }
    return total;
  }

  private deductGlobal(res: ResourceId, amount: number): boolean {
    let remaining = amount;
    // Deduct from largest stacks first
    const stacks: { node: ProductionNode; amount: number }[] = [];
    for (const node of this.state.nodes.values()) {
      if (node.status === "destroyed") continue;
      const buf = node.outputBuffers.get(res);
      if (buf && buf.amount > 0) stacks.push({ node, amount: buf.amount });
    }
    stacks.sort((a, b) => b.amount - a.amount);

    for (const stack of stacks) {
      if (remaining <= 0) break;
      const buf = stack.node.outputBuffers.get(res)!;
      const take = Math.min(buf.amount, remaining);
      buf.amount -= take;
      remaining -= take;
    }
    return remaining <= 0;
  }

  private hasGlobalResources(costs: ResourceAmount[]): boolean {
    const inv = this.getGlobalInventory();
    return costs.every(c => (inv.get(c.resource) ?? 0) >= c.amount);
  }

  private deductGlobalResources(costs: ResourceAmount[]) {
    for (const c of costs) {
      this.deductGlobal(c.resource, c.amount);
    }
  }

  // ── Lookups ─────────────────────────────────────────────────────

  getRecipe(id: RecipeId): Recipe | undefined {
    return RECIPES[id as string];
  }

  getBuildingType(id: BuildingTypeId): BuildingType | undefined {
    return BUILDING_TYPES[id as string];
  }

  isRecipeUnlocked(recipe: Recipe): boolean {
    if (recipe.unlockedBy === null) return true;
    const rs = this.state.research.get(recipe.unlockedBy);
    return rs?.status === "completed";
  }

  isBuildingUnlocked(bt: BuildingType): boolean {
    if (bt.unlockedBy === null) return true;
    const rs = this.state.research.get(bt.unlockedBy);
    return rs?.status === "completed";
  }

  private nodesInRegion(regionId: RegionId): ProductionNode[] {
    const result: ProductionNode[] = [];
    for (const node of this.state.nodes.values()) {
      if (node.region === regionId && node.status !== "destroyed") result.push(node);
    }
    return result;
  }

  private regionDistance(a: RegionId, b: RegionId): number {
    const ra = this.state.regions.get(a);
    const rb = this.state.regions.get(b);
    if (!ra || !rb) return Infinity;
    return Math.abs(ra.x - rb.x) + Math.abs(ra.y - rb.y);
  }

  private transportDelay(a: RegionId, b: RegionId): number {
    if (a === b) return 0;
    const dist = this.regionDistance(a, b);
    const baseTransportCost = Math.max(1, 10 - this.state.logisticsLevel * 2);
    return dist * baseTransportCost;
  }

  private baseThroughput(sameRegion: boolean, fluid: boolean): number {
    const base = sameRegion
      ? (fluid ? 50 : 10)
      : (fluid ? 25 : 5);
    return base * (1 + this.state.logisticsLevel * 0.25);
  }

  // ── Commands ──────────────────────────────────────────────────

  build(typeStr: string, regionStr: string, opts?: {
    recipe?: string;
    assignedDeposit?: number;
    connections?: {
      inputs?: { fromNode: string; resource: string; priority?: number }[];
      outputs?: { toNode: string; resource: string; priority?: number }[];
    };
  }): Result<{ node: Record<string, unknown>; connectionsCreated: string[] }> {
    const btId = typeStr as BuildingTypeId;
    const regId = regionStr as RegionId;
    const bt = this.getBuildingType(btId);
    if (!bt) return err(`Unknown building type: ${typeStr}`, `Available: ${Object.keys(BUILDING_TYPES).join(", ")}`);

    const region = this.state.regions.get(regId);
    if (!region) return err(`Unknown region: ${regionStr}`, `Discovered regions: ${this.discoveredRegionIds().join(", ")}`);
    if (!region.discovered) return err(`Region ${regionStr} not discovered.`, "Use scout to discover adjacent regions.");

    const terrainProps = TERRAIN[region.terrain];
    if (!terrainProps.buildable) return err(`Cannot build in ${region.terrain} terrain.`);

    if (!this.isBuildingUnlocked(bt)) {
      const techName = bt.unlockedBy ? TECHNOLOGIES[bt.unlockedBy as string]?.name ?? bt.unlockedBy : "unknown";
      return err(`${bt.name} requires research: ${techName}.`);
    }

    const nodesHere = this.nodesInRegion(regId);
    if (nodesHere.length >= terrainProps.maxBuildings) {
      return err(`Region at capacity (${nodesHere.length}/${terrainProps.maxBuildings}).`, "Expand to another region or demolish structures.");
    }

    // Check lake requirement
    if (bt.requiresLake && region.terrain !== "lake") {
      return err(`${bt.name} must be placed in a lake region.`);
    }

    // Apply build cost multiplier
    const adjustedCost = bt.buildCost.map(c => ({
      resource: c.resource,
      amount: Math.ceil(c.amount * terrainProps.buildCostMultiplier),
    }));

    if (!this.hasGlobalResources(adjustedCost)) {
      const inv = this.getGlobalInventory();
      const missing = adjustedCost
        .filter(c => (inv.get(c.resource) ?? 0) < c.amount)
        .map(c => `${c.resource}: need ${c.amount}, have ${inv.get(c.resource) ?? 0}`)
        .join("; ");
      return err(`Insufficient resources for ${bt.name}.`, `Missing: ${missing}`);
    }

    // Validate deposit assignment for extractors
    if (bt.role === "extractor" && bt.extractsResource && !bt.requiresLake) {
      const depIdx = opts?.assignedDeposit;
      if (depIdx === undefined || depIdx === null) {
        // Auto-assign to first compatible deposit
        const autoIdx = region.deposits.findIndex(d => d.resource === bt.extractsResource && d.amount > 0);
        if (autoIdx < 0) {
          return err(`No ${bt.extractsResource} deposit in ${region.id}.`, `Deposits: ${region.deposits.map(d => `${d.resource}(${d.amount})`).join(", ") || "none"}`);
        }
        opts = { ...opts, assignedDeposit: autoIdx };
      } else {
        const dep = region.deposits[depIdx];
        if (!dep) return err(`Invalid deposit index ${depIdx}. Region has ${region.deposits.length} deposits.`);
        if (dep.resource !== bt.extractsResource) return err(`Deposit ${depIdx} is ${dep.resource}, not ${bt.extractsResource}.`);
        if (dep.amount <= 0) return err(`Deposit ${depIdx} (${dep.resource}) is exhausted.`);
      }
    }

    this.deductGlobalResources(adjustedCost);

    const id = this.genNodeId();
    const node: ProductionNode = {
      id, type: btId, region: regId,
      recipe: null,
      assignedDeposit: opts?.assignedDeposit ?? null,
      inputBuffers: new Map(),
      outputBuffers: new Map(),
      status: "idle",
      health: bt.maxHealth, maxHealth: bt.maxHealth,
      craftProgress: 0, fuelStored: 0, accumulatorCharge: 0, ammoStored: 0,
      rocketPartsLoaded: 0, satelliteLoaded: false, launchCountdown: -1,
    };

    // Initialize accumulator charge
    if (bt.accumulator) {
      node.accumulatorCharge = 0;
    }

    this.state.nodes.set(id, node);
    this.state.stats.buildingsConstructed++;

    // Set recipe if provided
    if (opts?.recipe) {
      const recResult = this.setRecipeInternal(node, opts.recipe);
      if (!recResult.ok) {
        // Rollback: refund and remove
        for (const c of adjustedCost) {
          this.addToFirstStorage(c.resource, c.amount);
        }
        this.state.nodes.delete(id);
        return recResult as Result<any>;
      }
    }

    // Create connections if provided
    const connectionsCreated: string[] = [];
    if (opts?.connections) {
      for (const inp of opts.connections.inputs ?? []) {
        const r = this.connect(inp.fromNode, id as string, inp.resource, inp.priority);
        if (r.ok) connectionsCreated.push(r.data.edgeId);
      }
      for (const out of opts.connections.outputs ?? []) {
        const r = this.connect(id as string, out.toNode, out.resource, out.priority);
        if (r.ok) connectionsCreated.push(r.data.edgeId);
      }
    }

    this.state.log.push(`Built ${bt.name} (${id}) in ${regionStr}`);
    return ok({ node: this.serializeNode(node), connectionsCreated });
  }

  transfer(nodeStr: string, resourceStr: string, amount: number, direction: "in" | "out" = "in"): Result<{ transferred: number }> {
    const nId = nodeStr as NodeId;
    const resId = resourceStr as ResourceId;
    const node = this.state.nodes.get(nId);
    if (!node) return err(`Unknown node: ${nodeStr}`);
    if (node.status === "destroyed") return err("Node is destroyed.");

    if (direction === "in") {
      // Move from global inventory (output buffers) into this node's input buffer
      const available = this.getGlobalAmount(resId);
      if (available <= 0) return err(`No ${resourceStr} in global storage.`);

      const bt = this.getBuildingType(node.type);
      let buf = node.inputBuffers.get(resId);
      if (!buf) {
        const cap = isFluid(resId) ? (bt?.fluidBufferCapacity || 100) : (bt?.itemBufferCapacity || 50);
        buf = { amount: 0, capacity: cap };
        node.inputBuffers.set(resId, buf);
      }

      const room = buf.capacity - buf.amount;
      const actual = Math.min(amount, available, room);
      if (actual <= 0) return err(`Input buffer for ${resourceStr} is full.`);

      this.deductGlobal(resId, actual);
      buf.amount += actual;
      return ok({ transferred: actual });
    } else {
      // Move from node's output buffer to global storage
      const buf = node.outputBuffers.get(resId);
      if (!buf || buf.amount <= 0) return err(`Node has no ${resourceStr} in output buffer.`);

      const actual = Math.min(amount, buf.amount);
      buf.amount -= actual;
      this.addToFirstStorage(resId, actual);
      return ok({ transferred: actual });
    }
  }

  private addToFirstStorage(res: ResourceId, amount: number) {
    // Add to the first storage chest or any node with output buffer space
    for (const node of this.state.nodes.values()) {
      if (node.status === "destroyed") continue;
      const bt = this.getBuildingType(node.type);
      if (!bt) continue;
      const buf = node.outputBuffers.get(res);
      if (buf) {
        buf.amount += amount;
        return;
      }
      // For storage chests, create a new buffer slot
      if (bt.role === "storage") {
        const cap = isFluid(res) ? bt.fluidBufferCapacity : bt.itemBufferCapacity;
        node.outputBuffers.set(res, { amount, capacity: cap });
        return;
      }
    }
    // Fallback: add to any node
    const first = this.state.nodes.values().next().value;
    if (first) {
      const buf = first.outputBuffers.get(res);
      if (buf) buf.amount += amount;
      else first.outputBuffers.set(res, { amount, capacity: 500 });
    }
  }

  private setRecipeInternal(node: ProductionNode, recipeStr: string): Result<{ recipeId: string }> {
    const recId = recipeStr as RecipeId;
    const recipe = this.getRecipe(recId);
    if (!recipe) return err(`Unknown recipe: ${recipeStr}`, `Use 'recipes' to see available recipes.`);

    const bt = this.getBuildingType(node.type);
    if (!bt) return err(`Unknown building type on node.`);

    if (bt.role === "extractor" || bt.role === "power" || bt.role === "defense" || bt.role === "storage") {
      return err(`${bt.name} does not use recipes.`);
    }

    if (!bt.allowedCategories.includes(recipe.category)) {
      return err(`${bt.name} cannot run ${recipe.category} recipes.`, `Supports: ${bt.allowedCategories.join(", ")}`);
    }

    if (recipe.inputs.length > bt.maxInputTypes && bt.maxInputTypes > 0) {
      return err(`${bt.name} supports max ${bt.maxInputTypes} input types, recipe needs ${recipe.inputs.length}.`);
    }

    if (!this.isRecipeUnlocked(recipe)) {
      return err(`Recipe "${recipe.name}" is locked.`, `Requires: ${recipe.unlockedBy}`);
    }

    node.recipe = recId;
    node.craftProgress = 0;

    // Initialize input buffers for recipe
    node.inputBuffers.clear();
    for (const inp of recipe.inputs) {
      const cap = isFluid(inp.resource) ? (bt.fluidBufferCapacity || 100) : bt.itemBufferCapacity;
      node.inputBuffers.set(inp.resource, { amount: 0, capacity: cap });
    }

    // Initialize output buffers
    node.outputBuffers.clear();
    for (const out of recipe.outputs) {
      const cap = isFluid(out.resource) ? (bt.fluidBufferCapacity || 100) : bt.itemBufferCapacity;
      node.outputBuffers.set(out.resource, { amount: 0, capacity: cap });
    }

    return ok({ recipeId: recipeStr });
  }

  setRecipe(nodeStr: string, recipeStr: string): Result<{ recipeId: string }> {
    const nId = nodeStr as NodeId;
    const node = this.state.nodes.get(nId);
    if (!node) return err(`Unknown node: ${nodeStr}`);
    if (node.status === "destroyed") return err(`Node ${nodeStr} is destroyed.`);
    return this.setRecipeInternal(node, recipeStr);
  }

  connect(sourceStr: string, destStr: string, resourceStr: string, priority = 5): Result<{ edgeId: string }> {
    const srcId = sourceStr as NodeId;
    const dstId = destStr as NodeId;
    const resId = resourceStr as ResourceId;

    const src = this.state.nodes.get(srcId);
    if (!src) return err(`Unknown source node: ${sourceStr}`);
    const dst = this.state.nodes.get(dstId);
    if (!dst) return err(`Unknown destination node: ${destStr}`);

    if (srcId === dstId) return err("Cannot connect a node to itself.");

    // Check for duplicate
    for (const edge of this.state.edges.values()) {
      if (edge.sourceNode === srcId && edge.destNode === dstId && edge.resource === resId) {
        return err(`Connection already exists: ${edge.id}`);
      }
    }

    const delay = this.transportDelay(src.region, dst.region);
    const fluid = isFluid(resId);
    const sameRegion = src.region === dst.region;
    const throughput = this.baseThroughput(sameRegion, fluid);

    const id = this.genEdgeId();
    const edge: ProductionEdge = {
      id, sourceNode: srcId, destNode: dstId, resource: resId,
      throughputLimit: throughput, priority: Math.max(1, Math.min(10, priority)),
      transportDelay: delay, inTransit: [], currentFlow: 0,
    };

    this.state.edges.set(id, edge);
    this.state.log.push(`Connected ${sourceStr} → ${destStr} (${resourceStr})`);
    return ok({ edgeId: id as string });
  }

  disconnect(edgeStr: string): Result<{ removed: string; warning?: string }> {
    const eId = edgeStr as EdgeId;
    const edge = this.state.edges.get(eId);
    if (!edge) return err(`Unknown edge: ${edgeStr}`);

    // Check if this will starve any node
    let warning: string | undefined;
    const dst = this.state.nodes.get(edge.destNode);
    if (dst && dst.recipe) {
      const recipe = this.getRecipe(dst.recipe);
      if (recipe) {
        const otherSources = [...this.state.edges.values()].filter(
          e => e.id !== edge.id && e.destNode === edge.destNode && e.resource === edge.resource
        );
        if (otherSources.length === 0) {
          warning = `This will starve ${dst.id} of ${edge.resource}. No other source for that resource.`;
        }
      }
    }

    this.state.edges.delete(eId);
    this.state.log.push(`Disconnected edge ${edgeStr}`);
    return ok({ removed: edgeStr, warning });
  }

  demolish(nodeStr: string): Result<{ demolished: string; resourcesRecovered: Record<string, number>; edgesRemoved: string[] }> {
    const nId = nodeStr as NodeId;
    const node = this.state.nodes.get(nId);
    if (!node) return err(`Unknown node: ${nodeStr}`);

    const edgesRemoved: string[] = [];
    for (const [eId, edge] of this.state.edges) {
      if (edge.sourceNode === nId || edge.destNode === nId) {
        edgesRemoved.push(eId as string);
        this.state.edges.delete(eId);
      }
    }

    // 50% refund
    const bt = this.getBuildingType(node.type);
    const recovered: Record<string, number> = {};
    if (bt) {
      for (const c of bt.buildCost) {
        const refund = Math.floor(c.amount / 2);
        if (refund > 0) {
          this.addToFirstStorage(c.resource, refund);
          recovered[c.resource as string] = refund;
        }
      }
    }

    // Return buffer contents
    for (const [res, buf] of node.outputBuffers) {
      if (buf.amount > 0) {
        this.addToFirstStorage(res, buf.amount);
        recovered[res as string] = (recovered[res as string] ?? 0) + buf.amount;
      }
    }
    for (const [res, buf] of node.inputBuffers) {
      if (buf.amount > 0) {
        this.addToFirstStorage(res, buf.amount);
        recovered[res as string] = (recovered[res as string] ?? 0) + buf.amount;
      }
    }

    this.state.nodes.delete(nId);
    this.state.log.push(`Demolished ${nodeStr}`);
    return ok({ demolished: nodeStr, resourcesRecovered: recovered, edgesRemoved });
  }

  startResearch(techStr: string): Result<{ techId: string; estimatedTicks: number }> {
    const tId = techStr as TechId;
    const tech = TECHNOLOGIES[techStr];
    if (!tech) return err(`Unknown technology: ${techStr}`, `Use 'tech_tree' to see technologies.`);

    const rs = this.state.research.get(tId);
    if (!rs) return err(`Research state not found: ${techStr}`);

    if (rs.status === "completed" && !tech.repeatable) return err(`${tech.name} already researched.`);
    if (rs.status === "locked") {
      const missing = tech.prerequisites.filter(p => this.state.research.get(p)?.status !== "completed");
      return err(`Prerequisites not met.`, `Need: ${missing.map(p => TECHNOLOGIES[p as string]?.name ?? p).join(", ")}`);
    }

    // If repeatable and completed, reset for next level
    if (tech.repeatable && rs.status === "completed") {
      rs.status = "available";
      rs.accumulated = new Map();
    }

    this.state.currentResearch = tId;
    rs.status = "in_progress";

    // Estimate completion time based on current lab count
    const labCount = [...this.state.nodes.values()].filter(n =>
      n.type === B.lab && n.status !== "destroyed" && n.status !== "disabled"
    ).length;
    const maxCost = Math.max(...tech.cost.map(c => c.amount - (rs.accumulated.get(c.resource) ?? 0)));
    const estimated = labCount > 0 ? Math.ceil(maxCost / labCount * 10) : Infinity;

    this.state.log.push(`Researching: ${tech.name}`);
    return ok({ techId: techStr, estimatedTicks: estimated });
  }

  scout(direction: "north" | "south" | "east" | "west"): Result<{ region: Record<string, unknown> }> {
    const dx = direction === "east" ? 1 : direction === "west" ? -1 : 0;
    const dy = direction === "north" ? 1 : direction === "south" ? -1 : 0;

    // Find undiscovered region adjacent to any discovered region in the given direction
    let target: Region | undefined;
    for (const region of this.state.regions.values()) {
      if (!region.discovered) continue;
      const tx = region.x + dx;
      const ty = region.y + dy;
      const tid = makeRegionId(tx, ty);
      const candidate = this.state.regions.get(regionId(tid));
      if (candidate && !candidate.discovered) {
        target = candidate;
        break;
      }
    }

    if (!target) {
      // Maybe the region doesn't exist yet, generate it
      for (const region of this.state.regions.values()) {
        if (!region.discovered) continue;
        const tx = region.x + dx;
        const ty = region.y + dy;
        const tid = makeRegionId(tx, ty);
        if (!this.state.regions.has(regionId(tid))) {
          const newRegion = generateRegion(tx, ty, this.state.seed, this.state.difficulty);
          this.state.regions.set(newRegion.id, newRegion);
          target = newRegion;
          break;
        }
      }
    }

    if (!target) return err(`No undiscovered region ${direction} of any explored region.`);

    target.discovered = true;

    // Also generate neighbors of the discovered region so they can be scouted next
    for (const [ddx, ddy] of [[0,1],[0,-1],[1,0],[-1,0]]) {
      const nx = target.x + ddx;
      const ny = target.y + ddy;
      const nid = regionId(makeRegionId(nx, ny));
      if (!this.state.regions.has(nid)) {
        const neighbor = generateRegion(nx, ny, this.state.seed, this.state.difficulty);
        this.state.regions.set(neighbor.id, neighbor);
      }
    }

    this.state.log.push(`Discovered: ${target.terrain} region at (${target.x},${target.y})`);
    return ok({ region: this.serializeRegion(target) });
  }

  launchRocket(siloStr: string): Result<{ status: string; ticksRemaining?: number }> {
    const nId = siloStr as NodeId;
    const node = this.state.nodes.get(nId);
    if (!node) return err(`Unknown node: ${siloStr}`);
    if (node.type !== B.rocketSilo) return err(`${siloStr} is not a rocket silo.`);
    if (node.status === "destroyed") return err("Silo is destroyed.");

    if (node.rocketPartsLoaded < 100) {
      return err(`Silo has ${node.rocketPartsLoaded}/100 rocket parts.`);
    }
    if (!node.satelliteLoaded) {
      return err("Silo needs a satellite loaded.");
    }
    if (node.launchCountdown >= 0) {
      return err(`Launch already in progress: ${node.launchCountdown} ticks remaining.`);
    }

    node.launchCountdown = 50;
    this.state.log.push("Rocket launch initiated! 50 ticks to launch.");
    return ok({ status: "launching", ticksRemaining: 50 });
  }

  // ── Simulation ──────────────────────────────────────────────────

  advance(ticks = 10): Result<{ ticksAdvanced: number; events: Record<string, unknown>; state: Record<string, unknown> }> {
    if (ticks < 1 || ticks > 1000) return err("Ticks must be between 1 and 1000.");
    if (this.state.won) return err("Game already won!");

    this.state.log = [];
    const startTick = this.state.tick;
    const events = { attacks: [] as any[], researchCompleted: [] as string[], depositsExhausted: [] as any[], buildingsDestroyed: [] as any[], alerts: [] as string[] };

    for (let t = 0; t < ticks; t++) {
      this.state.tick++;
      this.tickPower();
      this.tickExtraction();
      this.tickTransport();
      this.tickProduction();
      this.tickResearch();
      this.tickPollution();
      this.tickThreats(events);
      this.tickDepletionCheck(events);
      this.tickStatusUpdate();
      this.tickLaunch();
      if (this.state.won) break;
    }

    return ok({
      ticksAdvanced: this.state.tick - startTick,
      events: this.collectEvents(events),
      state: this.getConciseState(),
    });
  }

  private tickPower() {
    let supply = 0;
    let demand = 0;
    let accCapacity = 0;
    let accCharge = 0;

    for (const node of this.state.nodes.values()) {
      if (node.status === "destroyed" || node.status === "disabled") continue;
      const bt = this.getBuildingType(node.type);
      if (!bt) continue;

      // Power producers
      if (bt.powerOutput > 0) {
        // Steam engine needs steam (simplified: if connected to boiler, it works)
        if (bt.id === B.steamEngine) {
          // Check if it has steam in input buffer
          const steamBuf = node.inputBuffers.get(R.steam);
          if (steamBuf && steamBuf.amount > 0) {
            supply += bt.powerOutput;
            steamBuf.amount = Math.max(0, steamBuf.amount - 1); // consume steam
          }
        } else {
          supply += bt.powerOutput;
        }

        // Nuclear neighbor bonus
        if (bt.id === B.nuclearReactor) {
          const region = node.region;
          let neighbors = 0;
          for (const other of this.state.nodes.values()) {
            if (other.id !== node.id && other.type === B.nuclearReactor && other.region === region && other.status !== "destroyed") {
              neighbors++;
            }
          }
          supply += Math.min(4, neighbors) * 100;
        }
      }

      // Power consumers
      if (bt.powerDraw > 0 && node.recipe) demand += bt.powerDraw;
      if (bt.powerDraw > 0 && bt.role === "science") demand += bt.powerDraw;
      if (bt.powerDraw > 0 && bt.role === "defense" && bt.turret && !bt.turret.usesAmmo) demand += bt.powerDraw;

      // Rocket silo launching
      if (node.launchCountdown >= 0) demand += 100;

      // Accumulators
      if (bt.accumulator) {
        accCapacity += bt.accumulator.capacity;
        accCharge += node.accumulatorCharge;
      }
    }

    // Base satisfaction from generators
    let satisfaction = demand === 0 ? 1 : Math.min(1, supply / demand);

    // Accumulators cover deficit
    if (satisfaction < 1 && accCharge > 0) {
      const deficit = demand - supply;
      let discharge = 0;
      for (const node of this.state.nodes.values()) {
        const bt = this.getBuildingType(node.type);
        if (!bt?.accumulator || node.status === "destroyed") continue;
        const canDischarge = Math.min(node.accumulatorCharge, bt.accumulator.dischargeRate, deficit - discharge);
        if (canDischarge > 0) {
          node.accumulatorCharge -= canDischarge;
          discharge += canDischarge;
        }
      }
      satisfaction = Math.min(1, (supply + discharge) / demand);
    }

    // Charge accumulators if surplus
    if (supply > demand) {
      const surplus = supply - demand;
      let charged = 0;
      for (const node of this.state.nodes.values()) {
        const bt = this.getBuildingType(node.type);
        if (!bt?.accumulator || node.status === "destroyed") continue;
        const room = bt.accumulator.capacity - node.accumulatorCharge;
        const canCharge = Math.min(room, bt.accumulator.chargeRate, surplus - charged);
        if (canCharge > 0) {
          node.accumulatorCharge += canCharge;
          charged += canCharge;
        }
      }
    }

    // Recalculate accumulator totals
    accCharge = 0;
    for (const node of this.state.nodes.values()) {
      const bt = this.getBuildingType(node.type);
      if (bt?.accumulator) accCharge += node.accumulatorCharge;
    }

    this.state.power = { supply, demand, satisfaction, accumulatorCharge: accCharge, accumulatorCapacity: accCapacity };
  }

  private tickExtraction() {
    const satisfaction = this.state.power.satisfaction;

    for (const node of this.state.nodes.values()) {
      if (node.status === "destroyed" || node.status === "disabled") continue;
      const bt = this.getBuildingType(node.type);
      if (!bt || bt.role !== "extractor") continue;

      // Check fuel for burner drills
      if (bt.burner) {
        if (node.fuelStored < bt.fuelConsumption) {
          // Try input buffer first, then own output buffer (self-fueling for coal drills)
          for (const bufferMap of [node.inputBuffers, node.outputBuffers]) {
            for (const [fuelId, fuelVal] of Object.entries(FUEL_VALUES)) {
              const buf = bufferMap.get(resourceId(fuelId));
              if (buf && buf.amount >= 1) {
                buf.amount -= 1;
                node.fuelStored += fuelVal;
                break;
              }
            }
            if (node.fuelStored >= bt.fuelConsumption) break;
          }
        }
        if (node.fuelStored < bt.fuelConsumption) {
          node.status = "starved";
          continue;
        }
        node.fuelStored -= bt.fuelConsumption;
      }

      // Electric drills need power
      const speedMul = bt.powerDraw > 0 ? satisfaction : 1;
      if (bt.powerDraw > 0 && satisfaction === 0) continue;

      // Water pump (infinite source, needs water deposit in region)
      if (bt.extractsResource === R.water) {
        const region = this.state.regions.get(node.region);
        const hasWater = region?.deposits.some(d => d.resource === R.water);
        if (!hasWater) continue;
        const rate = bt.miningRate * speedMul;
        let buf = node.outputBuffers.get(R.water);
        if (!buf) {
          buf = { amount: 0, capacity: bt.fluidBufferCapacity };
          node.outputBuffers.set(R.water, buf);
        }
        if (buf.amount < buf.capacity) {
          buf.amount = Math.min(buf.capacity, buf.amount + rate);
        }
        node.status = "running";
        continue;
      }

      // Normal extraction
      const region = this.state.regions.get(node.region);
      if (!region || node.assignedDeposit === null) { node.status = "idle"; continue; }
      const deposit = region.deposits[node.assignedDeposit];
      if (!deposit || deposit.amount <= 0) { node.status = "idle"; continue; }

      const rate = bt.miningRate * deposit.richness * (1 + this.state.miningProductivityLevel * 0.1) * speedMul;

      // Check output buffer capacity
      const outRes = deposit.resource;
      let buf = node.outputBuffers.get(outRes);
      if (!buf) {
        const cap = isFluid(outRes) ? bt.fluidBufferCapacity : bt.itemBufferCapacity;
        buf = { amount: 0, capacity: cap || 50 };
        node.outputBuffers.set(outRes, buf);
      }

      if (buf.amount >= buf.capacity) {
        node.status = "blocked";
        continue;
      }

      const extracted = Math.min(rate, deposit.amount);
      deposit.amount -= extracted;

      // Oil deposits floor at 20% richness
      if (outRes === R.crudeOil && deposit.richness > 0.2) {
        deposit.richness = Math.max(0.2, deposit.richness - 0.0001);
      }

      buf.amount += extracted;
      this.state.stats.totalResourcesMined += extracted;
      node.status = "running";
    }
  }

  private tickTransport() {
    const sortedEdges = [...this.state.edges.values()].sort((a, b) => a.priority - b.priority);

    for (const edge of sortedEdges) {
      edge.currentFlow = 0;

      // Deliver arrived items
      const dst = this.state.nodes.get(edge.destNode);
      if (!dst || dst.status === "destroyed") continue;

      const currentTick = this.state.tick;
      edge.inTransit = edge.inTransit.filter(item => {
        if (item.arrivesAtTick <= currentTick) {
          // Deliver to input buffer
          let buf = dst.inputBuffers.get(edge.resource);
          if (!buf) {
            const bt = this.getBuildingType(dst.type);
            const cap = isFluid(edge.resource) ? (bt?.fluidBufferCapacity || 100) : (bt?.itemBufferCapacity || 50);
            buf = { amount: 0, capacity: cap };
            dst.inputBuffers.set(edge.resource, buf);
          }
          const room = buf.capacity - buf.amount;
          if (room >= item.amount) {
            buf.amount += item.amount;
            return false;
          } else if (room > 0) {
            buf.amount += room;
            item.amount -= room;
            return true; // partial delivery, rest stays in transit
          }
          return true; // backed up
        }
        return true;
      });

      // Pick up from source
      const src = this.state.nodes.get(edge.sourceNode);
      if (!src || src.status === "destroyed") continue;

      const srcBuf = src.outputBuffers.get(edge.resource);
      if (!srcBuf || srcBuf.amount <= 0) continue;

      const canSend = Math.min(srcBuf.amount, edge.throughputLimit);
      if (canSend <= 0) continue;

      const sendAmount = isFluid(edge.resource) ? Math.min(canSend, Math.round(canSend * 100) / 100) : Math.floor(canSend);
      if (sendAmount <= 0) continue;

      srcBuf.amount -= sendAmount;
      edge.currentFlow = sendAmount;

      if (edge.transportDelay === 0) {
        let buf = dst.inputBuffers.get(edge.resource);
        if (!buf) {
          const bt = this.getBuildingType(dst.type);
          const cap = isFluid(edge.resource) ? (bt?.fluidBufferCapacity || 100) : (bt?.itemBufferCapacity || 50);
          buf = { amount: 0, capacity: cap };
          dst.inputBuffers.set(edge.resource, buf);
        }
        const room = buf.capacity - buf.amount;
        const delivered = Math.min(sendAmount, room);
        buf.amount += delivered;
        if (delivered < sendAmount) {
          srcBuf.amount += sendAmount - delivered; // return undeliverable
        }
      } else {
        edge.inTransit.push({ amount: sendAmount, arrivesAtTick: currentTick + edge.transportDelay });
      }
    }

    // Handle boiler → steam production
    for (const node of this.state.nodes.values()) {
      if (node.status === "destroyed" || node.status === "disabled") continue;
      const bt = this.getBuildingType(node.type);
      if (!bt || bt.id !== B.boiler) continue;

      // Boiler needs fuel + water → produces steam
      if (node.fuelStored < bt.fuelConsumption) {
        for (const bufferMap of [node.inputBuffers, node.outputBuffers]) {
          for (const [fuelId, fuelVal] of Object.entries(FUEL_VALUES)) {
            const buf = bufferMap.get(resourceId(fuelId));
            if (buf && buf.amount >= 1) {
              buf.amount -= 1;
              node.fuelStored += fuelVal;
              break;
            }
          }
          if (node.fuelStored >= bt.fuelConsumption) break;
        }
      }

      const waterBuf = node.inputBuffers.get(R.water);
      if (!waterBuf || waterBuf.amount < 1 || node.fuelStored < bt.fuelConsumption) {
        node.status = "starved";
        continue;
      }

      node.fuelStored -= bt.fuelConsumption;
      waterBuf.amount -= 1;

      // Produce steam
      let steamBuf = node.outputBuffers.get(R.steam);
      if (!steamBuf) {
        steamBuf = { amount: 0, capacity: bt.fluidBufferCapacity || 200 };
        node.outputBuffers.set(R.steam, steamBuf);
      }
      if (steamBuf.amount < steamBuf.capacity) {
        steamBuf.amount += 1;
        node.status = "running";
      } else {
        node.status = "blocked";
      }
    }
  }

  private tickProduction() {
    const satisfaction = this.state.power.satisfaction;

    for (const node of this.state.nodes.values()) {
      if (node.status === "destroyed" || node.status === "disabled") continue;
      const bt = this.getBuildingType(node.type);
      if (!bt || bt.role === "extractor" || bt.role === "power" || bt.role === "defense" || bt.role === "storage") continue;
      if (!node.recipe) { node.status = "idle"; continue; }

      const recipe = this.getRecipe(node.recipe);
      if (!recipe) { node.status = "idle"; continue; }

      // Check fuel for burner buildings (check input buffer, then output for self-fueling)
      if (bt.burner) {
        if (node.fuelStored < bt.fuelConsumption) {
          for (const bufferMap of [node.inputBuffers, node.outputBuffers]) {
            for (const [fuelId, fuelVal] of Object.entries(FUEL_VALUES)) {
              const buf = bufferMap.get(resourceId(fuelId));
              if (buf && buf.amount >= 1) {
                buf.amount -= 1;
                node.fuelStored += fuelVal;
                break;
              }
            }
            if (node.fuelStored >= bt.fuelConsumption) break;
          }
        }
        if (node.fuelStored < bt.fuelConsumption) {
          node.status = "starved";
          continue;
        }
        node.fuelStored -= bt.fuelConsumption;
      }

      // Check output buffer capacity
      const outputFull = recipe.outputs.some(out => {
        const buf = node.outputBuffers.get(out.resource);
        return buf ? buf.amount >= buf.capacity : false;
      });
      if (outputFull) {
        node.status = "blocked";
        continue;
      }

      // If starting new cycle (progress == 0), pull inputs
      if (node.craftProgress === 0) {
        const hasInputs = recipe.inputs.every(inp => {
          const buf = node.inputBuffers.get(inp.resource);
          return buf ? buf.amount >= inp.amount : false;
        });
        if (!hasInputs) {
          node.status = "starved";
          continue;
        }
        // Consume inputs
        for (const inp of recipe.inputs) {
          const buf = node.inputBuffers.get(inp.resource)!;
          buf.amount -= inp.amount;
        }
      }

      node.status = "running";

      // Advance crafting
      const actualCraftTime = recipe.craftTime / bt.craftingSpeed;
      const speedMul = bt.powerDraw > 0 ? satisfaction : 1;
      const progressPerTick = (1 / actualCraftTime) * speedMul;
      node.craftProgress += progressPerTick;

      if (node.craftProgress >= 1.0) {
        // Produce outputs
        for (const out of recipe.outputs) {
          let buf = node.outputBuffers.get(out.resource);
          if (!buf) {
            const cap = isFluid(out.resource) ? (bt.fluidBufferCapacity || 100) : bt.itemBufferCapacity;
            buf = { amount: 0, capacity: cap };
            node.outputBuffers.set(out.resource, buf);
          }
          buf.amount += out.amount;
        }

        // Handle rocket silo: rocket parts → loaded
        if (bt.id === B.rocketSilo) {
          const rpBuf = node.outputBuffers.get(R.rocketPart);
          if (rpBuf && rpBuf.amount > 0) {
            node.rocketPartsLoaded += rpBuf.amount;
            rpBuf.amount = 0;
          }
          const satBuf = node.outputBuffers.get(R.satellite);
          if (satBuf && satBuf.amount > 0) {
            node.satelliteLoaded = true;
            satBuf.amount = 0;
          }
        }

        // Carry over excess progress
        node.craftProgress -= 1.0;
        if (node.craftProgress < 0) node.craftProgress = 0;
      }
    }
  }

  private tickResearch() {
    const currentTech = this.state.currentResearch;
    if (!currentTech) return;

    const tech = TECHNOLOGIES[currentTech as string];
    const rs = this.state.research.get(currentTech);
    if (!tech || !rs || rs.status !== "in_progress") return;

    const satisfaction = this.state.power.satisfaction;

    // Each lab contributes
    for (const node of this.state.nodes.values()) {
      if (node.type !== B.lab || node.status === "destroyed" || node.status === "disabled") continue;

      const bt = this.getBuildingType(node.type)!;

      // Handle burner labs
      if (bt.burner) {
        if (node.fuelStored < bt.fuelConsumption) {
          for (const bufferMap of [node.inputBuffers, node.outputBuffers]) {
            for (const [fuelId, fuelVal] of Object.entries(FUEL_VALUES)) {
              const buf = bufferMap.get(resourceId(fuelId));
              if (buf && buf.amount >= 1) {
                buf.amount -= 1;
                node.fuelStored += fuelVal;
                break;
              }
            }
            if (node.fuelStored >= bt.fuelConsumption) break;
          }
        }
        if (node.fuelStored < bt.fuelConsumption) {
          node.status = "starved";
          continue;
        }
        node.fuelStored -= bt.fuelConsumption;
      } else if (bt.powerDraw > 0 && satisfaction === 0) {
        continue;
      }

      const speedMul = bt.burner ? 1 : satisfaction;
      const speed = speedMul * (1 / 10); // 1/10 of a set per tick per lab

      // Check if lab has all required science types
      const hasAll = tech.cost.every(c => {
        const buf = node.inputBuffers.get(c.resource);
        return buf ? buf.amount >= speed : false;
      });

      if (!hasAll) {
        node.status = "starved";
        continue;
      }

      node.status = "running";

      // Consume science packs fractionally
      for (const c of tech.cost) {
        const buf = node.inputBuffers.get(c.resource)!;
        buf.amount -= speed;
        const acc = rs.accumulated.get(c.resource) ?? 0;
        rs.accumulated.set(c.resource, acc + speed);
      }
    }

    // Check completion
    const complete = tech.cost.every(c => (rs.accumulated.get(c.resource) ?? 0) >= c.amount);
    if (complete) {
      rs.status = "completed";
      rs.level++;
      this.state.log.push(`Research complete: ${tech.name}`);

      // Apply bonuses
      if (tech.unlocks.bonuses) {
        for (const bonus of tech.unlocks.bonuses) {
          if (bonus === "throughput-25") this.state.logisticsLevel++;
          if (bonus === "mining-productivity-10") this.state.miningProductivityLevel++;
          if (bonus === "turret-damage-25") this.state.turretDamageLevel++;
        }
      }

      this.state.currentResearch = null;

      // Unlock dependent techs
      for (const [, other] of this.state.research) {
        if (other.status !== "locked") continue;
        const otherTech = TECHNOLOGIES[other.techId as string];
        if (!otherTech) continue;
        const allMet = otherTech.prerequisites.every(p => this.state.research.get(p)?.status === "completed");
        if (allMet) {
          other.status = "available";
          this.state.log.push(`Technology available: ${otherTech.name}`);
        }
      }
    }
  }

  private tickPollution() {
    const pollutionDelta = new Map<RegionId, number>();

    // Generate pollution from buildings
    for (const node of this.state.nodes.values()) {
      if (node.status !== "running") continue;
      const bt = this.getBuildingType(node.type);
      if (!bt || bt.pollutionPerTick === 0) continue;
      const cur = pollutionDelta.get(node.region) ?? 0;
      pollutionDelta.set(node.region, cur + bt.pollutionPerTick);
    }

    // Spread pollution between regions
    const spreadRate = 0.02;
    const newPollution = new Map<RegionId, number>();

    for (const region of this.state.regions.values()) {
      if (!region.discovered) continue;
      let p = region.pollution;

      // Spread out
      const neighbors = this.getAdjacentRegions(region);
      p -= region.pollution * spreadRate * neighbors.length;

      // Receive from neighbors
      for (const neighbor of neighbors) {
        p += (neighbor.pollution * spreadRate);
      }

      // Terrain absorption
      p -= TERRAIN[region.terrain].pollutionAbsorption;

      // Add new pollution
      p += pollutionDelta.get(region.id) ?? 0;

      newPollution.set(region.id, Math.max(0, p));
    }

    for (const [id, p] of newPollution) {
      const region = this.state.regions.get(id);
      if (region) region.pollution = p;
    }
  }

  private tickThreats(events: any) {
    const diff = DIFFICULTY_SETTINGS[this.state.difficulty];
    if (diff.attackFrequencyMultiplier === 0) return;

    const rng = new SeededRng(this.state.seed + this.state.tick);

    for (const region of this.state.regions.values()) {
      if (region.pollution <= 0) continue;

      // Check adjacent regions for nests
      for (const neighbor of this.getAdjacentRegions(region)) {
        if (neighbor.nestDensity <= 0) continue;

        const attackChance = Math.min(0.5,
          (region.pollution / 100) * (neighbor.nestDensity / 10) * diff.attackFrequencyMultiplier
        );

        if (!rng.chance(attackChance)) continue;

        const attackStrength = neighbor.nestDensity * 10 * (1 + this.state.tick / 10000) * diff.attackScalingMultiplier;
        this.resolveAttack(region, attackStrength, events);
      }
    }
  }

  private resolveAttack(region: Region, strength: number, events: any) {
    let remaining = strength;
    const nodes = this.nodesInRegion(region.id);

    // Walls absorb first
    for (const node of nodes) {
      if (remaining <= 0) break;
      const bt = this.getBuildingType(node.type);
      if (!bt?.wallHp) continue;
      const absorbed = Math.min(remaining, node.health);
      node.health -= absorbed;
      remaining -= absorbed;
      if (node.health <= 0) {
        node.status = "destroyed";
        this.state.stats.buildingsLost++;
        this.state.log.push(`Wall destroyed in ${region.id}!`);
      }
    }

    // Turret defense
    for (const node of nodes) {
      if (remaining <= 0) break;
      const bt = this.getBuildingType(node.type);
      if (!bt?.turret || node.status === "destroyed") continue;

      let dmg = bt.turret.damage * (1 + this.state.turretDamageLevel * 0.25);

      // Ammo check for gun turrets
      if (bt.turret.usesAmmo) {
        if (node.ammoStored < bt.turret.ammoPerAttack) continue;
        node.ammoStored -= bt.turret.ammoPerAttack;
      }

      // Power check for laser turrets
      if (bt.powerDraw > 0 && this.state.power.satisfaction === 0) continue;
      if (bt.powerDraw > 0) dmg *= this.state.power.satisfaction;

      remaining -= dmg;
    }

    // Overflow damage to buildings
    if (remaining > 0) {
      const rng = new SeededRng(this.state.seed + this.state.tick + region.x * 100 + region.y);
      const targets = nodes.filter(n => n.status !== "destroyed" && !this.getBuildingType(n.type)?.wallHp);
      while (remaining > 0 && targets.length > 0) {
        const idx = rng.int(0, targets.length - 1);
        const target = targets[idx];
        const dmg = Math.min(remaining, 1);
        target.health -= dmg;
        remaining -= dmg;
        if (target.health <= 0) {
          target.status = "destroyed";
          this.state.stats.buildingsLost++;
          this.state.stats.totalResourcesWasted += this.estimateBuildingValue(target);
          this.state.log.push(`${this.getBuildingType(target.type)?.name ?? target.type} destroyed in ${region.id}!`);
          events.buildingsDestroyed.push({ nodeId: target.id, type: target.type, region: region.id });
          targets.splice(idx, 1);
        }
      }
    }

    const result = remaining <= 0 ? "repelled" : "damage dealt";
    events.attacks.push({ region: region.id as string, strength: Math.round(strength), result });
  }

  private estimateBuildingValue(node: ProductionNode): number {
    const bt = this.getBuildingType(node.type);
    if (!bt) return 0;
    return bt.buildCost.reduce((sum, c) => sum + c.amount, 0);
  }

  private tickDepletionCheck(events: any) {
    for (const region of this.state.regions.values()) {
      for (const deposit of region.deposits) {
        if (deposit.amount <= 0 && deposit.richness > 0) {
          // Check if this is newly depleted (any drills still assigned)
          for (const node of this.nodesInRegion(region.id)) {
            if (node.assignedDeposit !== null) {
              const dep = region.deposits[node.assignedDeposit];
              if (dep === deposit) {
                this.state.log.push(`${deposit.resource} deposit exhausted in ${region.id}`);
                events.depositsExhausted.push({ region: region.id, resource: deposit.resource });
                deposit.richness = 0; // mark as exhausted
              }
            }
          }
        }
      }
    }
  }

  private tickStatusUpdate() {
    // Update science production rate for scoring
    let scienceRate = 0;
    for (const node of this.state.nodes.values()) {
      if (node.status !== "running" || !node.recipe) continue;
      const recipe = this.getRecipe(node.recipe);
      if (!recipe) continue;
      for (const out of recipe.outputs) {
        if ((out.resource as string).endsWith("-science")) {
          const bt = this.getBuildingType(node.type);
          if (bt) scienceRate += out.amount / (recipe.craftTime / bt.craftingSpeed);
        }
      }
    }
    if (scienceRate > this.state.stats.peakScienceRate) {
      this.state.stats.peakScienceRate = scienceRate;
    }
  }

  private tickLaunch() {
    for (const node of this.state.nodes.values()) {
      if (node.launchCountdown < 0) continue;
      node.launchCountdown--;
      if (node.launchCountdown <= 0) {
        this.state.won = true;
        this.state.log.push(`*** ROCKET LAUNCHED! Victory in ${this.state.tick} ticks! ***`);
      }
    }
  }

  private getAdjacentRegions(region: Region): Region[] {
    const result: Region[] = [];
    for (const [dx, dy] of [[0,1],[0,-1],[1,0],[-1,0]]) {
      const nid = regionId(makeRegionId(region.x + dx, region.y + dy));
      const neighbor = this.state.regions.get(nid);
      if (neighbor) result.push(neighbor);
    }
    return result;
  }

  private collectEvents(events: any) {
    return {
      attacks: events.attacks,
      researchCompleted: events.researchCompleted,
      depositsExhausted: events.depositsExhausted,
      buildingsDestroyed: events.buildingsDestroyed,
      alerts: this.state.log.filter(l => l.includes("!") || l.includes("***")),
    };
  }

  private discoveredRegionIds(): string[] {
    return [...this.state.regions.values()].filter(r => r.discovered).map(r => r.id as string);
  }

  // ── Serialization Helpers ─────────────────────────────────────────

  serializeRegion(r: Region) {
    return {
      id: r.id as string,
      x: r.x, y: r.y,
      terrain: r.terrain,
      deposits: r.deposits.map(d => ({
        resource: d.resource as string,
        amount: d.amount,
        richness: d.richness,
      })),
      pollution: Math.round(r.pollution * 100) / 100,
      nestDensity: r.nestDensity,
      buildings: this.nodesInRegion(r.id).length,
      maxBuildings: TERRAIN[r.terrain].maxBuildings,
    };
  }

  serializeNode(n: ProductionNode) {
    const bt = this.getBuildingType(n.type);
    const recipe = n.recipe ? this.getRecipe(n.recipe) : null;
    // Resolve what resource an extractor is mining
    let miningResource: string | null = null;
    if (bt?.role === "extractor" && n.assignedDeposit !== null) {
      const region = this.state.regions.get(n.region);
      if (region && region.deposits[n.assignedDeposit]) {
        miningResource = region.deposits[n.assignedDeposit].resource as string;
      }
    }
    return {
      id: n.id as string,
      type: n.type as string,
      typeName: bt?.name ?? n.type,
      region: n.region as string,
      recipe: n.recipe as string | null,
      recipeName: recipe?.name ?? null,
      ...(miningResource ? { miningResource } : {}),
      status: n.status,
      health: `${n.health}/${n.maxHealth}`,
      craftProgress: n.craftProgress > 0 ? Math.round(n.craftProgress * 100) + "%" : null,
      inputBuffers: Object.fromEntries([...n.inputBuffers.entries()].map(([k, v]) => [k, `${Math.round(v.amount * 10) / 10}/${v.capacity}`])),
      outputBuffers: Object.fromEntries([...n.outputBuffers.entries()].map(([k, v]) => [k, `${Math.round(v.amount * 10) / 10}/${v.capacity}`])),
      ...(n.fuelStored > 0 ? { fuel: n.fuelStored } : {}),
      ...(n.ammoStored > 0 ? { ammo: n.ammoStored } : {}),
      ...(n.accumulatorCharge > 0 ? { charge: `${n.accumulatorCharge}/${bt?.accumulator?.capacity ?? 0}` } : {}),
      ...(n.rocketPartsLoaded > 0 ? { rocketParts: `${n.rocketPartsLoaded}/100` } : {}),
      ...(n.satelliteLoaded ? { satellite: true } : {}),
      ...(n.launchCountdown >= 0 ? { launchCountdown: n.launchCountdown } : {}),
    };
  }

  serializeEdge(e: ProductionEdge) {
    return {
      id: e.id as string,
      from: e.sourceNode as string,
      to: e.destNode as string,
      resource: e.resource as string,
      throughput: e.throughputLimit,
      priority: e.priority,
      delay: e.transportDelay,
      flow: e.currentFlow,
      inTransit: e.inTransit.reduce((sum, i) => sum + i.amount, 0),
    };
  }

  getConciseState() {
    // Production rates
    const production: Record<string, number> = {};
    const consumption: Record<string, number> = {};
    for (const node of this.state.nodes.values()) {
      if (node.status !== "running" || !node.recipe) continue;
      const recipe = this.getRecipe(node.recipe);
      const bt = this.getBuildingType(node.type);
      if (!recipe || !bt) continue;
      const speedMul = bt.powerDraw > 0 ? this.state.power.satisfaction : 1;
      const actualTime = recipe.craftTime / bt.craftingSpeed;
      for (const out of recipe.outputs) {
        const rate = (out.amount / actualTime) * speedMul;
        production[out.resource as string] = (production[out.resource as string] ?? 0) + rate;
      }
      for (const inp of recipe.inputs) {
        const rate = (inp.amount / actualTime) * speedMul;
        consumption[inp.resource as string] = (consumption[inp.resource as string] ?? 0) + rate;
      }
    }

    // Net rates
    const allRes = new Set([...Object.keys(production), ...Object.keys(consumption)]);
    const net: Record<string, number> = {};
    for (const res of allRes) {
      const n = (production[res] ?? 0) - (consumption[res] ?? 0);
      if (Math.abs(n) > 0.001) net[res] = Math.round(n * 1000) / 1000;
    }

    // Bottlenecks
    const bottlenecks: string[] = [];
    for (const node of this.state.nodes.values()) {
      if (node.status === "starved" && node.recipe) {
        const recipe = this.getRecipe(node.recipe);
        if (recipe) {
          const missing = recipe.inputs
            .filter(inp => (node.inputBuffers.get(inp.resource)?.amount ?? 0) < inp.amount)
            .map(inp => inp.resource as string);
          if (missing.length > 0) bottlenecks.push(`${node.id}: ${recipe.name} needs ${missing.join(", ")}`);
        }
      }
    }

    // Global storage
    const storage: Record<string, number> = {};
    for (const [res, amt] of this.getGlobalInventory()) {
      if (amt > 0.01) storage[res as string] = Math.round(amt * 10) / 10;
    }

    // Research
    let research: { current: string; progressPct: number; etaTicks: number | null } | null = null;
    if (this.state.currentResearch) {
      const tech = TECHNOLOGIES[this.state.currentResearch as string];
      const rs = this.state.research.get(this.state.currentResearch);
      if (tech && rs) {
        const minPct = Math.min(...tech.cost.map(c => {
          const acc = rs.accumulated.get(c.resource) ?? 0;
          return c.amount > 0 ? acc / c.amount : 1;
        }));
        research = {
          current: tech.name,
          progressPct: Math.round(minPct * 100),
          etaTicks: null, // could calculate from lab count
        };
      }
    }

    // Threats
    const threats: Record<string, string> = {};
    for (const region of this.state.regions.values()) {
      if (!region.discovered || region.pollution <= 0) continue;
      for (const neighbor of this.getAdjacentRegions(region)) {
        if (neighbor.nestDensity > 0) {
          const level = neighbor.nestDensity > 7 ? "high" : neighbor.nestDensity > 3 ? "medium" : "low";
          threats[region.id as string] = level;
        }
      }
    }

    return {
      tick: this.state.tick,
      won: this.state.won,
      power: this.state.power,
      productionRates: production,
      consumptionRates: consumption,
      netRates: net,
      bottlenecks: bottlenecks.slice(0, 5),
      storage,
      research,
      threats,
      alerts: this.state.log,
      score: this.getScore(),
      nodeCount: this.state.nodes.size,
      edgeCount: this.state.edges.size,
      regionsDiscovered: [...this.state.regions.values()].filter(r => r.discovered).length,
    };
  }

  getState(format: "concise" | "detailed" = "concise") {
    if (format === "concise") return this.getConciseState();

    return {
      ...this.getConciseState(),
      regions: [...this.state.regions.values()].filter(r => r.discovered).map(r => this.serializeRegion(r)),
      nodes: [...this.state.nodes.values()].map(n => this.serializeNode(n)),
      edges: [...this.state.edges.values()].map(e => this.serializeEdge(e)),
      research: [...this.state.research.values()].map(rs => ({
        id: rs.techId as string,
        name: TECHNOLOGIES[rs.techId as string]?.name ?? rs.techId,
        status: rs.status,
        level: rs.level,
        progress: Object.fromEntries([...rs.accumulated.entries()].filter(([, v]) => v > 0)),
      })),
    };
  }

  getRecipesList(filter?: string) {
    return Object.values(RECIPES)
      .filter(r => {
        if (!filter) return this.isRecipeUnlocked(r);
        if (filter === "available") return this.isRecipeUnlocked(r);
        if (filter === "locked") return !this.isRecipeUnlocked(r);
        if (["smelting", "crafting", "chemistry", "oil-processing", "centrifuge"].includes(filter)) return r.category === filter && this.isRecipeUnlocked(r);
        return r.name.toLowerCase().includes(filter.toLowerCase()) || (r.id as string).includes(filter);
      })
      .map(r => ({
        id: r.id as string,
        name: r.name,
        category: r.category,
        inputs: r.inputs.map(i => `${i.amount} ${i.resource}`),
        outputs: r.outputs.map(o => `${o.amount} ${o.resource}`),
        craftTime: r.craftTime,
      }));
  }

  getTechTree(filter?: string) {
    return Object.values(TECHNOLOGIES)
      .filter(t => {
        if (!filter) return true;
        const rs = this.state.research.get(t.id);
        if (filter === "available") return rs?.status === "available";
        if (filter === "completed") return rs?.status === "completed";
        if (filter === "in_progress") return rs?.status === "in_progress";
        if (filter === "locked") return rs?.status === "locked";
        return true;
      })
      .map(t => {
        const rs = this.state.research.get(t.id);
        return {
          id: t.id as string,
          name: t.name,
          status: rs?.status ?? "locked",
          cost: t.cost.map(c => `${c.amount} ${c.resource}`),
          prerequisites: t.prerequisites.map(p => TECHNOLOGIES[p as string]?.name ?? p),
          unlocks: [
            ...(t.unlocks.recipes ?? []).map(r => `recipe: ${r}`),
            ...(t.unlocks.buildings ?? []).map(b => `building: ${b}`),
            ...(t.unlocks.bonuses ?? []).map(b => `bonus: ${b}`),
          ],
          repeatable: t.repeatable,
          level: rs?.level ?? 0,
        };
      });
  }

  getBuildingsList() {
    return Object.values(BUILDING_TYPES).map(bt => ({
      id: bt.id as string,
      name: bt.name,
      role: bt.role,
      unlocked: this.isBuildingUnlocked(bt),
      cost: bt.buildCost.map(c => `${c.amount} ${c.resource}`),
      powerDraw: bt.powerDraw || undefined,
      powerOutput: bt.powerOutput || undefined,
      craftingSpeed: bt.craftingSpeed || undefined,
      categories: bt.allowedCategories.length > 0 ? bt.allowedCategories : undefined,
      miningRate: bt.miningRate || undefined,
    }));
  }

  getScore(): Score {
    const { totalResourcesMined, totalResourcesWasted, peakScienceRate, buildingsConstructed, buildingsLost } = this.state.stats;
    const techCount = [...this.state.research.values()].filter(r => r.status === "completed").length;
    const useful = totalResourcesMined - totalResourcesWasted;
    const efficiency = totalResourcesMined > 0 ? useful / totalResourcesMined : 1;
    const ticksToLaunch = this.state.won ? this.state.tick : null;
    const composite = ticksToLaunch
      ? (10_000_000 / ticksToLaunch) * (1 + techCount * 0.02) * (1 - buildingsLost * 0.01) * efficiency
      : 0;

    return {
      ticksToLaunch, totalResourcesMined: Math.round(totalResourcesMined),
      totalResourcesWasted: Math.round(totalResourcesWasted),
      peakScienceRate: Math.round(peakScienceRate * 100) / 100,
      buildingsConstructed, buildingsLost, techResearched: techCount,
      efficiency: Math.round(efficiency * 1000) / 1000,
      composite: Math.round(composite),
    };
  }

  // ── Persistence ─────────────────────────────────────────────────

  serialize(): string {
    const serializeMap = <K, V>(m: Map<K, V>, valFn?: (v: V) => unknown) =>
      [...m.entries()].map(([k, v]) => [k, valFn ? valFn(v) : v]);

    const serializeBuffers = (buffers: Map<ResourceId, { amount: number; capacity: number }>) =>
      [...buffers.entries()].map(([k, v]) => [k, v]);

    return JSON.stringify({
      version: 2,
      tick: this.state.tick,
      seed: this.state.seed,
      difficulty: this.state.difficulty,
      nextId: this.state.nextId,
      won: this.state.won,
      power: this.state.power,
      stats: this.state.stats,
      logisticsLevel: this.state.logisticsLevel,
      miningProductivityLevel: this.state.miningProductivityLevel,
      turretDamageLevel: this.state.turretDamageLevel,
      currentResearch: this.state.currentResearch,
      regions: serializeMap(this.state.regions),
      nodes: serializeMap(this.state.nodes, n => ({
        ...n,
        inputBuffers: serializeBuffers(n.inputBuffers),
        outputBuffers: serializeBuffers(n.outputBuffers),
      })),
      edges: serializeMap(this.state.edges),
      research: serializeMap(this.state.research, r => ({
        ...r,
        accumulated: [...r.accumulated.entries()],
      })),
    });
  }

  static deserialize(json: string): GameEngine {
    const data = JSON.parse(json);
    const engine = new GameEngine(data.seed, data.difficulty);

    // Clear default state
    engine.state.nodes.clear();
    engine.state.edges.clear();

    engine.state.tick = data.tick;
    engine.state.nextId = data.nextId;
    engine.state.won = data.won;
    engine.state.power = data.power;
    engine.state.stats = data.stats;
    engine.state.logisticsLevel = data.logisticsLevel ?? 0;
    engine.state.miningProductivityLevel = data.miningProductivityLevel ?? 0;
    engine.state.turretDamageLevel = data.turretDamageLevel ?? 0;
    engine.state.currentResearch = data.currentResearch;
    engine.state.log = [];

    engine.state.regions = new Map();
    for (const [k, v] of data.regions) {
      engine.state.regions.set(k as RegionId, v as Region);
    }

    engine.state.nodes = new Map();
    for (const [k, v] of data.nodes) {
      const node = v as any;
      engine.state.nodes.set(k as NodeId, {
        ...node,
        inputBuffers: new Map(node.inputBuffers),
        outputBuffers: new Map(node.outputBuffers),
      });
    }

    engine.state.edges = new Map();
    for (const [k, v] of data.edges) {
      engine.state.edges.set(k as EdgeId, v as ProductionEdge);
    }

    engine.state.research = new Map();
    for (const [k, v] of data.research) {
      const rs = v as any;
      engine.state.research.set(k as TechId, {
        ...rs,
        accumulated: new Map(rs.accumulated),
      });
    }

    return engine;
  }
}
