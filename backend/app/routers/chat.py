from typing import Dict, List

from fastapi import APIRouter, HTTPException

from app.db import repo
from app.schemas import (
    IntakeChatRequest,
    IntakeChatResponse,
    PostCareChatRequest,
    PostCareChatResponse,
    UITranslateRequest,
    UITranslateResponse,
    VoiceSuggestRequest,
    VoiceSuggestResponse,
    VoiceSuggestionItem,
    VoiceTranscribeRequest,
    VoiceTranscribeResponse,
    VoiceTTSRequest,
    VoiceTTSResponse,
)
from app.services.guardrails import (
    detect_out_of_bounds,
    detect_red_flags,
    sanitize_user_prompt,
)
from app.services.openrouter import (
    OpenRouterConfigError,
    OpenRouterUpstreamError,
    build_language_rule,
    openrouter_client,
)

router = APIRouter(prefix="/api/chat", tags=["chat"])


def _persona_line(doctor) -> str:
    persona = getattr(doctor, "persona", None)
    if not persona:
        return ""
    parts = [
        getattr(persona, "archetype", ""),
        getattr(persona, "communication_tone", ""),
        getattr(persona, "diagnostic_focus", ""),
        getattr(persona, "triage_style", ""),
    ]
    cleaned = [p.strip() for p in parts if isinstance(p, str) and p.strip()]
    if not cleaned:
        return ""
    return f"DOCTOR_PERSONA: [{' | '.join(cleaned)}]."


@router.post("/intake", response_model=IntakeChatResponse)
async def intake_chat(payload: IntakeChatRequest):
    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    doctor = await repo.get_doctor(payload.doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Matched doctor profile not found.")

    clean_message = sanitize_user_prompt(payload.message)
    clean_report = sanitize_user_prompt(payload.report_text) if payload.report_text else None
    combined_text = f"{clean_message}\n{clean_report or ''}"
    red_flag_detected, red_flag_reason = detect_red_flags(combined_text)

    user_content: Dict[str, object] = {
        "entry_type": "intake_chat",
        "input_mode": payload.input_mode,
        "language": payload.language,
        "message": clean_message,
    }
    if clean_report:
        user_content["report_filename"] = payload.report_filename or "uploaded_report.pdf"
        user_content["report_text"] = clean_report
    if red_flag_detected:
        user_content["red_flag"] = True
        user_content["red_flag_reason"] = red_flag_reason

    user_entry = await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        role="User",
        content=user_content,
    )

    history = await repo.get_ledger_entries(payload.patient_id, payload.doctor_id)
    appointments = await repo.list_appointments(
        patient_id=payload.patient_id, doctor_id=payload.doctor_id
    )
    appt_context = ""
    if appointments:
        latest_appt = appointments[0]
        appt_context = (
            f"Booked Appointment: {latest_appt.scheduled_for} at {latest_appt.hospital_name or 'Prana Network'} "
            f"(Visit Reason: {latest_appt.reason}). "
        )
    doctor_prefs = doctor.system_preferences.strip() or "Primary symptom timeline, medications, and relevant lab values."

    profile_parts = [f"Name: {patient.full_name}"]
    if patient.age is not None:
        profile_parts.append(f"Age: {patient.age} years")
    if patient.gender:
        profile_parts.append(f"Gender: {patient.gender}")
    if patient.weight_value is not None:
        profile_parts.append(f"Weight: {patient.weight_value} {patient.weight_unit}")
    if patient.height_value is not None:
        profile_parts.append(f"Height: {patient.height_value} {patient.height_unit}")
    known_profile = " | ".join(profile_parts)

    language_rule = build_language_rule(payload.language)

    system_prompt = (
        "You are Prana. Extract symptoms. Do not diagnose. "
        f"You are conducting an empathetic clinical pre-interview ahead of a consultation with {doctor.full_name} ({doctor.specialization}). "
        f"{appt_context}"
        f"KNOWN_PATIENT_PROFILE: [{known_profile}]. "
        f"DOCTOR_SPECIFIC_INFO_REQUESTED (brief rules): [{doctor_prefs}]. "
        f"{language_rule} "
        f"{_persona_line(doctor)} "
        "Rules: "
        "1) Never give a medical diagnosis, prescribe drugs, or claim certainty. "
        "2) STRICT ONE-BY-ONE PACING: Your reply MUST be 2-3 short sentences max and contain AT MOST ONE question ('?' max once). "
        "NEVER ask multiple questions or output a multi-item checklist in one turn. "
        "3) NEVER ask the patient for their name, age, gender, weight, or height in chat (those are managed in their profile). "
        "Skip anything already answered in history and collect clinical details strictly one at a time in order: "
        "primary symptom -> onset/duration -> severity (1-10) -> current medications -> DOCTOR_SPECIFIC_INFO_REQUESTED. "
        "4) Briefly acknowledge any uploaded medical report metrics in plain language before asking your single next question. "
        "5) If acute red-flag symptoms appear (chest pain, stroke signs, severe dyspnea), tell the patient to call 112 / local emergency services immediately."
    )

    llm_messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for entry in history[-40:]:
        etype = entry.content.get("entry_type", "")
        if etype not in ("intake_chat", "intake_reply"):
            continue
        if entry.role == "User":
            parts = [str(entry.content.get("message", ""))]
            if entry.content.get("report_text"):
                fname = entry.content.get("report_filename", "medical_report.pdf")
                parts.append(f"[Attached Medical Report '{fname}' Extracted Text]:\n{entry.content['report_text'][:6000]}")
            llm_messages.append({"role": "user", "content": "\n\n".join(parts)})
        elif entry.role == "Assistant":
            llm_messages.append({"role": "assistant", "content": str(entry.content.get("message", ""))})

    try:
        reply_text = await openrouter_client.chat_completion(llm_messages, temperature=0.3, max_tokens=700)
    except OpenRouterConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except OpenRouterUpstreamError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    assistant_entry = await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        role="Assistant",
        content={"entry_type": "intake_reply", "message": reply_text},
    )

    return IntakeChatResponse(
        reply=reply_text,
        user_entry=user_entry,
        assistant_entry=assistant_entry,
        red_flag_detected=red_flag_detected,
        red_flag_reason=red_flag_reason,
    )


