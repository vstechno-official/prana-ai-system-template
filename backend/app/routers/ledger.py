from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from app.db import repo
from app.schemas import ImmutabilityProofResult, LedgerChainResponse
from app.services.ledger_crypto import verify_ledger_chain

router = APIRouter(prefix="/api/ledger", tags=["ledger"])


@router.get("/{patient_id}", response_model=LedgerChainResponse)
async def get_patient_ledger(
    patient_id: str,
    doctor_id: Optional[str] = Query(default=None),
):
    patient = await repo.get_user(patient_id)
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    full_entries = await repo.get_ledger_entries(patient_id)
    chain_valid, broken_at = verify_ledger_chain([e.model_dump() for e in full_entries])

    visible_entries = (
        [e for e in full_entries if e.doctor_id == doctor_id] if doctor_id else full_entries
    )
    return LedgerChainResponse(
        patient_id=patient_id,
        doctor_id=doctor_id,
        entries=visible_entries,
        chain_valid=chain_valid,
        broken_at_entry_id=broken_at,
    )


@router.post("/test-immutability", response_model=ImmutabilityProofResult)
async def test_immutability():
    return await repo.test_immutability_constraints()
