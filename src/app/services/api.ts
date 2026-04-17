/**
 * Centralized API client for the School WiFi Monitoring Backend.
 * All frontend components fetch real data from these endpoints.
 */

const API_BASE = "http://localhost:8000/api";

async function fetchJSON<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!response.ok) {
    const errorText = await response.text().catch(() => "Unknown error");
    throw new Error(`API Error ${response.status}: ${errorText}`);
  }
  return response.json();
}

// ─── Health & System ──────────────────────────────────────────

export async function fetchHealth() {
  return fetchJSON<{
    status: string;
    timestamp: number;
    services: Record<string, any>;
  }>("/health");
}

export async function fetchSystemHealth() {
  return fetchJSON<{
    influxdb: { status: string; url: string };
    mysql: { status: string };
    snmp: { status: string; interval: number };
    devices: { total: number; online: number; offline: number; warning: number };
    active_alerts: number;
    active_security_events: number;
  }>("/system/health");
}

// ─── Metrics ──────────────────────────────────────────────────

export interface NetworkStats {
  device_id: string;
  ip_address?: string;
  sys_name?: string;
  bandwidth_in_mbps: number;
  bandwidth_out_mbps: number;
  selected_interfaces?: string[];
  active_clients: number;
  client_list?: { ip: string; mac: string }[];
  cpu_usage_percent: number;
  memory_usage_percent: number;
  uptime_seconds?: number;
  timestamp: number;
}

export async function fetchCurrentMetrics(): Promise<NetworkStats | Record<string, NetworkStats> | null> {
  return fetchJSON("/metrics/current");
}

export async function fetchMetricsHistory(hours: number = 1) {
  return fetchJSON<NetworkStats[]>(`/metrics/history?hours=${hours}`);
}

// ─── Devices ──────────────────────────────────────────────────

export interface Device {
  id: string;
  name: string;
  ip_address: string;
  device_type: "router" | "access_point" | "switch";
  location: string;
  snmp_community: string;
  snmp_version: string;
  snmp_port: number;
  signal_dbm?: number;
  channel?: number;
  band?: string;
  enabled: boolean | number;
  status: "online" | "offline" | "warning";
  last_seen: string | null;
  created_at: string;
  updated_at: string;
  latest_metrics?: NetworkStats;
}

export async function fetchDevices() {
  return fetchJSON<Device[]>("/devices");
}

export async function addDevice(data: Partial<Device>) {
  return fetchJSON<{ id: string; message: string }>("/devices", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateDevice(id: string, data: Partial<Device>) {
  return fetchJSON<{ message: string }>(`/devices/${id}`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

export async function deleteDevice(id: string) {
  return fetchJSON<{ message: string }>(`/devices/${id}`, {
    method: "DELETE",
  });
}

// ─── Security Events ─────────────────────────────────────────

export interface SecurityEvent {
  id: string;
  timestamp: string;
  event_type: string;
  severity: "critical" | "high" | "medium" | "low";
  source_ip: string;
  source_mac: string;
  target_device_id: string | null;
  description: string;
  status: "active" | "investigating" | "resolved";
  resolved_at: string | null;
  created_at: string;
}

export async function fetchSecurityEvents(params?: {
  severity?: string;
  status?: string;
  limit?: number;
}) {
  const searchParams = new URLSearchParams();
  if (params?.severity) searchParams.set("severity", params.severity);
  if (params?.status) searchParams.set("status", params.status);
  if (params?.limit) searchParams.set("limit", String(params.limit));

  const qs = searchParams.toString();
  return fetchJSON<SecurityEvent[]>(`/security-events${qs ? `?${qs}` : ""}`);
}

export async function updateSecurityEventStatus(id: string, status: string) {
  return fetchJSON<{ message: string }>(`/security-events/${id}/status`, {
    method: "POST",
    body: JSON.stringify({ status }),
  });
}

export async function deleteSecurityEvent(id: string) {
  return fetchJSON<{ message: string }>(`/security-events/${id}`, {
    method: "DELETE",
  });
}

// ─── Alerts ───────────────────────────────────────────────────

export interface Alert {
  id: string;
  timestamp: string;
  category: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  description: string;
  affected_device_id: string | null;
  status: "active" | "acknowledged" | "resolved";
  resolved_at: string | null;
  created_at: string;
}

export async function fetchAlerts(params?: {
  category?: string;
  status?: string;
  limit?: number;
}) {
  const searchParams = new URLSearchParams();
  if (params?.category) searchParams.set("category", params.category);
  if (params?.status) searchParams.set("status", params.status);
  if (params?.limit) searchParams.set("limit", String(params.limit));

  const qs = searchParams.toString();
  return fetchJSON<Alert[]>(`/alerts${qs ? `?${qs}` : ""}`);
}

export async function acknowledgeAlert(id: string) {
  return fetchJSON<{ message: string }>(`/alerts/${id}/acknowledge`, {
    method: "POST",
  });
}

export async function resolveAlert(id: string) {
  return fetchJSON<{ message: string }>(`/alerts/${id}/resolve`, {
    method: "POST",
  });
}

export async function dismissAlert(id: string) {
  return fetchJSON<{ message: string }>(`/alerts/${id}`, {
    method: "DELETE",
  });
}

// ─── Config ───────────────────────────────────────────────────

export async function fetchConfig() {
  return fetchJSON<Record<string, string>>("/config");
}

export async function updateConfig(data: Record<string, string | number>) {
  return fetchJSON<{ message: string }>("/config", {
    method: "PUT",
    body: JSON.stringify(data),
  });
}
