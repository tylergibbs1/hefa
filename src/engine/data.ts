import {
  type Recipe, type BuildingType, type Technology,
  type ResourceId, type RecipeCategory,
  resourceId, recipeId, techId, buildingTypeId,
} from "./types.js";

// ── Resources ───────────────────────────────────────────────────────

export const R = {
  // Tier 0: Raw
  ironOre:       resourceId("iron-ore"),
  copperOre:     resourceId("copper-ore"),
  coal:          resourceId("coal"),
  stone:         resourceId("stone"),
  crudeOil:      resourceId("crude-oil"),
  uraniumOre:    resourceId("uranium-ore"),
  water:         resourceId("water"),
  // Tier 1: Basic materials
  ironPlate:     resourceId("iron-plate"),
  copperPlate:   resourceId("copper-plate"),
  steelPlate:    resourceId("steel-plate"),
  stoneBrick:    resourceId("stone-brick"),
  petroleumGas:  resourceId("petroleum-gas"),
  lightOil:      resourceId("light-oil"),
  heavyOil:      resourceId("heavy-oil"),
  steam:         resourceId("steam"),
  // Tier 2: Components
  ironGear:      resourceId("iron-gear"),
  copperWire:    resourceId("copper-wire"),
  circuit:       resourceId("electronic-circuit"),
  pipe:          resourceId("pipe"),
  sulfur:        resourceId("sulfur"),
  plastic:       resourceId("plastic"),
  sulfuricAcid:  resourceId("sulfuric-acid"),
  battery:       resourceId("battery"),
  ammo:          resourceId("ammo"),
  // Tier 3: Advanced
  advCircuit:    resourceId("advanced-circuit"),
  engineUnit:    resourceId("engine-unit"),
  elecEngine:    resourceId("electric-engine-unit"),
  flyingFrame:   resourceId("flying-robot-frame"),
  procUnit:      resourceId("processing-unit"),
  lowDensity:    resourceId("low-density-structure"),
  rocketFuel:    resourceId("rocket-fuel"),
  solidFuel:     resourceId("solid-fuel"),
  // Tier 4: Science
  redScience:    resourceId("automation-science"),
  greenScience:  resourceId("logistic-science"),
  blueScience:   resourceId("chemical-science"),
  purpleScience: resourceId("production-science"),
  yellowScience: resourceId("utility-science"),
  // Tier 5: End-game
  rocketCtrl:    resourceId("rocket-control-unit"),
  rocketPart:    resourceId("rocket-part"),
  satellite:     resourceId("satellite"),
  solarItem:     resourceId("solar-panel-item"),
  concrete:      resourceId("concrete"),
  uraniumFuel:    resourceId("uranium-fuel-cell"),
} as const;

// ── Fuel Values ─────────────────────────────────────────────────────

export const FUEL_VALUES: Record<string, number> = {
  "coal": 8,
  "solid-fuel": 25,
  "rocket-fuel": 100,
};

// ── Building Types ──────────────────────────────────────────────────

export const B = {
  burnerDrill:    buildingTypeId("burner-mining-drill"),
  electricDrill:  buildingTypeId("electric-mining-drill"),
  pumpjack:       buildingTypeId("pumpjack"),
  offshorePump:   buildingTypeId("offshore-pump"),
  stoneFurnace:   buildingTypeId("stone-furnace"),
  electricFurnace:buildingTypeId("electric-furnace"),
  assembler1:     buildingTypeId("assembler-mk1"),
  assembler2:     buildingTypeId("assembler-mk2"),
  assembler3:     buildingTypeId("assembler-mk3"),
  chemicalPlant:  buildingTypeId("chemical-plant"),
  oilRefinery:    buildingTypeId("oil-refinery"),
  centrifuge:     buildingTypeId("centrifuge"),
  boiler:         buildingTypeId("boiler"),
  steamEngine:    buildingTypeId("steam-engine"),
  solarPanel:     buildingTypeId("solar-panel"),
  accumulator:    buildingTypeId("accumulator"),
  nuclearReactor: buildingTypeId("nuclear-reactor"),
  lab:            buildingTypeId("lab"),
  gunTurret:      buildingTypeId("gun-turret"),
  laserTurret:    buildingTypeId("laser-turret"),
  wall:           buildingTypeId("wall"),
  storageChest:   buildingTypeId("storage-chest"),
  storageTank:    buildingTypeId("storage-tank"),
  rocketSilo:     buildingTypeId("rocket-silo"),
} as const;

