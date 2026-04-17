import React, { useState, useEffect } from 'react';
import { Activity } from 'lucide-react';
import { 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  AreaChart, 
  Area
} from 'recharts';
import type { NetworkStats } from '../hooks/useWebSocket';

interface NetworkChartProps {
  history: NetworkStats[];
}

export const NetworkChart: React.FC<NetworkChartProps> = ({ history }) => {
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Format timestamps for display
  const chartData = history.map((point, index) => ({
    ...point,
    // Ensure uniqueness even if timestamps are identical
    uniqueId: `${point.timestamp}-${index}`,
  }));

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const timeStr = new Date(label * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return (
        <div className="bg-[#1e293b] border border-slate-700 p-3 rounded-lg shadow-xl text-sm">
          <p className="text-slate-400 mb-2">{timeStr}</p>
          <div className="flex items-center gap-2 mb-1">
            <div className="w-2 h-2 rounded-full bg-blue-500" />
            <span className="text-slate-200">IN: {payload[0].value.toFixed(1)} Mbps</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-emerald-500" />
            <span className="text-slate-200">OUT: {payload[1].value.toFixed(1)} Mbps</span>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="w-full h-[400px] bg-[#1e293b] border border-slate-800 rounded-xl p-6 shadow-sm overflow-hidden flex flex-col">
      <div className="flex items-center justify-between mb-6 shrink-0">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Live Bandwidth Monitoring</h2>
          <p className="text-slate-500 text-sm">Inbound and outbound traffic across main gateway router</p>
        </div>
        <div className="flex items-center gap-4 text-xs font-medium">
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full bg-blue-500" />
            <span className="text-slate-400 uppercase tracking-wider">Inbound</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span className="text-slate-400 uppercase tracking-wider">Outbound</span>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 w-full relative">
        {isMounted ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="colorIn" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorOut" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" />
              <XAxis 
                dataKey="timestamp" 
                axisLine={false} 
                tickLine={false} 
                tick={{ fill: '#64748b', fontSize: 10 }} 
                minTickGap={40}
                tickFormatter={(unixTime) => new Date(unixTime * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              />
              <YAxis 
                axisLine={false} 
                tickLine={false} 
                tick={{ fill: '#64748b', fontSize: 10 }} 
                label={{ value: 'Mbps', angle: -90, position: 'insideLeft', fill: '#64748b', fontSize: 10, offset: 10 }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Area 
                type="monotone" 
                dataKey="bandwidth_in_mbps" 
                stroke="#3b82f6" 
                strokeWidth={2}
                fillOpacity={1} 
                fill="url(#colorIn)" 
                isAnimationActive={false}
              />
              <Area 
                type="monotone" 
                dataKey="bandwidth_out_mbps" 
                stroke="#10b981" 
                strokeWidth={2}
                fillOpacity={1} 
                fill="url(#colorOut)" 
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : null}
        
        {/* Overlay when backend is offline/no data */}
        {history.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#1e293b]/80 backdrop-blur-sm z-10 text-slate-500 text-sm">
            <Activity size={32} className="mb-2 opacity-50" />
            <p>Menunggu koneksi backend...</p>
          </div>
        )}
      </div>
    </div>
  );
};
