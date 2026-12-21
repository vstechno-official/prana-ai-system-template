from datetime import datetime, timezone
import json
import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from app.config import settings
from app.db import repo
from app.schemas import (
    AddAllergyRequest,
    AnalyzeDriveRequest,
    AnalyzeReportRequest,
    ConnectionActionRequest,
    ConversationSummaryResponse,
    DoctorInterviewFinalizeRequest,
    DoctorInterviewMessage,
    DoctorInterviewRequest,
    DoctorInterviewResponse,
    DoctorPersona,
    DoctorProfile,
    DriveAnalysisResponse,
    PatientAllergyItem,
    PatientDoctorConnection,
    PatientMiniDriveResponse,
    PatientReportRecord,
    ReportAnalysis,
    ReportFinding,
    SummarizeHistoryRequest,
    UploadReportRequest,
    UserProfile,
)
from app.services.openrouter import build_language_rule, openrouter_client

router = APIRouter(prefix="/api", tags=["drive"])

_TOTAL_INTERVIEW_STEPS = 5

_INTERVIEW_TOPICS = [
    (
        "Core Specialties & Multi-Skills",
        "Welcome to Prana Doctor Onboarding. Let's build your Clinical Persona (Step 1 of 5). "
        "Beyond your primary specialty, what sub-specialties, clinical procedures, or multi-disciplinary skills "
        "do you most want patients and colleagues to know you for?",
    ),
    (
        "Ideal Patient Demographics & Conditions",
        "Step 2 of 5: Which patient populations and clinical conditions do you feel you serve best "
        "(for example: elderly patients with chronic comorbidities, metabolic/cardiac prevention, acute pediatrics, or complex diagnostics)?",
    ),
    (
        "Bedside Communication & Explanation Tone",
        "Step 3 of 5: How would you describe your bedside communication style and explanation tone "
        "(e.g., science-first and data-driven, warm and reassuring, concise and action-oriented, or bilingual family-inclusive)?",
    ),
    (
        "Diagnostic & Lab Workup Focus",
        "Step 4 of 5: When reviewing a new patient's Mini-Drive reports and labs, what diagnostic markers, "
        "trends, or baseline investigations do you prioritize first?",
    ),
    (
        "Medication Philosophy & Red-Flag Triage Style",
        "Step 5 of 5: Finally, what is your medication and treatment philosophy "
        "(e.g., conservative lifestyle-first vs. guideline-directed early intervention) and how do you handle red-flag triage escalations?",
    ),
]


class DoctorConnectionRequest(BaseModel):
    patient_id: str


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


def _build_deterministic_persona(
    doctor: DoctorProfile,
    transcript: List[DoctorInterviewMessage],
    doctor_types: Optional[List[str]],
    skills: Optional[List[str]],
    languages: Optional[List[str]],
) -> DoctorPersona:
    user_answers = [m.content.strip() for m in transcript if m.role == "user" and m.content.strip()]
    joined = " ".join(user_answers).lower()

    effective_types = doctor_types if doctor_types is not None else doctor.doctor_types
    effective_skills = skills if skills is not None else doctor.skills
    effective_langs = languages if languages is not None else doctor.languages

    if any(k in joined for k in ("science", "evidence", "data", "pathophysiology", "guideline")):
        tone = "Evidence-based, structured, and pathophysiology-focused"
        archetype = f"Evidence-Driven {doctor.specialization} Specialist"
    elif any(k in joined for k in ("warm", "gentle", "empath", "senior", "family", "reassur")):
        tone = "Warm, empathetic, and family-inclusive"
        archetype = f"Compassionate {doctor.specialization} Guide"
    else:
        tone = doctor.communication_style or "Clear, collaborative, and patient-centered"
        archetype = f"Integrative {doctor.specialization} Clinician"

    ideal_profiles: List[str] = []
    if any(k in joined for k in ("senior", "elder", "geriatric", "older")):
        ideal_profiles.append("Senior & geriatric care")
    if any(k in joined for k in ("chronic", "diabetes", "hypertension", "cardiac", "metabolic")):
        ideal_profiles.append("Chronic disease & metabolic management")
    if any(k in joined for k in ("prevent", "wellness", "lifestyle")):
        ideal_profiles.append("Preventive & lifestyle optimization")
    if not ideal_profiles:
        ideal_profiles = [
            f"{doctor.specialization} consultations",
            *(effective_types[:2] if effective_types else ["General adult & longitudinal care"]),
        ]

    diagnostic_focus = (
        user_answers[3][:220]
        if len(user_answers) > 3
        else f"Targeted {doctor.specialization} biomarkers, vitals, and longitudinal lab trends"
    )
    treatment_philosophy = (
        user_answers[4][:220]
        if len(user_answers) > 4
        else "Allergy-screened, guideline-aligned pharmacotherapy paired with sustainable lifestyle habits"
    )
    triage_style = (
        "Immediate escalation for chest pain, acute dyspnea, neurological deficits, or critical lab flags"
    )
    strengths = list(dict.fromkeys([*effective_skills[:4], *effective_types[:2]]))
    if not strengths:
        strengths = [doctor.specialization, "Structured clinical synthesis", "Safety-first prescribing"]

    summary_parts = [
        f"{doctor.full_name} practices as a {archetype}",
        f"fluent in {', '.join(effective_langs[:3]) or 'English'}",
    ]
    if effective_skills:
        summary_parts.append(f"with specialized skills in {', '.join(effective_skills[:4])}")
    if user_answers:
        summary_parts.append(f"Key focus: {user_answers[0][:140]}")

    return DoctorPersona(
        archetype=archetype,
        summary="; ".join(summary_parts) + ".",
        ideal_patient_profiles=ideal_profiles[:5],
        communication_tone=tone,
        diagnostic_focus=diagnostic_focus,
        treatment_philosophy=treatment_philosophy,
        strengths=strengths[:6],
        triage_style=triage_style,
        generated_at=datetime.now(timezone.utc).isoformat(),
    )


