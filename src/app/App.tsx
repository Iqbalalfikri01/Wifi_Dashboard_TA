import React, { useState, useEffect } from 'react';
import {
  Wifi,
  Terminal,
  RefreshCcw,
  Database,
  Network,
  LayoutDashboard,
  Router,
  ShieldAlert,
  BellRing,
  SlidersHorizontal,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Toaster } from 'sonner';
import { useWebSocket } from './hooks/useWebSocket';
import { StatCards } from './components/StatCards';
import { NetworkChart } from './components/NetworkChart';
import { DeviceStatus } from './components/DeviceStatus';
import { SecurityLog } from './components/SecurityLog';
import { AlertsPanel } from './components/AlertsPanel';
import { ConfigPanel } from './components/ConfigPanel';
import { fetchSystemHealth } from './services/api';

interface SystemHealthData {
  influxdb: { status: string; url?: string };
  mysql: { status: string };
  snmp: { status: string; interval: number };
  devices: { total: number; online: number; offline: number; warning: number };
  active_alerts: number;
  active_security_events: number;
}

const TABS = [
  { id: 'overview',  label: 'Overview',       icon: LayoutDashboard, badgeKey: null },
  { id: 'devices',   label: 'Status Perangkat',icon: Router,          badgeKey: null },
  { id: 'security',  label: 'Log Keamanan',    icon: ShieldAlert,     badgeKey: 'security' },
  { id: 'alerts',    label: 'Alerts',          icon: BellRing,        badgeKey: 'alerts' },
  { id: 'config',    label: 'Konfigurasi',     icon: SlidersHorizontal, badgeKey: null },
];

