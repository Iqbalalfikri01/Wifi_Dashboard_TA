"""
School WiFi Monitoring Backend — Flask Application.
Serves REST API endpoints, runs background SNMP polling,
stores metrics in InfluxDB, config/logs in MySQL,
and exposes Prometheus metrics at /metrics.
"""
import time
import threading
import logging
from datetime import datetime

from flask import Flask, request, jsonify
from flask_cors import CORS
from prometheus_client import make_wsgi_app
from werkzeug.middleware.dispatcher import DispatcherMiddleware

from .config import Config
from .database import write_metric, query_history, check_health as influx_health
from .mysql_db import (
    init_tables,
    seed_default_devices,
    seed_default_config,
    get_all_devices,
    get_enabled_devices,
    get_device,
    add_device,
    update_device,
    delete_device,
    update_device_status,
    get_security_events,
    add_security_event,
    update_security_event_status,
    delete_security_event,
    get_alerts,
    add_alert,
    acknowledge_alert,
    resolve_alert,
    delete_alert,
    get_all_config,
    update_config,
    log_activity,
)
from .snmp_collector import SNMPCollector
from .prometheus_metrics import (
    update_device_metrics,
    mark_device_down,
    remove_device_metrics,
    snmp_poll_duration,
    snmp_poll_errors,
)

# ─── Logging setup ─────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("wifi-monitor")

# ─── Flask App ─────────────────────────────────────────────────
app = Flask(__name__)
CORS(app, resources={r"/api/*": {"origins": "*"}})

# Mount Prometheus /metrics endpoint
app.wsgi_app = DispatcherMiddleware(app.wsgi_app, {
    "/metrics": make_wsgi_app(),
})

# ─── Shared State ──────────────────────────────────────────────
# Latest metrics from SNMP polling (device_id → stats dict)
latest_metrics = {}
latest_metrics_lock = threading.Lock()

# SNMP collector instance
collector = SNMPCollector()


def _remove_device_runtime_state(device_id: str):
    """Remove deleted device data from in-memory and Prometheus state."""
    with latest_metrics_lock:
        latest_metrics.pop(device_id, None)
    remove_device_metrics(device_id)


def _prune_deleted_device_state(active_device_ids):
    """Drop stale runtime state for devices that are no longer configured."""
    with latest_metrics_lock:
        stale_ids = [device_id for device_id in latest_metrics if device_id not in active_device_ids]
        for device_id in stale_ids:
            latest_metrics.pop(device_id, None)

    for device_id in stale_ids:
        remove_device_metrics(device_id)
        logger.info(f"Removed stale runtime metrics for deleted device {device_id}")


# ─── Background SNMP Polling Loop ─────────────────────────────

