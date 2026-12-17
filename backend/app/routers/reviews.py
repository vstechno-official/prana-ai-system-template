from typing import Literal

from fastapi import APIRouter, HTTPException, Query

from app.db import repo
from app.schemas import CreateReviewRequest, ReviewRecord, ReviewSummaryResponse

router = APIRouter(prefix="/api", tags=["reviews"])


async def _ensure_target_exists(target_type: str, target_id: str) -> None:
    if target_type == "doctor":
        doc = await repo.get_doctor(target_id)
        if not doc:
            raise HTTPException(status_code=404, detail="Doctor not found.")
    else:
        hospitals = await repo.list_hospitals()
        if not any(h.id == target_id for h in hospitals):
            raise HTTPException(status_code=404, detail="Hospital not found.")


@router.get("/reviews", response_model=ReviewSummaryResponse)
async def list_reviews(
    target_type: Literal["doctor", "hospital"] = Query(...),
    target_id: str = Query(..., min_length=1),
):
    await _ensure_target_exists(target_type, target_id)
    reviews = await repo.list_reviews(target_type, target_id)
    count = len(reviews)
    avg = round(sum(r.rating for r in reviews) / count, 1) if count > 0 else None
    return ReviewSummaryResponse(
        target_type=target_type,
        target_id=target_id,
        average_rating=avg,
        review_count=count,
        reviews=reviews,
    )


@router.post("/reviews", response_model=ReviewRecord)
async def create_or_update_review(payload: CreateReviewRequest):
    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient account not found.")
    await _ensure_target_exists(payload.target_type, payload.target_id)
    return await repo.upsert_review(
        target_type=payload.target_type,
        target_id=payload.target_id,
        patient_id=payload.patient_id,
        rating=payload.rating,
        comment=payload.comment,
    )


@router.delete("/reviews/{review_id}")
async def delete_review(review_id: str, patient_id: str = Query(..., min_length=1)):
    deleted = await repo.delete_review(review_id, patient_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Review not found or does not belong to this patient.")
    return {"ok": True}
