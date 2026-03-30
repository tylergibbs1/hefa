import { useState, useCallback, useRef, useEffect } from "react";
import { useGameSocket } from "./hooks/useGameSocket.js";
import { ProductionGraph } from "./components/ProductionGraph.js";
import { RegionMap } from "./components/RegionMap.js";
import { Dashboard } from "./components/Dashboard.js";
import { ActionLog } from "./components/ActionLog.js";

type View = "graph" | "map";

export function App() {
  const { state, history, connected, sendCommand } = useGameSocket();
  const [activeView, setActiveView] = useState<View>("graph");
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);
  const [sidebarWidth] = useState(320);
  const mainRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState({ w: 800, h: 600 });

  useEffect(() => {
    function measure() {
      if (mainRef.current) {
        setDims({
          w: mainRef.current.clientWidth,
          h: mainRef.current.clientHeight,
        });
      }
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const handleSelectRegion = useCallback((id: string | null) => {
    setSelectedRegion(id);
  }, []);

  if (!state) {
    return (
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "center",
        height: "100vh", color: "#6b7280", flexDirection: "column", gap: 12,
      }}>
        <div style={{ fontSize: 24, fontWeight: "bold", color: "#c5c8c6" }}>Headless Factorio</div>
        <div>
          {connected ? "Loading game state..." : "Connecting to server..."}
        </div>
        <div style={{ fontSize: 11, color: "#4b5563", maxWidth: 400, textAlign: "center" }}>
          Start the server: <code style={{ background: "#1f2937", padding: "2px 6px", borderRadius: 3 }}>
            npx tsx src/server/index.ts
          </code>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", height: "100vh", overflow: "hidden" }}>
      {/* Main visualization area */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        {/* Toolbar */}
        <div style={{
          height: 36, background: "#111827", borderBottom: "1px solid #1f2937",
          display: "flex", alignItems: "center", padding: "0 12px", gap: 8,
        }}>
          <TabButton active={activeView === "graph"} onClick={() => setActiveView("graph")}>
            Production Graph
          </TabButton>
          <TabButton active={activeView === "map"} onClick={() => setActiveView("map")}>
            Region Map
          </TabButton>

          <div style={{ flex: 1 }} />

          {selectedRegion && (
            <div style={{
              fontSize: 10, color: "#60a5fa", background: "#1e3a5f",
              padding: "2px 8px", borderRadius: 3,
            }}>
              Filtered: {selectedRegion}
              <span
                style={{ marginLeft: 6, cursor: "pointer", color: "#9ca3af" }}
                onClick={() => setSelectedRegion(null)}
              >
                ✕
              </span>
            </div>
          )}

          <div style={{
            fontSize: 10, color: connected ? "#22c55e" : "#ef4444",
            display: "flex", alignItems: "center", gap: 4,
          }}>
            <div style={{
              width: 6, height: 6, borderRadius: "50%",
              background: connected ? "#22c55e" : "#ef4444",
            }} />
            {connected ? "Connected" : "Disconnected"}
          </div>

          <div style={{ color: "#6b7280", fontSize: 10 }}>
            Tick {state.tick.toLocaleString()}
          </div>
        </div>

        {/* Viz content */}
        <div ref={mainRef} style={{ flex: 1, position: "relative", overflow: "hidden" }}>
          {activeView === "graph" ? (
            <ProductionGraph
              nodes={state.nodes ?? []}
              edges={state.edges ?? []}
              width={dims.w}
              height={dims.h}
              selectedRegion={selectedRegion}
            />
          ) : (
            <RegionMap
              regions={state.regions ?? []}
              width={dims.w}
              height={dims.h}
              selectedRegion={selectedRegion}
              onSelectRegion={handleSelectRegion}
            />
          )}
        </div>

        {/* Action Log (bottom strip) */}
        <div style={{
          height: 120, background: "#0d1117", borderTop: "1px solid #1f2937",
          overflow: "hidden",
        }}>
          <ActionLog alerts={state.alerts} tick={state.tick} />
        </div>
      </div>

      {/* Sidebar */}
      <div style={{
        width: sidebarWidth, background: "#0d1117",
        borderLeft: "1px solid #1f2937", overflow: "hidden",
      }}>
        <Dashboard state={state} history={history} />
      </div>
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: active ? "#1f2937" : "transparent",
        color: active ? "#e5e7eb" : "#6b7280",
        border: "none",
        padding: "4px 12px",
        borderRadius: 4,
        fontSize: 11,
        fontFamily: "monospace",
        cursor: "pointer",
        fontWeight: active ? "bold" : "normal",
      }}
    >
      {children}
    </button>
  );
}