@router.post("/post-care", response_model=PostCareChatResponse)
async def post_care_chat(payload: PostCareChatRequest):
    patient = await repo.get_user(payload.patient_id)
    if not patient or patient.role != "Patient":
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    doctor = await repo.get_doctor(payload.doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor profile not found.")

    clean_question = sanitize_user_prompt(payload.question)
    user_entry = await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        role="User",
        content={"entry_type": "post_care_query", "question": clean_question},
    )

    latest_protocol = await repo.get_latest_post_care_protocol(payload.patient_id, payload.doctor_id)
    protocol_text = ""
    if payload.instructions_override and payload.instructions_override.strip():
        protocol_text = payload.instructions_override.strip()
    elif latest_protocol:
        c = latest_protocol.content
        meds = ", ".join(c.get("medications") or [])
        flags = ", ".join(c.get("red_flags") or [])
        protocol_text = (
            f"Instructions: {c.get('instructions', '')}\n"
            f"Medications: {meds or 'None listed'}\n"
            f"Red Flags: {flags or 'None listed'}\n"
            f"Follow-Up: {c.get('follow_up') or 'As scheduled'}"
        )

    if not protocol_text:
        refusal = (
            f"No locked post-care protocol has been published by {doctor.full_name} yet. "
            "I cannot provide post-care guidance without explicit physician instructions and have notified your doctor."
        )
        await repo.append_ledger_entry(
            patient_id=payload.patient_id,
            doctor_id=payload.doctor_id,
            role="System",
            content={
                "entry_type": "doctor_escalation",
                "reason": "Patient asked post-care question before protocol publication",
                "question": clean_question,
            },
        )
        assistant_entry = await repo.append_ledger_entry(
            patient_id=payload.patient_id,
            doctor_id=payload.doctor_id,
            role="Assistant",
            content={
                "entry_type": "post_care_reply",
                "message": refusal,
                "out_of_bounds": True,
                "doctor_pinged": True,
            },
        )
        return PostCareChatResponse(
            reply=refusal,
            out_of_bounds=True,
            doctor_pinged=True,
            protocol_present=False,
            user_entry=user_entry,
            assistant_entry=assistant_entry,
        )

    post_care_lang_rule = build_language_rule(payload.language)
    sandbox_prompt = (
        "You are Prana, a bounded after-visit assistant. "
        "You MUST answer ONLY using facts explicitly stated in the DOCTOR_POST_CARE_INSTRUCTIONS below. "
        "You are STRICTLY FORBIDDEN from extrapolating, recommending new medications, changing dosages, "
        "interpreting new symptoms not listed in the instructions, or answering general medical questions outside this context. "
        "If the patient's question asks about ANYTHING not directly covered by DOCTOR_POST_CARE_INSTRUCTIONS, "
        "your response MUST start with the exact token [OUT_OF_BOUNDS] followed by a polite refusal explaining that "
        "you cannot extrapolate outside the doctor's explicit instructions and that their doctor has been pinged.\n\n"
        f"{post_care_lang_rule}\n\n"
        f"DOCTOR_POST_CARE_INSTRUCTIONS:\n{protocol_text}"
    )

    try:
        raw_reply = await openrouter_client.chat_completion(
            [
                {"role": "system", "content": sandbox_prompt},
                {"role": "user", "content": clean_question},
            ],
            temperature=0.1,
            max_tokens=500,
        )
    except OpenRouterConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except OpenRouterUpstreamError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    out_of_bounds, clean_reply = detect_out_of_bounds(raw_reply)
    doctor_pinged = out_of_bounds

    if out_of_bounds:
        await repo.append_ledger_entry(
            patient_id=payload.patient_id,
            doctor_id=payload.doctor_id,
            role="System",
            content={
                "entry_type": "doctor_escalation",
                "reason": "Post-care question exceeded bounded protocol sandbox",
                "question": clean_question,
            },
        )

    assistant_entry = await repo.append_ledger_entry(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        role="Assistant",
        content={
            "entry_type": "post_care_reply",
            "message": clean_reply,
            "out_of_bounds": out_of_bounds,
            "doctor_pinged": doctor_pinged,
        },
    )

    return PostCareChatResponse(
        reply=clean_reply,
        out_of_bounds=out_of_bounds,
        doctor_pinged=doctor_pinged,
        protocol_present=True,
        user_entry=user_entry,
        assistant_entry=assistant_entry,
    )


