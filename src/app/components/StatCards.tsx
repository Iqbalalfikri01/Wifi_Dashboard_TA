import React from 'react';
import { Users, Cpu, HardDrive, ArrowUpRight, ArrowDownRight, Activity, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import type { NetworkStats } from '../hooks/useWebSocket';

interface StatCardsProps {
  data: NetworkStats | null;
  history: NetworkStats[];
  isConnected: boolean;
}

const StatCard: React.FC<{ 
  title: string; 
  value: string | number; 
  unit?: string; 
  icon: React.ReactNode; 
  colorClass: string;
  trend?: number;
  onClick?: () => void;
}> = ({ title, value, unit, icon, colorClass, trend, onClick }) => (
  <motion.div 
    initial={{ opacity: 0, y: 10 }}
    animate={{ opacity: 1, y: 0 }}
    onClick={onClick}
    className={`bg-[#1e293b] border border-slate-800 rounded-xl p-5 flex items-start gap-4 ${onClick ? 'cursor-pointer hover:border-slate-600 transition-all' : ''}`}
  >
    <div className={`p-3 rounded-lg ${colorClass} bg-opacity-10 text-${colorClass.split('-')[1]}-500`}>
      {icon}
    </div>
    <div className="flex-1">
      <h3 className="text-slate-400 text-sm font-medium mb-1">{title}</h3>
      <div className="flex items-baseline gap-1">
        <span className="text-2xl font-bold text-slate-50">{value}</span>
        {unit && <span className="text-slate-500 text-sm">{unit}</span>}
      </div>
      {trend !== undefined && trend !== 0 && (
        <div className={`flex items-center gap-1 mt-2 text-xs ${trend >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
          {trend >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
          <span>{Math.abs(trend).toFixed(1)}% vs period sebalumnya</span>
        </div>
      )}
      {(trend === 0 || trend === undefined) && (
        <div className="flex items-center gap-1 mt-2 text-xs text-slate-500">
          <Activity size={14} />
          <span>Stabil (0% change)</span>
        </div>
      )}
    </div>
  </motion.div>
);

const ClientListModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  clients: { ip: string; mac: string }[];
}> = ({ isOpen, onClose, clients }) => (
  <AnimatePresence>
    {isOpen && (
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
        <motion.div
           initial={{ opacity: 0, scale: 0.95 }}
           animate={{ opacity: 1, scale: 1 }}
           exit={{ opacity: 0, scale: 0.95 }}
           className="bg-[#1e293b] border border-slate-700 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl"
        >
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-slate-100 font-semibold flex items-center gap-2">
              <Users size={18} className="text-blue-400" />
              Detail Klien Aktif
            </h3>
            <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors">
              <X size={20} />
            </button>
          </div>
          <div className="p-0 max-h-[60vh] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-900/50 text-slate-500 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="px-5 py-3 text-left">IP Address</th>
                  <th className="px-5 py-3 text-left">MAC Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {clients.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="px-5 py-8 text-center text-slate-500">
                        Tidak ada detail klien tersedia.
                      </td>
                    </tr>
                ) : (
                  clients.map((client, i) => (
                    <tr key={i} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-5 py-3 font-mono text-blue-400">{client.ip}</td>
                      <td className="px-5 py-3 font-mono text-slate-300 text-xs">{client.mac}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="p-4 bg-slate-900/30 text-[10px] text-slate-500 text-center border-t border-slate-800">
            Data dikumpulkan secara real-time dari tabel ARP gateway via SNMP.
          </div>
        </motion.div>
      </div>
    )}
  </AnimatePresence>
);

export const StatCards: React.FC<StatCardsProps> = ({ data, history, isConnected }) => {
  const [isClientModalOpen, setIsClientModalOpen] = React.useState(false);
  if (!data) return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      <StatCard 
        key="clients" title="Active Clients" value="0" unit="Devices"
        icon={<Users size={24} />} colorClass="bg-slate-500" trend={0}
      />
      <StatCard 
        key="bandwidth" title="Total Bandwidth" value="0.0" unit="Mbps"
        icon={<Activity size={24} />} colorClass="bg-slate-500" trend={0}
      />
      <StatCard 
        key="cpu" title="CPU Usage" value="0" unit="%"
        icon={<Cpu size={24} />} colorClass="bg-slate-500" trend={0}
      />
      <StatCard 
        key="memory" title="Memory Usage" value="0" unit="%"
        icon={<HardDrive size={24} />} colorClass="bg-slate-500" trend={0}
      />
    </div>
  );

  // Calculate trends comparing latest data with older point in history
  const calculateTrend = (current: number, key: keyof NetworkStats) => {
    if (history.length < 5) return 0;
    // Compare with value from ~5 points ago (approx 15sec if polled every 3s)
    const prevPoint = history[history.length - 6] || history[0];
    const prevValue = prevPoint[key] as number;
    if (prevValue === 0) return current > 0 ? 100 : 0;
    return ((current - prevValue) / prevValue) * 100;
  };

  const trends = {
    clients: calculateTrend(data.active_clients, 'active_clients'),
    bandwidth: calculateTrend(data.bandwidth_in_mbps + data.bandwidth_out_mbps, 'bandwidth_in_mbps'), // Approximation
    cpu: calculateTrend(data.cpu_usage_percent, 'cpu_usage_percent'),
    memory: calculateTrend(data.memory_usage_percent, 'memory_usage_percent'),
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      <StatCard 
        key="clients"
        title="Active Clients" 
        value={data.active_clients} 
        unit="Devices" 
        icon={<Users size={24} />} 
        colorClass="bg-blue-500" 
        trend={trends.clients}
        onClick={() => setIsClientModalOpen(true)}
      />
      <StatCard 
        key="bandwidth"
        title="Total Bandwidth" 
        value={(data.bandwidth_in_mbps + data.bandwidth_out_mbps).toFixed(1)} 
        unit="Mbps" 
        icon={<Activity size={24} />} 
        colorClass="bg-indigo-500" 
        trend={trends.bandwidth}
      />
      <StatCard 
        key="cpu"
        title="CPU Usage" 
        value={data.cpu_usage_percent} 
        unit="%" 
        icon={<Cpu size={24} />} 
        colorClass="bg-amber-500" 
        trend={trends.cpu}
      />
      <StatCard 
        key="memory"
        title="Memory Usage" 
        value={data.memory_usage_percent} 
        unit="%" 
        icon={<HardDrive size={24} />} 
        colorClass="bg-rose-500" 
        trend={trends.memory}
      />

      <ClientListModal 
        isOpen={isClientModalOpen}
        onClose={() => setIsClientModalOpen(false)}
        clients={data.client_list || []}
      />
    </div>
  );
};