def _parse_deterministic_lab_findings(text: str) -> List[ReportFinding]:
    findings: List[ReportFinding] = []
    src = text or ""

    hba1c = re.search(r"hba1c\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*%?", src, flags=re.IGNORECASE)
    if hba1c:
        val = float(hba1c.group(1))
        status = "critical" if val >= 9.0 else ("high" if val >= 6.5 else "normal")
        findings.append(
            ReportFinding(
                parameter="HbA1c",
                value=str(val),
                unit="%",
                status=status,  # type: ignore[arg-type]
                reference_range="< 5.7% normal | >= 6.5% diabetic",
            )
        )

    glucose = re.search(
        r"(?:fasting\s+glucose|blood\s+sugar|fbs|glucose)\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(mg/dL)?",
        src,
        flags=re.IGNORECASE,
    )
    if glucose:
        val = float(glucose.group(1))
        status = "critical" if val >= 250 else ("high" if val >= 126 else ("low" if val < 70 else "normal"))
        findings.append(
            ReportFinding(
                parameter="Fasting Glucose",
                value=str(int(val) if val.is_integer() else val),
                unit="mg/dL",
                status=status,  # type: ignore[arg-type]
                reference_range="70 - 99 mg/dL",
            )
        )

    bp = re.search(
        r"(?:bp|blood\s+pressure)\s*[:=\-]?\s*(\d{2,3})\s*/\s*(\d{2,3})",
        src,
        flags=re.IGNORECASE,
    )
    if bp:
        sys_v, dia_v = int(bp.group(1)), int(bp.group(2))
        status = "critical" if sys_v >= 180 or dia_v >= 120 else ("high" if sys_v >= 140 or dia_v >= 90 else ("low" if sys_v < 90 else "normal"))
        findings.append(
            ReportFinding(
                parameter="Blood Pressure",
                value=f"{sys_v}/{dia_v}",
                unit="mmHg",
                status=status,  # type: ignore[arg-type]
                reference_range="< 120/80 mmHg",
            )
        )

    hb = re.search(
        r"(?:hemoglobin|haemoglobin|\bhb\b)\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(g/dL)?",
        src,
        flags=re.IGNORECASE,
    )
    if hb:
        val = float(hb.group(1))
        status = "critical" if val < 8.0 else ("low" if val < 12.0 else ("high" if val > 17.5 else "normal"))
        findings.append(
            ReportFinding(
                parameter="Hemoglobin",
                value=str(val),
                unit="g/dL",
                status=status,  # type: ignore[arg-type]
                reference_range="12.0 - 17.0 g/dL",
            )
        )

    chol = re.search(
        r"(?:total\s+cholesterol|cholesterol|ldl)\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(mg/dL)?",
        src,
        flags=re.IGNORECASE,
    )
    if chol:
        val = float(chol.group(1))
        label = "LDL Cholesterol" if "ldl" in chol.group(0).lower() else "Cholesterol"
        threshold = 130 if label == "LDL Cholesterol" else 200
        status = "high" if val >= threshold else "normal"
        findings.append(
            ReportFinding(
                parameter=label,
                value=str(int(val) if val.is_integer() else val),
                unit="mg/dL",
                status=status,  # type: ignore[arg-type]
                reference_range=f"< {threshold} mg/dL",
            )
        )

    spo2 = re.search(r"(?:spo2|oxygen\s+saturation)\s*[:=\-]?\s*(\d{2,3})\s*%?", src, flags=re.IGNORECASE)
    if spo2:
        val = int(spo2.group(1))
        status = "critical" if val < 90 else ("low" if val < 95 else "normal")
        findings.append(
            ReportFinding(
                parameter="SpO2",
                value=str(val),
                unit="%",
                status=status,  # type: ignore[arg-type]
                reference_range="95 - 100%",
            )
        )

    tsh = re.search(r"\btsh\b\s*[:=\-]?\s*(\d+(?:\.\d+)?)", src, flags=re.IGNORECASE)
    if tsh:
        val = float(tsh.group(1))
        status = "high" if val > 4.5 else ("low" if val < 0.4 else "normal")
        findings.append(
            ReportFinding(
                parameter="TSH",
                value=str(val),
                unit="mIU/L",
                status=status,  # type: ignore[arg-type]
                reference_range="0.4 - 4.5 mIU/L",
            )
        )

    creatinine = re.search(r"creatinine\s*[:=\-]?\s*(\d+(?:\.\d+)?)", src, flags=re.IGNORECASE)
    if creatinine:
        val = float(creatinine.group(1))
        status = "high" if val > 1.3 else "normal"
        findings.append(
            ReportFinding(
                parameter="Serum Creatinine",
                value=str(val),
                unit="mg/dL",
                status=status,  # type: ignore[arg-type]
                reference_range="0.6 - 1.3 mg/dL",
            )
        )

    return findings


