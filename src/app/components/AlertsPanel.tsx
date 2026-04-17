import React, { useState, useEffect, useCallback } from 'react';
import {
  Bell, BellOff, CheckCheck, X, AlertTriangle, AlertOctagon,
  Info, Zap, WifiOff, Cpu, HardDrive, Activity, ChevronDown, ChevronUp, MailCheck, BellRing
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  fetchAlerts, acknowledgeAlert as apiAcknowledge,
  resolveAlert as apiResolve, dismissAlert as apiDismiss,
  type Alert,
} from '../services/api';

type AlertSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
type AlertStatus = 'active' | 'acknowledged' | 'resolved';
type AlertCategory = 'device' | 'bandwidth' | 'security' | 'performance' | 'system';

const severityConfig: Record<AlertSeverity, { label: string; border: string; bg: string; textCls: string; badgeCls: string; icon: React.ElementType }> = {
  critical: { label: 'Critical', border: 'border-l-rose-500',   bg: 'bg-rose-500/5',   textCls: 'text-rose-400',   badgeCls: 'bg-rose-500/10 text-rose-400 border-rose-500/30',   icon: AlertOctagon },
  high:     { label: 'High',     border: 'border-l-orange-500', bg: 'bg-orange-500/5', textCls: 'text-orange-400', badgeCls: 'bg-orange-500/10 text-orange-400 border-orange-500/30', icon: AlertTriangle },
  medium:   { label: 'Medium',   border: 'border-l-amber-500',  bg: 'bg-amber-500/5',  textCls: 'text-amber-400',  badgeCls: 'bg-amber-500/10 text-amber-400 border-amber-500/30',  icon: AlertTriangle },
  low:      { label: 'Low',      border: 'border-l-blue-500',   bg: 'bg-blue-500/5',   textCls: 'text-blue-400',   badgeCls: 'bg-blue-500/10 text-blue-400 border-blue-500/30',   icon: Info },
  info:     { label: 'Info',     border: 'border-l-slate-500',  bg: 'bg-slate-500/5',  textCls: 'text-slate-400',  badgeCls: 'bg-slate-700 text-slate-400 border-slate-600',       icon: Info },
};

const categoryIcons: Record<string, React.ElementType> = {
  device:      WifiOff,
  bandwidth:   Activity,
  security:    AlertOctagon,
  performance: Cpu,
  system:      HardDrive,
};

const categoryLabels: Record<string, string> = {
  device:      'Perangkat',
  bandwidth:   'Bandwidth',
  security:    'Keamanan',
  performance: 'Performa',
  system:      'Sistem',
};

const formatTimeAgo = (dateStr: string): string => {
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (mins < 60) return `${mins} mnt lalu`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  return `${Math.floor(hrs / 24)} hari lalu`;
};



