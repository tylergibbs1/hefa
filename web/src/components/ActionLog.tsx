import { useEffect, useRef } from "react";

interface Props {
  alerts: string[];
  tick: number;
}

export function ActionLog({ alerts, tick }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const entriesRef = useRef<Array<{ tick: number; message: string }>>([]);

  // Append new alerts
  if (alerts.length > 0) {
    for (const msg of alerts) {
      const last = entriesRef.current[entriesRef.current.length - 1];
      if (!last || last.message !== msg || last.tick !== tick) {
        entriesRef.current.push({ tick, message: msg });
      }
    }
    // Keep last 200
    if (entriesRef.current.length > 200) {
      entriesRef.current = entriesRef.current.slice(-200);
    }
  }

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [alerts, tick]);

  const entries = entriesRef.current;

  return (
    <div
      ref={containerRef}
      style={{
        height: "100%",
        overflowY: "auto",
        padding: 8,
        fontSize: 10,
        fontFamily: "monospace",
        lineHeight: 1.5,
      }}
    >
      {entries.length === 0 && (
        <div style={{ color: "#4b5563", textAlign: "center", padding: 20 }}>
          No events yet. Build something and advance the simulation.
        </div>
      )}
      {entries.map((entry, i) => {
        const isAlert = entry.message.includes("!") || entry.message.includes("***");
        const isResearch = entry.message.includes("Research");
        const isAttack = entry.message.includes("attack") || entry.message.includes("destroyed") || entry.message.includes("repelled");
        const isBuild = entry.message.includes("Built") || entry.message.includes("Connected");

        let color = "#6b7280";
        if (isAlert && entry.message.includes("***")) color = "#22c55e"; // victory
        else if (isAttack) color = "#ef4444";
        else if (isResearch) color = "#60a5fa";
        else if (isBuild) color = "#9ca3af";
        else if (isAlert) color = "#eab308";

        return (
          <div key={i} style={{ color, marginBottom: 1 }}>
            <span style={{ color: "#4b5563" }}>[{entry.tick}]</span>{" "}
            {entry.message}
          </div>
        );
      })}
    </div>
  );
}
