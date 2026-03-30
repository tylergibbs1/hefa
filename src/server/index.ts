#!/usr/bin/env node

import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { GameEngine } from "../engine/index.js";
import type { Difficulty } from "../engine/types.js";

const PORT = parseInt(process.env.PORT ?? "3001");
const SAVE_FILE = resolve(process.env.HEFA_SAVE ?? "hefa-save.json");

let engine: GameEngine | null = null;
const stateHistory: Array<{ tick: number; state: Record<string, unknown> }> = [];
const MAX_HISTORY = 500;

function loadOrCreate(): GameEngine {
  if (existsSync(SAVE_FILE)) {
    return GameEngine.deserialize(readFileSync(SAVE_FILE, "utf-8"));
  }
  return new GameEngine(42, "normal");
}

function save() {
  if (engine) writeFileSync(SAVE_FILE, engine.serialize());
}

function snapshot(): Record<string, unknown> {
  if (!engine) return {};
  const detailed = engine.getState("detailed");
  return detailed as Record<string, unknown>;
}

function pushHistory(state: Record<string, unknown>) {
  const tick = (state as any).tick ?? 0;
  stateHistory.push({ tick, state });
  if (stateHistory.length > MAX_HISTORY) stateHistory.shift();
}

function broadcast(clients: Set<WebSocket>, msg: Record<string, unknown>) {
  const json = JSON.stringify(msg);
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(json);
  }
}

// ── HTTP server for static files (optional, Vite dev server handles this) ──

const httpServer = createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ status: "hefa-server", engine: !!engine }));
});

const wss = new WebSocketServer({ server: httpServer });
const clients = new Set<WebSocket>();

engine = loadOrCreate();
let currentState = snapshot();
pushHistory(currentState);

console.log(`[hefa-server] Engine loaded at tick ${engine.state.tick}`);

wss.on("connection", (ws) => {
  clients.add(ws);
  console.log(`[hefa-server] Client connected (${clients.size} total)`);

  // Send current full state on connect
  ws.send(JSON.stringify({
    type: "state",
    data: currentState,
    history: stateHistory.slice(-50).map(h => ({
      tick: h.tick,
      summary: {
        nodeCount: (h.state as any).nodeCount,
        power: (h.state as any).power,
        productionRates: (h.state as any).productionRates,
        score: (h.state as any).score,
      },
    })),
  }));

  ws.on("message", (raw) => {
    if (!engine) return;
    let msg: { command: string; args?: Record<string, unknown> };
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      ws.send(JSON.stringify({ type: "error", error: "Invalid JSON" }));
      return;
    }

    const result = handleCommand(msg.command, msg.args ?? {});

    if (result.ok) {
      save();
      currentState = snapshot();
      pushHistory(currentState);

      // Broadcast updated state to all clients
      broadcast(clients, { type: "state", data: currentState });

      // Send command result to requesting client
      ws.send(JSON.stringify({ type: "result", command: msg.command, ...result }));
    } else {
      ws.send(JSON.stringify({ type: "result", command: msg.command, ...result }));
    }
  });

  ws.on("close", () => {
    clients.delete(ws);
    console.log(`[hefa-server] Client disconnected (${clients.size} total)`);
  });
});

function handleCommand(command: string, args: Record<string, unknown>): { ok: boolean; data?: unknown; error?: string } {
  if (!engine) return { ok: false, error: "No engine" };

  switch (command) {
    case "new": {
      const seed = (args.seed as number) ?? Date.now() % 100000;
      const difficulty = (args.difficulty as Difficulty) ?? "normal";
      engine = new GameEngine(seed, difficulty);
      stateHistory.length = 0;
      return { ok: true, data: { message: "New game", seed, difficulty } };
    }
    case "build":
      return engine.build(
        args.type as string,
        args.region as string,
        { recipe: args.recipe as string | undefined, assignedDeposit: args.deposit as number | undefined }
      );
    case "connect":
      return engine.connect(
        args.from as string,
        args.to as string,
        args.resource as string,
        (args.priority as number) ?? 5
      );
    case "disconnect":
      return engine.disconnect(args.edge as string);
    case "set_recipe":
      return engine.setRecipe(args.node as string, args.recipe as string);
    case "demolish":
      return engine.demolish(args.node as string);
    case "research":
      return engine.startResearch(args.tech as string);
    case "scout":
      return engine.scout(args.direction as any);
    case "advance":
      return engine.advance((args.ticks as number) ?? 10);
    case "transfer":
      return engine.transfer(
        args.node as string,
        args.resource as string,
        (args.amount as number) ?? 10,
        (args.direction as "in" | "out") ?? "in"
      );
    case "launch":
      return engine.launchRocket(args.silo as string);
    case "state":
      return { ok: true, data: engine.getState((args.format as any) ?? "detailed") };
    case "recipes":
      return { ok: true, data: engine.getRecipesList(args.filter as string) };
    case "tech_tree":
      return { ok: true, data: engine.getTechTree(args.filter as string) };
    case "buildings":
      return { ok: true, data: engine.getBuildingsList() };
    default:
      return { ok: false, error: `Unknown command: ${command}` };
  }
}

// ── Auto-advance timer (for spectating) ──

let autoAdvanceInterval: ReturnType<typeof setInterval> | null = null;
let autoAdvanceTicks = 0;

function startAutoAdvance(ticksPerStep: number, intervalMs: number) {
  stopAutoAdvance();
  autoAdvanceTicks = ticksPerStep;
  autoAdvanceInterval = setInterval(() => {
    if (!engine || engine.state.won) {
      stopAutoAdvance();
      return;
    }
    const result = engine.advance(autoAdvanceTicks);
    if (result.ok) {
      save();
      currentState = snapshot();
      pushHistory(currentState);
      broadcast(clients, { type: "state", data: currentState });
    }
  }, intervalMs);
}

function stopAutoAdvance() {
  if (autoAdvanceInterval) {
    clearInterval(autoAdvanceInterval);
    autoAdvanceInterval = null;
  }
}

// Handle auto-advance commands via a special message type
// (the ws.on message handler above calls handleCommand which doesn't cover these,
//  so we add them to the switch)

httpServer.listen(PORT, () => {
  console.log(`[hefa-server] Listening on ws://localhost:${PORT}`);
  console.log(`[hefa-server] Connect a visualization client or use the CLI`);
});
