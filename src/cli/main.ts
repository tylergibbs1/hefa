#!/usr/bin/env node

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { GameEngine, BUILDING_TYPES } from "../engine/index.js";
import type { Difficulty } from "../engine/types.js";

const SAVE_FILE = resolve(process.env.HEFA_SAVE ?? "hefa-save.json");

function loadEngine(): GameEngine {
  if (!existsSync(SAVE_FILE)) {
    console.error(JSON.stringify({ ok: false, error: "No game in progress.", suggestion: "Run: hefa new" }));
    process.exit(1);
  }
  return GameEngine.deserialize(readFileSync(SAVE_FILE, "utf-8"));
}

function save(engine: GameEngine) {
  writeFileSync(SAVE_FILE, engine.serialize());
}

function out(data: unknown) {
  console.log(JSON.stringify(data, null, 2));
}

const [, , command, ...args] = process.argv;

function parseFlags(args: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      const key = args[i].slice(2);
      const val = args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : "true";
      flags[key] = val;
      if (val !== "true") i++;
    }
  }
  return flags;
}

const flags = parseFlags(args);

switch (command) {
  case "new": {
    const seed = flags.seed ? parseInt(flags.seed) : Date.now() % 100000;
    const difficulty = (flags.difficulty ?? "normal") as Difficulty;
    const engine = new GameEngine(seed, difficulty);
    save(engine);
    out({
      ok: true,
      data: {
        message: "New game started!",
        seed,
        difficulty,
        ...engine.getState("concise"),
        hint: "Build a factory to launch a rocket. Start with drills and furnaces, build up to science production, research technologies, and eventually construct a rocket silo. Use 'hefa help' for commands.",
      },
    });
    break;
  }

  case "state": {
    const engine = loadEngine();
    const format = (flags.format ?? "concise") as "concise" | "detailed";
    out({ ok: true, data: engine.getState(format) });
    break;
  }

  case "build": {
    const engine = loadEngine();
    const type = flags.type;
    const region = flags.region;
    if (!type) {
      out({ ok: false, error: "Missing --type flag.", suggestion: "Usage: hefa build --type burner-mining-drill --region region-0-0 [--recipe mine-iron] [--deposit 0]" });
      break;
    }
    if (!region) {
      out({ ok: false, error: "Missing --region flag.", suggestion: "Discovered regions: " + [...engine.state.regions.values()].filter(r => r.discovered).map(r => r.id).join(", ") });
      break;
    }
    const opts: any = {};
    if (flags.recipe) opts.recipe = flags.recipe;
    if (flags.deposit !== undefined) opts.assignedDeposit = parseInt(flags.deposit);
    const result = engine.build(type, region, opts);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "set_recipe": {
    const engine = loadEngine();
    if (!flags.node || !flags.recipe) {
      out({ ok: false, error: "Missing --node or --recipe.", suggestion: "Usage: hefa set_recipe --node n1 --recipe iron-plate" });
      break;
    }
    const result = engine.setRecipe(flags.node, flags.recipe);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "connect": {
    const engine = loadEngine();
    if (!flags.from || !flags.to || !flags.resource) {
      out({ ok: false, error: "Missing flags.", suggestion: "Usage: hefa connect --from n1 --to n2 --resource iron-ore [--priority 5]" });
      break;
    }
    const priority = flags.priority ? parseInt(flags.priority) : 5;
    const result = engine.connect(flags.from, flags.to, flags.resource, priority);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "disconnect": {
    const engine = loadEngine();
    if (!flags.edge) {
      out({ ok: false, error: "Missing --edge.", suggestion: "Usage: hefa disconnect --edge e5" });
      break;
    }
    const result = engine.disconnect(flags.edge);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "demolish": {
    const engine = loadEngine();
    if (!flags.node) {
      out({ ok: false, error: "Missing --node.", suggestion: "Usage: hefa demolish --node n3" });
      break;
    }
    const result = engine.demolish(flags.node);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "research": {
    const engine = loadEngine();
    if (!flags.tech) {
      out({ ok: false, error: "Missing --tech.", suggestion: "Usage: hefa research --tech automation" });
      break;
    }
    const result = engine.startResearch(flags.tech);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "scout": {
    const engine = loadEngine();
    const dir = flags.direction ?? flags.dir;
    if (!dir || !["north", "south", "east", "west"].includes(dir)) {
      out({ ok: false, error: "Missing or invalid --direction.", suggestion: "Usage: hefa scout --direction north" });
      break;
    }
    const result = engine.scout(dir as any);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "advance": {
    const engine = loadEngine();
    const ticks = flags.ticks ? parseInt(flags.ticks) : 10;
    const result = engine.advance(ticks);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "launch": {
    const engine = loadEngine();
    if (!flags.silo) {
      out({ ok: false, error: "Missing --silo.", suggestion: "Usage: hefa launch --silo n42" });
      break;
    }
    const result = engine.launchRocket(flags.silo);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "transfer": {
    const engine = loadEngine();
    if (!flags.node || !flags.resource) {
      out({ ok: false, error: "Missing flags.", suggestion: "Usage: hefa transfer --node n3 --resource coal --amount 10 [--direction in|out]" });
      break;
    }
    const amount = flags.amount ? parseInt(flags.amount) : 10;
    const direction = (flags.direction ?? "in") as "in" | "out";
    const result = engine.transfer(flags.node, flags.resource, amount, direction);
    if (result.ok) save(engine);
    out(result);
    break;
  }

  case "recipes": {
    const engine = loadEngine();
    out({ ok: true, data: engine.getRecipesList(flags.filter) });
    break;
  }

  case "tech_tree": {
    const engine = loadEngine();
    out({ ok: true, data: engine.getTechTree(flags.filter) });
    break;
  }

  case "buildings": {
    const engine = loadEngine();
    out({ ok: true, data: engine.getBuildingsList() });
    break;
  }

  case "score": {
    const engine = loadEngine();
    out({ ok: true, data: engine.getScore() });
    break;
  }

  case "help":
  case undefined: {
    out({
      ok: true,
      data: {
        name: "Headless Factorio (hefa)",
        version: "1.0.0",
        description: "A factory optimization game for LLM agents",
        commands: {
          "new":        "Start a new game. [--seed N] [--difficulty peaceful|easy|normal|hard|deathworld]",
          "state":      "Get game state. [--format concise|detailed]",
          "build":      "Build a structure. --type TYPE --region REGION [--recipe RECIPE] [--deposit N]",
          "set_recipe": "Set a machine's recipe. --node ID --recipe RECIPE",
          "connect":    "Connect nodes. --from ID --to ID --resource RES [--priority 1-10]",
          "disconnect": "Remove connection. --edge ID",
          "demolish":   "Remove a structure. --node ID",
          "transfer":   "Move resources. --node ID --resource RES --amount N [--direction in|out]",
          "research":   "Start research. --tech ID",
          "scout":      "Discover adjacent region. --direction north|south|east|west",
          "advance":    "Advance simulation. [--ticks N] (default 10, max 1000)",
          "launch":     "Launch rocket. --silo ID",
          "recipes":    "List recipes. [--filter available|locked|smelting|crafting|chemistry]",
          "tech_tree":  "Show tech tree. [--filter available|completed|locked]",
          "buildings":  "List building types.",
          "score":      "Show current score.",
          "help":       "Show this help.",
        },
        winCondition: "Build and launch a rocket with a satellite.",
        quickStart: [
          "hefa new",
          "hefa build --type burner-mining-drill --region region-0-0 --deposit 0",
          "hefa build --type stone-furnace --region region-0-0 --recipe iron-plate",
          "hefa connect --from n2 --to n3 --resource iron-ore",
          "hefa advance --ticks 100",
          "hefa state",
        ],
      },
    });
    break;
  }

  default:
    out({ ok: false, error: `Unknown command: ${command}`, suggestion: "Run: hefa help" });
}