def _check_allergy_mentions_in_report(
    report: PatientReportRecord, allergies: List[PatientAllergyItem]
) -> List[str]:
    blob = f"{report.title} {report.extracted_text}".lower()
    interactions: List[str] = []
    for al in allergies:
        if al.allergen.strip().lower() in blob:
            interactions.append(
                f"Report mentions '{al.allergen}', matching patient's {al.severity} {al.allergy_type} allergy."
            )
    if not interactions and allergies:
        interactions.append(
            "No direct allergen conflict detected in report text; patient allergies ("
            + ", ".join(a.allergen for a in allergies)
            + ") remain active for prescribing checks."
        )
    return interactions


def _deterministic_report_analysis(
    report: PatientReportRecord,
    patient: UserProfile,
    allergies: List[PatientAllergyItem],
) -> ReportAnalysis:
    findings = _parse_deterministic_lab_findings(report.extracted_text or "")
    abnormal_flags = [
        f"{f.parameter}: {f.value} {f.unit} ({f.status.upper()})".strip()
        for f in findings
        if f.status in ("high", "low", "critical")
    ]
    allergy_interactions = _check_allergy_mentions_in_report(report, allergies)

    if findings:
        summary = (
            f"Parsed {len(findings)} clinical marker(s) from {report.title} ({report.filename}). "
            + (f"Flagged {len(abnormal_flags)} abnormal reading(s)." if abnormal_flags else "All parsed markers are within standard reference ranges.")
        )
        patient_friendly = (
            f"Your report '{report.title}' shows "
            + (
                f"the following values needing your doctor's review: {', '.join(abnormal_flags)}."
                if abnormal_flags
                else "measurements within expected ranges based on automated extraction."
            )
        )
    else:
        excerpt = (report.extracted_text or "").strip()[:180]
        summary = f"Structured review of {report.title} ({report.category}): {excerpt or 'Document stored in Mini-Drive.'}"
        patient_friendly = f"Your document '{report.title}' has been saved and summarized for your doctor's review."

    follow_ups = [
        "Discuss these findings with your connected physician during your upcoming consultation."
    ]
    if abnormal_flags:
        follow_ups.append("Correlate abnormal markers with current symptoms, medications, and repeat confirmatory labs.")

    return ReportAnalysis(
        summary=summary,
        patient_friendly_summary=patient_friendly,
        clinical_interpretation=(
            f"Report '{report.title}' for {patient.full_name} ({report.category}). "
            + ("; ".join(abnormal_flags) if abnormal_flags else "No numeric out-of-range biomarkers parsed.")
        ),
        key_findings=findings,
        abnormal_flags=abnormal_flags,
        allergy_interactions=allergy_interactions,
        recommended_follow_ups=follow_ups,
        analyzed_at=datetime.now(timezone.utc).isoformat(),
    )


# ---------------------------------------------------------------------------
# 1. Doctor Onboarding Interview & Persona Finalization
# ---------------------------------------------------------------------------


