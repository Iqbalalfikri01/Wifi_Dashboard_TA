import { useState, useEffect, useRef } from 'react';
import { fetchCurrentMetrics, type NetworkStats } from '../services/api';

const POLL_INTERVAL = 3000; // Poll every 3 seconds

/**
 * Custom hook for real-time network metrics data.
 * Uses REST polling to fetch from Flask backend.
 * When backend is offline, data stays null (no fake/simulation data).
 */
export { type NetworkStats } from '../services/api';

export const useWebSocket = () => {
  const [data, setData] = useState<NetworkStats | null>(null);
  const [history, setHistory] = useState<NetworkStats[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef(true);

  useEffect(() => {
    activeRef.current = true;

    const poll = async () => {
      try {
        const result = await fetchCurrentMetrics();
        if (!activeRef.current) return;

        if (result === null) {
          // Backend returned null (no metrics yet)
          setIsConnected(true); // backend is alive, just no data
          setError(null);
          return;
        }

        setIsConnected(true);
        setError(null);

        // Handle single device or multi-device response
        let stats: NetworkStats;
        if ('device_id' in (result as any)) {
          stats = result as NetworkStats;
        } else {
          const devices = Object.values(result as Record<string, NetworkStats>);
          if (devices.length === 0) return;
          stats = devices[0];
        }

        setData(stats);
        setHistory(prev => [...prev, stats].slice(-50));
      } catch (e) {
        if (!activeRef.current) return;
        // Backend unreachable — show offline state, NO simulation
        setIsConnected(false);
        setError('Backend tidak tersedia');
        setData(null);
      }
    };

    poll();
    const pollTimer = setInterval(poll, POLL_INTERVAL);

    return () => {
      activeRef.current = false;
      clearInterval(pollTimer);
    };
  }, []);

  return { data, history, isConnected, error };
};
