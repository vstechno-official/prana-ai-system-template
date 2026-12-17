from datetime import datetime, timezone
import json
import re
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, HTTPException, Query

from app.config import settings
from app.db import repo
from app.schemas import (
    DoctorProfile,
    PatientAllergyItem,
    PatientQueueItem,
    PatientReportRecord,
    PostCareInstructionsRequest,
    PostCareProtocolResponse,
    RecommendationItem,
    ShareRecordsRequest,
    ShareRecordsResponse,
    SynthesizeRequest,
    SynthesizeResponse,
    TreatmentRecommendRequest,
    TreatmentRecommendResponse,
    UpdatePreferencesRequest,
    UserProfile,
)
from app.services.openrouter import (
    OpenRouterConfigError,
    OpenRouterUpstreamError,
    build_language_rule,
    openrouter_client,
)
from app.services.sanitizer import sanitize_clinical_html

router = APIRouter(prefix="/api", tags=["clinical"])


@router.get("/doctors/{doctor_id}/queue", response_model=List[PatientQueueItem])
async def get_doctor_queue(doctor_id: str):
    doctor = await repo.get_doctor(doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return await repo.get_doctor_queue(doctor_id)


@router.put("/doctors/{doctor_id}/preferences", response_model=DoctorProfile)
async def update_preferences(doctor_id: str, payload: UpdatePreferencesRequest):
    updated = await repo.update_doctor_preferences(doctor_id, payload.system_preferences.strip())
    if not updated:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return updated


@router.post("/clinical/synthesize", response_model=SynthesizeResponse)
async def synthesize_clinical_brief(payload: SynthesizeRequest):
    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    doctor = await repo.get_doctor(payload.doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor profile not found.")

    if payload.override_preferences is not None:
        preferences = payload.override_preferences.strip()
        await repo.update_doctor_preferences(payload.doctor_id, preferences)
    else:
        preferences = doctor.system_preferences.strip() or "Provide a concise, high-density structured clinical brief."

    entries = await repo.get_ledger_entries(payload.patient_id, payload.doctor_id)
    allergies = await repo.list_patient_allergies(payload.patient_id)
    drive_reports = await repo.list_patient_reports(payload.patient_id)
    if not entries and not drive_reports:
        raise HTTPException(status_code=404, detail="No ledger entries found for this patient-doctor pair.")

    transcript_lines: List[str] = []
    for idx, entry in enumerate(entries, start=1):
        etype = entry.content.get("entry_type", "event")
        if etype == "clinical_brief":
            continue
        line = f"[{idx}] {entry.timestamp} | {entry.role} ({etype}): "
        if etype in ("intake_chat", "intake_reply"):
            line += str(entry.content.get("message", ""))
            if entry.content.get("report_text"):
                line += f"\n    EXTRACTED PDF REPORT ({entry.content.get('report_filename', 'report.pdf')}): {entry.content['report_text']}"
        elif etype == "post_care_protocol":
            line += f"Instructions={entry.content.get('instructions')} | Meds={entry.content.get('medications')}"
        elif etype == "doctor_escalation":
            line += f"ESCALATION: {entry.content.get('reason')} | Question: {entry.content.get('question')}"
        elif etype == "emergency_beacon":
            line += f"EMERGENCY BEACON ({entry.content.get('protocol')}): {entry.content.get('fast_findings')} | Notes: {entry.content.get('notes')}"
        elif etype == "shared_doctor_record":
            line += (
                f"SHARED RECORD FROM {entry.content.get('source_doctor_name', 'Referring Physician')} "
                f"({entry.content.get('source_specialization', '')}): "
                f"Note={entry.content.get('note', '')} | "
                f"Brief={entry.content.get('shared_brief_text', '')} | "
                f"Intake={entry.content.get('shared_intake_messages', [])} | "
                f"Reports={entry.content.get('shared_reports', [])} | "
                f"PostCare={entry.content.get('shared_post_care', '')}"
            )
        else:
            line += str(entry.content)
        transcript_lines.append(line)

    demographics = [f"Name: {patient.full_name} ({patient.email})"]
    if patient.age is not None:
        demographics.append(f"Age: {patient.age}")
    if patient.gender:
        demographics.append(f"Gender: {patient.gender}")
    if patient.weight_value is not None:
        demographics.append(f"Weight: {patient.weight_value} {patient.weight_unit}")
    if patient.height_value is not None:
        demographics.append(f"Height: {patient.height_value} {patient.height_unit}")

    allergy_lines: List[str] = []
    for al in allergies:
        reaction_part = f" | Reaction: {al.reaction}" if al.reaction else ""
        allergy_lines.append(f"- {al.allergen} [{al.allergy_type}, severity={al.severity}]{reaction_part}")

    report_lines: List[str] = []
    for rep in drive_reports[:8]:
        excerpt = (rep.extracted_text or "").strip()[:1500]
        analysis_note = ""
        if rep.ai_analysis:
            flags = ", ".join(rep.ai_analysis.abnormal_flags[:5])
            analysis_note = f" | AI Summary: {rep.ai_analysis.summary}" + (f" | Flags: {flags}" if flags else "")
        report_lines.append(
            f"- {rep.title} ({rep.category}, {rep.filename}, uploaded {rep.uploaded_at}){analysis_note}\n"
            f"  Text: {excerpt or '[No extracted text]'}"
        )

    system_prompt = (
        f"Synthesize a clinical brief. OBEY THESE PREFERENCES: [{preferences}]. Format as HTML. "
        "Use clean semantic HTML elements only (<section>, <h3>, <p>, <ul>, <li>, <table>, <thead>, <tbody>, <tr>, <th>, <td>, <strong>, <span class='badge-critical|badge-warn|badge-ok'>). "
        "Do NOT include <html>, <head>, <body>, <script>, <style>, or markdown code fences. "
        "Ground EVERY number, lab value, symptom, allergy, and medication strictly in the patient ledger and Mini-Drive data below. Do not invent values."
    )
    user_prompt = (
        f"Patient Profile: {' | '.join(demographics)}\n"
        f"Attending Physician: {doctor.full_name} ({doctor.specialization})\n\n"
        "PATIENT MINI-DRIVE ALLERGIES:\n"
        + ("\n".join(allergy_lines) if allergy_lines else "None documented.")
        + "\n\nPATIENT MINI-DRIVE UPLOADED REPORTS:\n"
        + ("\n".join(report_lines) if report_lines else "None uploaded.")
        + "\n\nRAW CHRONOLOGICAL PATIENT LEDGER:\n"
        + ("\n".join(transcript_lines) if transcript_lines else "No prior ledger messages.")
    )

    try:
        raw_html = await openrouter_client.chat_completion(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.15,
            max_tokens=1400,
        )
    except OpenRouterConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except OpenRouterUpstreamError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    safe_html = sanitize_clinical_html(raw_html)
    brief_entry = await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        role="System",
        content={
            "entry_type": "clinical_brief",
            "preferences_used": preferences,
            "html_brief": safe_html,
            "analyzed_entries": len(transcript_lines),
        },
    )

    return SynthesizeResponse(
        html_brief=safe_html,
        preferences_used=preferences,
        entry_count=len(transcript_lines),
        brief_entry=brief_entry,
    )


@router.post("/clinical/post-care-instructions", response_model=PostCareProtocolResponse)
async def publish_post_care_instructions(payload: PostCareInstructionsRequest):
    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    doctor = await repo.get_doctor(payload.doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor profile not found.")

    content = {
        "entry_type": "post_care_protocol",
        "instructions": payload.instructions.strip(),
        "medications": [m.strip() for m in payload.medications if m.strip()],
        "red_flags": [f.strip() for f in payload.red_flags if f.strip()],
        "follow_up": payload.follow_up.strip() if payload.follow_up else None,
    }
    entry = await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        role="System",
        content=content,
    )
    appointments = await repo.list_appointments(
        patient_id=payload.patient_id, doctor_id=payload.doctor_id
    )
    for appt in appointments:
        if appt.status != "completed":
            await repo.update_appointment_status(appt.id, "completed")
    return PostCareProtocolResponse(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        protocol=content,
        entry=entry,
    )


@router.get("/clinical/post-care-instructions/{patient_id}", response_model=PostCareProtocolResponse)
async def get_post_care_instructions(
    patient_id: str,
    doctor_id: str = Query(...),
):
    entry = await repo.get_latest_post_care_protocol(patient_id, doctor_id)
    return PostCareProtocolResponse(
        patient_id=patient_id,
        doctor_id=doctor_id,
        protocol=entry.content if entry else None,
        entry=entry,
    )


def _strip_html(raw: str) -> str:
    text = re.sub(r"<[^>]+>", " ", raw or "")
    return re.sub(r"\s+", " ", text).strip()


@router.post("/clinical/share-records", response_model=ShareRecordsResponse)
async def share_records_with_doctor(payload: ShareRecordsRequest):
    if payload.source_doctor_id == payload.target_doctor_id:
        raise HTTPException(status_code=400, detail="Source and target doctors must be different.")

    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")

    source_doc = await repo.get_doctor(payload.source_doctor_id)
    if not source_doc:
        raise HTTPException(status_code=404, detail="Source doctor profile not found.")

    target_doc = await repo.get_doctor(payload.target_doctor_id)
    if not target_doc:
        raise HTTPException(status_code=404, detail="Target doctor profile not found.")

    source_entries = await repo.get_ledger_entries(payload.patient_id, payload.source_doctor_id)
    if not source_entries:
        raise HTTPException(
            status_code=404,
            detail=f"No clinical records found between {patient.full_name} and {source_doc.full_name} to share.",
        )

    shared_brief_text = ""
    shared_intake_messages: List[str] = []
    shared_reports: List[Dict[str, str]] = []
    shared_post_care: Dict[str, Any] = {}

    for ev in source_entries:
        etype = ev.content.get("entry_type", "")
        if payload.include_brief and etype == "clinical_brief":
            shared_brief_text = _strip_html(str(ev.content.get("html_brief", "")))[:2500]
        elif payload.include_intake and etype == "intake_chat":
            msg = str(ev.content.get("message", "")).strip()
            if msg:
                shared_intake_messages.append(msg[:500])
            if ev.content.get("report_text"):
                shared_reports.append(
                    {
                        "filename": str(ev.content.get("report_filename", "medical_report.pdf")),
                        "excerpt": str(ev.content.get("report_text", ""))[:1800],
                    }
                )
        elif payload.include_post_care and etype == "post_care_protocol":
            shared_post_care = {
                "instructions": ev.content.get("instructions"),
                "medications": ev.content.get("medications") or [],
                "red_flags": ev.content.get("red_flags") or [],
                "follow_up": ev.content.get("follow_up"),
            }

    content: Dict[str, Any] = {
        "entry_type": "shared_doctor_record",
        "source_doctor_id": source_doc.id,
        "source_doctor_name": source_doc.full_name,
        "source_specialization": source_doc.specialization,
        "source_hospital": source_doc.hospital_name,
        "note": (payload.note or "").strip() or f"Shared clinical context from {source_doc.full_name}",
        "shared_brief_text": shared_brief_text,
        "shared_intake_messages": shared_intake_messages[-8:],
        "shared_reports": shared_reports[-4:],
        "shared_post_care": shared_post_care or None,
        "source_entry_count": len(source_entries),
    }

    entry = await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.target_doctor_id,
        role="System",
        content=content,
    )

    return ShareRecordsResponse(
        status="SHARED",
        source_doctor_name=source_doc.full_name,
        target_doctor_name=target_doc.full_name,
        shared_entry_count=len(source_entries),
        entry=entry,
    )