export default function App() {
  const { data, history, isConnected } = useWebSocket();
  const [activeTab, setActiveTab] = useState('overview');

  const [healthData, setHealthData] = useState<SystemHealthData | null>(null);

  // Fetch system health data for badges and overview panel
  useEffect(() => {
    const loadHealth = async () => {
      try {
        const health = await fetchSystemHealth();
        setHealthData(health);
      } catch (err) {
        // Backend not available — will show simulation mode
      }
    };
    loadHealth();
    const interval = setInterval(loadHealth, 10000);
    return () => clearInterval(interval);
  }, []);

  const badgeCounts: Record<string, number> = {
    security: healthData?.active_security_events ?? 0,
    alerts: healthData?.active_alerts ?? 0,
  };

  const devicesOnline = healthData?.devices?.online ?? 0;
  const devicesTotal = healthData?.devices?.total ?? 0;
  const devicesOffline = healthData?.devices?.offline ?? 0;

  return (
    <div className="min-h-screen bg-[#0f172a] text-slate-50 font-sans selection:bg-blue-500/30">
      <Toaster
        theme="dark"
        position="bottom-right"
        toastOptions={{
          style: { background: '#1e293b', border: '1px solid #334155', color: '#f1f5f9' },
        }}
      />

      {/* ── Header ────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 w-full border-b border-slate-800 bg-[#0f172a]/90 backdrop-blur-md px-4 sm:px-6 py-3.5">
        <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-4">
          {/* Brand */}
          <div className="flex items-center gap-3 flex-shrink-0">
            <div className="bg-blue-600 p-2 rounded-lg text-white shadow-[0_0_16px_rgba(59,130,246,0.4)]">
              <Wifi size={22} strokeWidth={2.5} />
            </div>
            <div>
              <h1 className="text-lg leading-tight">
                NetWatcher
                <span className="text-blue-500 text-xs font-mono px-1.5 py-0.5 bg-blue-500/10 rounded-full ml-2 uppercase">v2.0</span>
              </h1>
              <p className="text-xs text-slate-500 uppercase tracking-widest leading-tight">SMK Pionir Bojong Gede</p>
            </div>
          </div>

          {/* Connection Status */}
          <div className={`hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
            isConnected
              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/20 text-rose-400'
          }`}>
            <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
              isConnected ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.6)]' : 'bg-rose-500'
            }`} />
            {isConnected ? 'Live Connected' : 'Backend Offline'}
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 py-5 space-y-5">


        {/* ── Navigation Tabs ───────────────────────────────────── */}
        <div className="flex gap-1 border-b border-slate-800 pb-px overflow-x-auto scrollbar-none">
          {TABS.map(tab => {
            const Icon = tab.icon;
            const badge = tab.badgeKey ? badgeCounts[tab.badgeKey] : null;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs whitespace-nowrap transition-all relative flex-shrink-0 ${
                  isActive
                    ? 'text-blue-400'
                    : 'text-slate-500 hover:text-slate-200'
                }`}
              >
                <Icon size={14} />
                {tab.label}
                {badge != null && badge > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-full text-white leading-none ${
                    tab.badgeKey === 'security' ? 'bg-rose-500' : 'bg-orange-500'
                  }`} style={{ fontSize: '10px' }}>
                    {badge}
                  </span>
                )}
                {isActive && (
                  <motion.div
                    layoutId="activeTabIndicator"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-500 rounded-t-full"
                    transition={{ type: 'spring', bounce: 0.2, duration: 0.4 }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* ── Tab Content ───────────────────────────────────────── */}
        <AnimatePresence mode="wait">

          {/* ──────── OVERVIEW ──────── */}
          {activeTab === 'overview' && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="space-y-5"
            >
              <StatCards data={data} history={history} isConnected={isConnected} />

              {/* Security Status Quick Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[
                  {
                    label: 'Status Keamanan Jaringan',
                    value: badgeCounts.security > 0 ? 'Perhatian' : 'Aman',
                    sub: badgeCounts.security > 0 ? `${badgeCounts.security} event aktif terdeteksi` : 'Tidak ada event aktif',
                    icon: ShieldAlert,
                    color: badgeCounts.security > 0 ? 'text-amber-400' : 'text-emerald-400',
                    bg: badgeCounts.security > 0 ? 'bg-amber-500/10' : 'bg-emerald-500/10',
                    dot: badgeCounts.security > 0 ? 'bg-amber-500' : 'bg-emerald-500',
                  },
                  {
                    label: 'Perangkat Terpantau',
                    value: `${devicesOnline} / ${devicesTotal}`,
                    sub: `${devicesOnline} online · ${devicesOffline} offline`,
                    icon: Router,
                    color: 'text-blue-400',
                    bg: 'bg-blue-500/10',
                    dot: 'bg-blue-500',
                  },
                  {
                    label: 'Alert Belum Ditangani',
                    value: `${badgeCounts.alerts} Alerts`,
                    sub: badgeCounts.alerts > 0 ? 'Perlu tindakan administrator' : 'Tidak ada alert aktif',
                    icon: BellRing,
                    color: badgeCounts.alerts > 0 ? 'text-rose-400' : 'text-emerald-400',
                    bg: badgeCounts.alerts > 0 ? 'bg-rose-500/10' : 'bg-emerald-500/10',
                    dot: badgeCounts.alerts > 0 ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500',
                  },
                ].map((item, i) => (
                  <motion.div
                    key={item.label}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.1 + i * 0.06 }}
                    className="bg-[#1e293b] border border-slate-800 rounded-xl p-4 flex items-center gap-4"
                  >
                    <div className={`p-2.5 rounded-lg ${item.bg} flex-shrink-0`}>
                      <item.icon size={20} className={item.color} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-slate-500 text-xs">{item.label}</p>
                      <div className="flex items-center gap-2">
                        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${item.dot}`} />
                        <p className={`${item.color} text-sm truncate`}>{item.value}</p>
                      </div>
                      <p className="text-slate-600 text-xs">{item.sub}</p>
                    </div>
                  </motion.div>
                ))}
              </div>

              {/* Main Chart + System Health */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2">
                  <NetworkChart history={history} />
                </div>

                {/* System Health Panel */}
                <div className="bg-[#1e293b] border border-slate-800 rounded-xl p-5">
                  <div className="flex items-center justify-between mb-5">
                    <h3 className="text-slate-100 text-sm flex items-center gap-2">
                      <Terminal size={15} className="text-blue-400" />
                      System Health
                    </h3>
                    <RefreshCcw size={14} className="text-slate-500 cursor-pointer hover:text-slate-300 transition-colors" />
                  </div>

                  <div className="space-y-5">
                    {/* Storage */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-400">Storage InfluxDB</span>
                        <span className="text-slate-200">
                          {healthData?.influxdb?.status === 'pass' ? 'Connected' : healthData?.influxdb?.status || '—'}
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <motion.div
                          className="h-full bg-blue-500 rounded-full"
                          initial={{ width: 0 }}
                          animate={{ width: healthData?.influxdb?.status === 'pass' ? '42.8%' : '0%' }}
                          transition={{ delay: 0.3, duration: 0.8 }}
                        />
                      </div>
                    </div>

                    {/* MySQL Storage */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-400">Storage MySQL (Log)</span>
                        <span className="text-slate-200">
                          {healthData?.mysql?.status === 'connected' ? 'Connected' : healthData?.mysql?.status || '—'}
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <motion.div
                          className="h-full bg-purple-500 rounded-full"
                          initial={{ width: 0 }}
                          animate={{ width: healthData?.mysql?.status === 'connected' ? '6%' : '0%' }}
                          transition={{ delay: 0.4, duration: 0.8 }}
                        />
                      </div>
                    </div>

                    {/* Service Status */}
                    <div className="space-y-3 pt-3 border-t border-slate-800">
                      {[
                        {
                          icon: Network, label: 'SNMP Polling',
                          status: healthData?.snmp?.status === 'running' ? 'Aktif' : 'Mati',
                          color: healthData?.snmp?.status === 'running' ? 'text-emerald-400' : 'text-rose-400',
                          iconColor: 'text-emerald-500',
                        },
                        {
                          icon: Database, label: 'InfluxDB',
                          status: healthData?.influxdb?.status === 'pass' ? 'Sehat' : (healthData ? 'Error' : '—'),
                          color: healthData?.influxdb?.status === 'pass' ? 'text-emerald-400' : 'text-amber-400',
                          iconColor: 'text-blue-500',
                        },
                        {
                          icon: ShieldAlert, label: 'MySQL Database',
                          status: healthData?.mysql?.status === 'connected' ? 'Aktif' : (healthData ? 'Error' : '—'),
                          color: healthData?.mysql?.status === 'connected' ? 'text-emerald-400' : 'text-amber-400',
                          iconColor: 'text-purple-500',
                        },
                        {
                          icon: Network, label: 'Prometheus',
                          status: isConnected ? 'Scraping' : 'Offline',
                          color: isConnected ? 'text-emerald-400' : 'text-slate-500',
                          iconColor: 'text-amber-500',
                        },
                      ].map((svc) => (
                        <div key={svc.label} className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="p-1.5 bg-slate-800 rounded">
                              <svc.icon size={15} className={svc.iconColor} />
                            </div>
                            <span className="text-slate-300 text-xs">{svc.label}</span>
                          </div>
                          <span className={`text-xs uppercase tracking-wider ${svc.color}`}>{svc.status}</span>
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={() => setActiveTab('config')}
                      className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs transition-colors flex items-center justify-center gap-2 text-slate-300 mt-2"
                    >
                      <SlidersHorizontal size={13} />
                      Buka Konfigurasi Sistem
                    </button>
                  </div>
                </div>
              </div>

              {/* Quick Topology Note */}
              <div className="bg-[#1e293b] border border-slate-800 rounded-xl p-5">
                <h3 className="text-slate-100 text-sm flex items-center gap-2 mb-3">
                  <Network size={15} className="text-blue-400" />
                  Topologi Jaringan SMK Pionir Bojong Gede
                </h3>
                <div className="flex flex-wrap gap-3 items-center justify-center py-3">
                  {[
                    { name: 'Internet (ISP)', color: 'border-slate-500 text-slate-400' },
                    { name: '↓', color: 'border-transparent text-slate-600', small: true },
                    { name: 'Router Gateway', color: 'border-blue-500 text-blue-400' },
                    { name: '↓', color: 'border-transparent text-slate-600', small: true },
                    { name: 'Core Switch', color: 'border-purple-500 text-purple-400' },
                    { name: '↓', color: 'border-transparent text-slate-600', small: true },
                    { name: `${devicesTotal || '—'} Perangkat`, color: 'border-emerald-500 text-emerald-400' },
                    { name: '↓', color: 'border-transparent text-slate-600', small: true },
                    { name: `${data?.active_clients ?? '—'} Klien WiFi`, color: 'border-slate-600 text-slate-400' },
                  ].map((node, i) =>
                    node.small ? (
                      <span key={i} className="text-slate-600 text-lg">{node.name}</span>
                    ) : (
                      <div key={i} className={`border rounded-lg px-3 py-1.5 text-xs ${node.color}`}>
                        {node.name}
                      </div>
                    )
                  )}
                </div>
                <p className="text-slate-600 text-xs text-center mt-1">
                  Protokol: SNMP v2c · Polling Interval: {healthData?.snmp?.interval ?? 10}s
                </p>
              </div>
            </motion.div>
          )}

          {/* ──────── DEVICE STATUS ──────── */}
          {activeTab === 'devices' && (
            <motion.div
              key="devices"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <div className="mb-4">
                <h2 className="text-slate-100 text-base">Status Perangkat Jaringan</h2>
                <p className="text-slate-500 text-xs mt-0.5">
                  Pemantauan real-time seluruh perangkat jaringan di SMK Pionir Bojong Gede via SNMP
                </p>
              </div>
              <DeviceStatus />
            </motion.div>
          )}

          {/* ──────── SECURITY LOG ──────── */}
          {activeTab === 'security' && (
            <motion.div
              key="security"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <div className="mb-4">
                <h2 className="text-slate-100 text-base">Log Keamanan Jaringan</h2>
                <p className="text-slate-500 text-xs mt-0.5">
                  Riwayat aktivitas mencurigakan, anomali trafik, dan insiden keamanan WiFi sekolah
                </p>
              </div>
              <SecurityLog />
            </motion.div>
          )}

          {/* ──────── ALERTS ──────── */}
          {activeTab === 'alerts' && (
            <motion.div
              key="alerts"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <div className="mb-4">
                <h2 className="text-slate-100 text-base">Notifikasi & Alerts</h2>
                <p className="text-slate-500 text-xs mt-0.5">
                  Peringatan dini gangguan jaringan, anomali performa, dan insiden keamanan yang memerlukan tindakan administrator
                </p>
              </div>
              <AlertsPanel />
            </motion.div>
          )}

          {/* ──────── CONFIGURATION ──────── */}
          {activeTab === 'config' && (
            <motion.div
              key="config"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <div className="mb-4">
                <h2 className="text-slate-100 text-base">Konfigurasi Sistem</h2>
                <p className="text-slate-500 text-xs mt-0.5">
                  Pengaturan SNMP polling, InfluxDB, threshold alert, dan manajemen perangkat yang dimonitor
                </p>
              </div>
              <ConfigPanel />
            </motion.div>
          )}

        </AnimatePresence>
      </main>

      <footer className="mt-10 border-t border-slate-800 px-6 py-6 text-center text-slate-600 text-xs">
        <p>&copy; 2026 Tim Rekayasa Jaringan — SMK Pionir Bojong Gede · Prototipe Sistem Monitoring Keamanan WiFi</p>
        <p className="mt-1 text-slate-700">
          Stack: Flask · InfluxDB · MySQL · SNMP (pysnmp-lextudio) · React · Recharts · Tailwind CSS
        </p>
      </footer>
    </div>
  );
}