const defaultBuilding: Omit<BuildingType, "id" | "name" | "role" | "buildCost"> = {
  allowedCategories: [],
  maxInputTypes: 0,
  powerDraw: 0,
  powerOutput: 0,
  burner: false,
  fuelConsumption: 0,
  craftingSpeed: 0,
  maxHealth: 200,
  pollutionPerTick: 0,
  miningRate: 0,
  extractsResource: null,
  requiresLake: false,
  unlockedBy: null,
  fluidBufferCapacity: 0,
  itemBufferCapacity: 50,
};

export const BUILDING_TYPES: Record<string, BuildingType> = {};

function defBuilding(b: Partial<BuildingType> & Pick<BuildingType, "id" | "name" | "role" | "buildCost">) {
  BUILDING_TYPES[b.id as string] = { ...defaultBuilding, ...b } as BuildingType;
}

// Extractors
defBuilding({
  id: B.burnerDrill, name: "Burner Mining Drill", role: "extractor",
  buildCost: [{ resource: R.ironPlate, amount: 5 }, { resource: R.stoneBrick, amount: 5 }, { resource: R.ironGear, amount: 3 }],
  burner: true, fuelConsumption: 2, miningRate: 0.5,
  pollutionPerTick: 0.5, maxHealth: 200,
  itemBufferCapacity: 50,
});
defBuilding({
  id: B.electricDrill, name: "Electric Mining Drill", role: "extractor",
  buildCost: [{ resource: R.ironPlate, amount: 10 }, { resource: R.ironGear, amount: 5 }, { resource: R.circuit, amount: 3 }],
  powerDraw: 5, miningRate: 0.5,
  pollutionPerTick: 0.3, maxHealth: 300,
  unlockedBy: techId("electric-mining"),
  itemBufferCapacity: 50,
});
defBuilding({
  id: B.pumpjack, name: "Pumpjack", role: "extractor",
  buildCost: [{ resource: R.ironPlate, amount: 15 }, { resource: R.ironGear, amount: 10 }, { resource: R.circuit, amount: 5 }, { resource: R.pipe, amount: 5 }],
  powerDraw: 5, miningRate: 1.0, extractsResource: R.crudeOil,
  pollutionPerTick: 0.3, maxHealth: 200,
  unlockedBy: techId("oil-processing"),
  fluidBufferCapacity: 200,
});
defBuilding({
  id: B.offshorePump, name: "Offshore Pump", role: "extractor",
  buildCost: [{ resource: R.ironPlate, amount: 5 }, { resource: R.pipe, amount: 2 }],
  powerDraw: 0, miningRate: 10, extractsResource: R.water, requiresLake: false,
  maxHealth: 100,
  fluidBufferCapacity: 200,
});