_ALLERGY_CROSS_REACTIVITY: List[Tuple[str, Tuple[str, ...]]] = [
    ("penicillin", ("penicillin", "amoxicillin", "ampicillin", "augmentin", "piperacillin", "beta-lactam")),
    ("amoxicillin", ("amoxicillin", "penicillin", "ampicillin", "augmentin")),
    ("cephalosporin", ("cephalosporin", "ceftriaxone", "cefixime", "cephalexin", "cefuroxime")),
    ("sulfa", ("sulfa", "sulfamethoxazole", "trimethoprim", "bactrim", "cotrimoxazole", "sulfasalazine")),
    ("nsaid", ("nsaid", "ibuprofen", "naproxen", "diclofenac", "ketorolac", "aspirin", "aceclofenac")),
    ("ibuprofen", ("ibuprofen", "nsaid", "naproxen", "diclofenac", "ketorolac")),
    ("aspirin", ("aspirin", "salicylate", "nsaid", "clopidogrel")),
    ("macrolide", ("azithromycin", "erythromycin", "clarithromycin")),
    ("fluoroquinolone", ("ciprofloxacin", "levofloxacin", "ofloxacin", "moxifloxacin")),
    ("metformin", ("metformin",)),
    ("statin", ("statin", "atorvastatin", "rosuvastatin", "simvastatin")),
    ("ace", ("lisinopril", "enalapril", "ramipril", "perindopril")),
    ("contrast", ("iodine", "contrast", "gadolinium")),
]

