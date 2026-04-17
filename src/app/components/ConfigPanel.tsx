import React, { useState, useEffect, useCallback } from 'react';
import {
  Settings, Save, RefreshCcw, Plus, Trash2, Edit3,
  Network, Database, Clock, Shield, Activity, Server, CheckCircle2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import {
  fetchDevices, addDevice as apiAddDevice, updateDevice as apiUpdateDevice,
  deleteDevice as apiDeleteDevice, fetchConfig, updateConfig as apiUpdateConfig,
  type Device,
} from '../services/api';

interface ThresholdConfig {
  bandwidth_warn: number;
  bandwidth_crit: number;
  clients_warn: number;
  clients_crit: number;
  cpu_warn: number;
  cpu_crit: number;
  memory_warn: number;
  memory_crit: number;
}

const ThresholdSlider: React.FC<{
  label: string;
  unit: string;
  warnValue: number;
  critValue: number;
  min: number;
  max: number;
  onWarnChange: (v: number) => void;
  onCritChange: (v: number) => void;
}> = ({ label, unit, warnValue, critValue, min, max, onWarnChange, onCritChange }) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <span className="text-slate-300 text-sm">{label}</span>
      <div className="flex gap-3 text-xs">
        <span className="text-amber-400">Warning: <span className="text-slate-200">{warnValue}{unit}</span></span>
        <span className="text-rose-400">Critical: <span className="text-slate-200">{critValue}{unit}</span></span>
      </div>
    </div>
    <div className="flex items-center gap-3">
      <span className="text-slate-600 text-xs w-8">W</span>
      <input
        type="range"
        min={min}
        max={max}
        value={warnValue}
        onChange={e => onWarnChange(Number(e.target.value))}
        className="flex-1 accent-amber-500 h-1.5 rounded-full cursor-pointer"
      />
    </div>
    <div className="flex items-center gap-3">
      <span className="text-slate-600 text-xs w-8">C</span>
      <input
        type="range"
        min={min}
        max={max}
        value={critValue}
        onChange={e => onCritChange(Number(e.target.value))}
        className="flex-1 accent-rose-500 h-1.5 rounded-full cursor-pointer"
      />
    </div>
  </div>
);