def snmp_polling_loop():
    """
    Background thread: periodically poll all enabled devices via SNMP,
    write metrics to InfluxDB, update Prometheus gauges, and auto-generate alerts.
    """
    logger.info(f"SNMP polling thread started (interval: {Config.SNMP_POLLING_INTERVAL}s)")

    while True:
        try:
            # Try fetching devices from MySQL; fall back to Config if MySQL is down
            try:
                devices = get_enabled_devices()
            except Exception:
                # MySQL unavailable — build device list from SNMP_TARGETS in .env
                targets = Config.get_snmp_target_list()
                devices = [
                    {
                        "id": f"device-{i+1:03d}",
                        "name": f"Device-{ip}",
                        "ip_address": ip,
                        "snmp_community": Config.SNMP_COMMUNITY,
                        "snmp_port": Config.SNMP_PORT,
                        "enabled": True,
                    }
                    for i, ip in enumerate(targets)
                ]
                logger.debug(f"MySQL unavailable — using {len(devices)} device(s) from SNMP_TARGETS")

            _prune_deleted_device_state({device["id"] for device in devices})

            if not devices:
                logger.debug("No enabled devices to poll")
                time.sleep(Config.SNMP_POLLING_INTERVAL)
                continue

            for device in devices:
                device_id = device["id"]
                poll_start = time.time()

                try:
                    stats = collector.poll_device(device)
                    poll_elapsed = time.time() - poll_start
                    snmp_poll_duration.labels(device_id=device_id).observe(poll_elapsed)

                    if stats:
                        # Update shared state
                        with latest_metrics_lock:
                            latest_metrics[device_id] = stats

                        # Mark device online in MySQL (skip if MySQL down)
                        try:
                            update_device_status(device_id, "online", datetime.now())
                        except Exception:
                            pass

                        # Write to InfluxDB
                        write_metric(
                            "network_stats",
                            tags={"device_id": device_id},
                            fields={
                                "bandwidth_in_mbps": stats["bandwidth_in_mbps"],
                                "bandwidth_out_mbps": stats["bandwidth_out_mbps"],
                                "active_clients": stats["active_clients"],
                                "cpu_usage_percent": stats["cpu_usage_percent"],
                                "memory_usage_percent": stats["memory_usage_percent"],
                                "uptime_seconds": stats.get("uptime_seconds", 0),
                            },
                        )

                        # Update Prometheus gauges
                        update_device_metrics(device_id, stats)

                        # Check thresholds and generate alerts
                        try:
                            _check_thresholds(device, stats)
                        except Exception:
                            pass

                    else:
                        # Device unreachable
                        try:
                            update_device_status(device_id, "offline")
                        except Exception:
                            pass
                        mark_device_down(device_id)

                        # Generate device offline alert (skip if MySQL down)
                        try:
                            add_alert({
                                "category": "device",
                                "severity": "high",
                                "title": f"AP Offline: {device.get('name', device_id)}",
                                "description": (
                                    f"Perangkat {device.get('name', device_id)} ({device['ip_address']}) "
                                    f"tidak merespons poll SNMP. Periksa koneksi dan power."
                                ),
                                "affected_device_id": device_id,
                            })
                        except Exception:
                            pass

                except Exception as e:
                    logger.error(f"Error polling device {device_id}: {e}")
                    snmp_poll_errors.labels(device_id=device_id).inc()
                    mark_device_down(device_id)
                    update_device_status(device_id, "offline")

        except Exception as e:
            logger.error(f"SNMP polling loop error: {e}")

        time.sleep(Config.SNMP_POLLING_INTERVAL)


def _check_thresholds(device, stats):
    """Check metric values against configured thresholds and generate alerts."""
    try:
        config = get_all_config()
        device_id = device["id"]
        device_name = device.get("name", device_id)

        # CPU threshold check
        cpu = stats.get("cpu_usage_percent", 0)
        cpu_crit = float(config.get("threshold_cpu_crit", 90))
        cpu_warn = float(config.get("threshold_cpu_warn", 70))

        if cpu >= cpu_crit:
            add_alert({
                "category": "performance",
                "severity": "critical",
                "title": f"CPU Critical: {device_name}",
                "description": f"CPU usage mencapai {cpu}% (threshold critical: {cpu_crit}%). Periksa proses aktif.",
                "affected_device_id": device_id,
            })
        elif cpu >= cpu_warn:
            add_alert({
                "category": "performance",
                "severity": "medium",
                "title": f"CPU Tinggi: {device_name}",
                "description": f"CPU usage mencapai {cpu}% (threshold warning: {cpu_warn}%).",
                "affected_device_id": device_id,
            })

        # Memory threshold check
        mem = stats.get("memory_usage_percent", 0)
        mem_crit = float(config.get("threshold_memory_crit", 90))
        mem_warn = float(config.get("threshold_memory_warn", 75))

        if mem >= mem_crit:
            add_alert({
                "category": "performance",
                "severity": "critical",
                "title": f"Memory Critical: {device_name}",
                "description": f"Memory usage mencapai {mem}% (threshold critical: {mem_crit}%).",
                "affected_device_id": device_id,
            })
        elif mem >= mem_warn:
            add_alert({
                "category": "performance",
                "severity": "medium",
                "title": f"Memory Tinggi: {device_name}",
                "description": f"Memory usage mencapai {mem}% (threshold warning: {mem_warn}%).",
                "affected_device_id": device_id,
            })

    except Exception as e:
        logger.debug(f"Threshold check error: {e}")


