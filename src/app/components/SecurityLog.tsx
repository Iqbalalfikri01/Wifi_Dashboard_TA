import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert, ShieldCheck, ShieldOff, Search,
  Eye, CheckCircle2, XCircle, AlertOctagon, Clock, Wifi, Radio, Filter
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer
} from 'recharts';
import { fetchSecurityEvents, updateSecurityEventStatus, deleteSecurityEvent, type SecurityEvent } from '../services/api';

type Severity = 'critical' | 'high' | 'medium' | 'low';
type EventStatus = 'active' | 'investigating' | 'resolved';

const severityConfig: Record<Severity, { label: string; cls: string; dotCls: string; bgCls: string; icon: React.ElementType }> = {
  critical: { label: 'Critical', cls: 'text-rose-400 bg-rose-500/10 border-rose-500/30',   dotCls: 'bg-rose-500',   bgCls: 'bg-rose-500/10',   icon: AlertOctagon },
  high:     { label: 'High',     cls: 'text-orange-400 bg-orange-500/10 border-orange-500/30', dotCls: 'bg-orange-500', bgCls: 'bg-orange-500/10', icon: ShieldOff },
  medium:   { label: 'Medium',   cls: 'text-amber-400 bg-amber-500/10 border-amber-500/30',   dotCls: 'bg-amber-500',  bgCls: 'bg-amber-500/10',  icon: ShieldAlert },
  low:      { label: 'Low',      cls: 'text-blue-400 bg-blue-500/10 border-blue-500/30',     dotCls: 'bg-blue-400',   bgCls: 'bg-blue-500/10',   icon: ShieldCheck },
};

const typeLabels: Record<string, string> = {
  unauthorized_mac: 'MAC Tidak Sah',
  brute_force: 'Brute Force Auth',
  port_scan: 'Port Scan',
  dos_attempt: 'DoS Attempt',
  rogue_ap: 'Rogue AP',
  unusual_traffic: 'Traffic Anomali',
  auth_failure: 'Auth Failure',
  deauth_flood: 'Deauth Flood',
  device_offline: 'Device Offline',
  threshold_breach: 'Threshold Breach',
  unknown: 'Unknown',
};

const statusConfig: Record<EventStatus, { label: string; cls: string }> = {
  active:       { label: 'Aktif',        cls: 'text-rose-400 bg-rose-500/10' },
  investigating:{ label: 'Investigasi',  cls: 'text-amber-400 bg-amber-500/10' },
  resolved:     { label: 'Resolved',     cls: 'text-emerald-400 bg-emerald-500/10' },
};

const ChartTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-[#1e293b] border border-slate-700 p-2 rounded-lg shadow-xl text-xs">
        <p className="text-slate-400 mb-1">{label}</p>
        {payload.map((p: any) => (
          <p key={p.dataKey} style={{ color: p.color }}>{p.name}: {p.value}</p>
        ))}
      </div>
    );
  }
  return null;
};