_VALID_REC_CATEGORIES = {
    "tablet",
    "syrup_or_injection",
    "topical",
    "lifestyle_cure",
    "diagnostic_workup",
}


def _extract_json_object(raw: str) -> Optional[Dict[str, Any]]:
    cleaned = re.sub(r"```(?:json)?", "", raw or "", flags=re.IGNORECASE).replace("```", "").strip()
    match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
    if not match:
        return None
    try:
        parsed = json.loads(match.group(0))
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def _check_allergy_conflict(
    text: str, allergies: List[PatientAllergyItem]
) -> Tuple[str, str]:
    low = text.lower()
    for al in allergies:
        allergen_low = al.allergen.strip().lower()
        if not allergen_low:
            continue
        matched = allergen_low in low
        if not matched:
            for key, family in _ALLERGY_CROSS_REACTIVITY:
                if key in allergen_low or any(term in allergen_low for term in family):
                    if any(term in low for term in family):
                        matched = True
                        break
        if matched:
            reaction = f" ({al.reaction})" if al.reaction else ""
            if al.severity in ("severe", "moderate"):
                return (
                    "contraindicated",
                    f"CONTRAINDICATED due to documented {al.severity} {al.allergy_type} allergy to {al.allergen}{reaction}. Use a safe non-cross-reactive alternative.",
                )
            return (
                "caution",
                f"CAUTION due to documented mild {al.allergy_type} allergy to {al.allergen}{reaction}. Monitor closely or choose an alternative.",
            )
    return ("safe", "")