// Processing
defBuilding({
  id: B.stoneFurnace, name: "Stone Furnace", role: "processor",
  buildCost: [{ resource: R.stone, amount: 5 }],
  allowedCategories: ["smelting"], maxInputTypes: 1,
  burner: true, fuelConsumption: 2, craftingSpeed: 1.0,
  pollutionPerTick: 0.4, maxHealth: 200,
});
defBuilding({
  id: B.electricFurnace, name: "Electric Furnace", role: "processor",
  buildCost: [{ resource: R.steelPlate, amount: 15 }, { resource: R.stoneBrick, amount: 10 }, { resource: R.advCircuit, amount: 5 }],
  allowedCategories: ["smelting"], maxInputTypes: 1,
  powerDraw: 10, craftingSpeed: 2.0,
  pollutionPerTick: 0.1, maxHealth: 350,
  unlockedBy: techId("advanced-material-processing"),
});
defBuilding({
  id: B.assembler1, name: "Assembler Mk1", role: "processor",
  buildCost: [{ resource: R.ironPlate, amount: 10 }, { resource: R.ironGear, amount: 10 }, { resource: R.circuit, amount: 5 }],
  allowedCategories: ["crafting"], maxInputTypes: 2,
  burner: true, fuelConsumption: 2, craftingSpeed: 0.5,
  pollutionPerTick: 0.2, maxHealth: 300,
  unlockedBy: techId("automation"),
});
defBuilding({
  id: B.assembler2, name: "Assembler Mk2", role: "processor",
  buildCost: [{ resource: R.ironPlate, amount: 20 }, { resource: R.ironGear, amount: 10 }, { resource: R.circuit, amount: 10 }, { resource: R.advCircuit, amount: 5 }],
  allowedCategories: ["crafting"], maxInputTypes: 4,
  powerDraw: 12, craftingSpeed: 0.75,
  pollutionPerTick: 0.3, maxHealth: 350,
  unlockedBy: techId("automation-2"),
});
defBuilding({
  id: B.assembler3, name: "Assembler Mk3", role: "processor",
  buildCost: [{ resource: R.ironPlate, amount: 40 }, { resource: R.ironGear, amount: 20 }, { resource: R.circuit, amount: 20 }, { resource: R.advCircuit, amount: 10 }, { resource: R.procUnit, amount: 5 }],
  allowedCategories: ["crafting"], maxInputTypes: 10,
  powerDraw: 16, craftingSpeed: 1.25,
  pollutionPerTick: 0.4, maxHealth: 400,
  unlockedBy: techId("automation-3"),
});
defBuilding({
  id: B.chemicalPlant, name: "Chemical Plant", role: "processor",
  buildCost: [{ resource: R.steelPlate, amount: 10 }, { resource: R.ironGear, amount: 10 }, { resource: R.circuit, amount: 5 }, { resource: R.pipe, amount: 5 }],
  allowedCategories: ["chemistry"], maxInputTypes: 3,
  powerDraw: 12, craftingSpeed: 1.0,
  pollutionPerTick: 0.5, maxHealth: 300,
  unlockedBy: techId("chemistry"),
  fluidBufferCapacity: 100,
});
defBuilding({
  id: B.oilRefinery, name: "Oil Refinery", role: "processor",
  buildCost: [{ resource: R.steelPlate, amount: 20 }, { resource: R.ironGear, amount: 10 }, { resource: R.circuit, amount: 10 }, { resource: R.pipe, amount: 10 }],
  allowedCategories: ["oil-processing"], maxInputTypes: 2,
  powerDraw: 16, craftingSpeed: 1.0,
  pollutionPerTick: 0.6, maxHealth: 350,
  unlockedBy: techId("oil-processing"),
  fluidBufferCapacity: 100,
});
defBuilding({
  id: B.centrifuge, name: "Centrifuge", role: "processor",
  buildCost: [{ resource: R.steelPlate, amount: 50 }, { resource: R.ironGear, amount: 100 }, { resource: R.circuit, amount: 100 }],
  allowedCategories: ["centrifuge"], maxInputTypes: 2,
  powerDraw: 20, craftingSpeed: 1.0,
  pollutionPerTick: 0.2, maxHealth: 300,
  unlockedBy: techId("uranium-processing"),
});

// Power
defBuilding({
  id: B.boiler, name: "Boiler", role: "power",
  buildCost: [{ resource: R.stone, amount: 5 }, { resource: R.ironPlate, amount: 5 }],
  burner: true, fuelConsumption: 6,
  pollutionPerTick: 0.3, maxHealth: 200,
  fluidBufferCapacity: 200,
});
defBuilding({
  id: B.steamEngine, name: "Steam Engine", role: "power",
  buildCost: [{ resource: R.ironPlate, amount: 10 }, { resource: R.ironGear, amount: 10 }, { resource: R.pipe, amount: 5 }],
  powerOutput: 15, maxHealth: 200,
  fluidBufferCapacity: 200,
});
defBuilding({
  id: B.solarPanel, name: "Solar Panel", role: "power",
  buildCost: [{ resource: R.copperPlate, amount: 15 }, { resource: R.steelPlate, amount: 5 }, { resource: R.circuit, amount: 5 }],
  powerOutput: 6, maxHealth: 150,
  unlockedBy: techId("solar-energy"),
});
defBuilding({
  id: B.accumulator, name: "Accumulator", role: "power",
  buildCost: [{ resource: R.ironPlate, amount: 5 }, { resource: R.battery, amount: 10 }],
  maxHealth: 150,
  unlockedBy: techId("electric-energy-accumulators"),
  accumulator: { capacity: 500, chargeRate: 10, dischargeRate: 10 },
});
defBuilding({
  id: B.nuclearReactor, name: "Nuclear Reactor", role: "power",
  buildCost: [{ resource: R.steelPlate, amount: 500 }, { resource: R.advCircuit, amount: 500 }, { resource: R.concrete, amount: 500 }],
  powerOutput: 200, maxHealth: 500,
  unlockedBy: techId("nuclear-power"),
});