# ─── API Routes ────────────────────────────────────────────────

@app.route("/api/health")
def health_check():
    """System health endpoint."""
    influx = influx_health()
    mysql_ok = True
    try:
        get_all_config()
    except Exception:
        mysql_ok = False

    return jsonify({
        "status": "ok",
        "timestamp": time.time(),
        "services": {
            "influxdb": influx,
            "mysql": {"status": "connected" if mysql_ok else "disconnected"},
            "snmp_polling": {"status": "running", "interval": Config.SNMP_POLLING_INTERVAL},
        },
    })


@app.route("/api/system/health")
def system_health():
    """Detailed system health for the dashboard UI."""
    influx = influx_health()
    mysql_ok = True
    try:
        get_all_config()
    except Exception:
        mysql_ok = False

    devices = []
    try:
        devices = get_all_devices()
    except Exception:
        pass

    online = sum(1 for d in devices if d.get("status") == "online")
    offline = sum(1 for d in devices if d.get("status") == "offline")
    warning = sum(1 for d in devices if d.get("status") == "warning")

    # Count active alerts and security events
    active_alerts = 0
    active_security = 0
    try:
        all_alerts = get_alerts(status="active")
        active_alerts = len(all_alerts)
    except Exception:
        pass
    try:
        all_events = get_security_events(status="active")
        active_security = len(all_events)
    except Exception:
        pass

    return jsonify({
        "influxdb": influx,
        "mysql": {"status": "connected" if mysql_ok else "disconnected"},
        "snmp": {"status": "running", "interval": Config.SNMP_POLLING_INTERVAL},
        "devices": {
            "total": len(devices),
            "online": online,
            "offline": offline,
            "warning": warning,
        },
        "active_alerts": active_alerts,
        "active_security_events": active_security,
    })


# ─── Metrics Endpoints ────────────────────────────────────────

@app.route("/api/metrics/current")
def get_current_metrics():
    """Get the latest SNMP-collected metrics for all devices."""
    with latest_metrics_lock:
        # Return the aggregate (first device or combined)
        if not latest_metrics:
            return jsonify(None)

        # If single device, return it directly for backward compatibility
        if len(latest_metrics) == 1:
            return jsonify(list(latest_metrics.values())[0])

        # Multiple devices — return all
        return jsonify(latest_metrics)


@app.route("/api/metrics/history")
def get_metrics_history():
    """Get historical metrics from InfluxDB."""
    hours = request.args.get("hours", 1, type=int)
    data = query_history(hours)
    return jsonify(data)


# ─── Device Endpoints ─────────────────────────────────────────

@app.route("/api/devices", methods=["GET"])
def list_devices():
    """Get all monitored devices."""
    try:
        devices = get_all_devices()
    except Exception as e:
        logger.warning(f"MySQL unavailable for /api/devices: {e}")
        return jsonify([])
    # Enrich with latest metrics
    with latest_metrics_lock:
        for device in devices:
            metrics = latest_metrics.get(device["id"])
            if metrics:
                device["latest_metrics"] = metrics
            # Convert datetime fields
            for key in ["last_seen", "created_at", "updated_at"]:
                if device.get(key) and isinstance(device[key], datetime):
                    device[key] = device[key].isoformat()
    return jsonify(devices)


@app.route("/api/devices", methods=["POST"])
def create_device():
    """Add a new device to monitor."""
    data = request.get_json()
    if not data or "ip_address" not in data:
        return jsonify({"error": "ip_address is required"}), 400
    try:
        device_id = add_device(data)
        log_activity("device_added", f"Added device {data.get('name', device_id)} ({data['ip_address']})")
        return jsonify({"id": device_id, "message": "Device added successfully"}), 201
    except Exception as e:
        logger.warning(f"MySQL unavailable for POST /api/devices: {e}")
        return jsonify({"error": "Database tidak tersedia. Pastikan MySQL sudah jalan."}), 503


