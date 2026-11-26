#!/usr/bin/env python3
"""
FOCI Wearable Telemetry Forwarder for Fabric OS
Consumes the external open-source `openfoci` SDK (https://github.com/holy-script/OpenFOCI).

Separation of Concerns Architecture:
- OpenFOCI owns the physical BLE driver, WeChat AirSync protocol, cryptographic writeKey handshake,
  DSP breath peak detection, and raw biometric frame parsing.
- Fabric OS consumes the OpenFOCI SDK to route real-time vitals into the 4F Vector,
  system blackboard (.ambient_state.json), Dynamic Island HUD, and Firestore persistence.

Usage:
  # Scan for nearby FOCI devices:
  python3 scripts/foci-ble-bridge.py --scan

  # Stream live telemetry from physical FOCI clip into Fabric OS:
  python3 scripts/foci-ble-bridge.py

  # Run in background daemon mode:
  python3 scripts/foci-ble-bridge.py --daemon

  # Run in synthetic simulation mode (no hardware required):
  python3 scripts/foci-ble-bridge.py --synthetic

  # Query latest telemetry status:
  python3 scripts/foci-ble-bridge.py --status
"""

import sys
import os
import time
import json
import signal
import argparse
import asyncio
from pathlib import Path
from datetime import datetime, timezone
from typing import Optional, Dict, Any

# Ensure OpenFOCI SDK is importable
try:
    import openfoci
    from openfoci import FociDevice, FociBleDriver, compute_write_key
    from openfoci.synthetic import SyntheticFociGenerator
except ImportError:
    # Fallback to local sibling repository if pip install -e was not run
    alt_repo = Path(__file__).resolve().parent.parent.parent / "OpenFOCI"
    if alt_repo.exists():
        sys.path.insert(0, str(alt_repo))
        import openfoci
        from openfoci import FociDevice, FociBleDriver, compute_write_key
        from openfoci.synthetic import SyntheticFociGenerator
    else:
        print("❌ Error: OpenFOCI SDK not found.")
        print("Please install OpenFOCI: pip install -e ../OpenFOCI")
        sys.exit(1)

PROJECT_ROOT        = Path(__file__).resolve().parent.parent
DATA_DIR            = PROJECT_ROOT / "data"
TELEMETRY_PATH      = DATA_DIR / "foci_telemetry.json"
AMBIENT_STATE_PATH  = PROJECT_ROOT / ".ambient_state.json"
PID_PATH            = PROJECT_ROOT / ".fabric_foci.pid"

DEFAULT_MAC         = "a4:11:63:e0:7e:87"
DEFAULT_UID         = 1001

# ANSI Colors
C_RESET   = "\033[0m"
C_BOLD    = "\033[1m"
C_CYAN    = "\033[36m"
C_GREEN   = "\033[32m"
C_YELLOW  = "\033[33m"
C_RED     = "\033[31m"
C_MAGENTA = "\033[35m"

class FabricFociAdapter:
    """
    Adapter binding the OpenFOCI protocol engine to Fabric OS data structures.
    """
    def __init__(self, mac: str = DEFAULT_MAC, uid: int = DEFAULT_UID):
        self.device = FociDevice(mac=mac, uid=uid)
        self.last_cloud_sync = 0.0
        DATA_DIR.mkdir(parents=True, exist_ok=True)

    def persist_snapshot(self, snapshot: Dict[str, Any]):
        """
        Atomically saves telemetry to `data/foci_telemetry.json` and `.ambient_state.json`.
        """
        tmp_path = DATA_DIR / "foci_telemetry.json.tmp"
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(snapshot, f, indent=2)
            tmp_path.replace(TELEMETRY_PATH)
        except Exception as e:
            print(f"⚠️ Error writing {TELEMETRY_PATH}: {e}")

        # Update .ambient_state.json blackboard
        try:
            ambient = {}
            if AMBIENT_STATE_PATH.exists():
                with open(AMBIENT_STATE_PATH, "r", encoding="utf-8") as f:
                    ambient = json.load(f)
            
            blackboard = ambient.get("blackboard", {})
            blackboard["wearables"] = {
                "source": "foci_ble",
                "respirationRate": snapshot["breath"]["respirationRate"],
                "recoveryScore": snapshot["scores"]["recoveryScore"],
                "vitalityScore": snapshot["scores"]["vitalityScore"],
                "mentalState": snapshot["mentalState"],
                "isConnected": snapshot["isConnected"],
                "isWorn": snapshot["isWorn"],
                "batteryLevel": snapshot["batteryLevel"],
                "lastSeen": snapshot["timestamp"],
            }
            blackboard["foci"] = snapshot
            ambient["blackboard"] = blackboard
            
            tmp_ambient = PROJECT_ROOT / ".ambient_state.json.tmp"
            with open(tmp_ambient, "w", encoding="utf-8") as f:
                json.dump(ambient, f, indent=2)
            tmp_ambient.replace(AMBIENT_STATE_PATH)
        except Exception:
            pass

        # Periodically sync focus block to Cloud DB (Firestore / Notion) every 5 minutes
        if time.time() - self.last_cloud_sync >= 300.0:
            self.sync_to_cloud_endpoint(snapshot)
            self.last_cloud_sync = time.time()

    def sync_to_cloud_endpoint(self, snapshot: Dict[str, Any], sync_to_notion: bool = False):
        """Asynchronously triggers the Fabric OS /api/foci persistence gateway."""
        def _do_post():
            try:
                import urllib.request
                payload = json.dumps({
                    "action": "sync",
                    "telemetry": snapshot,
                    "sync_to_notion": sync_to_notion
                }).encode("utf-8")
                
                urls = ["http://localhost:3000/api/foci", "https://fabric-one-sage.vercel.app/api/foci"]
                for u in urls:
                    try:
                        req = urllib.request.Request(
                            u,
                            data=payload,
                            headers={"Content-Type": "application/json"},
                            method="POST"
                        )
                        with urllib.request.urlopen(req, timeout=3.0) as resp:
                            if resp.status == 200:
                                break
                    except Exception:
                        continue
            except Exception:
                pass

        import threading
        threading.Thread(target=_do_post, daemon=True).start()