def _deterministic_treatment_fallback(
    patient: UserProfile,
    doctor: DoctorProfile,
    allergies: List[PatientAllergyItem],
    reports: List[PatientReportRecord],
    context_text: str,
    focus_notes: Optional[str],
) -> Dict[str, Any]:
    ctx = (context_text + " " + (focus_notes or "")).lower()
    spec_low = doctor.specialization.lower()
    persona_label = (
        f"{doctor.persona.archetype} ({doctor.persona.treatment_philosophy or doctor.specialization})"
        if doctor.persona
        else f"{doctor.specialization} ({', '.join(doctor.doctor_types) or 'Clinical Specialist'})"
    )
    allergy_names = [a.allergen for a in allergies]
    safe_suffix = (
        f"Cross-checked safe against documented allergies: {', '.join(allergy_names)}."
        if allergy_names
        else "No patient allergies documented in Mini-Drive."
    )

    items: List[RecommendationItem] = []

    if any(k in ctx for k in ("hba1c", "glucose", "diabetes", "sugar", "metabolic")) or "endocrin" in spec_low:
        primary_assessment = (
            f"Glycemic & metabolic risk evaluation for {patient.full_name} tailored to {doctor.full_name}'s {doctor.specialization} approach."
        )
        items.append(
            RecommendationItem(
                name="Metformin Sustained-Release 500mg",
                category="tablet",
                dosage_guidance="1 tablet once daily with evening meal (titrate only after renal function review)",
                duration="30 days with HbA1c review",
                clinical_rationale="First-line glycemic control agent targeting elevated HbA1c/fasting glucose.",
                doctor_alignment=f"Matches {doctor.specialization} metabolic care protocol.",
                allergy_safety="safe",
                allergy_note=safe_suffix,
            )
        )
        items.append(
            RecommendationItem(
                name="Comprehensive Metabolic Panel & Repeat HbA1c",
                category="diagnostic_workup",
                dosage_guidance="Fasting blood draw (renal eGFR, LFTs, lipid profile, HbA1c)",
                duration="Baseline prior to titration",
                clinical_rationale="Confirms baseline renal safety for oral hypoglycemics and cardiometabolic risk.",
                doctor_alignment=f"Aligned with {persona_label}.",
                allergy_safety="safe",
                allergy_note=safe_suffix,
            )
        )
    elif any(k in ctx for k in ("fever", "infection", "cough", "sore throat", "bacterial", "uti", "pneumonia")):
        primary_assessment = (
            f"Acute febrile/infectious symptom review for {patient.full_name} under {doctor.full_name} ({doctor.specialization})."
        )
        has_penicillin_allergy = any(
            any(tok in a.allergen.lower() for tok in ("penicillin", "amoxicillin", "beta-lactam"))
            for a in allergies
        )
        if has_penicillin_allergy:
            items.append(
                RecommendationItem(
                    name="Amoxicillin-Clavulanate 625mg (DO NOT PRESCRIBE)",
                    category="tablet",
                    dosage_guidance="Avoid — listed only to flag beta-lactam cross-reactivity",
                    duration="Contraindicated",
                    clinical_rationale="Standard empiric beta-lactam option evaluated and excluded due to allergy check.",
                    doctor_alignment="Flagged by automated allergy safety screen.",
                    allergy_safety="contraindicated",
                    allergy_note="CONTRAINDICATED: Patient has documented Penicillin/beta-lactam allergy; substitute Azithromycin or Doxycycline if bacterial etiology confirmed.",
                )
            )
            items.append(
                RecommendationItem(
                    name="Azithromycin 500mg (Allergy-Safe Alternative)",
                    category="tablet",
                    dosage_guidance="500mg once daily if bacterial infection is confirmed on clinical exam",
                    duration="3 to 5 days",
                    clinical_rationale="Macrolide alternative avoiding beta-lactam cross-reactivity.",
                    doctor_alignment=f"Selected per {doctor.specialization} safety-first philosophy.",
                    allergy_safety="safe",
                    allergy_note=safe_suffix,
                )
            )
        else:
            items.append(
                RecommendationItem(
                    name="Targeted Antipyretic — Paracetamol 500mg",
                    category="tablet",
                    dosage_guidance="500mg every 6–8 hours as needed for fever > 100.4°F (max 3g/day)",
                    duration="3 to 5 days as needed",
                    clinical_rationale="Gentle symptomatic fever and discomfort control while awaiting exam/cultures.",
                    doctor_alignment=f"Aligned with {persona_label}.",
                    allergy_safety="safe",
                    allergy_note=safe_suffix,
                )
            )
        items.append(
            RecommendationItem(
                name="CBC, CRP & Targeted Infection Panel",
                category="diagnostic_workup",
                dosage_guidance="Complete blood count with differential and C-reactive protein",
                duration="Immediate baseline",
                clinical_rationale="Distinguishes viral vs. bacterial etiology before starting antibiotics.",
                doctor_alignment=f"Reflects {doctor.specialization} diagnostic workup focus.",
                allergy_safety="safe",
                allergy_note=safe_suffix,
            )
        )
    else:
        primary_assessment = (
            f"Personalized clinical care plan for {patient.full_name} guided by {doctor.full_name}'s {doctor.specialization} profile and patient Mini-Drive context."
        )
        items.append(
            RecommendationItem(
                name="Acetaminophen / Paracetamol 500mg (if symptomatic pain/fever)",
                category="tablet",
                dosage_guidance="500mg orally as needed every 6–8 hours (avoid exceeding 3g/24h)",
                duration="Short-term 3–5 days PRN",
                clinical_rationale="First-line analgesic/antipyretic avoiding gastric or NSAID sensitivity.",
                doctor_alignment=f"Tailored to {persona_label}.",
                allergy_safety="safe",
                allergy_note=safe_suffix,
            )
        )
        items.append(
            RecommendationItem(
                name="Baseline Blood & Vitals Workup",
                category="diagnostic_workup",
                dosage_guidance="CBC, CMP, and resting vital signs review",
                duration="Prior to or during consultation",
                clinical_rationale="Establishes objective physiological baseline across uploaded Mini-Drive records.",
                doctor_alignment=f"Supports {doctor.specialization} structured assessment.",
                allergy_safety="safe",
                allergy_note=safe_suffix,
            )
        )

    # Check NSAID / Ibuprofen allergy explicitly if patient has one and pain/inflammation is mentioned
    has_nsaid_allergy = any(
        any(tok in a.allergen.lower() for tok in ("ibuprofen", "nsaid", "aspirin", "naproxen"))
        for a in allergies
    )
    if has_nsaid_allergy and not any(i.allergy_safety == "contraindicated" for i in items):
        items.append(
            RecommendationItem(
                name="Ibuprofen / NSAIDs (AVOID)",
                category="tablet",
                dosage_guidance="Do not administer",
                duration="Contraindicated",
                clinical_rationale="NSAID class screened against patient Mini-Drive allergy profile.",
                doctor_alignment="Safety cross-check enforced.",
                allergy_safety="contraindicated",
                allergy_note="CONTRAINDICATED: Patient has documented NSAID/Ibuprofen allergy.",
            )
        )

    items.append(
        RecommendationItem(
            name="Structured Hydration, Nutrition & Sleep Hygiene Plan",
            category="lifestyle_cure",
            dosage_guidance="2–2.5L daily hydration (unless fluid-restricted), balanced low-glycemic meals, 7–8h sleep",
            duration="Ongoing daily regimen",
            clinical_rationale="Foundational recovery and cardiometabolic stabilization.",
            doctor_alignment=f"Supports {doctor.communication_style or 'patient-centered'} recovery.",
            allergy_safety="safe",
            allergy_note=safe_suffix,
        )
    )

    # Re-run allergy safety pass across all generated items
    checked_items: List[RecommendationItem] = []
    for item in items:
        safety, note = _check_allergy_conflict(
            f"{item.name} {item.clinical_rationale} {item.dosage_guidance}", allergies
        )
        if safety != "safe" and item.allergy_safety == "safe":
            item.allergy_safety = safety  # type: ignore[assignment]
            item.allergy_note = note
        checked_items.append(item)

    cautions: List[str] = [
        "All recommendations are decision-support drafts requiring physician sign-off prior to prescribing."
    ]
    if patient.is_senior or (patient.age and patient.age >= 60):
        cautions.append("Senior patient profile: start low, go slow, and verify renal/hepatic clearance.")
    if allergies:
        cautions.append(
            "Documented allergies screened: "
            + "; ".join(f"{a.allergen} ({a.severity} {a.allergy_type})" for a in allergies)
        )
    if reports:
        cautions.append(f"Incorporated context from {len(reports)} Mini-Drive report(s).")

    return {
        "primary_assessment": primary_assessment,
        "recommendations": [i.model_dump() for i in checked_items],
        "cautions": cautions,
        "disclaimer": (
            "Clinical decision support only — not a final prescription. Attending physician must confirm "
            "dosing, renal/hepatic labs, drug-drug interactions, and patient allergies before issuing orders."
        ),
    }