@app.route("/api/devices/<device_id>", methods=["PUT"])
def modify_device(device_id):
    """Update a device configuration."""
    data = request.get_json()
    if not data:
        return jsonify({"error": "No data provided"}), 400
    try:
        success = update_device(device_id, data)
        if success:
            log_activity("device_updated", f"Updated device {device_id}")
            return jsonify({"message": "Device updated"})
        return jsonify({"error": "Device not found"}), 404
    except Exception as e:
        logger.warning(f"MySQL unavailable for PUT /api/devices: {e}")
        return jsonify({"error": "Database tidak tersedia"}), 503


@app.route("/api/devices/<device_id>", methods=["DELETE"])
def remove_device(device_id):
    """Remove a device from monitoring."""
    try:
        success = delete_device(device_id)
        if success:
            _remove_device_runtime_state(device_id)
            log_activity("device_deleted", f"Deleted device {device_id}")
            return jsonify({"message": "Device deleted"})
        return jsonify({"error": "Device not found"}), 404
    except Exception as e:
        logger.warning(f"MySQL unavailable for DELETE /api/devices: {e}")
        return jsonify({"error": "Database tidak tersedia"}), 503


# ─── Security Event Endpoints ─────────────────────────────────

@app.route("/api/security-events", methods=["GET"])
def list_security_events():
    """Get security events with optional filters."""
    severity = request.args.get("severity")
    status = request.args.get("status")
    limit = request.args.get("limit", 100, type=int)
    try:
        events = get_security_events(severity=severity, status=status, limit=limit)
        return jsonify(events)
    except Exception as e:
        logger.warning(f"MySQL unavailable for /api/security-events: {e}")
        return jsonify([])


@app.route("/api/security-events", methods=["POST"])
def create_security_event():
    """Manually create a security event."""
    data = request.get_json()
    if not data or "event_type" not in data or "severity" not in data:
        return jsonify({"error": "event_type and severity are required"}), 400
    try:
        event_id = add_security_event(data)
        return jsonify({"id": event_id, "message": "Security event created"}), 201
    except Exception as e:
        logger.warning(f"MySQL unavailable for POST /api/security-events: {e}")
        return jsonify({"error": "Database tidak tersedia"}), 503


@app.route("/api/security-events/<event_id>/status", methods=["POST"])
def change_event_status(event_id):
    """Update a security event status (active → investigating → resolved)."""
    data = request.get_json()
    new_status = data.get("status") if data else None
    if new_status not in ("active", "investigating", "resolved"):
        return jsonify({"error": "Invalid status"}), 400
    try:
        success = update_security_event_status(event_id, new_status)
        if success:
            log_activity("security_event_updated", f"Event {event_id} → {new_status}")
            return jsonify({"message": f"Event status updated to {new_status}"})
        return jsonify({"error": "Event not found"}), 404
    except Exception as e:
        logger.warning(f"MySQL unavailable for event status update: {e}")
        return jsonify({"error": "Database tidak tersedia"}), 503


@app.route("/api/security-events/<event_id>", methods=["DELETE"])
def remove_security_event(event_id):
    """Delete (ignore) a security event."""
    try:
        success = delete_security_event(event_id)
        if success:
            log_activity("security_event_deleted", f"Deleted security event {event_id}")
            return jsonify({"message": "Event deleted"})
        return jsonify({"error": "Event not found"}), 404
    except Exception as e:
        logger.warning(f"MySQL unavailable for DELETE /api/security-events: {e}")
        return jsonify({"error": "Database tidak tersedia"}), 503


# ─── Alert Endpoints ──────────────────────────────────────────

@app.route("/api/alerts", methods=["GET"])
def list_alerts():
    """Get all alerts with optional filters."""
    category = request.args.get("category")
    status = request.args.get("status")
    limit = request.args.get("limit", 100, type=int)
    try:
        alerts = get_alerts(category=category, status=status, limit=limit)
        return jsonify(alerts)
    except Exception as e:
        logger.warning(f"MySQL unavailable for /api/alerts: {e}")
        return jsonify([])


