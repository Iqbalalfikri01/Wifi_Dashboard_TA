"""
Real SNMP collector using pysnmp-lextudio v6 (async API).
Polls network devices via SNMPv2c for bandwidth, CPU, memory, uptime,
and connected client count using standard MIB OIDs.

Since Flask is synchronous, we use a dedicated asyncio event loop
in the background polling thread to run SNMP coroutines.
"""
import asyncio
import time
import logging
from typing import Dict, Any, Optional, List, Tuple

from pysnmp.hlapi.asyncio import (
    getCmd,
    nextCmd,
    SnmpEngine,
    CommunityData,
    UdpTransportTarget,
    ContextData,
    ObjectType,
    ObjectIdentity,
)

from .config import Config

logger = logging.getLogger(__name__)

# ─── Standard MIB OIDs (vendor-agnostic) ──────────────────────
OIDS = {
    "sysDescr":    "1.3.6.1.2.1.1.1.0",
    "sysUpTime":   "1.3.6.1.2.1.1.3.0",      # TimeTicks (hundredths of seconds)
    "sysName":     "1.3.6.1.2.1.1.5.0",
    "ifNumber":    "1.3.6.1.2.1.2.1.0",       # Number of interfaces
}

# Per-interface OIDs (walk subtree)
IF_OIDS = {
    "ifDescr":      "1.3.6.1.2.1.2.2.1.2",
    "ifInOctets":   "1.3.6.1.2.1.2.2.1.10",   # 32-bit counter, bytes in
    "ifOutOctets":  "1.3.6.1.2.1.2.2.1.16",   # 32-bit counter, bytes out
    "ifOperStatus": "1.3.6.1.2.1.2.2.1.8",    # 1=up, 2=down
}

# 64-bit counter variants (IF-MIB)
IF_HC_OIDS = {
    "ifHCInOctets":  "1.3.6.1.2.1.31.1.1.1.6",
    "ifHCOutOctets": "1.3.6.1.2.1.31.1.1.1.10",
}

# HOST-RESOURCES-MIB for CPU and memory
HR_OIDS = {
    "hrProcessorLoad": "1.3.6.1.2.1.25.3.3.1.2",   # CPU usage per processor
    "hrStorageDescr":  "1.3.6.1.2.1.25.2.3.1.3",
    "hrStorageUnits":  "1.3.6.1.2.1.25.2.3.1.4",
    "hrStorageSize":   "1.3.6.1.2.1.25.2.3.1.5",
    "hrStorageUsed":   "1.3.6.1.2.1.25.2.3.1.6",
}

# ARP table for counting connected clients
ARP_OID = "1.3.6.1.2.1.4.22.1.2"  # ipNetToMediaPhysAddress

# Windows exposes many pseudo and virtual adapters over SNMP.
# Prefer "real" active interfaces for bandwidth totals when possible.
IGNORED_INTERFACE_HINTS = (
    "loopback",
    "teredo",
    "isatap",
    "tunnel",
    "pseudo",
    "wan miniport",
    "virtual",
    "hyper-v",
    "vmware",
    "virtualbox",
    "bluetooth",
    "npcap",
    "wsl",
    "lightweight filter",
    "filter driver",
    "packet scheduler",
    "native wifi filter",
    "wfp native",
    "wfp 802.3",
    "mac layer",
)


