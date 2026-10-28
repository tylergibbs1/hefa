# Headless Factorio (hefa)

A factory-building simulation designed for LLM agents to play. No grid, no pixels, no spatial reasoning. The factory is a directed graph of production nodes connected by resource flows. LLMs interact through a CLI that accepts commands and returns structured JSON. Humans watch through a real-time web visualization.

## Why

There's no good benchmark for testing whether an LLM can reason about complex, interdependent systems over long time horizons. Factory optimization is a perfect fit: the problem space is combinatorial, feedback loops are complex, and there's always a better solution.

## Quick Start

```bash
npm install
cd web && npm install && cd ..

# Play via CLI
npx tsx src/cli/main.ts new --seed 42 --difficulty peaceful
npx tsx src/cli/main.ts build --type stone-furnace --region region-0-0 --recipe iron-plate
npx tsx src/cli/main.ts advance --ticks 100
npx tsx src/cli/main.ts state

# Watch via browser
npm run server   # terminal 1: game engine on ws://localhost:3001
npm run viz      # terminal 2: visualization on http://localhost:3000
# or both at once
npm run dev
```

`npm run hefa -- <command>` is a shorter way to call the CLI. The server reads `PORT`, but the visualization always connects to port 3001.

## Game Concepts

**Regions**: Abstract map areas with resource deposits, terrain types (plains, forest, desert, marshland, mountains, lake), and threat levels. Seeded procedural generation.

**Buildings**: 24 types across 6 roles -- extractors (burner/electric drills, pumpjack), processors (furnaces, assemblers mk1-3, chemical plant, oil refinery), power (boiler, steam engine, solar, nuclear), science (research lab), defense (gun/laser turrets, walls), storage (chest, tank), and the rocket silo.

**Recipes**: 35 recipes across smelting, crafting, chemistry, and oil processing. Five tiers from raw ore to rocket parts.

**Tech Tree**: 30+ technologies from red science through all 5 science packs to rocket launch. Repeatable infinite techs for mining productivity and turret damage.

**Power**: Generators produce energy, machines consume it. When demand exceeds supply, everything slows proportionally. Accumulators buffer surpluses.

**Threats**: Factory pollution spreads across regions and triggers attacks from biter nests. Turrets and walls defend. Nests can be cleared with sustained firepower.

**Win Condition**: Build and launch a rocket with a satellite.

## CLI Commands

| Command | Description |
|---------|-------------|
| `new` | Start a new game. `--seed N` `--difficulty peaceful\|easy\|normal\|hard\|deathworld` |
| `state` | Get game state. `--format concise\|detailed` |
| `build` | Build a structure. `--type TYPE --region REGION [--recipe RECIPE] [--deposit N]` |
| `set_recipe` | Set a machine's recipe. `--node ID --recipe RECIPE` |
| `connect` | Connect nodes. `--from ID --to ID --resource RES [--priority 1-10]` |
| `disconnect` | Remove connection. `--edge ID` |
| `demolish` | Remove a structure. `--node ID` |
| `transfer` | Move resources. `--node ID --resource RES --amount N [--direction in\|out]` |
| `research` | Start research. `--tech ID` |
| `scout` | Discover adjacent region. `--direction north\|south\|east\|west` |
| `advance` | Advance simulation. `--ticks N` (default 10, max 1000) |
| `launch` | Launch rocket. `--silo ID` |
| `recipes` | List recipes. `--filter available\|locked\|smelting\|crafting\|chemistry` |
| `tech_tree` | Show tech tree. `--filter available\|completed\|locked` |
| `buildings` | List building types and costs. |
| `score` | Show current score. |

All commands return JSON with `{ ok: true, data: ... }` or `{ ok: false, error: "...", suggestion: "..." }`.

## Scoring

```
composite = (10,000,000 / ticks_to_launch)
          * (1 + tech_researched * 0.02)
          * (1 - buildings_lost * 0.01)
          * efficiency
```

## Visualization

The web frontend connects to the engine via WebSocket and renders four views:

**Production Graph** -- D3 force-directed canvas graph. Nodes colored by status (green=running, yellow=starved, red=blocked). Edges colored by resource type, thickness by flow rate. Animated dashes show active flow. Zoom, pan, drag.

**Region Map** -- D3 SVG hex grid. Terrain-colored hexagons with resource deposit dots, pollution overlay, threat indicators, building counts. Click to filter the production graph.