// Science
defBuilding({
  id: B.lab, name: "Research Lab", role: "science",
  buildCost: [{ resource: R.ironGear, amount: 15 }, { resource: R.circuit, amount: 10 }, { resource: R.copperPlate, amount: 5 }],
  burner: true, fuelConsumption: 2,
  maxHealth: 200,
  itemBufferCapacity: 20,
});

// Defense
defBuilding({
  id: B.gunTurret, name: "Gun Turret", role: "defense",
  buildCost: [{ resource: R.ironPlate, amount: 20 }, { resource: R.ironGear, amount: 10 }, { resource: R.copperPlate, amount: 5 }],
  maxHealth: 200,
  unlockedBy: techId("turrets"),
  turret: { damage: 10, attackSpeed: 1, usesAmmo: true, ammoPerAttack: 1 },
});
defBuilding({
  id: B.laserTurret, name: "Laser Turret", role: "defense",
  buildCost: [{ resource: R.steelPlate, amount: 20 }, { resource: R.circuit, amount: 20 }, { resource: R.battery, amount: 10 }],
  powerDraw: 20, maxHealth: 250,
  unlockedBy: techId("laser-turrets"),
  turret: { damage: 15, attackSpeed: 1, usesAmmo: false, ammoPerAttack: 0 },
});
defBuilding({
  id: B.wall, name: "Wall", role: "defense",
  buildCost: [{ resource: R.stoneBrick, amount: 5 }],
  maxHealth: 500,
  unlockedBy: techId("stone-walls"),
  wallHp: 500,
});

// Storage
defBuilding({
  id: B.storageChest, name: "Storage Chest", role: "storage",
  buildCost: [{ resource: R.ironPlate, amount: 10 }, { resource: R.ironGear, amount: 5 }],
  maxHealth: 200, itemBufferCapacity: 500,
});
defBuilding({
  id: B.storageTank, name: "Storage Tank", role: "storage",
  buildCost: [{ resource: R.ironPlate, amount: 10 }, { resource: R.steelPlate, amount: 5 }, { resource: R.pipe, amount: 5 }],
  maxHealth: 300, fluidBufferCapacity: 2500,
});

// Rocket Silo
defBuilding({
  id: B.rocketSilo, name: "Rocket Silo", role: "processor",
  buildCost: [
    { resource: R.steelPlate, amount: 200 }, { resource: R.procUnit, amount: 200 },
    { resource: R.elecEngine, amount: 200 }, { resource: R.concrete, amount: 100 },
  ],
  allowedCategories: ["crafting"], maxInputTypes: 6,
  powerDraw: 50, craftingSpeed: 1.0, maxHealth: 500,
  unlockedBy: techId("rocket-silo"),
});

// ── Recipes ─────────────────────────────────────────────────────────

export const RECIPES: Record<string, Recipe> = {};

function def(id: string, name: string, category: RecipeCategory, inputs: [string, number][], outputs: [string, number][], craftTime: number, unlockedBy: string | null = null) {
  const r: Recipe = {
    id: recipeId(id), name, category,
    inputs: inputs.map(([res, amt]) => ({ resource: resourceId(res), amount: amt })),
    outputs: outputs.map(([res, amt]) => ({ resource: resourceId(res), amount: amt })),
    craftTime,
    unlockedBy: unlockedBy ? techId(unlockedBy) : null,
  };
  RECIPES[id] = r;
}

// Smelting
def("iron-plate",   "Iron Plate",   "smelting", [["iron-ore", 1]], [["iron-plate", 1]], 3);
def("copper-plate", "Copper Plate", "smelting", [["copper-ore", 1]], [["copper-plate", 1]], 3);
def("steel-plate",  "Steel Plate",  "smelting", [["iron-plate", 5]], [["steel-plate", 1]], 15, "steel-processing");
def("stone-brick",  "Stone Brick",  "smelting", [["stone", 2]], [["stone-brick", 1]], 3);

