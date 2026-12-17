import hashlib
import json
from typing import Any, Dict, List, Optional, Tuple


GENESIS_HASH = "0" * 64


def compute_entry_hash(
    prev_hash: str,
    patient_id: str,
    doctor_id: str,
    role: str,
    content: Dict[str, Any],
    timestamp: str,
) -> str:
    payload = {
        "prev_hash": prev_hash,
        "patient_id": patient_id,
        "doctor_id": doctor_id,
        "role": role,
        "content": content,
        "timestamp": timestamp,
    }
    serialized = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def verify_ledger_chain(entries: List[Dict[str, Any]]) -> Tuple[bool, Optional[str]]:
    if not entries:
        return True, None
    expected_prev = GENESIS_HASH
    for entry in entries:
        if entry.get("prev_hash") != expected_prev:
            return False, entry.get("entry_id")
        recomputed = compute_entry_hash(
            prev_hash=entry["prev_hash"],
            patient_id=entry["patient_id"],
            doctor_id=entry["doctor_id"],
            role=entry["role"],
            content=entry["content"],
            timestamp=entry["timestamp"],
        )
        if recomputed != entry.get("entry_hash"):
            return False, entry.get("entry_id")
        expected_prev = entry["entry_hash"]
    return True, None