**Dashboard** -- Power supply/demand with history, research progress, production rates, net rates, global storage, bottleneck warnings, score breakdown.

**Action Log** -- Scrolling event feed color-coded by type.

## Architecture

```
src/
  engine/          Pure TypeScript simulation (zero dependencies)
    types.ts       Branded ID types, terrain, difficulty, scoring
    data.ts        24 buildings, 35 recipes, 30+ technologies
    engine.ts      Tick-based simulation (~1800 lines)
    mapgen.ts      Seeded procedural map generation
    rng.ts         Deterministic PRNG (xoshiro128**)
  server/          WebSocket server wrapping the engine
  cli/             CLI interface (JSON in, JSON out)

web/               React + D3 visualization
  src/
    components/
      ProductionGraph.tsx   D3 force-directed canvas graph
      RegionMap.tsx         D3 SVG hex map
      Dashboard.tsx         Recharts production/power/science charts
      ActionLog.tsx         Scrolling event feed

bench/
  bot.ts           Heuristic bot for benchmarking AI playability
```

## Auto-Research Results

An autonomous experiment loop optimizes AI playability by modifying the engine and a heuristic bot, measuring a composite score, keeping improvements and discarding regressions.

**Baseline: 93.09 -> Current: 451.47** (4.85x improvement, 18 experiments)

The loop is configured in [`research.toml`](research.toml) and every run is logged in [`results.tsv`](results.tsv).

| Experiment | Score | Delta | Status | Description |
|-----------|-------|-------|--------|-------------|
| baseline | 93.09 | -- | keep | Initial engine + bot |
| 1 | 117.09 | +24.00 | keep | Add stone-brick and pipe to starting inventory |
| 2 | 93.09 | -24.00 | discard | Remove rigid phase gates |
| 3 | 117.09 | -8.00 | discard | Extend drill phase + overlap research |
| 4 | 125.09 | +8.00 | keep | Boost starting inventory quantities |
| 5 | 125.09 | +0.00 | discard | Build lab early in drill phase |
| 6 | 125.09 | +0.00 | discard | Make lab burner + feed coal |
| 7 | 125.09 | +0.00 | discard | Burner lab + starter science + early lab |
| 8 | 282.39 | +157.30 | keep | Fix burner balance (0.5 rate, 2 fuel) + burner lab + starter science + 3 coal drills |
| 9 | 282.49 | +0.10 | keep | Simplify boiler (no water needed) |
| 10 | 286.94 | +4.45 | keep | Feed labs in research phase |
| 11 | 271.82 | -15.12 | discard | Remove phase gates (all logic every round) |
| 12 | 271.37 | -15.57 | discard | Overlap drill + research phases |
| 13 | 258.69 | -28.25 | discard | Lower phase transition to tick 200 |
| 14 | 295.72 | +8.78 | keep | Double game time to 10k ticks |
| 15 | 343.47 | +47.75 | keep | Balanced coal:ore drill ratio in research phase |
| 16 | 343.47 | +0.00 | discard | Auto-build furnaces proportional to drills |
| 17 | 343.47 | +0.00 | keep | Add miningResource to serialized node state |
| 18 | 451.47 | +108.00 | keep | Fix research focus -- don't switch active research |

### Key Findings

| Change | Impact | Category |
|--------|--------|----------|
| Burner mining drill rebalance (0.5 rate, 2 fuel/tick) | +157 | Engine balance -- coal drills couldn't self-sustain at original parameters |
| Research focus (don't switch active research) | +108 | Bot strategy -- science packs were being split across multiple techs |
| Balanced coal:ore drill ratio | +48 | Bot strategy -- production sustained by maintaining fuel supply |
| Stone-brick in starting inventory | +24 | Game balance -- skip brick-making bootstrap phase |
| Boosted starter quantities | +8 | Game balance -- enough resources to build drills + lab immediately |
| miningResource in serialized state | +0 | API quality -- LLMs can identify what each drill is mining |
| Simplified boiler (fuel only, no water) | +0.1 | Game simplification -- reduces power bootstrap complexity |

## Development

```bash
npm test              # Run engine tests (31 tests, vitest)
npx tsc --noEmit      # Type-check engine
cd web && npx tsc --noEmit  # Type-check visualization

npx tsx bench/bot.ts   # Run AI playability benchmark
```

## License

ISC