const formatTimeAgo = (dateStr: string): string => {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins} mnt lalu`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  return `${Math.floor(hrs / 24)} hari lalu`;
};

export const SecurityLog: React.FC = () => {
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<Severity | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<EventStatus | 'all'>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadEvents = useCallback(async () => {
    try {
      const data = await fetchSecurityEvents();
      setEvents(data);
    } catch (err) {
      console.error('Failed to load security events:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents();
    const interval = setInterval(loadEvents, 15000);
    return () => clearInterval(interval);
  }, [loadEvents]);

  const handleResolve = async (id: string) => {
    try {
      await updateSecurityEventStatus(id, 'resolved');
      setEvents(prev => prev.map(e => e.id === id ? { ...e, status: 'resolved' } : e));
    } catch (err) {
      console.error('Failed to resolve event:', err);
    }
  };

  const handleInvestigate = async (id: string) => {
    try {
      await updateSecurityEventStatus(id, 'investigating');
      setEvents(prev => prev.map(e => e.id === id ? { ...e, status: 'investigating' } : e));
    } catch (err) {
      console.error('Failed to update event:', err);
    }
  };

  const handleIgnore = async (id: string) => {
    if (!window.confirm('Abaikan event ini? Event akan dihapus dari log.')) return;
    try {
      await deleteSecurityEvent(id);
      setEvents(prev => prev.filter(e => e.id !== id));
    } catch (err) {
      console.error('Failed to ignore event:', err);
    }
  };

  const counts = {
    total: events.length,
    critical: events.filter(e => e.severity === 'critical').length,
    active: events.filter(e => e.status === 'active').length,
    resolved: events.filter(e => e.status === 'resolved').length,
  };

  const filtered = events.filter(e => {
    const matchSev = severityFilter === 'all' || e.severity === severityFilter;
    const matchStat = statusFilter === 'all' || e.status === statusFilter;
    const matchSearch = search === '' || e.description.toLowerCase().includes(search.toLowerCase())
      || (e.target_device_id || '').toLowerCase().includes(search.toLowerCase())
      || e.source_ip.includes(search)
      || (typeLabels[e.event_type] || e.event_type).toLowerCase().includes(search.toLowerCase());
    return matchSev && matchStat && matchSearch;
  });

  // Build hourly distribution from actual events
  const hourlyData = Array.from({ length: 24 }, (_, i) => {
    const hourEvents = events.filter(e => {
      const h = new Date(e.timestamp).getHours();
      return h === i;
    });
    return {
      hour: `${String(i).padStart(2, '0')}:00`,
      critical: hourEvents.filter(e => e.severity === 'critical').length,
      high: hourEvents.filter(e => e.severity === 'high').length,
      medium: hourEvents.filter(e => e.severity === 'medium').length,
      low: hourEvents.filter(e => e.severity === 'low').length,
    };
  });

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
      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Events', value: counts.total, icon: Radio, color: 'text-slate-300', bg: 'bg-slate-700/40' },
          { label: 'Critical Events', value: counts.critical, icon: AlertOctagon, color: 'text-rose-400', bg: 'bg-rose-500/10' },
          { label: 'Masih Aktif', value: counts.active, icon: ShieldOff, color: 'text-orange-400', bg: 'bg-orange-500/10' },
          { label: 'Sudah Resolved', value: counts.resolved, icon: ShieldCheck, color: 'text-emerald-400', bg: 'bg-emerald-500/10' },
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

      {/* Hourly Event Chart */}
      <div className="bg-[#1e293b] border border-slate-800 rounded-xl p-5">
        <div className="mb-4">
          <h3 className="text-slate-100 text-sm flex items-center gap-2">
            <ShieldAlert size={16} className="text-amber-400" />
            Frekuensi Event Keamanan — Distribusi per Jam
          </h3>
          <p className="text-slate-500 text-xs mt-0.5">Distribusi event berdasarkan tingkat keparahan per jam</p>
        </div>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={hourlyData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="gradCritical" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gradHigh" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f97316" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#f97316" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gradMedium" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" />
              <XAxis dataKey="hour" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 9 }} minTickGap={40} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 9 }} allowDecimals={false} />
              <Tooltip content={<ChartTooltip />} />
              <Area type="monotone" dataKey="critical" name="Critical" stroke="#f43f5e" fill="url(#gradCritical)" strokeWidth={1.5} isAnimationActive={false} />
              <Area type="monotone" dataKey="high" name="High" stroke="#f97316" fill="url(#gradHigh)" strokeWidth={1.5} isAnimationActive={false} />
              <Area type="monotone" dataKey="medium" name="Medium" stroke="#f59e0b" fill="url(#gradMedium)" strokeWidth={1.5} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="flex gap-4 mt-2 justify-end">
          {(['critical', 'high', 'medium'] as Severity[]).map(s => (
            <div key={s} className="flex items-center gap-1.5 text-xs text-slate-400">
              <div className={`w-2 h-2 rounded-full ${severityConfig[s].dotCls}`} />
              {severityConfig[s].label}
            </div>
          ))}
        </div>
      </div>

      {/* Events Table */}
      <div className="bg-[#1e293b] border border-slate-800 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
          <div className="flex flex-wrap gap-2">
            {(['all', 'critical', 'high', 'medium', 'low'] as (Severity | 'all')[]).map(s => (
              <button
                key={s}
                onClick={() => setSeverityFilter(s)}
                className={`px-2.5 py-1 rounded-full text-xs transition-all border ${
                  severityFilter === s
                    ? s === 'all' ? 'bg-slate-600 text-white border-slate-500' : `${severityConfig[s as Severity].cls} border-current`
                    : 'bg-slate-800 text-slate-500 border-transparent hover:text-slate-300'
                }`}
              >
                {s === 'all' ? 'Semua' : severityConfig[s as Severity].label}
              </button>
            ))}
            <div className="w-px bg-slate-700 mx-1 self-stretch" />
            {(['all', 'active', 'investigating', 'resolved'] as (EventStatus | 'all')[]).map(s => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`px-2.5 py-1 rounded-full text-xs transition-all ${
                  statusFilter === s
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-800 text-slate-500 hover:text-slate-300'
                }`}
              >
                {s === 'all' ? 'Semua Status' : statusConfig[s as EventStatus].label}
              </button>
            ))}
          </div>
          <div className="relative flex-shrink-0">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              placeholder="Cari event..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-300 placeholder-slate-500 focus:outline-none focus:border-blue-500 w-44"
            />
          </div>
        </div>

        {/* Events List */}
        <div className="divide-y divide-slate-800/70">
          <AnimatePresence>
            {filtered.map((evt, idx) => {
              const sev = severityConfig[evt.severity] || severityConfig.low;
              const stat = statusConfig[evt.status] || statusConfig.active;
              const isExpanded = expanded === evt.id;
              return (
                <motion.div
                  key={evt.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ delay: idx * 0.02 }}
                >
                  <div
                    className="px-4 py-3 hover:bg-slate-800/40 cursor-pointer transition-colors"
                    onClick={() => setExpanded(isExpanded ? null : evt.id)}
                  >
                    <div className="flex items-start gap-3">
                      {/* Severity indicator */}
                      <div className={`mt-0.5 p-1.5 rounded-lg flex-shrink-0 ${sev.bgCls}`}>
                        <sev.icon size={14} className={sev.cls.split(' ')[0]} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-0.5">
                          <span className={`px-2 py-0.5 rounded-full border text-xs font-medium ${sev.cls}`}>
                            {sev.label}
                          </span>
                          <span className="text-slate-400 text-xs bg-slate-800 px-2 py-0.5 rounded-full">
                            {typeLabels[evt.event_type] || evt.event_type}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${stat.cls}`}>
                            {stat.label}
                          </span>
                        </div>
                        <p className="text-slate-200 text-xs leading-relaxed line-clamp-1">{evt.description}</p>
                        <div className="flex items-center gap-3 mt-1 text-slate-500 text-xs">
                          <span className="flex items-center gap-1">
                            <Wifi size={10} />
                            {evt.target_device_id || '—'}
                          </span>
                          <span>·</span>
                          <span className="font-mono">{evt.source_ip || '—'}</span>
                          <span>·</span>
                          <span className="flex items-center gap-1">
                            <Clock size={10} />
                            {formatTimeAgo(evt.timestamp)}
                          </span>
                        </div>
                      </div>
                      <div className="flex-shrink-0">
                        <Eye size={14} className={`transition-colors ${isExpanded ? 'text-blue-400' : 'text-slate-600'}`} />
                      </div>
                    </div>
                  </div>

                  {/* Expanded detail */}
                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="mx-4 mb-4 p-4 bg-slate-900/60 border border-slate-700 rounded-xl text-xs space-y-3">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div>
                              <p className="text-slate-500 mb-0.5">Waktu</p>
                              <p className="text-slate-200 font-mono">{new Date(evt.timestamp).toLocaleString('id-ID')}</p>
                            </div>
                            <div>
                              <p className="text-slate-500 mb-0.5">Source IP</p>
                              <p className="text-slate-200 font-mono">{evt.source_ip || '—'}</p>
                            </div>
                            <div>
                              <p className="text-slate-500 mb-0.5">Source MAC</p>
                              <p className="text-slate-200 font-mono">{evt.source_mac || '—'}</p>
                            </div>
                            <div>
                              <p className="text-slate-500 mb-0.5">Target Device</p>
                              <p className="text-slate-200">{evt.target_device_id || '—'}</p>
                            </div>
                          </div>
                          <p className="text-slate-300 leading-relaxed">{evt.description}</p>
                          {evt.status !== 'resolved' && (
                            <div className="flex gap-2 pt-1">
                              {evt.status === 'active' && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleInvestigate(evt.id); }}
                                  className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-lg transition-colors"
                                >
                                  <Filter size={12} /> Investigasi
                                </button>
                              )}
                              <button
                                onClick={(e) => { e.stopPropagation(); handleResolve(evt.id); }}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-lg transition-colors"
                              >
                                <CheckCircle2 size={12} /> Tandai Resolved
                              </button>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleIgnore(evt.id); }}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700 rounded-lg transition-colors"
                              >
                                <XCircle size={12} /> Abaikan
                              </button>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {filtered.length === 0 && (
            <div className="py-10 text-center text-slate-600 text-sm">
              {events.length === 0 ? 'Belum ada event keamanan yang tercatat.' : 'Tidak ada event yang sesuai filter.'}
            </div>
          )}
        </div>
        <div className="px-4 py-3 border-t border-slate-800 text-xs text-slate-600">
          {filtered.length} event ditampilkan — Klik baris untuk detail & tindakan
        </div>
      </div>
    </div>
  );
};