import React, { useState, useEffect, useCallback } from 'react';
import {
  Wifi, WifiOff, AlertTriangle, Users, Search,
  RefreshCcw, MapPin, Zap, Clock, ChevronUp, ChevronDown, Signal
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Cell
} from 'recharts';
import { fetchDevices, type Device } from '../services/api';

interface AccessPoint {
  id: string;
  name: string;
  location: string;
  status: 'online' | 'offline' | 'warning';
  clients: number;
  signal_dbm: number;
  channel: number;
  band: '2.4 GHz' | '5 GHz';
  uptime: string;
  ip_address: string;
  tx_rate_mbps: number;
  load_percent: number;
}

function deviceToAP(device: Device): AccessPoint {
  const m = device.latest_metrics;
  const upSec = m?.uptime_seconds ?? 0;
  const days = Math.floor(upSec / 86400);
  const hours = Math.floor((upSec % 86400) / 3600);
  const mins = Math.floor((upSec % 3600) / 60);
  const uptimeStr = upSec > 0 ? `${days}d ${hours}h ${mins}m` : '—';

  return {
    id: device.id,
    name: device.name,
    location: device.location || '—',
    status: device.status || 'offline',
    clients: m?.active_clients ?? 0,
    signal_dbm: (device as any).signal_dbm ?? 0,
    channel: (device as any).channel ?? 0,
    band: (device as any).band ?? '2.4 GHz',
    uptime: uptimeStr,
    ip_address: device.ip_address,
    tx_rate_mbps: m ? Math.round(m.bandwidth_in_mbps + m.bandwidth_out_mbps) : 0,
    load_percent: m?.cpu_usage_percent ?? 0,
  };
}

type FilterType = 'all' | 'online' | 'warning' | 'offline';
type SortField = 'name' | 'clients' | 'load_percent' | 'signal_dbm';

const SignalStrength: React.FC<{ dbm: number; status: AccessPoint['status'] }> = ({ dbm, status }) => {
  if (status === 'offline') return <span className="text-slate-600 text-xs font-mono">—</span>;
  const bars = dbm >= -60 ? 4 : dbm >= -70 ? 3 : dbm >= -80 ? 2 : 1;
  const color = dbm >= -60 ? 'bg-emerald-500' : dbm >= -70 ? 'bg-blue-500' : dbm >= -80 ? 'bg-amber-500' : 'bg-rose-500';
  const heights = ['h-1.5', 'h-2.5', 'h-3.5', 'h-5'];
  if (dbm === 0) {
    return <span className="text-slate-500 text-xs">N/A</span>;
  }
  return (
    <div className="flex items-end gap-0.5">
      {heights.map((h, i) => (
        <div
          key={i}
          className={`w-1.5 rounded-sm ${h} ${i < bars ? color : 'bg-slate-700'}`}
        />
      ))}
      <span className="text-slate-500 text-xs ml-1">{dbm} dBm</span>
    </div>
  );
};

const LoadBar: React.FC<{ percent: number }> = ({ percent }) => {
  const color = percent >= 90 ? 'bg-rose-500' : percent >= 70 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className="flex items-center gap-2 min-w-[80px]">
      <div className="flex-1 h-1.5 bg-slate-700 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${percent}%` }} />
      </div>
      <span className="text-slate-400 text-xs w-8 text-right">{percent}%</span>
    </div>
  );
};

