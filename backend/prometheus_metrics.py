"""
Prometheus metrics exposure for the WiFi monitoring backend.
Metrics are updated by the SNMP polling loop and exposed via /metrics endpoint.
"""
from prometheus_client import Gauge, Counter, Histogram, Info

# ─── Gauges (current values, per device) ──────────────────────

wifi_bandwidth_in = Gauge(
    "wifi_bandwidth_in_mbps",
    "Inbound bandwidth in Mbps",
    ["device_id"],
)

wifi_bandwidth_out = Gauge(
    "wifi_bandwidth_out_mbps",
    "Outbound bandwidth in Mbps",
    ["device_id"],
)

wifi_active_clients = Gauge(
    "wifi_active_clients",
    "Number of active WiFi clients",
    ["device_id"],
)

wifi_cpu_usage = Gauge(
    "wifi_cpu_usage_percent",
    "CPU usage percentage",
    ["device_id"],
)

wifi_memory_usage = Gauge(
    "wifi_memory_usage_percent",
    "Memory usage percentage",
    ["device_id"],
)

wifi_device_up = Gauge(
    "wifi_device_up",
    "Device online status (1=online, 0=offline)",
    ["device_id"],
)

wifi_uptime = Gauge(
    "wifi_device_uptime_seconds",
    "Device uptime in seconds",
    ["device_id"],
)

# ─── Counters ─────────────────────────────────────────────────

snmp_poll_errors = Counter(
    "wifi_snmp_poll_errors_total",
    "Total SNMP polling errors",
    ["device_id"],
)

security_events_total = Counter(
    "wifi_security_events_total",
    "Total security events detected",
    ["severity"],
)

alerts_total = Counter(
    "wifi_alerts_total",
    "Total alerts generated",
    ["severity"],
)

# ─── Histogram ────────────────────────────────────────────────

snmp_poll_duration = Histogram(
    "wifi_snmp_poll_duration_seconds",
    "Time spent polling a single device via SNMP",
    ["device_id"],
    buckets=[0.5, 1.0, 2.0, 5.0, 10.0, 30.0],
)

# ─── Info ─────────────────────────────────────────────────────

app_info = Info(
    "wifi_monitoring_app",
    "Application metadata",
)
app_info.info({
    "app_name": "School WiFi Monitoring Dashboard",
    "version": "2.0",
    "framework": "Flask",
})


def update_device_metrics(device_id: str, stats: dict):
    """
    Update all Prometheus gauges for a device after a successful SNMP poll.

    Args:
        device_id: The device identifier.
        stats: Dict with keys matching the SNMP collector output.
    """
    wifi_bandwidth_in.labels(device_id=device_id).set(stats.get("bandwidth_in_mbps", 0))
    wifi_bandwidth_out.labels(device_id=device_id).set(stats.get("bandwidth_out_mbps", 0))
    wifi_active_clients.labels(device_id=device_id).set(stats.get("active_clients", 0))
    wifi_cpu_usage.labels(device_id=device_id).set(stats.get("cpu_usage_percent", 0))
    wifi_memory_usage.labels(device_id=device_id).set(stats.get("memory_usage_percent", 0))
    wifi_device_up.labels(device_id=device_id).set(1)
    wifi_uptime.labels(device_id=device_id).set(stats.get("uptime_seconds", 0))


def mark_device_down(device_id: str):
    """Mark a device as offline in Prometheus metrics."""
    wifi_device_up.labels(device_id=device_id).set(0)
    snmp_poll_errors.labels(device_id=device_id).inc()


def remove_device_metrics(device_id: str):
    """Remove a device's Prometheus label sets after it is deleted."""
    metrics = (
        wifi_bandwidth_in,
        wifi_bandwidth_out,
        wifi_active_clients,
        wifi_cpu_usage,
        wifi_memory_usage,
        wifi_device_up,
        wifi_uptime,
        snmp_poll_errors,
        snmp_poll_duration,
    )

    for metric in metrics:
        try:
            metric.remove(device_id)
        except Exception:
            pass