@router.post("/doctors/{doctor_id}/onboarding/interview", response_model=DoctorInterviewResponse)
async def doctor_onboarding_interview(doctor_id: str, payload: DoctorInterviewRequest):
    doctor = await repo.get_doctor(doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found.")

    user_turns = sum(1 for m in payload.messages if m.role == "user")
    if user_turns >= _TOTAL_INTERVIEW_STEPS:
        step = _TOTAL_INTERVIEW_STEPS
        ready = True
        fallback_reply = (
            "Thank you! I now have all 5 dimensions of your clinical identity—your specialties & skills, "
            "ideal patient profiles, communication tone, diagnostic focus, and treatment/triage philosophy. "
            "Click 'Finalize Persona' to generate and activate your Prana Clinical Persona."
        )
    else:
        step = user_turns + 1
        ready = False
        topic_name, fallback_reply = _INTERVIEW_TOPICS[step - 1]

    reply = fallback_reply
    if settings.use_gemini or settings.openrouter_api_key.strip():
        topic_label = (
            "Interview complete — summarize readiness to finalize"
            if ready
            else _INTERVIEW_TOPICS[step - 1][0]
        )
        resolved_spec = (payload.specialization or "").strip() or doctor.specialization
        sys_prompt = (
            "You are Prana conducting a 5-step structured onboarding interview with a physician to build their Clinical Persona. "
            f"Doctor: {doctor.full_name} ({resolved_spec}). "
            f"Doctor types: {payload.doctor_types or doctor.doctor_types}. "
            f"Skills: {payload.skills or doctor.skills}. "
            f"Languages: {payload.languages or doctor.languages}. "
            f"Current step: {step} of {_TOTAL_INTERVIEW_STEPS} ({topic_label}). "
            + (
                "Acknowledge the doctor's final response concisely and let them know all 5 steps are complete and ready to finalize."
                if ready
                else f"Briefly acknowledge their previous answer (if any) in 1 sentence, then ask a focused question covering ONLY Step {step}: {topic_label}."
            )
        )
        llm_messages: List[Dict[str, str]] = [{"role": "system", "content": sys_prompt}]
        for m in payload.messages[-10:]:
            llm_messages.append({"role": m.role, "content": m.content})
        if len(llm_messages) == 1:
            llm_messages.append({"role": "user", "content": "Please begin Step 1 of my onboarding interview."})
        try:
            candidate = await openrouter_client.chat_completion(
                llm_messages, temperature=0.3, max_tokens=300
            )
            if candidate and candidate.strip():
                reply = candidate.strip()
        except Exception:
            reply = fallback_reply

    return DoctorInterviewResponse(
        reply=reply,
        step=step,
        total_steps=_TOTAL_INTERVIEW_STEPS,
        ready_to_finalize=ready,
    )


@router.post("/doctors/{doctor_id}/onboarding/finalize", response_model=DoctorProfile)
async def finalize_doctor_onboarding(doctor_id: str, payload: DoctorInterviewFinalizeRequest):
    doctor = await repo.get_doctor(doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found.")

    persona: Optional[DoctorPersona] = None
    if settings.use_gemini or settings.openrouter_api_key.strip():
        sys_prompt = (
            "Synthesize a structured DoctorPersona JSON from the physician onboarding interview transcript.\n"
            "Return ONLY valid JSON with keys: "
            '{"archetype": str, "summary": str, "ideal_patient_profiles": [str], '
            '"communication_tone": str, "diagnostic_focus": str, "treatment_philosophy": str, '
            '"strengths": [str], "triage_style": str}.'
        )
        resolved_spec = (payload.specialization or "").strip() or doctor.specialization
        user_content = {
            "doctor_name": doctor.full_name,
            "specialization": resolved_spec,
            "doctor_types": payload.doctor_types or doctor.doctor_types,
            "skills": payload.skills or doctor.skills,
            "languages": payload.languages or doctor.languages,
            "practice_start_year": payload.practice_start_year or doctor.practice_start_year,
            "transcript": [m.model_dump() for m in payload.transcript],
        }
        try:
            raw = await openrouter_client.chat_completion(
                [
                    {"role": "system", "content": sys_prompt},
                    {"role": "user", "content": json.dumps(user_content)},
                ],
                temperature=0.2,
                max_tokens=700,
            )
            parsed = _extract_json_object(raw)
            if parsed and parsed.get("archetype") and parsed.get("summary"):
                persona = DoctorPersona(
                    archetype=str(parsed.get("archetype")),
                    summary=str(parsed.get("summary")),
                    ideal_patient_profiles=[str(x) for x in (parsed.get("ideal_patient_profiles") or []) if str(x).strip()],
                    communication_tone=str(parsed.get("communication_tone") or ""),
                    diagnostic_focus=str(parsed.get("diagnostic_focus") or ""),
                    treatment_philosophy=str(parsed.get("treatment_philosophy") or ""),
                    strengths=[str(x) for x in (parsed.get("strengths") or []) if str(x).strip()],
                    triage_style=str(parsed.get("triage_style") or ""),
                    generated_at=datetime.now(timezone.utc).isoformat(),
                )
        except Exception:
            persona = None

    if persona is None:
        persona = _build_deterministic_persona(
            doctor=doctor,
            transcript=payload.transcript,
            doctor_types=payload.doctor_types,
            skills=payload.skills,
            languages=payload.languages,
        )

    updated = await repo.save_doctor_persona(
        doctor_id=doctor_id,
        persona=persona,
        specialization=payload.specialization,
        doctor_types=payload.doctor_types,
        skills=payload.skills,
        languages=payload.languages,
        practice_start_year=payload.practice_start_year,
        hospital_associations=payload.hospital_associations,
        system_preferences=payload.system_preferences,
        onboarding_completed=True,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return updated


# ---------------------------------------------------------------------------
# 2. Patient Mini-Drive & Doctor-Patient Connections
# ---------------------------------------------------------------------------


@router.get("/patients/{patient_id}/drive", response_model=PatientMiniDriveResponse)
async def get_patient_mini_drive(
    patient_id: str,
    doctor_id: Optional[str] = Query(default=None),
):
    patient = await repo.get_user(patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")

    if doctor_id:
        connected = await repo.is_doctor_connected(patient_id, doctor_id)
        if not connected:
            raise HTTPException(
                status_code=403,
                detail="Access denied: Doctor must be connected with the patient before viewing their Mini-Drive.",
            )

    allergies = await repo.list_patient_allergies(patient_id)
    reports = await repo.list_patient_reports(patient_id)
    connections = await repo.list_patient_connections(patient_id)
    ledger_entries = await repo.get_ledger_entries(patient_id)

    intake_summary: List[str] = []
    for entry in ledger_entries:
        etype = entry.content.get("entry_type", "")
        if etype == "intake_chat":
            msg = str(entry.content.get("message") or "").strip()
            if msg:
                intake_summary.append(msg[:280])
            if entry.content.get("report_filename"):
                intake_summary.append(
                    f"Intake attachment ({entry.content.get('report_filename')}): "
                    f"{str(entry.content.get('report_text') or '')[:220]}"
                )
        elif etype == "post_care_protocol":
            instr = str(entry.content.get("instructions") or "").strip()
            if instr:
                intake_summary.append(f"Post-care protocol: {instr[:220]}")

    return PatientMiniDriveResponse(
        patient=patient,
        allergies=allergies,
        reports=reports,
        connections=connections,
        intake_summary=list(dict.fromkeys(intake_summary))[-12:],
    )


@router.post("/patients/{patient_id}/drive/history-summary", response_model=ConversationSummaryResponse)
async def summarize_patient_history(patient_id: str, payload: SummarizeHistoryRequest):
    patient = await repo.get_user(patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")

    entries = await repo.get_ledger_entries(patient_id)
    lines: List[str] = []
    doctor_ids = set()
    for entry in entries:
        etype = entry.content.get("entry_type", "event")
        if etype in ("clinical_brief", "appointment_booked", "doctor_added_patient"):
            continue
        if etype in ("intake_chat", "intake_reply", "post_care_query", "post_care_reply"):
            text = entry.content.get("message") or entry.content.get("question") or ""
        elif etype == "post_care_protocol":
            text = (
                f"Instructions: {entry.content.get('instructions', '')} | "
                f"Medications: {entry.content.get('medications', [])}"
            )
        elif etype == "doctor_escalation":
            text = f"Escalation: {entry.content.get('reason', '')} | Question: {entry.content.get('question', '')}"
        elif etype == "emergency_beacon":
            text = f"Emergency beacon ({entry.content.get('protocol', '')}): {entry.content.get('notes', '')}"
        elif etype == "shared_doctor_record":
            text = (
                f"Shared record from {entry.content.get('source_doctor_name', 'colleague')}: "
                f"{entry.content.get('note', '')}"
            )
        else:
            text = str(entry.content)
        text = str(text).strip()
        if not text:
            continue
        speaker = "Patient" if entry.role == "User" else ("Doctor/System" if entry.role == "System" else "Prana AI")
        lines.append(f"[{entry.timestamp}] {speaker} ({etype}): {text[:1500]}")
        if entry.doctor_id:
            doctor_ids.add(entry.doctor_id)

    if not lines:
        return ConversationSummaryResponse(
            patient_id=patient_id,
            summary="No conversation history to summarize yet.",
            entry_count=0,
            summarized_at=datetime.now(timezone.utc).isoformat(),
        )

    summary = ""
    if settings.use_gemini or settings.openrouter_api_key.strip():
        lang_rule = build_language_rule(payload.language)
        sys_prompt = (
            "You are Prana. Summarize the patient's complete conversation history across all doctors into a short, "
            "patient-friendly history summary. Include key symptoms, timeline, reports mentioned, doctor instructions, "
            "and open follow-ups. Do NOT diagnose, prescribe, or invent facts not present in the history. "
            "Use plain paragraphs or short bullet points.\n"
            f"{lang_rule}"
        )
        try:
            summary = (
                await openrouter_client.chat_completion(
                    [
                        {"role": "system", "content": sys_prompt},
                        {"role": "user", "content": "\n".join(lines[-200:])},
                    ],
                    temperature=0.2,
                    max_tokens=700,
                )
            ).strip()
        except Exception:
            summary = ""

    if not summary:
        # ponytail: deterministic fallback; swap for richer local summarizer if LLM output is needed offline
        summary = (
            f"Conversation history for {patient.full_name}: {len(lines)} logged event(s) across "
            f"{len(doctor_ids)} doctor(s). Latest: {lines[-1][:280]}"
        )

    return ConversationSummaryResponse(
        patient_id=patient_id,
        summary=summary,
        entry_count=len(lines),
        summarized_at=datetime.now(timezone.utc).isoformat(),
    )


@router.post("/patients/{patient_id}/allergies", response_model=PatientAllergyItem)
async def add_patient_allergy(patient_id: str, payload: AddAllergyRequest):
    patient = await repo.get_user(patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    return await repo.add_patient_allergy(
        patient_id=patient_id,
        allergen=payload.allergen,
        allergy_type=payload.allergy_type,
        severity=payload.severity,
        reaction=payload.reaction,
    )


@router.delete("/patients/{patient_id}/allergies/{allergy_id}")
async def delete_patient_allergy(patient_id: str, allergy_id: str):
    deleted = await repo.delete_patient_allergy(patient_id, allergy_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Allergy record not found.")
    return {"ok": True}


@router.post("/patients/{patient_id}/reports", response_model=PatientReportRecord)
async def upload_patient_report(patient_id: str, payload: UploadReportRequest):
    patient = await repo.get_user(patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    return await repo.add_patient_report(
        patient_id=patient_id,
        title=payload.title,
        category=payload.category,
        filename=payload.filename,
        mime_type=payload.mime_type,
        file_size=payload.file_size,
        extracted_text=payload.extracted_text,
        file_data_url=payload.file_data_url,
    )


@router.delete("/patients/{patient_id}/reports/{report_id}")
async def delete_patient_report(patient_id: str, report_id: str):
    deleted = await repo.delete_patient_report(patient_id, report_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Report not found.")
    return {"ok": True}


@router.post("/patients/{patient_id}/connections", response_model=PatientDoctorConnection)
async def set_patient_doctor_connection(patient_id: str, payload: ConnectionActionRequest):
    patient = await repo.get_user(patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    doctor = await repo.get_doctor(payload.doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor profile not found.")
    return await repo.upsert_patient_doctor_connection(
        patient_id=patient_id,
        doctor_id=payload.doctor_id,
        status=payload.status,
        initiated_by="patient",
    )


@router.post("/doctors/{doctor_id}/request-connection", response_model=PatientDoctorConnection)
async def request_doctor_connection(doctor_id: str, payload: DoctorConnectionRequest):
    doctor = await repo.get_doctor(doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor profile not found.")
    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")

    if await repo.is_doctor_connected(payload.patient_id, doctor_id):
        existing = await repo.list_patient_connections(payload.patient_id)
        for conn in existing:
            if conn.doctor_id == doctor_id and conn.status == "connected":
                return conn

    return await repo.upsert_patient_doctor_connection(
        patient_id=payload.patient_id,
        doctor_id=doctor_id,
        status="pending",
        initiated_by="doctor",
    )


# ---------------------------------------------------------------------------
# 3. AI Report & Pooled Drive Analysis
# ---------------------------------------------------------------------------


@router.post("/reports/{report_id}/analyze", response_model=PatientReportRecord)
async def analyze_report(report_id: str, payload: AnalyzeReportRequest):
    report = await repo.get_patient_report(report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found.")
    if report.patient_id != payload.patient_id:
        raise HTTPException(status_code=403, detail="Report does not belong to this patient.")

    if payload.doctor_id:
        connected = await repo.is_doctor_connected(payload.patient_id, payload.doctor_id)
        if not connected:
            raise HTTPException(
                status_code=403,
                detail="Access denied: Doctor must be connected with the patient before analyzing reports.",
            )

    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    allergies = await repo.list_patient_allergies(payload.patient_id)

    analysis: Optional[ReportAnalysis] = None
    if settings.use_gemini or settings.openrouter_api_key.strip():
        lang_rule = build_language_rule(payload.language, json_mode=True)
        sys_prompt = (
            "You are Prana Clinical Lab & Report Analyzer. Analyze the patient's medical report and cross-check "
            "against their documented allergies.\n"
            f"{lang_rule}\n"
            "Return ONLY valid JSON matching:\n"
            "{\n"
            '  "summary": str,\n'
            '  "patient_friendly_summary": str,\n'
            '  "clinical_interpretation": str,\n'
            '  "key_findings": [{"parameter": str, "value": str, "unit": str, "status": "normal"|"high"|"low"|"critical"|"info", "reference_range": str}],\n'
            '  "abnormal_flags": [str],\n'
            '  "allergy_interactions": [str],\n'
            '  "recommended_follow_ups": [str]\n'
            "}"
        )
        user_content = {
            "patient": {
                "name": patient.full_name,
                "age": patient.age,
                "gender": patient.gender,
                "is_senior": patient.is_senior,
            },
            "allergies": [
                {"allergen": a.allergen, "type": a.allergy_type, "severity": a.severity, "reaction": a.reaction}
                for a in allergies
            ],
            "report": {
                "title": report.title,
                "category": report.category,
                "filename": report.filename,
                "extracted_text": report.extracted_text[:8000],
            },
        }
        try:
            raw = await openrouter_client.chat_completion(
                [
                    {"role": "system", "content": sys_prompt},
                    {"role": "user", "content": json.dumps(user_content)},
                ],
                temperature=0.15,
                max_tokens=1100,
            )
            parsed = _extract_json_object(raw)
            if parsed and parsed.get("summary"):
                parsed_findings: List[ReportFinding] = []
                for item in parsed.get("key_findings") or []:
                    if not isinstance(item, dict) or not item.get("parameter"):
                        continue
                    st = str(item.get("status") or "info").lower()
                    if st not in ("normal", "high", "low", "critical", "info"):
                        st = "info"
                    parsed_findings.append(
                        ReportFinding(
                            parameter=str(item.get("parameter")),
                            value=str(item.get("value") or ""),
                            unit=str(item.get("unit") or ""),
                            status=st,  # type: ignore[arg-type]
                            reference_range=str(item.get("reference_range") or ""),
                        )
                    )
                if not parsed_findings and report.extracted_text:
                    parsed_findings = _parse_deterministic_lab_findings(report.extracted_text)

                analysis = ReportAnalysis(
                    summary=str(parsed.get("summary")),
                    patient_friendly_summary=str(parsed.get("patient_friendly_summary") or parsed.get("summary")),
                    clinical_interpretation=str(parsed.get("clinical_interpretation") or parsed.get("summary")),
                    key_findings=parsed_findings,
                    abnormal_flags=[str(x) for x in (parsed.get("abnormal_flags") or []) if str(x).strip()],
                    allergy_interactions=[str(x) for x in (parsed.get("allergy_interactions") or []) if str(x).strip()],
                    recommended_follow_ups=[str(x) for x in (parsed.get("recommended_follow_ups") or []) if str(x).strip()],
                    analyzed_at=datetime.now(timezone.utc).isoformat(),
                )
        except Exception:
            analysis = None

    if analysis is None:
        analysis = _deterministic_report_analysis(report, patient, allergies)

    updated = await repo.save_report_analysis(report_id, analysis)
    if not updated:
        raise HTTPException(status_code=404, detail="Report not found.")
    return updated


@router.post("/patients/{patient_id}/drive/analyze", response_model=DriveAnalysisResponse)
async def analyze_patient_drive(patient_id: str, payload: AnalyzeDriveRequest):
    patient = await repo.get_user(patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")

    if payload.doctor_id:
        connected = await repo.is_doctor_connected(patient_id, payload.doctor_id)
        if not connected:
            raise HTTPException(
                status_code=403,
                detail="Access denied: Doctor must be connected with the patient before analyzing their Mini-Drive.",
            )

    reports = await repo.list_patient_reports(patient_id)
    allergies = await repo.list_patient_allergies(patient_id)

    parsed: Optional[Dict[str, Any]] = None
    if settings.use_gemini or settings.openrouter_api_key.strip():
        lang_rule = build_language_rule(payload.language, json_mode=True)
        sys_prompt = (
            "You are Prana Longitudinal Health Drive Analyzer. Aggregate all patient reports and allergies to identify "
            "overall health summary, critical alerts, chronic patterns, allergy considerations, and next steps.\n"
            f"{lang_rule}\n"
            "Return ONLY valid JSON matching:\n"
            "{\n"
            '  "overall_summary": str,\n'
            '  "critical_alerts": [str],\n'
            '  "chronic_patterns": [str],\n'
            '  "allergy_considerations": [str],\n'
            '  "recommended_next_steps": [str]\n'
            "}"
        )
        user_content = {
            "patient": {"name": patient.full_name, "age": patient.age, "gender": patient.gender},
            "allergies": [
                {"allergen": a.allergen, "type": a.allergy_type, "severity": a.severity, "reaction": a.reaction}
                for a in allergies
            ],
            "reports": [
                {
                    "title": r.title,
                    "category": r.category,
                    "uploaded_at": r.uploaded_at,
                    "extracted_text": r.extracted_text[:2000],
                    "ai_summary": r.ai_analysis.summary if r.ai_analysis else None,
                    "abnormal_flags": r.ai_analysis.abnormal_flags if r.ai_analysis else [],
                }
                for r in reports
            ],
        }
        try:
            raw = await openrouter_client.chat_completion(
                [
                    {"role": "system", "content": sys_prompt},
                    {"role": "user", "content": json.dumps(user_content)},
                ],
                temperature=0.15,
                max_tokens=1100,
            )
            parsed = _extract_json_object(raw)
        except Exception:
            parsed = None

    if parsed and parsed.get("overall_summary"):
        return DriveAnalysisResponse(
            patient_id=patient_id,
            overall_summary=str(parsed.get("overall_summary")),
            critical_alerts=[str(x) for x in (parsed.get("critical_alerts") or []) if str(x).strip()],
            chronic_patterns=[str(x) for x in (parsed.get("chronic_patterns") or []) if str(x).strip()],
            allergy_considerations=[str(x) for x in (parsed.get("allergy_considerations") or []) if str(x).strip()],
            recommended_next_steps=[str(x) for x in (parsed.get("recommended_next_steps") or []) if str(x).strip()],
            report_count=len(reports),
            analyzed_at=datetime.now(timezone.utc).isoformat(),
        )

    # Deterministic pooled drive synthesis fallback
    critical_alerts: List[str] = []
    chronic_patterns: List[str] = []
    for rep in reports:
        findings = rep.ai_analysis.key_findings if rep.ai_analysis else _parse_deterministic_lab_findings(rep.extracted_text)
        for f in findings:
            if f.status == "critical":
                critical_alerts.append(f"{rep.title}: {f.parameter} critically out of range ({f.value} {f.unit})")
            elif f.status in ("high", "low"):
                chronic_patterns.append(f"{rep.title}: {f.parameter} {f.status} ({f.value} {f.unit})")

    allergy_considerations = [
        f"{a.allergen} ({a.severity} {a.allergy_type} allergy" + (f" — {a.reaction}" if a.reaction else "") + ")"
        for a in allergies
    ]
    overall_summary = (
        f"Pooled Mini-Drive synthesis for {patient.full_name} across {len(reports)} uploaded report(s) "
        f"and {len(allergies)} documented allergy item(s)."
    )
    if critical_alerts:
        overall_summary += f" {len(critical_alerts)} critical alert(s) flagged for prompt clinical review."
    elif chronic_patterns:
        overall_summary += f" Identified {len(chronic_patterns)} out-of-range longitudinal marker(s)."

    next_steps = [
        "Share connected Mini-Drive access with your primary attending physician prior to consultation.",
        "Keep allergy severities and reactions updated before starting any new prescriptions.",
    ]
    if reports:
        next_steps.append("Review flagged lab values sequentially with your doctor to track treatment response.")

    return DriveAnalysisResponse(
        patient_id=patient_id,
        overall_summary=overall_summary,
        critical_alerts=list(dict.fromkeys(critical_alerts)),
        chronic_patterns=list(dict.fromkeys(chronic_patterns)),
        allergy_considerations=allergy_considerations,
        recommended_next_steps=next_steps,
        report_count=len(reports),
        analyzed_at=datetime.now(timezone.utc).isoformat(),
    )