const StatusBadge: React.FC<{ status: AccessPoint['status'] }> = ({ status }) => {
  const map = {
    online: { icon: Wifi, cls: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20', label: 'Online' },
    warning: { icon: AlertTriangle, cls: 'text-amber-400 bg-amber-500/10 border-amber-500/20', label: 'Warning' },
    offline: { icon: WifiOff, cls: 'text-rose-400 bg-rose-500/10 border-rose-500/20', label: 'Offline' },
  };
  const { icon: Icon, cls, label } = map[status];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium ${cls}`}>
      <Icon size={10} />
      {label}
    </span>
  );
};

const CustomBarTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-[#1e293b] border border-slate-700 p-2 rounded-lg shadow-xl text-xs">
        <p className="text-slate-300 font-medium">{label}</p>
        <p className="text-blue-400 mt-1">Clients: <span className="text-slate-100">{payload[0].value}</span></p>
      </div>
    );
  }
  return null;
};

export const DeviceStatus: React.FC = () => {
  const [aps, setAps] = useState<AccessPoint[]>([]);
  const [filter, setFilter] = useState<FilterType>('all');
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadDevices = useCallback(async () => {
    try {
      const devices = await fetchDevices();
      setAps(devices.map(deviceToAP));
      setLastUpdated(new Date());
    } catch (err) {
      console.error('Failed to load devices:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDevices();
    const interval = setInterval(loadDevices, 10000); // Refresh every 10s
    return () => clearInterval(interval);
  }, [loadDevices]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    loadDevices();
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortAsc(a => !a);
    else { setSortField(field); setSortAsc(true); }
  };

  const online = aps.filter(a => a.status === 'online').length;
  const warning = aps.filter(a => a.status === 'warning').length;
  const offline = aps.filter(a => a.status === 'offline').length;
  const totalClients = aps.reduce((s, a) => s + a.clients, 0);

  const filtered = aps
    .filter(a => filter === 'all' || a.status === filter)
    .filter(a => a.name.toLowerCase().includes(search.toLowerCase()) || a.location.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      let va: any = a[sortField], vb: any = b[sortField];
      if (sortField === 'signal_dbm') { va = a.status === 'offline' ? -999 : va; vb = b.status === 'offline' ? -999 : vb; }
      return sortAsc ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
    });

  const chartData = aps.filter(a => a.status !== 'offline').map(a => ({
    name: a.name.replace('AP-', '').replace('-', ' '),
    clients: a.clients,
    status: a.status,
  }));

  const SortIcon: React.FC<{ field: SortField }> = ({ field }) =>
    sortField === field
      ? (sortAsc ? <ChevronUp size={12} /> : <ChevronDown size={12} />)
      : <ChevronUp size={12} className="opacity-20" />;

  if (isLoading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="bg-[#1e293b] h-24 rounded-xl border border-slate-800" />
          ))}
        </div>
        <div className="bg-[#1e293b] h-48 rounded-xl border border-slate-800" />
        <div className="bg-[#1e293b] h-64 rounded-xl border border-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Perangkat', value: aps.length, icon: Signal, color: 'text-blue-400', bg: 'bg-blue-500/10' },
          { label: 'Online', value: online, icon: Wifi, color: 'text-emerald-400', bg: 'bg-emerald-500/10' },
          { label: 'Warning', value: warning, icon: AlertTriangle, color: 'text-amber-400', bg: 'bg-amber-500/10' },
          { label: 'Offline', value: offline, icon: WifiOff, color: 'text-rose-400', bg: 'bg-rose-500/10' },
        ].map((card, i) => (
          <motion.div
            key={card.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            className="bg-[#1e293b] border border-slate-800 rounded-xl p-4 flex items-center gap-4"
          >
            <div className={`p-2.5 rounded-lg ${card.bg}`}>
              <card.icon size={20} className={card.color} />
            </div>
            <div>
              <p className="text-slate-400 text-xs">{card.label}</p>
              <p className="text-slate-50 text-2xl">{card.value}</p>
            </div>
          </motion.div>
        ))}
      </div>

      {/* Client Distribution Chart */}
      <div className="bg-[#1e293b] border border-slate-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-slate-100 text-sm flex items-center gap-2">
              <Users size={16} className="text-blue-400" />
              Distribusi Klien per Perangkat
            </h3>
            <p className="text-slate-500 text-xs mt-0.5">Total {totalClients} perangkat aktif terhubung</p>
          </div>
        </div>
        <div className="h-40">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1e3a5f22" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#475569', fontSize: 9 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: '#475569', fontSize: 9 }} />
              <Tooltip content={<CustomBarTooltip />} cursor={{ fill: 'rgba(59,130,246,0.05)' }} />
              <Bar dataKey="clients" radius={[4, 4, 0, 0]}>
                {chartData.map((entry, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill={entry.status === 'warning' ? '#f59e0b' : '#3b82f6'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Table Card */}
      <div className="bg-[#1e293b] border border-slate-800 rounded-xl overflow-hidden">
        {/* Table Toolbar */}
        <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
          <div className="flex gap-2 flex-wrap">
            {(['all', 'online', 'warning', 'offline'] as FilterType[]).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-full text-xs capitalize transition-all ${
                  filter === f
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {f === 'all' ? `All (${aps.length})` : f === 'online' ? `Online (${online})` : f === 'warning' ? `Warning (${warning})` : `Offline (${offline})`}
              </button>
            ))}
          </div>
          <div className="flex gap-3 items-center">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                placeholder="Cari perangkat..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-300 placeholder-slate-500 focus:outline-none focus:border-blue-500 w-44"
              />
            </div>
            <button
              onClick={handleRefresh}
              className="p-1.5 bg-slate-800 rounded-lg text-slate-400 hover:text-blue-400 transition-colors"
              title="Refresh data"
            >
              <RefreshCcw size={14} className={isRefreshing ? 'animate-spin' : ''} />
            </button>
            <span className="text-slate-600 text-xs hidden sm:block">
              Updated {lastUpdated.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500 text-xs uppercase tracking-wider">
                {[
                  { label: 'Perangkat', field: 'name' as SortField },
                  { label: 'Lokasi', field: null },
                  { label: 'Status', field: null },
                  { label: 'Klien', field: 'clients' as SortField },
                  { label: 'Sinyal', field: 'signal_dbm' as SortField },
                  { label: 'Band / Ch.', field: null },
                  { label: 'Load', field: 'load_percent' as SortField },
                  { label: 'TX Rate', field: null },
                  { label: 'Uptime', field: null },
                  { label: 'IP Address', field: null },
                ].map((col, i) => (
                  <th
                    key={i}
                    onClick={() => col.field && handleSort(col.field)}
                    className={`px-4 py-3 text-left whitespace-nowrap ${col.field ? 'cursor-pointer hover:text-slate-300' : ''}`}
                  >
                    <span className="flex items-center gap-1">
                      {col.label}
                      {col.field && <SortIcon field={col.field} />}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <AnimatePresence>
                {filtered.map((ap, idx) => (
                  <motion.tr
                    key={ap.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ delay: idx * 0.03 }}
                    className="border-b border-slate-800/50 hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                          ap.status === 'online' ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.6)]' :
                          ap.status === 'warning' ? 'bg-amber-500' : 'bg-rose-500'
                        }`} />
                        <span className="text-slate-200 font-mono text-xs whitespace-nowrap">{ap.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1 text-slate-400 text-xs whitespace-nowrap">
                        <MapPin size={11} className="flex-shrink-0" />
                        {ap.location}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={ap.status} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1 text-slate-300 text-xs">
                        <Users size={12} className="text-slate-500" />
                        {ap.clients > 0 ? ap.clients : '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <SignalStrength dbm={ap.signal_dbm} status={ap.status} />
                    </td>
                    <td className="px-4 py-3">
                      {ap.status !== 'offline' ? (
                        <span className="text-xs text-slate-300">
                          <span className={`px-1.5 py-0.5 rounded text-xs mr-1 ${ap.band === '5 GHz' ? 'bg-purple-500/20 text-purple-400' : 'bg-blue-500/20 text-blue-400'}`}>
                            {ap.band}
                          </span>
                          {ap.channel > 0 ? `Ch.${ap.channel}` : ''}
                        </span>
                      ) : <span className="text-slate-600 text-xs">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <LoadBar percent={ap.load_percent} />
                    </td>
                    <td className="px-4 py-3">
                      {ap.status !== 'offline' ? (
                        <span className="flex items-center gap-1 text-xs text-slate-300">
                          <Zap size={11} className="text-amber-500" />
                          {ap.tx_rate_mbps} Mbps
                        </span>
                      ) : <span className="text-slate-600 text-xs">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1 text-xs text-slate-400">
                        <Clock size={11} />
                        {ap.uptime}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-slate-400">{ap.ip_address}</span>
                    </td>
                  </motion.tr>
                ))}
              </AnimatePresence>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-600 text-sm">
                    Tidak ada perangkat yang sesuai filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-3 border-t border-slate-800 text-xs text-slate-600">
          Menampilkan {filtered.length} dari {aps.length} perangkat — Data SNMP di-refresh setiap {Math.round(10)} detik
        </div>
      </div>
    </div>
  );
};