@router.post("/voice-transcribe", response_model=VoiceTranscribeResponse)
async def voice_transcribe(payload: VoiceTranscribeRequest):
    try:
        res = await openrouter_client.transcribe_voice_with_suggestions(
            audio_base64=payload.audio_base64,
            mime_type=payload.mime_type,
            language=payload.language,
            doctor_specialization=payload.doctor_specialization,
            context_prompt=payload.context_prompt,
        )
    except OpenRouterConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except OpenRouterUpstreamError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return VoiceTranscribeResponse(
        transcript=res["transcript"],
        suggestions=[VoiceSuggestionItem(**s) for s in res.get("suggestions", [])],
        model_used=res["model_used"],
    )


@router.post("/voice-suggest", response_model=VoiceSuggestResponse)
async def voice_suggest(payload: VoiceSuggestRequest):
    try:
        items = await openrouter_client.suggest_clinical_terms(
            text=payload.text,
            language=payload.language,
            doctor_specialization=payload.doctor_specialization,
            context_prompt=payload.context_prompt,
        )
    except OpenRouterConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except OpenRouterUpstreamError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return VoiceSuggestResponse(suggestions=[VoiceSuggestionItem(**s) for s in items])


@router.post("/voice-tts", response_model=VoiceTTSResponse)
async def voice_tts(payload: VoiceTTSRequest):
    try:
        res = await openrouter_client.synthesize_speech(
            text=payload.text,
            language=payload.language,
        )
    except OpenRouterConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except OpenRouterUpstreamError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return VoiceTTSResponse(
        audio_base64=res["audio_base64"],
        mime_type=res["mime_type"],
        model_used=res["model_used"],
    )


@router.post("/ui-translate", response_model=UITranslateResponse)
async def translate_ui_strings(payload: UITranslateRequest):
    try:
        translations = await openrouter_client.translate_ui_strings(
            target_language=payload.target_language,
            strings=payload.strings,
        )
    except OpenRouterConfigError:
        translations = dict(payload.strings)
    except OpenRouterUpstreamError:
        translations = dict(payload.strings)
    return UITranslateResponse(
        target_language=payload.target_language,
        translations=translations,
    )