export const AlertsPanel: React.FC = () => {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [catFilter, setCatFilter] = useState<AlertCategory | 'all'>('all');
  const [showResolved, setShowResolved] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const alertsData = await fetchAlerts();
      setAlerts(alertsData);
    } catch (err) {
      console.error('Failed to load alerts:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 15000);
    return () => clearInterval(interval);
  }, [loadData]);

  const handleAcknowledge = async (id: string) => {
    try {
      await apiAcknowledge(id);
      setAlerts(prev => prev.map(a => a.id === id ? { ...a, status: 'acknowledged' } : a));
    } catch (err) {
      console.error('Failed to acknowledge alert:', err);
    }
  };

  const handleResolve = async (id: string) => {
    try {
      await apiResolve(id);
      setAlerts(prev => prev.map(a => a.id === id ? { ...a, status: 'resolved' } : a));
    } catch (err) {
      console.error('Failed to resolve alert:', err);
    }
  };

  const handleDismiss = async (id: string) => {
    try {
      await apiDismiss(id);
      setAlerts(prev => prev.filter(a => a.id !== id));
    } catch (err) {
      console.error('Failed to dismiss alert:', err);
    }
  };

  const handleAcknowledgeAll = async () => {
    const activeIds = alerts.filter(a => a.status === 'active').map(a => a.id);
    for (const id of activeIds) {
      try {
        await apiAcknowledge(id);
      } catch (err) {
        console.error(`Failed to acknowledge alert ${id}:`, err);
      }
    }
    setAlerts(prev => prev.map(a => a.status === 'active' ? { ...a, status: 'acknowledged' } : a));
  };



  const activeAlerts = alerts.filter(a => a.status !== 'resolved' && (catFilter === 'all' || a.category === catFilter));
  const resolvedAlerts = alerts.filter(a => a.status === 'resolved' && (catFilter === 'all' || a.category === catFilter));
  const criticalCount = alerts.filter(a => a.status === 'active' && a.severity === 'critical').length;
  const activeCount = alerts.filter(a => a.status === 'active').length;

  if (isLoading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="bg-[#1e293b] h-24 rounded-xl border border-slate-800" />
          ))}
        </div>
        <div className="bg-[#1e293b] h-64 rounded-xl border border-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Summary Header */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Alerts', value: alerts.length, icon: Bell, color: 'text-slate-300', bg: 'bg-slate-700/40' },
          { label: 'Aktif', value: activeCount, icon: BellRing, color: 'text-rose-400', bg: 'bg-rose-500/10' },
          { label: 'Critical Aktif', value: criticalCount, icon: AlertOctagon, color: 'text-orange-400', bg: 'bg-orange-500/10' },
          { label: 'Sudah Resolved', value: resolvedAlerts.length, icon: CheckCheck, color: 'text-emerald-400', bg: 'bg-emerald-500/10' },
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

      {/* Active Alerts */}
      <div className="bg-[#1e293b] border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h3 className="text-slate-100 text-sm flex items-center gap-2">
              <BellRing size={16} className="text-rose-400" />
              Alert Aktif & Dalam Investigasi
            </h3>
            {activeCount > 0 && (
              <span className="px-2 py-0.5 bg-rose-500 text-white text-xs rounded-full">{activeCount}</span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex gap-1">
              {(['all', 'security', 'device', 'bandwidth', 'performance', 'system'] as (AlertCategory | 'all')[]).map(cat => {
                const CatIcon = cat === 'all' ? Bell : (categoryIcons[cat] || Bell);
                return (
                  <button
                    key={cat}
                    onClick={() => setCatFilter(cat)}
                    className={`px-2.5 py-1 rounded-full text-xs transition-all flex items-center gap-1 ${
                      catFilter === cat ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <CatIcon size={10} />
                    {cat === 'all' ? 'Semua' : (categoryLabels[cat] || cat)}
                  </button>
                );
              })}
            </div>
            {activeCount > 0 && (
              <button
                onClick={handleAcknowledgeAll}
                className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-lg text-xs transition-colors flex items-center gap-1.5"
              >
                <MailCheck size={12} /> Ack Semua
              </button>
            )}
          </div>
        </div>

        <div className="divide-y divide-slate-800/50">
          <AnimatePresence>
            {activeAlerts.map((alert, idx) => {
              const sev = severityConfig[alert.severity as AlertSeverity] || severityConfig.info;
              const CatIcon = categoryIcons[alert.category] || Bell;
              return (
                <motion.div
                  key={alert.id}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10, height: 0 }}
                  transition={{ delay: idx * 0.03 }}
                  className={`p-4 border-l-4 ${sev.border} ${sev.bg} hover:bg-slate-800/40 transition-colors`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`p-2 rounded-lg bg-slate-800 flex-shrink-0 mt-0.5`}>
                      <CatIcon size={16} className={sev.textCls} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className={`px-2 py-0.5 rounded-full border text-xs font-medium ${sev.badgeCls}`}>
                          {sev.label}
                        </span>
                        <span className="text-slate-400 text-xs">{categoryLabels[alert.category] || alert.category}</span>
                        {alert.status === 'acknowledged' && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 text-xs">
                            Diakui
                          </span>
                        )}
                      </div>
                      <p className="text-slate-100 text-sm mb-0.5">{alert.title}</p>
                      <p className="text-slate-400 text-xs leading-relaxed mb-2">{alert.description}</p>
                      <div className="flex flex-wrap items-center gap-3 text-slate-500 text-xs">
                        <span className="flex items-center gap-1">
                          <Zap size={10} className={sev.textCls} />
                          {alert.affected_device_id || '—'}
                        </span>
                        <span>·</span>
                        <span>{formatTimeAgo(alert.timestamp)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {alert.status === 'active' && (
                        <button
                          onClick={() => handleAcknowledge(alert.id)}
                          className="p-1.5 bg-slate-800 hover:bg-blue-500/20 text-slate-400 hover:text-blue-400 rounded-lg transition-colors"
                          title="Acknowledge"
                        >
                          <MailCheck size={14} />
                        </button>
                      )}
                      <button
                        onClick={() => handleResolve(alert.id)}
                        className="p-1.5 bg-slate-800 hover:bg-emerald-500/20 text-slate-400 hover:text-emerald-400 rounded-lg transition-colors"
                        title="Resolve"
                      >
                        <CheckCheck size={14} />
                      </button>
                      <button
                        onClick={() => handleDismiss(alert.id)}
                        className="p-1.5 bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 rounded-lg transition-colors"
                        title="Dismiss"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {activeAlerts.length === 0 && (
            <div className="py-10 text-center">
              <CheckCheck size={36} className="mx-auto text-emerald-500 mb-2 opacity-60" />
              <p className="text-slate-400 text-sm">
                {alerts.length === 0 ? 'Belum ada alert yang tercatat.' : 'Tidak ada alert aktif — Sistem berjalan normal'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Resolved History */}
      <div className="bg-[#1e293b] border border-slate-800 rounded-xl overflow-hidden">
        <button
          onClick={() => setShowResolved(v => !v)}
          className="w-full p-4 flex items-center justify-between hover:bg-slate-800/30 transition-colors"
        >
          <h3 className="text-slate-100 text-sm flex items-center gap-2">
            <CheckCheck size={16} className="text-emerald-400" />
            Riwayat Alert Resolved
            <span className="text-slate-500 text-xs">({resolvedAlerts.length})</span>
          </h3>
          {showResolved ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
        </button>
        <AnimatePresence>
          {showResolved && (
            <motion.div
              initial={{ height: 0 }}
              animate={{ height: 'auto' }}
              exit={{ height: 0 }}
              className="overflow-hidden border-t border-slate-800"
            >
              <div className="divide-y divide-slate-800/50">
                {resolvedAlerts.map((alert) => {
                  const sev = severityConfig[alert.severity as AlertSeverity] || severityConfig.info;
                  const CatIcon = categoryIcons[alert.category] || Bell;
                  return (
                    <div key={alert.id} className="p-4 flex items-start gap-3 opacity-60 hover:opacity-80 transition-opacity">
                      <div className="p-2 rounded-lg bg-slate-800 flex-shrink-0">
                        <CatIcon size={14} className="text-slate-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-slate-300 text-sm">{alert.title}</span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-xs">Resolved</span>
                        </div>
                        <p className="text-slate-500 text-xs truncate">{alert.description}</p>
                        <p className="text-slate-600 text-xs mt-1">{formatTimeAgo(alert.timestamp)} · {alert.affected_device_id || '—'}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
