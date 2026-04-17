"""
MySQL database integration for configuration, logs, alerts, and device management.
Uses PyMySQL with auto-table creation on startup.
"""
import pymysql
import pymysql.cursors
import uuid
import logging
from datetime import datetime
from .config import Config

logger = logging.getLogger(__name__)


def get_connection():
    """Create a new MySQL connection."""
    return pymysql.connect(
        host=Config.MYSQL_HOST,
        port=Config.MYSQL_PORT,
        user=Config.MYSQL_USER,
        password=Config.MYSQL_PASSWORD,
        database=Config.MYSQL_DATABASE,
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        autocommit=True,
    )


def init_tables():
    """Create database tables if they don't exist. Called once at app startup."""
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS devices (
                    id VARCHAR(50) PRIMARY KEY,
                    name VARCHAR(100) NOT NULL,
                    ip_address VARCHAR(45) NOT NULL,
                    device_type ENUM('router','access_point','switch') NOT NULL DEFAULT 'access_point',
                    location VARCHAR(200) DEFAULT '',
                    snmp_community VARCHAR(100) DEFAULT 'public',
                    snmp_version VARCHAR(5) DEFAULT '2c',
                    snmp_port INT DEFAULT 161,
                    signal_dbm INT DEFAULT 0,
                    channel INT DEFAULT 0,
                    band VARCHAR(20) DEFAULT '2.4 GHz',
                    enabled TINYINT(1) DEFAULT 1,
                    status ENUM('online','offline','warning') DEFAULT 'offline',
                    last_seen DATETIME NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """)

            cursor.execute("""
                CREATE TABLE IF NOT EXISTS security_events (
                    id VARCHAR(50) PRIMARY KEY,
                    timestamp DATETIME NOT NULL,
                    event_type VARCHAR(50) NOT NULL,
                    severity ENUM('critical','high','medium','low') NOT NULL,
                    source_ip VARCHAR(45) DEFAULT '',
                    source_mac VARCHAR(17) DEFAULT '',
                    target_device_id VARCHAR(50) NULL,
                    description TEXT,
                    status ENUM('active','investigating','resolved') DEFAULT 'active',
                    resolved_at DATETIME NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """)

            cursor.execute("""
                CREATE TABLE IF NOT EXISTS alerts (
                    id VARCHAR(50) PRIMARY KEY,
                    timestamp DATETIME NOT NULL,
                    category VARCHAR(50) NOT NULL,
                    severity ENUM('critical','high','medium','low','info') NOT NULL,
                    title VARCHAR(200) NOT NULL,
                    description TEXT,
                    affected_device_id VARCHAR(50) NULL,
                    status ENUM('active','acknowledged','resolved') DEFAULT 'active',
                    resolved_at DATETIME NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """)

            cursor.execute("""
                CREATE TABLE IF NOT EXISTS system_config (
                    config_key VARCHAR(100) PRIMARY KEY,
                    config_value TEXT NOT NULL,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """)

            cursor.execute("""
                CREATE TABLE IF NOT EXISTS activity_log (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                    action VARCHAR(100) NOT NULL,
                    details TEXT,
                    user VARCHAR(100) DEFAULT 'system'
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """)

        logger.info("MySQL tables initialized successfully")
    except Exception as e:
        logger.error(f"Failed to initialize MySQL tables: {e}")
        raise
    finally:
        conn.close()


def seed_default_devices():
    """Insert default device record if table is empty."""
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT COUNT(*) as cnt FROM devices")
            count = cursor.fetchone()["cnt"]
            if count == 0:
                targets = Config.get_snmp_target_list()
                for i, ip in enumerate(targets):
                    device_id = f"device-{i+1:03d}"
                    cursor.execute(
                        """INSERT INTO devices (id, name, ip_address, device_type, location, snmp_community, snmp_version, snmp_port, enabled)
                           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                        (
                            device_id,
                            f"Device-{ip}",
                            ip,
                            "router",
                            "Jaringan Lokal",
                            Config.SNMP_COMMUNITY,
                            Config.SNMP_VERSION,
                            Config.SNMP_PORT,
                            True,
                        ),
                    )
                logger.info(f"Seeded {len(targets)} default device(s) from SNMP_TARGETS")
    except Exception as e:
        logger.error(f"Failed to seed default devices: {e}")
    finally:
        conn.close()


def seed_default_config():
    """Insert default system configuration if table is empty."""
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT COUNT(*) as cnt FROM system_config")
            count = cursor.fetchone()["cnt"]
            if count == 0:
                defaults = {
                    "snmp_polling_interval": str(Config.SNMP_POLLING_INTERVAL),
                    "snmp_timeout": str(Config.SNMP_TIMEOUT),
                    "snmp_retries": str(Config.SNMP_RETRIES),
                    "snmp_port": str(Config.SNMP_PORT),
                    "snmp_community_default": Config.SNMP_COMMUNITY,
                    "influxdb_url": Config.INFLUXDB_URL,
                    "influxdb_bucket": Config.INFLUXDB_BUCKET,
                    "influxdb_org": Config.INFLUXDB_ORG,
                    "influxdb_retention_days": "30",
                    "influxdb_write_interval": "5",
                    "threshold_bandwidth_warn": "80",
                    "threshold_bandwidth_crit": "95",
                    "threshold_clients_warn": "40",
                    "threshold_clients_crit": "55",
                    "threshold_cpu_warn": "70",
                    "threshold_cpu_crit": "90",
                    "threshold_memory_warn": "75",
                    "threshold_memory_crit": "90",
                }
                for key, value in defaults.items():
                    cursor.execute(
                        "INSERT INTO system_config (config_key, config_value) VALUES (%s, %s)",
                        (key, value),
                    )
                logger.info("Seeded default system configuration")
    except Exception as e:
        logger.error(f"Failed to seed default config: {e}")
    finally:
        conn.close()


# ─── DEVICE CRUD ───────────────────────────────────────────────

def get_all_devices():
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM devices ORDER BY created_at")
            return cursor.fetchall()
    finally:
        conn.close()


def get_enabled_devices():
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM devices WHERE enabled = 1 ORDER BY created_at")
            return cursor.fetchall()
    finally:
        conn.close()


def get_device(device_id):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM devices WHERE id = %s", (device_id,))
            return cursor.fetchone()
    finally:
        conn.close()


def add_device(data):
    conn = get_connection()
    try:
        device_id = data.get("id", f"dev-{uuid.uuid4().hex[:8]}")
        with conn.cursor() as cursor:
            cursor.execute(
                """INSERT INTO devices (id, name, ip_address, device_type, location, snmp_community, snmp_version, snmp_port, signal_dbm, channel, band, enabled)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                (
                    device_id,
                    data.get("name", "New Device"),
                    data["ip_address"],
                    data.get("device_type", "access_point"),
                    data.get("location", ""),
                    data.get("snmp_community", Config.SNMP_COMMUNITY),
                    data.get("snmp_version", Config.SNMP_VERSION),
                    data.get("snmp_port", Config.SNMP_PORT),
                    data.get("signal_dbm", 0),
                    data.get("channel", 0),
                    data.get("band", "2.4 GHz"),
                    data.get("enabled", True),
                ),
            )
        return device_id
    finally:
        conn.close()


def update_device(device_id, data):
    conn = get_connection()
    try:
        fields = []
        values = []
        possible_fields = [
            "name", "ip_address", "device_type", "location", 
            "snmp_community", "snmp_version", "snmp_port", 
            "signal_dbm", "channel", "band", "enabled"
        ]
        for key in possible_fields:
            if key in data:
                fields.append(f"{key} = %s")
                values.append(data[key])
        if not fields:
            return False
        values.append(device_id)
        with conn.cursor() as cursor:
            cursor.execute(f"UPDATE devices SET {', '.join(fields)} WHERE id = %s", values)
            return cursor.rowcount > 0
    finally:
        conn.close()


def delete_device(device_id):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("DELETE FROM devices WHERE id = %s", (device_id,))
            return cursor.rowcount > 0
    finally:
        conn.close()


def update_device_status(device_id, status, last_seen=None):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            if last_seen:
                cursor.execute(
                    "UPDATE devices SET status = %s, last_seen = %s WHERE id = %s",
                    (status, last_seen, device_id),
                )
            else:
                cursor.execute(
                    "UPDATE devices SET status = %s WHERE id = %s",
                    (status, device_id),
                )
    finally:
        conn.close()


# ─── SECURITY EVENTS ──────────────────────────────────────────

def get_security_events(severity=None, status=None, limit=100):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            query = "SELECT * FROM security_events WHERE 1=1"
            params = []
            if severity and severity != "all":
                query += " AND severity = %s"
                params.append(severity)
            if status and status != "all":
                query += " AND status = %s"
                params.append(status)
            query += " ORDER BY timestamp DESC LIMIT %s"
            params.append(limit)
            cursor.execute(query, params)
            rows = cursor.fetchall()
            # Convert datetime to ISO string for JSON serialization
            for row in rows:
                for key in ["timestamp", "resolved_at", "created_at"]:
                    if row.get(key) and isinstance(row[key], datetime):
                        row[key] = row[key].isoformat()
            return rows
    finally:
        conn.close()


def add_security_event(data):
    conn = get_connection()
    try:
        event_id = data.get("id", f"evt-{uuid.uuid4().hex[:8]}")
        with conn.cursor() as cursor:
            cursor.execute(
                """INSERT INTO security_events (id, timestamp, event_type, severity, source_ip, source_mac, target_device_id, description, status)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                (
                    event_id,
                    data.get("timestamp", datetime.now()),
                    data["event_type"],
                    data["severity"],
                    data.get("source_ip", ""),
                    data.get("source_mac", ""),
                    data.get("target_device_id"),
                    data.get("description", ""),
                    data.get("status", "active"),
                ),
            )
        return event_id
    finally:
        conn.close()


def update_security_event_status(event_id, new_status):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            resolved_at = datetime.now() if new_status == "resolved" else None
            cursor.execute(
                "UPDATE security_events SET status = %s, resolved_at = %s WHERE id = %s",
                (new_status, resolved_at, event_id),
            )
            return cursor.rowcount > 0
    finally:
        conn.close()


def delete_security_event(event_id):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("DELETE FROM security_events WHERE id = %s", (event_id,))
            return cursor.rowcount > 0
    finally:
        conn.close()


# ─── ALERTS ────────────────────────────────────────────────────

def get_alerts(category=None, status=None, limit=100):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            query = "SELECT * FROM alerts WHERE 1=1"
            params = []
            if category and category != "all":
                query += " AND category = %s"
                params.append(category)
            if status and status != "all":
                query += " AND status = %s"
                params.append(status)
            query += " ORDER BY timestamp DESC LIMIT %s"
            params.append(limit)
            cursor.execute(query, params)
            rows = cursor.fetchall()
            for row in rows:
                for key in ["timestamp", "resolved_at", "created_at"]:
                    if row.get(key) and isinstance(row[key], datetime):
                        row[key] = row[key].isoformat()
            return rows
    finally:
        conn.close()


def add_alert(data):
    conn = get_connection()
    try:
        alert_id = data.get("id", f"alrt-{uuid.uuid4().hex[:8]}")
        with conn.cursor() as cursor:
            # Check for duplicate active alert with same title + device
            cursor.execute(
                "SELECT id FROM alerts WHERE title = %s AND affected_device_id = %s AND status != 'resolved' LIMIT 1",
                (data.get("title", ""), data.get("affected_device_id")),
            )
            if cursor.fetchone():
                return None  # Duplicate alert exists
            cursor.execute(
                """INSERT INTO alerts (id, timestamp, category, severity, title, description, affected_device_id, status)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
                (
                    alert_id,
                    data.get("timestamp", datetime.now()),
                    data.get("category", "system"),
                    data.get("severity", "medium"),
                    data["title"],
                    data.get("description", ""),
                    data.get("affected_device_id"),
                    data.get("status", "active"),
                ),
            )
        return alert_id
    finally:
        conn.close()


def acknowledge_alert(alert_id):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "UPDATE alerts SET status = 'acknowledged' WHERE id = %s AND status = 'active'",
                (alert_id,),
            )
            return cursor.rowcount > 0
    finally:
        conn.close()


def resolve_alert(alert_id):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "UPDATE alerts SET status = 'resolved', resolved_at = %s WHERE id = %s AND status != 'resolved'",
                (datetime.now(), alert_id),
            )
            return cursor.rowcount > 0
    finally:
        conn.close()


def delete_alert(alert_id):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("DELETE FROM alerts WHERE id = %s", (alert_id,))
            return cursor.rowcount > 0
    finally:
        conn.close()


# ─── SYSTEM CONFIG ─────────────────────────────────────────────

def get_all_config():
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT config_key, config_value FROM system_config")
            rows = cursor.fetchall()
            return {row["config_key"]: row["config_value"] for row in rows}
    finally:
        conn.close()


def update_config(data: dict):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            for key, value in data.items():
                cursor.execute(
                    """INSERT INTO system_config (config_key, config_value) VALUES (%s, %s)
                       ON DUPLICATE KEY UPDATE config_value = %s""",
                    (key, str(value), str(value)),
                )
    finally:
        conn.close()


# ─── ACTIVITY LOG ──────────────────────────────────────────────

def log_activity(action, details="", user="system"):
    conn = get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "INSERT INTO activity_log (action, details, user) VALUES (%s, %s, %s)",
                (action, details, user),
            )
    except Exception as e:
        logger.error(f"Failed to log activity: {e}")
    finally:
        conn.close()