// Crafting
def("iron-gear",          "Iron Gear",          "crafting", [["iron-plate", 2]], [["iron-gear", 1]], 1);
def("copper-wire",        "Copper Wire",        "crafting", [["copper-plate", 1]], [["copper-wire", 2]], 1);
def("electronic-circuit", "Electronic Circuit", "crafting", [["copper-wire", 3], ["iron-plate", 1]], [["electronic-circuit", 1]], 1);
def("pipe",               "Pipe",               "crafting", [["iron-plate", 1]], [["pipe", 1]], 1);
def("ammo",               "Ammo",               "crafting", [["iron-plate", 2], ["copper-plate", 1]], [["ammo", 5]], 2);
def("advanced-circuit",   "Advanced Circuit",   "crafting", [["copper-wire", 4], ["electronic-circuit", 2], ["plastic", 2]], [["advanced-circuit", 1]], 6, "advanced-electronics");
def("engine-unit",        "Engine Unit",        "crafting", [["steel-plate", 1], ["iron-gear", 1], ["pipe", 2]], [["engine-unit", 1]], 10, "engine");
def("electric-engine-unit","Electric Engine Unit","crafting",[["engine-unit", 1], ["electronic-circuit", 2], ["sulfuric-acid", 15]], [["electric-engine-unit", 1]], 10, "electric-engine");
def("processing-unit",    "Processing Unit",    "crafting", [["advanced-circuit", 2], ["electronic-circuit", 20], ["sulfuric-acid", 5]], [["processing-unit", 1]], 10, "advanced-electronics-2");
def("low-density-structure","Low Density Structure","crafting",[["steel-plate", 20], ["copper-plate", 5], ["plastic", 2]], [["low-density-structure", 1]], 20, "low-density-structure");
def("flying-robot-frame", "Flying Robot Frame", "crafting", [["electric-engine-unit", 1], ["battery", 1], ["electronic-circuit", 3], ["steel-plate", 1]], [["flying-robot-frame", 1]], 20, "robotics");
def("rocket-control-unit","Rocket Control Unit","crafting", [["processing-unit", 1], ["flying-robot-frame", 1]], [["rocket-control-unit", 1]], 30, "rocket-control-unit");
def("rocket-fuel",        "Rocket Fuel",        "crafting", [["light-oil", 10]], [["rocket-fuel", 1]], 30, "rocket-fuel");
def("rocket-part",        "Rocket Part",        "crafting", [["rocket-control-unit", 10], ["low-density-structure", 10], ["rocket-fuel", 10]], [["rocket-part", 1]], 3, "rocket-silo");
def("satellite",          "Satellite",          "crafting", [["processing-unit", 100], ["low-density-structure", 100], ["rocket-fuel", 50], ["solar-panel-item", 100]], [["satellite", 1]], 5, "rocket-silo");

// Science packs
def("automation-science",  "Automation Science",  "crafting", [["iron-gear", 1], ["copper-plate", 1]], [["automation-science", 1]], 5);
def("logistic-science",    "Logistic Science",    "crafting", [["electronic-circuit", 1], ["iron-gear", 1]], [["logistic-science", 1]], 6, "logistic-science-pack");
def("chemical-science",    "Chemical Science",    "crafting", [["advanced-circuit", 2], ["engine-unit", 1], ["sulfur", 1]], [["chemical-science", 1]], 12, "chemical-science-pack");
def("production-science",  "Production Science",  "crafting", [["electric-engine-unit", 1], ["electronic-circuit", 1], ["steel-plate", 1]], [["production-science", 1]], 14, "production-science-pack");
def("utility-science",     "Utility Science",     "crafting", [["processing-unit", 1], ["flying-robot-frame", 1], ["low-density-structure", 1]], [["utility-science", 1]], 14, "utility-science-pack");

// Chemistry
def("sulfur",        "Sulfur",        "chemistry", [["water", 30], ["petroleum-gas", 30]], [["sulfur", 2]], 1, "sulfur-processing");
def("sulfuric-acid", "Sulfuric Acid", "chemistry", [["sulfur", 1], ["iron-plate", 5], ["water", 100]], [["sulfuric-acid", 50]], 1, "sulfur-processing");
def("plastic",       "Plastic",       "chemistry", [["petroleum-gas", 20], ["coal", 1]], [["plastic", 2]], 1, "plastics");
def("battery",       "Battery",       "chemistry", [["sulfuric-acid", 20], ["iron-plate", 1], ["copper-plate", 1]], [["battery", 1]], 4, "battery");
def("solid-fuel",    "Solid Fuel",    "chemistry", [["light-oil", 10]], [["solid-fuel", 1]], 2, "solid-fuel");