@app.route("/api/alerts/<alert_id>/acknowledge", methods=["POST"])
def ack_alert(alert_id):
    """Acknowledge an active alert."""
    try:
        success = acknowledge_alert(alert_id)
        if success:
            log_activity("alert_acknowledged", f"Alert {alert_id} acknowledged")
            return jsonify({"message": "Alert acknowledged"})
        return jsonify({"error": "Alert not found or already acknowledged"}), 404
    except Exception as e:
        logger.warning(f"MySQL unavailable for alert acknowledge: {e}")
        return jsonify({"error": "Database tidak tersedia"}), 503


@app.route("/api/alerts/<alert_id>/resolve", methods=["POST"])
def res_alert(alert_id):
    """Resolve an alert."""
    try:
        success = resolve_alert(alert_id)
        if success:
            log_activity("alert_resolved", f"Alert {alert_id} resolved")
            return jsonify({"message": "Alert resolved"})
        return jsonify({"error": "Alert not found or already resolved"}), 404
    except Exception as e:
        logger.warning(f"MySQL unavailable for alert resolve: {e}")
        return jsonify({"error": "Database tidak tersedia"}), 503


@app.route("/api/alerts/<alert_id>", methods=["DELETE"])
def dismiss_alert(alert_id):
    """Dismiss (delete) an alert."""
    try:
        success = delete_alert(alert_id)
        if success:
            log_activity("alert_dismissed", f"Alert {alert_id} dismissed")
            return jsonify({"message": "Alert dismissed"})
        return jsonify({"error": "Alert not found"}), 404
    except Exception as e:
        logger.warning(f"MySQL unavailable for alert dismiss: {e}")
        return jsonify({"error": "Database tidak tersedia"}), 503


# ─── Config Endpoints ─────────────────────────────────────────

@app.route("/api/config", methods=["GET"])
def get_config():
    """Get all system configuration."""
    try:
        config = get_all_config()
        return jsonify(config)
    except Exception as e:
        logger.warning(f"MySQL unavailable for /api/config: {e}")
        return jsonify({})


@app.route("/api/config", methods=["PUT"])
def set_config():
    """Update system configuration."""
    data = request.get_json()
    if not data:
        return jsonify({"error": "No data provided"}), 400
    try:
        update_config(data)
        log_activity("config_updated", f"Updated config keys: {list(data.keys())}")
        return jsonify({"message": "Configuration updated"})
    except Exception as e:
        logger.warning(f"MySQL unavailable for PUT /api/config: {e}")
        return jsonify({"error": "Database tidak tersedia"}), 503


# ─── Application Startup ──────────────────────────────────────

def initialize():
    """Initialize database tables, seed defaults, and start polling thread."""
    logger.info("=" * 60)
    logger.info("  School WiFi Monitoring Dashboard — Backend")
    logger.info("  Framework: Flask")
    logger.info(f"  SNMP Targets: {Config.SNMP_TARGETS}")
    logger.info(f"  InfluxDB: {Config.INFLUXDB_URL}")
    logger.info(f"  MySQL: {Config.MYSQL_HOST}:{Config.MYSQL_PORT}/{Config.MYSQL_DATABASE}")
    logger.info("=" * 60)

    # Initialize MySQL tables
    try:
        init_tables()
        seed_default_devices()
        seed_default_config()
        logger.info("MySQL initialized successfully")
    except Exception as e:
        logger.error(f"MySQL initialization failed: {e}")
        logger.error("Make sure MySQL is running: docker-compose up -d mysql")

    # Start background SNMP polling thread
    polling_thread = threading.Thread(target=snmp_polling_loop, daemon=True)
    polling_thread.start()
    logger.info("SNMP polling thread started")


# Initialize on import (when running via `python -m backend.main`)
initialize()

if __name__ == "__main__":
    app.run(
        host=Config.FLASK_HOST,
        port=Config.FLASK_PORT,
        debug=Config.FLASK_DEBUG,
        use_reloader=False,  # Disable reloader to prevent duplicate polling threads
    )
