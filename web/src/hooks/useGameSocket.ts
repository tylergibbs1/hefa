import { useState, useEffect, useCallback, useRef } from "react";
import type { GameState, HistoryPoint } from "../types.js";

const WS_URL = `ws://${window.location.hostname}:3001`;

export function useGameSocket() {
  const [state, setState] = useState<GameState | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [connected, setConnected] = useState(false);
  const [lastResult, setLastResult] = useState<{ command: string; ok: boolean; data?: unknown; error?: string } | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      console.log("[hefa-viz] Connected to server");
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.type === "state") {
        setState(msg.data as GameState);
        if (msg.history) {
          setHistory(msg.history as HistoryPoint[]);
        }
        // Append to history
        setHistory(prev => {
          const point: HistoryPoint = {
            tick: msg.data.tick,
            summary: {
              nodeCount: msg.data.nodeCount,
              power: msg.data.power,
              productionRates: msg.data.productionRates,
              score: msg.data.score,
            },
          };
          const next = [...prev, point];
          return next.length > 500 ? next.slice(-500) : next;
        });
      } else if (msg.type === "result") {
        setLastResult(msg);
      } else if (msg.type === "error") {
        console.error("[hefa-viz] Server error:", msg.error);
      }
    };

    ws.onclose = () => {
      setConnected(false);
      wsRef.current = null;
      reconnectTimer.current = setTimeout(connect, 2000);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, []);

  useEffect(() => {
    connect();
    return () => {
      clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const sendCommand = useCallback((command: string, args?: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ command, args }));
    }
  }, []);

  return { state, history, connected, lastResult, sendCommand };
}