def show_status():
    if not TELEMETRY_PATH.exists():
        print(f"{C_YELLOW}No FOCI telemetry found at {TELEMETRY_PATH}.{C_RESET}")
        return

    with open(TELEMETRY_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)

    conn = f"{C_GREEN}CONNECTED{C_RESET}" if data.get("isConnected") else f"{C_RED}DISCONNECTED{C_RESET}"
    worn = f"{C_GREEN}Worn on waist{C_RESET}" if data.get("isWorn") else f"{C_YELLOW}Not worn / resting{C_RESET}"
    batt = data.get("batteryLevel", 0)
    batt_col = C_GREEN if batt > 30 else (C_YELLOW if batt > 15 else C_RED)
    st = data.get("mentalState", "unknown").upper()
    breath = data.get("breath", {})
    scores = data.get("scores", {})

    print(f"\n{C_BOLD}============================================================{C_RESET}")
    print(f"{C_BOLD}🫁 FOCI WEARABLE TELEMETRY (OpenFOCI SDK Adapter){C_RESET}")
    print(f"{C_BOLD}============================================================{C_RESET}")
    print(f"Device:       {data.get('deviceName', 'FOCI')} ({data.get('deviceId', 'Unknown')})")
    print(f"Status:       {conn}")
    print(f"Worn State:   {worn}")
    print(f"Battery:      {batt_col}{batt}% ({data.get('batteryMv', 0)} mV){C_RESET}")
    print(f"Mental State: {C_CYAN}{st}{C_RESET} (Confidence: {int(data.get('mentalStateConfidence', 0)*100)}%)")
    print(f"Respiration:  {C_BOLD}{breath.get('respirationRate', 0)} breaths/min{C_RESET}")
    print(f"Coherence:    {breath.get('fluidity', 0)}% fluidity")
    print(f"Depth:        {breath.get('diaphragmaticDepth', 0)}% diaphragmatic excursion")
    print(f"Vitality:     {scores.get('vitalityScore', 0):+.2f} Aristotelian scale")
    print(f"Updated:      {data.get('timestamp')}")
    print(f"{C_BOLD}============================================================\n{C_RESET}")

async def run_live(adapter: FabricFociAdapter, synthetic: bool = False):
    print(f"{C_BOLD}{C_CYAN}Starting FOCI Telemetry Bridge (OpenFOCI Engine)...{C_RESET}")
    
    if synthetic:
        print(f"{C_YELLOW}Running in SYNTHETIC simulation mode (no hardware required){C_RESET}")
        gen = SyntheticFociGenerator()
        while True:
            snapshot = gen.next_snapshot()
            adapter.persist_snapshot(snapshot)
            bpm = snapshot["breath"]["respirationRate"]
            flu = snapshot["breath"]["fluidity"]
            st = snapshot["mentalState"]
            print(f"\r{C_CYAN}🫁 SIMULATED [10 Hz]:{C_RESET} {bpm} bpm | {flu}% coherence | State: {st:12s}", end="", flush=True)
            await asyncio.sleep(0.5)

    def on_telem(snapshot: Dict[str, Any]):
        adapter.persist_snapshot(snapshot)
        bpm = snapshot["breath"]["respirationRate"]
        flu = snapshot["breath"]["fluidity"]
        st = snapshot["mentalState"]
        batt = snapshot["batteryLevel"]
        print(f"\r{C_GREEN}🫁 FOCI BLE:{C_RESET} {bpm:4.1f} bpm | {flu:2d}% fluid | Batt: {batt}% | State: {st:12s}", end="", flush=True)

    driver = FociBleDriver(adapter.device, on_telemetry=on_telem)
    await driver.run()

def main():
    parser = argparse.ArgumentParser(description="FOCI Telemetry Forwarder for Fabric OS (Powered by OpenFOCI)")
    parser.add_argument("--scan", action="store_true", help="Scan for nearby FOCI BLE devices")
    parser.add_argument("--status", action="store_true", help="Query latest telemetry snapshot")
    parser.add_argument("--daemon", action="store_true", help="Run continuously in background")
    parser.add_argument("--synthetic", action="store_true", help="Run offline simulation mode")
    args = parser.parse_args()

    if args.status:
        show_status()
        return

    if args.scan:
        from openfoci.cli import main as openfoci_cli
        sys.argv = ["openfoci", "scan"]
        openfoci_cli()
        return

    # Write PID for daemon manager
    PID_PATH.write_text(str(os.getpid()))

    def handle_exit(sig, frame):
        if PID_PATH.exists():
            try:
                PID_PATH.unlink()
            except Exception:
                pass
        sys.exit(0)

    signal.signal(signal.SIGINT, handle_exit)
    signal.signal(signal.SIGTERM, handle_exit)

    adapter = FabricFociAdapter()
    try:
        asyncio.run(run_live(adapter, synthetic=args.synthetic))
    except (KeyboardInterrupt, asyncio.CancelledError):
        pass
    finally:
        if PID_PATH.exists():
            try:
                PID_PATH.unlink()
            except Exception:
                pass

if __name__ == "__main__":
    main()