@router.post("/clinical/recommend-treatment", response_model=TreatmentRecommendResponse)
async def recommend_treatment(payload: TreatmentRecommendRequest):
    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    doctor = await repo.get_doctor(payload.doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor profile not found.")

    allergies = await repo.list_patient_allergies(payload.patient_id)
    reports = await repo.list_patient_reports(payload.patient_id)
    ledger = await repo.get_ledger_entries(payload.patient_id, payload.doctor_id)

    ledger_snippets: List[str] = []
    for ev in ledger[-12:]:
        etype = ev.content.get("entry_type", "event")
        if etype == "intake_chat":
            ledger_snippets.append(f"Patient intake: {ev.content.get('message', '')}")
            if ev.content.get("report_text"):
                ledger_snippets.append(f"Intake PDF ({ev.content.get('report_filename', '')}): {str(ev.content.get('report_text'))[:600]}")
        elif etype == "clinical_brief":
            ledger_snippets.append(f"Clinical brief: {_strip_html(str(ev.content.get('html_brief', '')))[:600]}")
        elif etype == "post_care_protocol":
            ledger_snippets.append(f"Prior post-care: {ev.content.get('instructions', '')}")
        elif etype == "shared_doctor_record":
            ledger_snippets.append(f"Shared record: {ev.content.get('note', '')} {ev.content.get('shared_brief_text', '')[:400]}")

    report_snippets: List[str] = []
    for r in reports[:6]:
        analysis_part = f" | AI Summary: {r.ai_analysis.summary}" if r.ai_analysis else ""
        report_snippets.append(f"{r.title} ({r.category}): {(r.extracted_text or '')[:800]}{analysis_part}")

    allergy_summary = [
        f"{a.allergen} ({a.allergy_type}, severity={a.severity}, reaction={a.reaction or 'unspecified'})"
        for a in allergies
    ]
    doctor_persona_used = (
        f"{doctor.persona.archetype} — {doctor.persona.treatment_philosophy or doctor.specialization}"
        if doctor.persona
        else f"{doctor.specialization} | Types: {', '.join(doctor.doctor_types) or 'General'} | Skills: {', '.join(doctor.skills) or 'Clinical Care'}"
    )

    parsed_result: Optional[Dict[str, Any]] = None
    if settings.use_gemini or settings.openrouter_api_key.strip():
        doctor_context = {
            "name": doctor.full_name,
            "specialization": doctor.specialization,
            "doctor_types": doctor.doctor_types,
            "skills": doctor.skills,
            "communication_style": doctor.communication_style,
            "system_preferences": doctor.system_preferences,
            "persona": doctor.persona.model_dump() if doctor.persona else None,
        }
        patient_context = {
            "name": patient.full_name,
            "age": patient.age,
            "gender": patient.gender,
            "weight": f"{patient.weight_value} {patient.weight_unit}" if patient.weight_value else None,
            "height": f"{patient.height_value} {patient.height_unit}" if patient.height_value else None,
            "is_senior": patient.is_senior,
            "allergies": allergy_summary,
            "reports": report_snippets,
            "ledger_context": ledger_snippets,
            "focus_notes": payload.focus_notes,
        }
        lang_rule = build_language_rule(payload.language, json_mode=True)
        sys_prompt = (
            "You are Prana Clinical Decision Support. Generate personalized treatment, medication, workup, and lifestyle "
            "recommendations tailored to BOTH the doctor's clinical persona/skills/specialty AND the patient's demographics, "
            "reports, ledger symptoms, and documented ALLERGIES.\n"
            "CRITICAL SAFETY RULE: Cross-check every drug/substance against the patient's allergies (including cross-reactive classes "
            "such as Penicillin <-> Amoxicillin/Ampicillin/Beta-lactams, Sulfa <-> TMP-SMX, NSAID <-> Ibuprofen/Naproxen/Aspirin). "
            "If an allergen or cross-reactive drug is mentioned or considered, mark allergy_safety as 'contraindicated' (for moderate/severe) "
            "or 'caution' (for mild) and provide a safe alternative in allergy_note.\n"
            f"{lang_rule}\n"
            "Return ONLY valid JSON matching:\n"
            "{\n"
            '  "primary_assessment": str,\n'
            '  "recommendations": [{\n'
            '    "name": str,\n'
            '    "category": "tablet" | "syrup_or_injection" | "topical" | "lifestyle_cure" | "diagnostic_workup",\n'
            '    "dosage_guidance": str,\n'
            '    "duration": str,\n'
            '    "clinical_rationale": str,\n'
            '    "doctor_alignment": str,\n'
            '    "allergy_safety": "safe" | "caution" | "contraindicated",\n'
            '    "allergy_note": str\n'
            "  }],\n"
            '  "cautions": [str],\n'
            '  "disclaimer": str\n'
            "}"
        )
        try:
            raw = await openrouter_client.chat_completion(
                [
                    {"role": "system", "content": sys_prompt},
                    {
                        "role": "user",
                        "content": f"Doctor Profile: {json.dumps(doctor_context)}\nPatient Context: {json.dumps(patient_context)}",
                    },
                ],
                temperature=0.2,
                max_tokens=1400,
            )
            parsed_result = _extract_json_object(raw)
        except Exception:
            parsed_result = None

    if not parsed_result or not isinstance(parsed_result.get("recommendations"), list) or not parsed_result["recommendations"]:
        combined_text = " ".join(ledger_snippets + report_snippets)
        parsed_result = _deterministic_treatment_fallback(
            patient=patient,
            doctor=doctor,
            allergies=allergies,
            reports=reports,
            context_text=combined_text,
            focus_notes=payload.focus_notes,
        )

    normalized_recs: List[RecommendationItem] = []
    for raw_item in parsed_result.get("recommendations", []):
        if not isinstance(raw_item, dict):
            continue
        name = str(raw_item.get("name") or "").strip()
        if not name:
            continue
        cat = str(raw_item.get("category") or "tablet").strip()
        if cat not in _VALID_REC_CATEGORIES:
            cat = "tablet"
        safety = str(raw_item.get("allergy_safety") or "safe").strip().lower()
        if safety not in ("safe", "caution", "contraindicated"):
            safety = "safe"
        note = str(raw_item.get("allergy_note") or "").strip()

        # Enforce programmatic allergy cross-check on top of LLM output
        det_safety, det_note = _check_allergy_conflict(
            f"{name} {raw_item.get('clinical_rationale', '')} {raw_item.get('dosage_guidance', '')}",
            allergies,
        )
        if det_safety == "contraindicated":
            safety = "contraindicated"
            note = det_note if not note else f"{det_note} | {note}"
        elif det_safety == "caution" and safety == "safe":
            safety = "caution"
            note = det_note if not note else f"{det_note} | {note}"

        normalized_recs.append(
            RecommendationItem(
                name=name,
                category=cat,  # type: ignore[arg-type]
                dosage_guidance=str(raw_item.get("dosage_guidance") or "As directed by attending physician"),
                duration=str(raw_item.get("duration") or "Per clinical follow-up"),
                clinical_rationale=str(raw_item.get("clinical_rationale") or "Clinically indicated based on patient profile."),
                doctor_alignment=str(raw_item.get("doctor_alignment") or f"Aligned with {doctor.specialization}"),
                allergy_safety=safety,  # type: ignore[arg-type]
                allergy_note=note,
            )
        )

    if not normalized_recs:
        fallback = _deterministic_treatment_fallback(
            patient, doctor, allergies, reports, " ".join(ledger_snippets + report_snippets), payload.focus_notes
        )
        normalized_recs = [RecommendationItem(**r) for r in fallback["recommendations"]]

    cautions_raw = parsed_result.get("cautions")
    cautions = [str(c).strip() for c in cautions_raw if str(c).strip()] if isinstance(cautions_raw, list) else []
    if not cautions:
        cautions = ["Physician confirmation required before dispensing or altering active medications."]

    return TreatmentRecommendResponse(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        doctor_persona_used=doctor_persona_used,
        patient_allergies_checked=[f"{a.allergen} ({a.severity})" for a in allergies],
        primary_assessment=str(parsed_result.get("primary_assessment") or f"Clinical decision support summary for {patient.full_name}."),
        recommendations=normalized_recs,
        cautions=cautions,
        disclaimer=str(
            parsed_result.get("disclaimer")
            or "AI-generated clinical decision support only. Final diagnosis and prescription remain the responsibility of the licensed physician."
        ),
        generated_at=datetime.now(timezone.utc).isoformat(),
    )