class SNMPCollector:
    """
    Collects real network metrics from SNMP-enabled devices.
    Uses pysnmp-lextudio v6 async API with a dedicated event loop.
    Tracks counter deltas between polls for bandwidth calculation.
    """

    def __init__(self):
        self._engine = SnmpEngine()
        # Store previous counter values for delta calculation
        # Format: { "device_ip": { "ifInOctets.1": (timestamp, value), ... } }
        self._prev_counters: Dict[str, Dict[str, tuple]] = {}
        # Dedicated event loop for async SNMP calls (used from the sync polling thread)
        self._loop: Optional[asyncio.AbstractEventLoop] = None

    def _get_loop(self) -> asyncio.AbstractEventLoop:
        """Get or create the dedicated event loop for SNMP operations."""
        if self._loop is None or self._loop.is_closed():
            self._loop = asyncio.new_event_loop()
        return self._loop

    @staticmethod
    def _oid_is_in_subtree(base_oid: str, candidate_oid: str) -> bool:
        """Check whether an OID belongs to a subtree."""
        return candidate_oid == base_oid or candidate_oid.startswith(f"{base_oid}.")

    @staticmethod
    def _oid_suffix(base_oid: str, candidate_oid: str) -> str:
        """Return the index portion of an SNMP table OID."""
        prefix = f"{base_oid}."
        if candidate_oid.startswith(prefix):
            return candidate_oid[len(prefix):]
        return ""

    @staticmethod
    def _normalize_snmp_text(value: Any) -> str:
        """Trim null bytes that are common in Windows SNMP string values."""
        return str(value).replace("\x00", "").strip()

    @staticmethod
    def _identity(value: Any) -> Any:
        """Return raw SNMP values unchanged."""
        return value

    def _build_oid_map(self, base_oid: str, results: List[Tuple[str, Any]], cast=str) -> Dict[str, Any]:
        """Build an index-to-value map from walked table results."""
        mapped = {}
        for oid_str, value in results:
            index = self._oid_suffix(base_oid, oid_str)
            if not index:
                continue
            try:
                mapped[index] = cast(value)
            except (ValueError, TypeError):
                continue
        return mapped

    def _select_bandwidth_indexes(
        self,
        indexes: List[str],
        descr_by_index: Dict[str, str],
        status_by_index: Dict[str, int],
    ) -> List[str]:
        """Prefer active non-virtual interfaces for bandwidth totals."""
        if not indexes:
            return []

        up_indexes = [index for index in indexes if status_by_index.get(index) == 1]
        candidate_indexes = up_indexes or indexes

        preferred_indexes = []
        for index in candidate_indexes:
            description = descr_by_index.get(index, "").lower()
            if not any(hint in description for hint in IGNORED_INTERFACE_HINTS):
                preferred_indexes.append(index)

        return preferred_indexes or candidate_indexes

    def _normalize_client_ip(self, value: Any) -> Optional[str]:
        """Normalize an SNMP IP value into a JSON-safe string."""
        if value is None:
            return None

        if hasattr(value, "prettyPrint"):
            ip_str = value.prettyPrint()
        else:
            ip_str = str(value)

        ip_str = self._normalize_snmp_text(ip_str)
        return ip_str or None

    def _normalize_client_mac(self, value: Any) -> Optional[str]:
        """Normalize an SNMP MAC value into AA:BB:CC:DD:EE:FF format."""
        if value is None:
            return None

        if isinstance(value, (bytes, bytearray)):
            raw_bytes = bytes(value)
        else:
            raw_value = value.prettyPrint() if hasattr(value, "prettyPrint") else str(value)
            raw_value = self._normalize_snmp_text(raw_value)
            if not raw_value:
                return None

            if raw_value.startswith("0x"):
                hex_value = raw_value[2:]
            else:
                hex_value = raw_value.replace(":", "").replace("-", "").replace(" ", "")

            if len(hex_value) == 12 and all(ch in "0123456789abcdefABCDEF" for ch in hex_value):
                raw_bytes = bytes.fromhex(hex_value)
            elif len(raw_value) == 6:
                raw_bytes = raw_value.encode("latin-1", errors="ignore")
            else:
                return None

        if len(raw_bytes) != 6:
            return None

        if all(byte == 0 for byte in raw_bytes):
            return None

        return ":".join(f"{byte:02X}" for byte in raw_bytes)

    # ─── Low-level async SNMP operations ───────────────────────

    async def _snmp_get(self, target_ip: str, community: str, oid: str,
                        port: int = 161, timeout: int = 3, retries: int = 1) -> Optional[Any]:
        """Execute an SNMP GET for a single OID (async)."""
        try:
            error_indication, error_status, error_index, var_binds = await getCmd(
                self._engine,
                CommunityData(community, mpModel=1),  # mpModel=1 → SNMPv2c
                UdpTransportTarget((target_ip, port), timeout=timeout, retries=retries),
                ContextData(),
                ObjectType(ObjectIdentity(oid)),
            )

            if error_indication:
                logger.debug(f"SNMP GET error for {target_ip} OID {oid}: {error_indication}")
                return None
            if error_status:
                logger.debug(f"SNMP GET status error for {target_ip}: {error_status.prettyPrint()}")
                return None

            if var_binds:
                name, value = var_binds[0]
                return value
            return None
        except Exception as e:
            logger.debug(f"SNMP GET exception for {target_ip} OID {oid}: {e}")
            return None

    async def _snmp_walk(self, target_ip: str, community: str, oid: str,
                         port: int = 161, timeout: int = 3, retries: int = 1) -> List[tuple]:
        """Execute an SNMP WALK (GETNEXT) for a subtree OID (async)."""
        results = []
        try:
            current_oid = oid
            seen_oids = set()

            while True:
                error_indication, error_status, error_index, var_bind_rows = await nextCmd(
                    self._engine,
                    CommunityData(community, mpModel=1),
                    UdpTransportTarget((target_ip, port), timeout=timeout, retries=retries),
                    ContextData(),
                    ObjectType(ObjectIdentity(current_oid)),
                    lexicographicMode=False,
                )

                if error_indication:
                    break
                if error_status:
                    break
                if not var_bind_rows:
                    break

                advanced = False
                for row in var_bind_rows:
                    for obj in row:
                        result_oid = str(obj[0])
                        if not self._oid_is_in_subtree(oid, result_oid):
                            return results
                        if result_oid in seen_oids:
                            return results

                        seen_oids.add(result_oid)
                        results.append((result_oid, obj[1]))
                        current_oid = result_oid
                        advanced = True

                if not advanced:
                    break
        except Exception as e:
            logger.debug(f"SNMP WALK exception for {target_ip} OID {oid}: {e}")
        return results

    # ─── Metric collection methods (async) ─────────────────────

    async def _get_system_info(self, ip: str, community: str, port: int,
                               timeout: int, retries: int) -> Dict[str, Any]:
        """Fetch basic system info (description, name, uptime)."""
        info = {}
        for key, oid in OIDS.items():
            value = await self._snmp_get(ip, community, oid, port, timeout, retries)
            if value is not None:
                if key == "sysUpTime":
                    try:
                        info["uptime_seconds"] = int(value) / 100.0
                    except (ValueError, TypeError):
                        info["uptime_seconds"] = 0
                elif key == "ifNumber":
                    try:
                        info["interface_count"] = int(value)
                    except (ValueError, TypeError):
                        info["interface_count"] = 0
                else:
                    info[key] = str(value)
        return info

    async def _get_bandwidth(self, ip: str, community: str, port: int,
                              timeout: int, retries: int) -> Dict[str, Any]:
        """
        Calculate bandwidth in/out (Mbps) by comparing counter deltas.
        Uses 64-bit counters (ifHCInOctets) if available, falls back to 32-bit.
        """
        now = time.time()
        total_in_bps = 0.0
        total_out_bps = 0.0

        # Try 64-bit counters first, fall back to 32-bit
        in_base_oid = IF_HC_OIDS["ifHCInOctets"]
        out_base_oid = IF_HC_OIDS["ifHCOutOctets"]

        in_results = await self._snmp_walk(ip, community, IF_HC_OIDS["ifHCInOctets"], port, timeout, retries)
        out_results = await self._snmp_walk(ip, community, IF_HC_OIDS["ifHCOutOctets"], port, timeout, retries)

        if not in_results or not out_results:
            in_base_oid = IF_OIDS["ifInOctets"]
            out_base_oid = IF_OIDS["ifOutOctets"]
            in_results = await self._snmp_walk(ip, community, IF_OIDS["ifInOctets"], port, timeout, retries)
            out_results = await self._snmp_walk(ip, community, IF_OIDS["ifOutOctets"], port, timeout, retries)

        descr_results, status_results = await asyncio.gather(
            self._snmp_walk(ip, community, IF_OIDS["ifDescr"], port, timeout, retries),
            self._snmp_walk(ip, community, IF_OIDS["ifOperStatus"], port, timeout, retries),
        )

        descr_by_index = self._build_oid_map(IF_OIDS["ifDescr"], descr_results, self._normalize_snmp_text)
        status_by_index = self._build_oid_map(IF_OIDS["ifOperStatus"], status_results, int)
        indexes = [
            self._oid_suffix(in_base_oid, oid_str)
            for oid_str, _ in in_results
            if self._oid_suffix(in_base_oid, oid_str)
        ]
        selected_indexes = self._select_bandwidth_indexes(indexes, descr_by_index, status_by_index)
        selected_index_set = set(selected_indexes)

        device_key = ip
        if device_key not in self._prev_counters:
            self._prev_counters[device_key] = {}

        for oid_str, value in in_results:
            try:
                index = self._oid_suffix(in_base_oid, oid_str)
                if selected_index_set and index not in selected_index_set:
                    continue
                current_bytes = int(value)
                prev = self._prev_counters[device_key].get(f"in.{oid_str}")
                if prev:
                    prev_time, prev_bytes = prev
                    dt = now - prev_time
                    if dt > 0 and current_bytes >= prev_bytes:
                        delta_bytes = current_bytes - prev_bytes
                        total_in_bps += (delta_bytes * 8) / dt  # bits per second
                self._prev_counters[device_key][f"in.{oid_str}"] = (now, current_bytes)
            except (ValueError, TypeError):
                pass

        for oid_str, value in out_results:
            try:
                index = self._oid_suffix(out_base_oid, oid_str)
                if selected_index_set and index not in selected_index_set:
                    continue
                current_bytes = int(value)
                prev = self._prev_counters[device_key].get(f"out.{oid_str}")
                if prev:
                    prev_time, prev_bytes = prev
                    dt = now - prev_time
                    if dt > 0 and current_bytes >= prev_bytes:
                        delta_bytes = current_bytes - prev_bytes
                        total_out_bps += (delta_bytes * 8) / dt
                self._prev_counters[device_key][f"out.{oid_str}"] = (now, current_bytes)
            except (ValueError, TypeError):
                pass

        return {
            "bandwidth_in_mbps": round(total_in_bps / 1_000_000, 2),
            "bandwidth_out_mbps": round(total_out_bps / 1_000_000, 2),
            "selected_interfaces": [
                descr_by_index.get(index, f"ifIndex {index}")
                for index in selected_indexes
            ],
        }

    async def _get_cpu_usage(self, ip: str, community: str, port: int,
                              timeout: int, retries: int) -> float:
        """Get average CPU usage across all processors via HOST-RESOURCES-MIB."""
        results = await self._snmp_walk(ip, community, HR_OIDS["hrProcessorLoad"], port, timeout, retries)
        if not results:
            return 0.0
        cpu_values = []
        for oid_str, value in results:
            try:
                cpu_values.append(int(value))
            except (ValueError, TypeError):
                pass
        return round(sum(cpu_values) / len(cpu_values), 1) if cpu_values else 0.0

    async def _get_memory_usage(self, ip: str, community: str, port: int,
                                 timeout: int, retries: int) -> float:
        """Get memory usage percentage via HOST-RESOURCES-MIB."""
        size_results = await self._snmp_walk(ip, community, HR_OIDS["hrStorageSize"], port, timeout, retries)
        used_results = await self._snmp_walk(ip, community, HR_OIDS["hrStorageUsed"], port, timeout, retries)
        descr_results = await self._snmp_walk(ip, community, HR_OIDS["hrStorageDescr"], port, timeout, retries)

        if not size_results or not used_results:
            return 0.0

        size_by_index = self._build_oid_map(HR_OIDS["hrStorageSize"], size_results, int)
        used_by_index = self._build_oid_map(HR_OIDS["hrStorageUsed"], used_results, int)
        descr_by_index = self._build_oid_map(HR_OIDS["hrStorageDescr"], descr_results, self._normalize_snmp_text)

        # Try to find "Physical Memory" or "RAM" entry
        total_size = 0
        total_used = 0
        for index, size in size_by_index.items():
            descr = descr_by_index.get(index, "").lower()
            if "memory" in descr or "ram" in descr or "physical" in descr:
                try:
                    used = used_by_index.get(index, 0)
                    total_size += size
                    total_used += used
                except (ValueError, TypeError):
                    pass

        # If no memory-specific entry found, use totals
        if total_size == 0:
            try:
                total_size = sum(size_by_index.values())
                total_used = sum(used_by_index.values())
            except (ValueError, TypeError):
                return 0.0

        if total_size > 0:
            return round((total_used / total_size) * 100, 1)
        return 0.0

    async def _get_client_list(self, ip: str, community: str, port: int,
                                timeout: int, retries: int) -> List[Dict[str, str]]:
        """
        Fetch detailed client list (IP and MAC) from the ARP table.
        """
        mac_base = "1.3.6.1.2.1.4.22.1.2"
        ip_base = "1.3.6.1.2.1.4.22.1.3"

        try:
            mac_results, ip_results = await asyncio.gather(
                self._snmp_walk(ip, community, mac_base, port, timeout, retries),
                self._snmp_walk(ip, community, ip_base, port, timeout, retries),
            )

            if not mac_results or not ip_results:
                return []

            mac_map = self._build_oid_map(mac_base, mac_results, self._identity)
            ip_map = self._build_oid_map(ip_base, ip_results, self._identity)

            clients = []
            seen_clients = set()

            for index, mac_raw in mac_map.items():
                ip_raw = ip_map.get(index)
                ip_str = self._normalize_client_ip(ip_raw)
                mac_str = self._normalize_client_mac(mac_raw)

                if not ip_str or not mac_str:
                    continue

                client_key = (ip_str, mac_str)
                if client_key in seen_clients:
                    continue

                seen_clients.add(client_key)
                clients.append({
                    "ip": ip_str,
                    "mac": mac_str,
                })

            return clients
        except Exception as e:
            logger.debug(f"Client detail collection failed for {ip}: {e}")
            return []

    async def _get_client_count(self, ip: str, community: str, port: int,
                                 timeout: int, retries: int) -> int:
        """
        Count connected clients using ARP table (ipNetToMediaPhysAddress).
        """
        results = await self._snmp_walk(ip, community, ARP_OID, port, timeout, retries)
        return len(results)

    # ─── Device polling (async core + sync wrapper) ────────────

    async def _poll_device_async(self, device: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Async: Poll a single device for all metrics.
        """
        ip = device["ip_address"]
        community = device.get("snmp_community", Config.SNMP_COMMUNITY)
        port = device.get("snmp_port", Config.SNMP_PORT)
        timeout = Config.SNMP_TIMEOUT
        retries = Config.SNMP_RETRIES
        device_id = device.get("id", ip)

        logger.debug(f"Polling device {device_id} at {ip}:{port}")

        # First, test reachability with sysDescr
        sys_descr = await self._snmp_get(ip, community, OIDS["sysDescr"], port, timeout, retries)
        if sys_descr is None:
            logger.warning(f"Device {device_id} ({ip}) unreachable via SNMP")
            return None

        # Collect all metrics concurrently for speed
        sys_info_task = self._get_system_info(ip, community, port, timeout, retries)
        bandwidth_task = self._get_bandwidth(ip, community, port, timeout, retries)
        cpu_task = self._get_cpu_usage(ip, community, port, timeout, retries)
        memory_task = self._get_memory_usage(ip, community, port, timeout, retries)
        clients_count_task = self._get_client_count(ip, community, port, timeout, retries)
        client_list_task = self._get_client_list(ip, community, port, timeout, retries)

        sys_info, bandwidth, cpu, memory, active_clients, client_list = await asyncio.gather(
            sys_info_task,
            bandwidth_task,
            cpu_task,
            memory_task,
            clients_count_task,
            client_list_task,
        )

        result = {
            "device_id": device_id,
            "ip_address": ip,
            "sys_name": sys_info.get("sysName", ""),
            "sys_descr": sys_info.get("sysDescr", ""),
            "uptime_seconds": sys_info.get("uptime_seconds", 0),
            "interface_count": sys_info.get("interface_count", 0),
            "bandwidth_in_mbps": bandwidth["bandwidth_in_mbps"],
            "bandwidth_out_mbps": bandwidth["bandwidth_out_mbps"],
            "selected_interfaces": bandwidth["selected_interfaces"],
            "cpu_usage_percent": cpu,
            "memory_usage_percent": memory,
            "active_clients": active_clients,
            "client_list": client_list,
            "timestamp": time.time(),
        }

        logger.info(
            f"Polled {device_id} ({ip}): "
            f"BW↓{result['bandwidth_in_mbps']}Mbps ↑{result['bandwidth_out_mbps']}Mbps "
            f"CPU:{cpu}% MEM:{memory}% Clients:{active_clients} "
            f"IF:{', '.join(result['selected_interfaces']) or 'all'}"
        )
        return result

    def poll_device(self, device: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Sync wrapper: Poll a single device for all metrics.
        Called from the background polling thread in main.py.

        Args:
            device: Dict with at least 'id', 'ip_address', 'snmp_community', 'snmp_port'.

        Returns:
            Dict with all collected metrics, or None if device is unreachable.
        """
        loop = self._get_loop()
        try:
            return loop.run_until_complete(self._poll_device_async(device))
        except Exception as e:
            logger.error(f"Poll device error: {e}")
            return None

    def poll_all_devices(self, devices: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
        """
        Poll all enabled devices and return results.

        Returns:
            Dict mapping device_id → metrics dict. Unreachable devices are excluded.
        """
        results = {}
        for device in devices:
            if not device.get("enabled", True):
                continue
            stats = self.poll_device(device)
            if stats:
                results[device["id"]] = stats
        return results
