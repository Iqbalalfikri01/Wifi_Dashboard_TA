"""
InfluxDB integration for time-series network metrics.
Handles writing SNMP-collected data and querying historical metrics.
"""
import logging
from influxdb_client import InfluxDBClient, Point, WritePrecision
from influxdb_client.client.write_api import SYNCHRONOUS
from .config import Config

logger = logging.getLogger(__name__)

# InfluxDB client (initialized once at module load)
_client = None
_write_api = None


def _get_client():
    """Lazy-initialize the InfluxDB client."""
    global _client, _write_api
    if _client is None:
        try:
            _client = InfluxDBClient(
                url=Config.INFLUXDB_URL,
                token=Config.INFLUXDB_TOKEN,
                org=Config.INFLUXDB_ORG,
            )
            _write_api = _client.write_api(write_options=SYNCHRONOUS)
            # Test connection
            health = _client.health()
            logger.info(f"Connected to InfluxDB at {Config.INFLUXDB_URL} (status: {health.status})")
        except Exception as e:
            logger.error(f"Failed to connect to InfluxDB: {e}")
            _client = None
            _write_api = None
    return _client, _write_api


def write_metric(measurement, tags, fields):
    """
    Write a single data point to InfluxDB.

    Args:
        measurement: Measurement name (e.g., "network_stats")
        tags: Dict of tag key-value pairs (e.g., {"device_id": "router-1"})
        fields: Dict of field key-value pairs (e.g., {"bandwidth_in_mbps": 120.5})
    """
    client, write_api = _get_client()
    if not write_api:
        logger.warning("InfluxDB not available — skipping metric write")
        return False

    try:
        point = Point(measurement)
        for key, value in tags.items():
            point.tag(key, value)
        for key, value in fields.items():
            point.field(key, float(value) if isinstance(value, (int, float)) else value)

        write_api.write(bucket=Config.INFLUXDB_BUCKET, record=point)
        return True
    except Exception as e:
        logger.error(f"InfluxDB write error: {e}")
        return False


def query_history(hours=1):
    """
    Query historical metrics from InfluxDB.

    Args:
        hours: Number of hours to look back.

    Returns:
        List of dicts with metric data.
    """
    client, _ = _get_client()
    if not client:
        logger.warning("InfluxDB not available — returning empty history")
        return []

    try:
        query_api = client.query_api()
        query = f'''
        from(bucket: "{Config.INFLUXDB_BUCKET}")
          |> range(start: -{hours}h)
          |> filter(fn: (r) => r["_measurement"] == "network_stats")
          |> pivot(rowKey:["_time"], columnKey: ["_field"], valueColumn: "_value")
          |> sort(columns: ["_time"])
        '''
        result = query_api.query(org=Config.INFLUXDB_ORG, query=query)

        data = []
        for table in result:
            for record in table.records:
                entry = {
                    "timestamp": record.get_time().timestamp(),
                    "device_id": record.values.get("device_id", ""),
                }
                # Extract all pivoted fields
                for key in ["bandwidth_in_mbps", "bandwidth_out_mbps", "active_clients",
                            "cpu_usage_percent", "memory_usage_percent", "uptime_seconds"]:
                    if key in record.values:
                        entry[key] = record.values[key]
                data.append(entry)
        return data
    except Exception as e:
        logger.error(f"InfluxDB query error: {e}")
        return []


def check_health():
    """Check InfluxDB connection health."""
    client, _ = _get_client()
    if not client:
        return {"status": "disconnected", "url": Config.INFLUXDB_URL}
    try:
        health = client.health()
        return {
            "status": health.status,
            "url": Config.INFLUXDB_URL,
            "org": Config.INFLUXDB_ORG,
            "bucket": Config.INFLUXDB_BUCKET,
        }
    except Exception as e:
        return {"status": "error", "url": Config.INFLUXDB_URL, "error": str(e)}
