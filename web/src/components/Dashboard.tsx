import { useMemo } from "react";
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer,
  BarChart, Bar, Cell,
} from "recharts";
import type { GameState, HistoryPoint, PowerState, Score } from "../types.js";
import { resourceColor, STATUS_COLORS } from "../colors.js";

interface Props {
  state: GameState;
  history: HistoryPoint[];
}

export function Dashboard({ state, history }: Props) {
  // Power chart data from history
  const powerData = useMemo(() =>
    history.slice(-100).map(h => ({
      tick: h.tick,
      supply: h.summary.power.supply,
      demand: h.summary.power.demand,
    })),
  [history]);

  // Production rates as bar chart
  const productionBars = useMemo(() => {
    return Object.entries(state.productionRates)
      .filter(([, v]) => v > 0.01)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([resource, rate]) => ({
        resource: resource.replace(/-/g, " "),
        rate: Math.round(rate * 100) / 100,
        color: resourceColor(resource),
        id: resource,
      }));
  }, [state.productionRates]);

  // Net rates (positive = surplus, negative = deficit)
  const netBars = useMemo(() => {
    return Object.entries(state.netRates)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
      .slice(0, 10)
      .map(([resource, rate]) => ({
        resource: resource.replace(/-/g, " "),
        rate: Math.round(rate * 100) / 100,
        color: rate >= 0 ? "#22c55e" : "#ef4444",
        id: resource,
      }));
  }, [state.netRates]);

  const satisfaction = state.power.satisfaction;
  const satisfactionColor = satisfaction >= 0.9 ? "#22c55e" : satisfaction >= 0.5 ? "#eab308" : "#ef4444";

  return (
    <div style={{ padding: 12, overflowY: "auto", height: "100%", fontSize: 11 }}>
      {/* Header stats */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 8, marginBottom: 12 }}>
        <StatBox label="Tick" value={state.tick.toLocaleString()} />
        <StatBox label="Buildings" value={`${state.nodeCount}`} />
        <StatBox label="Connections" value={`${state.edgeCount}`} />
        <StatBox label="Regions" value={`${state.regionsDiscovered}`} />
      </div>

      {/* Power */}
      <Section title={`Power: ${state.power.supply}/${state.power.demand}`}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <div style={{
            flex: 1, height: 8, background: "#1f2937", borderRadius: 4, overflow: "hidden",
          }}>
            <div style={{
              width: `${satisfaction * 100}%`, height: "100%",
              background: satisfactionColor, borderRadius: 4,
              transition: "width 0.3s",
            }} />
          </div>
          <span style={{ color: satisfactionColor, fontWeight: "bold" }}>
            {Math.round(satisfaction * 100)}%
          </span>
        </div>
        {powerData.length > 2 && (
          <ResponsiveContainer width="100%" height={60}>
            <AreaChart data={powerData}>
              <Area type="monotone" dataKey="supply" stroke="#22c55e" fill="#22c55e22" strokeWidth={1} />
              <Area type="monotone" dataKey="demand" stroke="#ef4444" fill="#ef444422" strokeWidth={1} />
              <XAxis dataKey="tick" hide />
              <YAxis hide />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </Section>

      {/* Research */}
      {state.research && (
        <Section title="Research">
          <div style={{ color: "#60a5fa" }}>{state.research.current}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
            <div style={{ flex: 1, height: 6, background: "#1f2937", borderRadius: 3, overflow: "hidden" }}>
              <div style={{
                width: `${state.research.progressPct}%`, height: "100%",
                background: "#3b82f6", borderRadius: 3,
              }} />
            </div>
            <span style={{ color: "#9ca3af" }}>{state.research.progressPct}%</span>
          </div>
        </Section>
      )}

      {/* Production Rates */}
      {productionBars.length > 0 && (
        <Section title="Production (/tick)">
          <ResponsiveContainer width="100%" height={Math.max(80, productionBars.length * 22)}>
            <BarChart data={productionBars} layout="vertical" margin={{ left: 80, right: 5, top: 0, bottom: 0 }}>
              <XAxis type="number" hide />
              <YAxis type="category" dataKey="resource" width={75} tick={{ fill: "#9ca3af", fontSize: 9 }} />
              <Tooltip
                contentStyle={{ background: "#1f2937", border: "1px solid #374151", fontSize: 10 }}
                labelStyle={{ color: "#c5c8c6" }}
              />
              <Bar dataKey="rate" radius={[0, 3, 3, 0]}>
                {productionBars.map(entry => (
                  <Cell key={entry.id} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Section>
      )}

      {/* Net Rates */}
      {netBars.length > 0 && (
        <Section title="Net Rates (/tick)">
          <ResponsiveContainer width="100%" height={Math.max(60, netBars.length * 18)}>
            <BarChart data={netBars} layout="vertical" margin={{ left: 80, right: 5, top: 0, bottom: 0 }}>
              <XAxis type="number" hide />
              <YAxis type="category" dataKey="resource" width={75} tick={{ fill: "#9ca3af", fontSize: 9 }} />
              <Bar dataKey="rate" radius={[0, 3, 3, 0]}>
                {netBars.map(entry => (
                  <Cell key={entry.id} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Section>
      )}

      {/* Bottlenecks */}
      {state.bottlenecks.length > 0 && (
        <Section title="Bottlenecks">
          {state.bottlenecks.map((b, i) => (
            <div key={i} style={{ color: "#eab308", fontSize: 10, marginBottom: 2 }}>⚠ {b}</div>
          ))}
        </Section>
      )}

      {/* Storage */}
      <Section title="Global Storage">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {Object.entries(state.storage)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 20)
            .map(([res, amt]) => (
              <div key={res} style={{
                background: "#1f2937", borderRadius: 3, padding: "2px 6px",
                display: "flex", alignItems: "center", gap: 4,
                borderLeft: `3px solid ${resourceColor(res)}`,
              }}>
                <span style={{ color: "#9ca3af", fontSize: 9 }}>{res.replace(/-/g, " ")}</span>
                <span style={{ color: "#e5e7eb", fontWeight: "bold", fontSize: 10 }}>{Math.round(amt)}</span>
              </div>
            ))}
        </div>
      </Section>

      {/* Score */}
      <Section title="Score">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
          <StatBox label="Efficiency" value={`${Math.round(state.score.efficiency * 100)}%`} small />
          <StatBox label="Tech" value={`${state.score.techResearched}`} small />
          <StatBox label="Built" value={`${state.score.buildingsConstructed}`} small />
          <StatBox label="Lost" value={`${state.score.buildingsLost}`} small />
          <StatBox label="Mined" value={state.score.totalResourcesMined.toLocaleString()} small />
          <StatBox label="Science" value={`${state.score.peakScienceRate}/t`} small />
        </div>
      </Section>

      {/* Threats */}
      {Object.keys(state.threats).length > 0 && (
        <Section title="Threats">
          {Object.entries(state.threats).map(([region, level]) => (
            <div key={region} style={{
              color: level === "high" ? "#ef4444" : level === "medium" ? "#eab308" : "#9ca3af",
              fontSize: 10,
            }}>
              {region}: {level}
            </div>
          ))}
        </Section>
      )}

      {/* Victory */}
      {state.won && (
        <div style={{
          background: "#22c55e22", border: "1px solid #22c55e", borderRadius: 6,
          padding: 12, textAlign: "center", marginTop: 12,
        }}>
          <div style={{ color: "#22c55e", fontSize: 16, fontWeight: "bold" }}>VICTORY</div>
          <div style={{ color: "#86efac", fontSize: 12 }}>
            Rocket launched in {state.tick.toLocaleString()} ticks
          </div>
          <div style={{ color: "#9ca3af", fontSize: 11, marginTop: 4 }}>
            Composite score: {state.score.composite.toLocaleString()}
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{
        color: "#9ca3af", fontSize: 10, textTransform: "uppercase", letterSpacing: 1,
        marginBottom: 4, borderBottom: "1px solid #1f2937", paddingBottom: 2,
      }}>
        {title}
      </div>
      {children}
    </div>
  );
}

function StatBox({ label, value, small }: { label: string; value: string; small?: boolean }) {
  return (
    <div style={{
      background: "#111827", borderRadius: 4, padding: small ? "3px 6px" : "6px 8px",
      textAlign: "center",
    }}>
      <div style={{ color: "#6b7280", fontSize: small ? 8 : 9 }}>{label}</div>
      <div style={{ color: "#e5e7eb", fontSize: small ? 11 : 14, fontWeight: "bold" }}>{value}</div>
    </div>
  );
}
