"""
Centralized configuration loaded from environment variables.
All modules import config from here to ensure consistency.
"""
import os
from dotenv import load_dotenv

# Load .env from project root
load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '.env'))


class Config:
    """Application configuration from environment variables."""

    # --- Flask ---
    FLASK_HOST = os.getenv("FLASK_HOST", "0.0.0.0")
    FLASK_PORT = int(os.getenv("FLASK_PORT", "8000"))
    FLASK_DEBUG = os.getenv("FLASK_DEBUG", "true").lower() == "true"

    # --- InfluxDB ---
    INFLUXDB_URL = os.getenv("INFLUXDB_URL", "http://localhost:8086")
    INFLUXDB_TOKEN = os.getenv("INFLUXDB_TOKEN", "super-secret-token")
    INFLUXDB_ORG = os.getenv("INFLUXDB_ORG", "school")
    INFLUXDB_BUCKET = os.getenv("INFLUXDB_BUCKET", "wifi_metrics")

    # --- MySQL ---
    MYSQL_HOST = os.getenv("MYSQL_HOST", "localhost")
    MYSQL_PORT = int(os.getenv("MYSQL_PORT", "3306"))
    MYSQL_USER = os.getenv("MYSQL_USER", "wifiuser")
    MYSQL_PASSWORD = os.getenv("MYSQL_PASSWORD", "wifipass123")
    MYSQL_DATABASE = os.getenv("MYSQL_DATABASE", "wifi_monitoring")

    # --- SNMP ---
    SNMP_COMMUNITY = os.getenv("SNMP_COMMUNITY", "public")
    SNMP_VERSION = os.getenv("SNMP_VERSION", "2c")
    SNMP_PORT = int(os.getenv("SNMP_PORT", "161"))
    SNMP_TIMEOUT = int(os.getenv("SNMP_TIMEOUT", "3"))
    SNMP_RETRIES = int(os.getenv("SNMP_RETRIES", "2"))
    SNMP_POLLING_INTERVAL = int(os.getenv("SNMP_POLLING_INTERVAL", "10"))

    # Comma-separated list of target IPs to poll
    SNMP_TARGETS = os.getenv("SNMP_TARGETS", "192.168.110.127")

    @classmethod
    def get_snmp_target_list(cls):
        """Parse SNMP_TARGETS into a list of IP strings."""
        return [ip.strip() for ip in cls.SNMP_TARGETS.split(",") if ip.strip()]