export const ConfigPanel: React.FC = () => {
  const [devices, setDevices] = useState<Device[]>([]);
  const [thresholds, setThresholds] = useState<ThresholdConfig>({
    bandwidth_warn: 80, bandwidth_crit: 95,
    clients_warn: 40, clients_crit: 55,
    cpu_warn: 70, cpu_crit: 90,
    memory_warn: 75, memory_crit: 90,
  });
  const [savedSections, setSavedSections] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [devicesData, configData] = await Promise.all([
        fetchDevices(),
        fetchConfig(),
      ]);
      setDevices(devicesData);

      // Populate local state from backend config
      if (configData) {
        setThresholds(prev => ({
          bandwidth_warn: parseInt(configData.threshold_bandwidth_warn || String(prev.bandwidth_warn)),
          bandwidth_crit: parseInt(configData.threshold_bandwidth_crit || String(prev.bandwidth_crit)),
          clients_warn: parseInt(configData.threshold_clients_warn || String(prev.clients_warn)),
          clients_crit: parseInt(configData.threshold_clients_crit || String(prev.clients_crit)),
          cpu_warn: parseInt(configData.threshold_cpu_warn || String(prev.cpu_warn)),
          cpu_crit: parseInt(configData.threshold_cpu_crit || String(prev.cpu_crit)),
          memory_warn: parseInt(configData.threshold_memory_warn || String(prev.memory_warn)),
          memory_crit: parseInt(configData.threshold_memory_crit || String(prev.memory_crit)),
        }));
      }
    } catch (err) {
      console.error('Failed to load config data:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveThresholds = async () => {
    try {
      await apiUpdateConfig({
        threshold_bandwidth_warn: String(thresholds.bandwidth_warn),
        threshold_bandwidth_crit: String(thresholds.bandwidth_crit),
        threshold_clients_warn: String(thresholds.clients_warn),
        threshold_clients_crit: String(thresholds.clients_crit),
        threshold_cpu_warn: String(thresholds.cpu_warn),
        threshold_cpu_crit: String(thresholds.cpu_crit),
        threshold_memory_warn: String(thresholds.memory_warn),
        threshold_memory_crit: String(thresholds.memory_crit),
      });
      toast.success('Threshold alert berhasil disimpan', { duration: 3000 });
      setSavedSections(prev => new Set([...prev, 'Threshold']));
      setTimeout(() => setSavedSections(prev => { const s = new Set(prev); s.delete('Threshold'); return s; }), 2000);
    } catch (err) {
      toast.error('Gagal menyimpan threshold');
    }
  };

  const toggleDevice = async (id: string) => {
    const device = devices.find(d => d.id === id);
    if (!device) return;
    const newEnabled = !device.enabled;
    try {
      await apiUpdateDevice(id, { enabled: newEnabled } as any);
      setDevices(prev => prev.map(d => d.id === id ? { ...d, enabled: newEnabled } : d));
    } catch (err) {
      console.error('Failed to toggle device:', err);
    }
  };

  const removeDevice = async (id: string) => {
    try {
      await apiDeleteDevice(id);
      setDevices(prev => prev.filter(d => d.id !== id));
      toast.success('Perangkat berhasil dihapus');
    } catch (err) {
      toast.error('Gagal menghapus perangkat');
    }
  };

  const typeColors: Record<string, string> = {
    router: 'text-blue-400 bg-blue-500/10',
    switch: 'text-purple-400 bg-purple-500/10',
    access_point: 'text-emerald-400 bg-emerald-500/10',
  };
  const typeLabels: Record<string, string> = {
    router: 'Router',
    switch: 'Switch',
    access_point: 'Access Point',
  };

  const SaveButton: React.FC<{ section: string; onClick: () => void }> = ({ section, onClick }) => (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs transition-all ${
        savedSections.has(section)
          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
          : 'bg-blue-600 hover:bg-blue-700 text-white'
      }`}
    >
      {savedSections.has(section) ? <CheckCircle2 size={13} /> : <Save size={13} />}
      {savedSections.has(section) ? 'Tersimpan' : 'Simpan'}
    </button>
  );

  if (isLoading) {
    return (
      <div className="space-y-5 animate-pulse">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="bg-[#1e293b] h-48 rounded-xl border border-slate-800" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Alert Thresholds */}
      <div className="bg-[#1e293b] border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-slate-100 text-sm flex items-center gap-2">
            <Shield size={16} className="text-amber-400" />
            Threshold Alert Otomatis
          </h3>
          <SaveButton section="Threshold" onClick={handleSaveThresholds} />
        </div>
        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ThresholdSlider
            label="Bandwidth Usage (%)"
            unit="%"
            warnValue={thresholds.bandwidth_warn}
            critValue={thresholds.bandwidth_crit}
            min={10} max={100}
            onWarnChange={v => setThresholds(p => ({ ...p, bandwidth_warn: v }))}
            onCritChange={v => setThresholds(p => ({ ...p, bandwidth_crit: v }))}
          />
          <ThresholdSlider
            label="Klien per AP (perangkat)"
            unit=" klien"
            warnValue={thresholds.clients_warn}
            critValue={thresholds.clients_crit}
            min={5} max={80}
            onWarnChange={v => setThresholds(p => ({ ...p, clients_warn: v }))}
            onCritChange={v => setThresholds(p => ({ ...p, clients_crit: v }))}
          />
          <ThresholdSlider
            label="CPU Usage (%)"
            unit="%"
            warnValue={thresholds.cpu_warn}
            critValue={thresholds.cpu_crit}
            min={10} max={100}
            onWarnChange={v => setThresholds(p => ({ ...p, cpu_warn: v }))}
            onCritChange={v => setThresholds(p => ({ ...p, cpu_crit: v }))}
          />
          <ThresholdSlider
            label="Memory Usage (%)"
            unit="%"
            warnValue={thresholds.memory_warn}
            critValue={thresholds.memory_crit}
            min={10} max={100}
            onWarnChange={v => setThresholds(p => ({ ...p, memory_warn: v }))}
            onCritChange={v => setThresholds(p => ({ ...p, memory_crit: v }))}
          />
        </div>
        <div className="px-5 pb-4 flex gap-4 text-xs text-slate-500 items-center">
          <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-full bg-amber-500" /> Warning level</div>
          <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-full bg-rose-500" /> Critical level</div>
        </div>
      </div>

      {/* Monitored Devices Table */}
      <div className="bg-[#1e293b] border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-slate-100 text-sm flex items-center gap-2">
            <Server size={16} className="text-emerald-400" />
            Daftar Perangkat Dimonitor
            <span className="text-slate-500 text-xs">({devices.filter(d => d.enabled).length}/{devices.length} aktif)</span>
          </h3>
          <button
            onClick={async () => {
              const ip = prompt('Masukkan IP Address perangkat:');
              if (!ip) return;
              const name = prompt('Nama perangkat:', `Device-${ip}`) || `Device-${ip}`;
              try {
                const result = await apiAddDevice({ name, ip_address: ip, device_type: 'access_point', snmp_community: 'public' });
                toast.success(`Perangkat ${name} berhasil ditambahkan`);
                loadData();
              } catch (err) {
                toast.error('Gagal menambahkan perangkat');
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs transition-colors"
          >
            <Plus size={12} /> Tambah Perangkat
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500 text-xs uppercase tracking-wider">
                <th className="px-4 py-3 text-left">Nama Perangkat</th>
                <th className="px-4 py-3 text-left">IP Address</th>
                <th className="px-4 py-3 text-left">Tipe</th>
                <th className="px-4 py-3 text-left">SNMP Ver.</th>
                <th className="px-4 py-3 text-left">Community</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((device, idx) => (
                <motion.tr
                  key={device.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: idx * 0.03 }}
                  className={`border-b border-slate-800/50 transition-colors ${device.enabled ? 'hover:bg-slate-800/30' : 'opacity-50 hover:bg-slate-800/20'}`}
                >
                  <td className="px-4 py-3">
                    <span className="text-slate-200 text-xs">{device.name}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs text-slate-400">{device.ip_address}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs ${typeColors[device.device_type] || 'text-slate-400 bg-slate-500/10'}`}>
                      {typeLabels[device.device_type] || device.device_type}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs text-slate-400">v{device.snmp_version}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs text-slate-400">{device.snmp_community}</span>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => toggleDevice(device.id)}
                      className={`relative w-9 h-5 rounded-full transition-colors ${device.enabled ? 'bg-emerald-600' : 'bg-slate-700'}`}
                    >
                      <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${device.enabled ? 'translate-x-4' : 'translate-x-0'}`} />
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <button 
                        onClick={() => setEditingDevice(device)}
                        className="p-1.5 text-slate-500 hover:text-blue-400 hover:bg-blue-500/10 rounded transition-colors"
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        onClick={() => removeDevice(device.id)}
                        className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded transition-colors"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Device Modal */}
      <AnimatePresence>
        {editingDevice && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#1e293b] border border-slate-700 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl"
            >
              <div className="p-4 border-b border-slate-700 flex items-center justify-between" onClick={(e) => e.stopPropagation()}>
                <h3 className="text-slate-100 font-medium">Edit Perangkat</h3>
                <button onClick={() => setEditingDevice(null)} className="p-1 text-slate-500 hover:text-slate-200">
                  <Plus className="rotate-45" size={20} />
                </button>
              </div>
              <div className="p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
                <div className="space-y-1.5">
                  <label className="text-slate-400 text-xs">Nama Perangkat</label>
                  <input 
                    type="text" 
                    value={editingDevice.name} 
                    onChange={e => setEditingDevice({...editingDevice, name: e.target.value})}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 text-sm focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-slate-400 text-xs">IP Address (Static)</label>
                  <input 
                    type="text" 
                    value={editingDevice.ip_address} 
                    readOnly
                    className="w-full bg-slate-900/50 border border-slate-800 rounded-lg px-3 py-2 text-slate-500 text-sm cursor-not-allowed"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-1.5">
                    <label className="text-slate-400 text-xs">Tipe Perangkat</label>
                    <select 
                      value={editingDevice.device_type}
                      onChange={e => setEditingDevice({...editingDevice, device_type: e.target.value as any})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 text-sm focus:outline-none focus:border-blue-500"
                    >
                      <option value="router">Router</option>
                      <option value="switch">Switch</option>
                      <option value="access_point">Access Point</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-slate-400 text-xs">Lokasi</label>
                    <input 
                      type="text" 
                      value={editingDevice.location} 
                      onChange={e => setEditingDevice({...editingDevice, location: e.target.value})}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
                <div className="p-3 bg-slate-900/50 rounded-xl border border-slate-800 space-y-3">
                  <p className="text-slate-500 text-[10px] font-bold uppercase tracking-wider">Device Metadata & Radio</p>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-slate-500 text-[10px]">Signal (dBm)</label>
                      <input 
                        type="number" 
                        value={editingDevice.signal_dbm || 0} 
                        onChange={e => setEditingDevice({...editingDevice, signal_dbm: Number(e.target.value)})}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-slate-500 text-[10px]">Channel</label>
                      <input 
                        type="number" 
                        value={editingDevice.channel || 0} 
                        onChange={e => setEditingDevice({...editingDevice, channel: Number(e.target.value)})}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-slate-500 text-[10px]">Band</label>
                      <select 
                        value={editingDevice.band || '2.4 GHz'} 
                        onChange={e => setEditingDevice({...editingDevice, band: e.target.value})}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs"
                      >
                        <option value="2.4 GHz">2.4 GHz</option>
                        <option value="5 GHz">5 GHz</option>
                      </select>
                    </div>
                  </div>
                </div>
                <div className="p-3 bg-slate-900/50 rounded-xl border border-slate-800 space-y-3">
                  <p className="text-slate-500 text-[10px] font-bold uppercase tracking-wider">SNMP Settings</p>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-slate-400 text-xs">Community String</label>
                      <input 
                        type="text" 
                        value={editingDevice.snmp_community} 
                        onChange={e => setEditingDevice({...editingDevice, snmp_community: e.target.value})}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-slate-400 text-xs">SNMP Version</label>
                      <select 
                        value={editingDevice.snmp_version}
                        onChange={e => setEditingDevice({...editingDevice, snmp_version: e.target.value})}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 text-xs"
                      >
                        <option value="1">v1</option>
                        <option value="2c">v2c</option>
                        <option value="3">v3</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
              <div className="p-4 bg-slate-900/40 border-t border-slate-700 flex justify-end gap-3" onClick={(e) => e.stopPropagation()}>
                <button 
                  onClick={() => setEditingDevice(null)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button 
                  onClick={async () => {
                    if (!editingDevice) return;
                    try {
                      await apiUpdateDevice(editingDevice.id, editingDevice as any);
                      toast.success('Perangkat berhasil diperbarui');
                      loadData();
                      setEditingDevice(null);
                    } catch (err) {
                      toast.error('Gagal memperbarui perangkat');
                    }
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium transition-colors"
                >
                  Simpan Perubahan
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
