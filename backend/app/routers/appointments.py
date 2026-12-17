from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query

from app.db import repo
from app.db.seed_data import DEMO_DEFAULT_PASSWORD
from app.schemas import (
    AppointmentRecord,
    BookAppointmentRequest,
    DoctorAddPatientRequest,
    UpdateAppointmentStatusRequest,
    UserProfile,
)
from app.services.openrouter import build_language_rule, openrouter_client

router = APIRouter(prefix="/api", tags=["appointments"])


def _summarize_patient_profile(patient: UserProfile) -> str:
    parts = [f"Name={patient.full_name}"]
    if patient.age is not None:
        parts.append(f"Age={patient.age}")
    if patient.gender:
        parts.append(f"Gender={patient.gender}")
    if patient.weight_value is not None:
        parts.append(f"Weight={patient.weight_value} {patient.weight_unit}")
    if patient.height_value is not None:
        parts.append(f"Height={patient.height_value} {patient.height_unit}")
    return ", ".join(parts)


async def _build_doctor_guided_greeting(
    patient: UserProfile,
    doctor_name: str,
    specialization: str,
    hospital_name: str,
    scheduled_for: str,
    reason: str,
    doctor_preferences: str,
    language: str = "en-IN",
) -> str:
    prefs = doctor_preferences.strip() or "Collect primary symptom timeline, current medications, and recent lab or imaging reports."
    missing_first = f"what primary symptoms brought you in regarding {reason}"
    fallback = (
        f"Namaskar {patient.full_name}. Your appointment with {doctor_name} ({specialization}) "
        f"at {hospital_name or 'Prana Network'} is confirmed for {scheduled_for}.\n\n"
        f"We will go one question at a time so this feels easy. To begin, could you share {missing_first}?"
    )

    lang_rule = build_language_rule(language)
    system_prompt = (
        "You are Prana. Extract symptoms. Do not diagnose. "
        f"A patient just booked an appointment with {doctor_name} ({specialization}) "
        f"at {hospital_name or 'Prana Network'} for '{scheduled_for}' (reason: '{reason}'). "
        f"SAVED_PATIENT_PROFILE: [{_summarize_patient_profile(patient)}]. "
        f"DOCTOR_SPECIFIC_INFO_REQUESTED (brief rules): [{prefs}]. "
        f"{lang_rule} "
        "Write a warm, concise opening message (2-3 sentences max) confirming the appointment. "
        "To avoid overloading the patient, ask AT MOST ONE simple question (one '?' max, NO bullet lists or checklists). "
        f"Do NOT ask for the patient's age, gender, weight, or height. Ask directly about the primary symptoms or concern regarding '{reason}'. Do not diagnose."
    )
    try:
        reply = await openrouter_client.chat_completion(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": f"Appointment booked for: {reason}"},
            ],
            temperature=0.25,
            max_tokens=300,
        )
        return reply.strip() or fallback
    except Exception:
        return fallback


@router.get("/appointments", response_model=List[AppointmentRecord])
async def get_appointments(
    patient_id: Optional[str] = Query(default=None),
    doctor_id: Optional[str] = Query(default=None),
):
    return await repo.list_appointments(patient_id=patient_id, doctor_id=doctor_id)


@router.post("/appointments/book", response_model=AppointmentRecord)
async def book_appointment(payload: BookAppointmentRequest):
    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    doctor = await repo.get_doctor(payload.doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor profile not found.")

    appointment = await repo.create_appointment(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        hospital_id=payload.hospital_id or doctor.hospital_id,
        scheduled_for=payload.scheduled_for.strip(),
        reason=payload.reason.strip() or "Consultation",
        created_by="patient",
    )

    await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        role="System",
        content={
            "entry_type": "appointment_booked",
            "scheduled_for": appointment.scheduled_for,
            "hospital_name": appointment.hospital_name,
            "reason": appointment.reason,
        },
    )

    opening_message = await _build_doctor_guided_greeting(
        patient=patient,
        doctor_name=doctor.full_name,
        specialization=doctor.specialization,
        hospital_name=appointment.hospital_name,
        scheduled_for=appointment.scheduled_for,
        reason=appointment.reason,
        doctor_preferences=doctor.system_preferences,
        language=payload.language,
    )

    await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        role="Assistant",
        content={
            "entry_type": "intake_reply",
            "message": opening_message,
            "auto_initiated": True,
        },
    )
    return appointment


@router.patch("/appointments/{appointment_id}/status", response_model=AppointmentRecord)
async def update_appointment_status(appointment_id: str, payload: UpdateAppointmentStatusRequest):
    updated = await repo.update_appointment_status(appointment_id, payload.status)
    if not updated:
        raise HTTPException(status_code=404, detail="Appointment not found.")
    return updated


@router.post("/doctors/{doctor_id}/patients", response_model=AppointmentRecord)
async def doctor_add_patient(doctor_id: str, payload: DoctorAddPatientRequest):
    doctor = await repo.get_doctor(doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found.")

    patient_id = payload.patient_id
    if patient_id:
        patient = await repo.get_user(patient_id)
        if not patient or patient.role != "Patient":
            raise HTTPException(status_code=404, detail="Selected patient not found.")
    else:
        if not payload.full_name or not payload.email:
            raise HTTPException(
                status_code=400,
                detail="Provide either patient_id or full_name + email to add a patient.",
            )
        existing = await repo.get_user_by_email(payload.email)
        if existing:
            if existing.role != "Patient":
                raise HTTPException(status_code=400, detail="Email belongs to a Doctor account.")
            patient = existing
        else:
            patient = await repo.create_user(
                role="Patient",
                full_name=payload.full_name.strip(),
                email=payload.email.strip(),
                password=(payload.password or DEMO_DEFAULT_PASSWORD),
                phone=payload.phone,
            )
        patient_id = patient.id

    appointment = await repo.create_appointment(
        patient_id=patient_id,
        doctor_id=doctor_id,
        hospital_id=doctor.hospital_id,
        scheduled_for="Immediate Clinical Roster",
        reason=payload.reason or "Added by physician",
        created_by="doctor",
    )

    await repo.append_ledger_entry(
        patient_id=patient_id,
        doctor_id=doctor_id,
        role="System",
        content={
            "entry_type": "doctor_added_patient",
            "doctor_name": doctor.full_name,
            "hospital_name": doctor.hospital_name,
            "reason": appointment.reason,
        },
    )
    return appointment