// Oil processing
def("basic-oil-processing",    "Basic Oil Processing",    "oil-processing", [["crude-oil", 100]], [["petroleum-gas", 45]], 5, "oil-processing");
def("advanced-oil-processing", "Advanced Oil Processing", "oil-processing", [["crude-oil", 100], ["water", 50]], [["heavy-oil", 25], ["light-oil", 45], ["petroleum-gas", 55]], 5, "advanced-oil-processing");
def("heavy-oil-cracking",     "Heavy Oil Cracking",      "oil-processing", [["heavy-oil", 40], ["water", 30]], [["light-oil", 30]], 2, "advanced-oil-processing");
def("light-oil-cracking",     "Light Oil Cracking",      "oil-processing", [["light-oil", 30], ["water", 30]], [["petroleum-gas", 20]], 2, "advanced-oil-processing");

// ── Technologies ────────────────────────────────────────────────────

export const TECHNOLOGIES: Record<string, Technology> = {};

type ScienceCost = [string, number][];

function defTech(id: string, name: string, cost: ScienceCost, prerequisites: string[], unlocks: { recipes?: string[]; buildings?: string[]; bonuses?: string[] }, repeatable = false) {
  const t: Technology = {
    id: techId(id), name,
    cost: cost.map(([res, amt]) => ({ resource: resourceId(res), amount: amt })),
    prerequisites: prerequisites.map(techId),
    unlocks: {
      recipes: unlocks.recipes?.map(recipeId),
      buildings: unlocks.buildings?.map(buildingTypeId),
      bonuses: unlocks.bonuses,
    },
    repeatable,
  };
  TECHNOLOGIES[id] = t;
}

const r = "automation-science", g = "logistic-science", b = "chemical-science", p = "production-science", y = "utility-science";

// Tier 1 (Red only)
defTech("automation",             "Automation",              [[r, 10]], [], { buildings: ["assembler-mk1"] });
defTech("turrets",                "Turrets",                 [[r, 10]], [], { buildings: ["gun-turret"] });
defTech("stone-walls",            "Stone Walls",             [[r, 10]], [], { buildings: ["wall"] });
defTech("electric-mining",        "Electric Mining",         [[r, 15]], [], { buildings: ["electric-mining-drill"] });
defTech("logistic-science-pack",  "Logistic Science Pack",   [[r, 20]], ["automation"], { recipes: ["logistic-science"] });
defTech("steel-processing",       "Steel Processing",        [[r, 15]], [], { recipes: ["steel-plate"] });

// Tier 2 (Red + Green)
defTech("automation-2",           "Automation 2",            [[r, 30], [g, 30]], ["automation"], { buildings: ["assembler-mk2"] });
defTech("engine",                 "Engine",                  [[r, 30], [g, 30]], ["steel-processing"], { recipes: ["engine-unit"] });
defTech("solar-energy",           "Solar Energy",            [[r, 40], [g, 40]], ["electric-mining"], { buildings: ["solar-panel"] });
defTech("electric-energy-accumulators","Electric Energy Accumulators",[[r, 40], [g, 40]], ["solar-energy"], { buildings: ["accumulator"] });
defTech("advanced-electronics",   "Advanced Electronics",    [[r, 30], [g, 30]], ["logistic-science-pack"], { recipes: ["advanced-circuit"] });
defTech("oil-processing",         "Oil Processing",          [[r, 40], [g, 40]], ["engine"], { buildings: ["pumpjack", "oil-refinery"], recipes: ["basic-oil-processing"] });
defTech("sulfur-processing",      "Sulfur Processing",       [[r, 30], [g, 30]], ["oil-processing"], { recipes: ["sulfur", "sulfuric-acid"] });
defTech("plastics",               "Plastics",                [[r, 30], [g, 30]], ["oil-processing"], { recipes: ["plastic"] });
defTech("battery",                "Battery",                 [[r, 40], [g, 40]], ["sulfur-processing"], { recipes: ["battery"] });
defTech("laser-turrets",          "Laser Turrets",           [[r, 40], [g, 40]], ["turrets", "battery"], { buildings: ["laser-turret"] });
defTech("logistics-1",            "Logistics 1",             [[r, 20], [g, 20]], [], { bonuses: ["throughput-25"] });
defTech("chemical-science-pack",  "Chemical Science Pack",   [[r, 40], [g, 40]], ["advanced-electronics", "oil-processing"], { recipes: ["chemical-science"] });

