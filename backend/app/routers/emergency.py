from fastapi import APIRouter, HTTPException

from app.db import repo
from app.schemas import EmergencyBeaconRequest, EmergencyBeaconResponse

router = APIRouter(prefix="/api/emergency", tags=["emergency"])


@router.post("/beacon", response_model=EmergencyBeaconResponse)
async def trigger_emergency_beacon(payload: EmergencyBeaconRequest):
    patient = await repo.get_user(payload.patient_id)
    if not patient:
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    doctor = await repo.get_doctor(payload.doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor profile not found.")

    entry = await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        role="System",
        content={
            "entry_type": "emergency_beacon",
            "protocol": payload.protocol,
            "fast_findings": payload.fast_findings,
            "location": payload.location or "Browser session",
            "notes": payload.notes or "Emergency help screen used (demo queue alert only)",
            "red_flag": True,
        },
    )

    return EmergencyBeaconResponse(
        status="DISPATCHED",
        dispatched_to=[
            f"{doctor.full_name} (priority note on doctor queue)",
            "Not sent to 112 or ambulance — call 112 yourself",
        ],
        entry=entry,
    )