// Tier 3 (Red + Green + Blue)
defTech("chemistry",              "Chemistry",               [[r, 50], [g, 50], [b, 50]], ["chemical-science-pack"], { buildings: ["chemical-plant"] });
defTech("advanced-oil-processing","Advanced Oil Processing", [[r, 50], [g, 50], [b, 50]], ["chemistry"], { recipes: ["advanced-oil-processing", "heavy-oil-cracking", "light-oil-cracking"] });
defTech("electric-engine",        "Electric Engine",         [[r, 50], [g, 50], [b, 50]], ["engine", "battery"], { recipes: ["electric-engine-unit"] });
defTech("advanced-electronics-2", "Advanced Electronics 2",  [[r, 60], [g, 60], [b, 60]], ["advanced-electronics", "chemistry"], { recipes: ["processing-unit"] });
defTech("automation-3",           "Automation 3",            [[r, 60], [g, 60], [b, 60]], ["automation-2", "advanced-electronics-2"], { buildings: ["assembler-mk3"] });
defTech("robotics",               "Robotics",                [[r, 50], [g, 50], [b, 50]], ["electric-engine", "advanced-electronics"], { recipes: ["flying-robot-frame"] });
defTech("advanced-material-processing","Advanced Material Processing",[[r, 50], [g, 50], [b, 50]], ["steel-processing", "chemistry"], { buildings: ["electric-furnace"] });
defTech("nuclear-power",          "Nuclear Power",           [[r, 80], [g, 80], [b, 80]], ["advanced-electronics-2"], { buildings: ["nuclear-reactor"] });
defTech("logistics-2",            "Logistics 2",             [[r, 40], [g, 40], [b, 40]], ["logistics-1"], { bonuses: ["throughput-25"] });
defTech("solid-fuel",             "Solid Fuel",              [[r, 30], [g, 30], [b, 30]], ["oil-processing"], { recipes: ["solid-fuel"] });
defTech("rocket-fuel",            "Rocket Fuel",             [[r, 50], [g, 50], [b, 50]], ["solid-fuel", "advanced-oil-processing"], { recipes: ["rocket-fuel"] });
defTech("low-density-structure",  "Low Density Structure",   [[r, 50], [g, 50], [b, 50]], ["advanced-material-processing"], { recipes: ["low-density-structure"] });
defTech("production-science-pack","Production Science Pack", [[r, 60], [g, 60], [b, 60]], ["electric-engine", "advanced-electronics"], { recipes: ["production-science"] });

// Tier 4 (Red + Green + Blue + Purple)
defTech("utility-science-pack",   "Utility Science Pack",    [[r, 80], [g, 80], [b, 80], [p, 80]], ["robotics", "advanced-electronics-2"], { recipes: ["utility-science"] });
defTech("logistics-3",            "Logistics 3",             [[r, 60], [g, 60], [b, 60], [p, 60]], ["logistics-2"], { bonuses: ["throughput-25"] });
defTech("rocket-control-unit",    "Rocket Control Unit",     [[r, 80], [g, 80], [b, 80], [p, 80]], ["utility-science-pack", "robotics"], { recipes: ["rocket-control-unit"] });

// Tier 5 (All sciences)
defTech("rocket-silo",            "Rocket Silo",             [[r, 100], [g, 100], [b, 100], [p, 100], [y, 100]], ["rocket-control-unit", "rocket-fuel", "low-density-structure"], { buildings: ["rocket-silo"], recipes: ["rocket-part", "satellite"] });

// Repeatable
defTech("mining-productivity",    "Mining Productivity",     [[r, 50], [g, 50], [b, 50], [p, 50]], ["automation-3"], { bonuses: ["mining-productivity-10"] }, true);
defTech("follower-damage",        "Follower Damage",         [[r, 30], [g, 30], [b, 30]], ["laser-turrets"], { bonuses: ["turret-damage-25"] }, true);

// Uranium processing (needed for centrifuge unlock)
defTech("uranium-processing",     "Uranium Processing",      [[r, 80], [g, 80], [b, 80]], ["advanced-electronics-2"], { buildings: ["centrifuge"] });
