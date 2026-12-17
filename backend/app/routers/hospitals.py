from html import escape
import re
from fastapi import APIRouter, HTTPException

from app.db import repo
from app.schemas import (
    AttachDoctorRequest,
    ChangeHospitalPasswordRequest,
    DoctorAffiliationRequest,
    DoctorCertificateRequest,
    DoctorPostCareRequest,
    DoctorProfile,
    ForgotPasswordRequest,
    HospitalAIDesignRequest,
    HospitalAIDesignResponse,
    HospitalCertificateRequest,
    HospitalDeskLoginRequest,
    HospitalDeskResponse,
    HospitalProfile,
    HospitalStats,
    UpdateDoctorProfileRequest,
    UpdateHospitalPageRequest,
)
from app.services.openrouter import (
    OpenRouterConfigError,
    OpenRouterUpstreamError,
    openrouter_client,
)

router = APIRouter(prefix="/api", tags=["hospitals"])


@router.get("/hospitals/slug/{slug}", response_model=HospitalProfile)
async def hospital_by_slug(slug: str):
    hospital = await repo.get_hospital_by_slug(slug)
    if not hospital:
        raise HTTPException(status_code=404, detail="No hospital page with that name.")
    return hospital


@router.post("/hospitals/desk", response_model=HospitalDeskResponse)
async def open_hospital_desk(payload: HospitalDeskLoginRequest):
    hospital = await repo.get_hospital_by_slug(payload.slug.strip().lower())
    if not hospital:
        raise HTTPException(status_code=404, detail="No hospital page with that name.")
    try:
        updated = await repo.update_hospital_page(hospital.id, payload.pin)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    doctors = await repo.list_doctors(hospital.id)
    counts = await repo.hospital_stats(hospital.id)
    board = await repo.hospital_board(hospital.id)
    return HospitalDeskResponse(
        hospital=updated or hospital,
        doctors=doctors,
        stats=HospitalStats(**counts),
        appointments=board["appointments"],
        patients=board["patients"],
    )


@router.put("/hospitals/{hospital_id}", response_model=HospitalProfile)
async def save_hospital_page(hospital_id: str, payload: UpdateHospitalPageRequest):
    try:
        saved = await repo.update_hospital_page(
            hospital_id,
            payload.pin,
            name=payload.name,
            city=payload.city,
            address=payload.address,
            logo_url=payload.logo_url,
            registration_fee=payload.registration_fee,
            consultation_fee=payload.consultation_fee,
            hospital_share_pct=payload.hospital_share_pct,
            payment_options=payload.payment_options,
            upi_id=payload.upi_id,
            custom_html=_clean_custom_html(payload.custom_html)
            if payload.custom_html is not None
            else None,
            use_custom_html=payload.use_custom_html,
            notices=payload.notices,
            departments=payload.departments,
            doctor_types=payload.doctor_types,
            skills=payload.skills,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    if not saved:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    return saved


def _clean_custom_html(raw: str) -> str:
    cleaned = (raw or "").strip()
    fence = re.match(r"^```(?:html)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence:
        cleaned = fence.group(1).strip()
    cleaned = re.sub(
        r"<(script|iframe|object|embed)\b[^>]*>.*?</\1>",
        "",
        cleaned,
        flags=re.DOTALL | re.IGNORECASE,
    )
    cleaned = re.sub(
        r"<(script|iframe|object|embed)\b[^>]*/?>",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r"\son[a-z]+\s*=\s*(?:(['\"]).*?\1|[^\s>]+)",
        "",
        cleaned,
        flags=re.IGNORECASE | re.DOTALL,
    )
    cleaned = re.sub(
        r"((?:href|src)\s*=\s*['\"]?)\s*javascript:[^'\"\s>]*",
        r"\1#",
        cleaned,
        flags=re.IGNORECASE,
    )
    return cleaned


def _fallback_hospital_html(hospital: HospitalProfile) -> str:
    h_name = escape(hospital.name)
    h_city = escape(hospital.city)
    h_addr = escape(hospital.address or hospital.city)
    h_reg = escape(hospital.registration_fee or "Set at desk")
    h_con = escape(hospital.consultation_fee or "Set per doctor")
    return f"""<style>
  .hosp-custom-canvas {{
    font-family: "Jura", sans-serif;
    color: #1c1b19;
    background: #f4f3ef;
    padding: 2rem 1.25rem 3.5rem;
  }}
  .hosp-custom-wrap {{
    max-width: 68rem;
    margin: 0 auto;
    display: grid;
    gap: 1.5rem;
  }}
  .hosp-hero {{
    border: 1px solid #1e3a5f;
    border-top: 5px solid #1e3a5f;
    background: #ffffff;
    padding: 2rem;
  }}
  .hosp-hero h1 {{
    font-family: "Sledge", "Jura", sans-serif;
    font-size: clamp(2rem, 4vw, 3rem);
    margin: 0 0 0.5rem;
    color: #111827;
  }}
  .hosp-meta-grid {{
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.75rem;
    margin-top: 1.25rem;
  }}
  .hosp-meta-cell {{
    border: 1px solid #d6d3cb;
    background: #faf9f6;
    padding: 0.75rem 1rem;
  }}
  .hosp-meta-label {{
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #52504b;
  }}
  .hosp-meta-val {{
    margin-top: 0.25rem;
    font-size: 1rem;
    font-weight: 700;
    color: #1c1b19;
  }}
</style>
<div class="hosp-custom-canvas">
  <div class="hosp-custom-wrap">
    <section class="hosp-hero">
      <div class="hosp-meta-label">{h_city}</div>
      <h1>{h_name}</h1>
      <p>{h_addr}</p>
      <div class="hosp-meta-grid">
        <div class="hosp-meta-cell">
          <div class="hosp-meta-label">Registration Fee</div>
          <div class="hosp-meta-val">{h_reg}</div>
        </div>
        <div class="hosp-meta-cell">
          <div class="hosp-meta-label">Consultation Fee</div>
          <div class="hosp-meta-val">{h_con}</div>
        </div>
      </div>
    </section>

    {{{{prana:intake}}}}
    {{{{prana:booking}}}}
    {{{{prana:doctors}}}}
    {{{{prana:capabilities}}}}
    {{{{prana:notices}}}}
    {{{{prana:certificates}}}}
    {{{{prana:map}}}}
  </div>
</div>"""


@router.post("/hospitals/{hospital_id}/ai-design", response_model=HospitalAIDesignResponse)
async def ai_design_hospital_page(hospital_id: str, payload: HospitalAIDesignRequest):
    try:
        hospital = await repo.update_hospital_page(hospital_id, payload.pin)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    if not hospital:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    doctors = await repo.list_doctors(hospital_id)
    doc_summary = ", ".join(f"{d.full_name} ({d.specialization})" for d in doctors[:8]) or "None added yet"
    payments_str = ", ".join(hospital.payment_options or ["UPI", "Card", "Cash at Desk"])

    system_prompt = (
        "You are an expert hospital web designer and frontend coder for Prana AI. "
        "Output ONLY clean HTML (with an optional scoped <style>...</style> block at the top) — NO markdown fences, NO explanation, NO <script> tags, NO inline event handlers (onclick/onload). "
        "Rules: "
        "1) Scope all CSS selectors inside `.hosp-custom-canvas` so styles never leak outside. "
        "2) Use 'Sledge' for headings and 'Jura' for body text. Use sharp square corners (border-radius: 0). Never use emojis. "
        "3) Embed live Prana AI interactive feature placeholders verbatim where appropriate: "
        "{{prana:booking}} (live appointment booking + fee & payment selector), "
        "{{prana:doctors}} (live doctor roster cards), "
        "{{prana:intake}} (Pre-Visit AI Chat & Doctor Portal links), "
        "{{prana:notices}} (live hospital notices), "
        "{{prana:capabilities}} (doctor types & clinical skills), "
        "{{prana:certificates}} (hospital accreditations), "
        "{{prana:map}} (Google Maps location embed). "
        "4) Always include at least {{prana:booking}} and {{prana:doctors}} so patients can use Prana features directly from the hospital's custom page."
    )

    user_parts = [
        f"Hospital Name: {hospital.name}",
        f"City: {hospital.city}",
        f"Address: {hospital.address or hospital.city}",
        f"Registration Fee: {hospital.registration_fee or 'Not set'}",
        f"Consultation Fee: {hospital.consultation_fee or 'Not set'}",
        f"Payment Options: {payments_str}",
        f"Doctors: {doc_summary}",
        f"Design Request: {payload.prompt.strip()}",
    ]
    if payload.current_html.strip():
        user_parts.append(f"Existing HTML to refine/update:\n{payload.current_html[:12000]}")

    try:
        raw_html = await openrouter_client.chat_completion(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": "\n".join(user_parts)},
            ],
            temperature=0.35,
            max_tokens=3200,
        )
        cleaned = _clean_custom_html(raw_html)
        if not cleaned or "<" not in cleaned:
            return HospitalAIDesignResponse(html=_fallback_hospital_html(hospital), used_ai=False)
        return HospitalAIDesignResponse(html=cleaned, used_ai=True)
    except (OpenRouterConfigError, OpenRouterUpstreamError):
        return HospitalAIDesignResponse(html=_fallback_hospital_html(hospital), used_ai=False)


@router.post("/hospitals/{hospital_id}/certificates", response_model=HospitalProfile)
async def add_hospital_certificate(hospital_id: str, payload: HospitalCertificateRequest):
    try:
        verified = await repo.update_hospital_page(hospital_id, payload.pin)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    if not verified:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    try:
        updated = await repo.add_hospital_certificate(
            hospital_id=hospital_id,
            pin=payload.pin,
            title=payload.title,
            issuer=payload.issuer,
            issued_year=payload.issued_year,
            filename=payload.filename,
            mime_type=payload.mime_type,
            data_url=payload.data_url,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    return updated


@router.delete("/hospitals/{hospital_id}/certificates/{cert_id}", response_model=HospitalProfile)
async def delete_hospital_certificate(hospital_id: str, cert_id: str, pin: str):
    try:
        verified = await repo.update_hospital_page(hospital_id, pin)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    if not verified:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    try:
        updated = await repo.delete_hospital_certificate(hospital_id, cert_id, pin)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    return updated


@router.put("/hospitals/{hospital_id}/password")
async def change_hospital_password(hospital_id: str, payload: ChangeHospitalPasswordRequest):
    try:
        ok = await repo.change_hospital_password(
            hospital_id, payload.current_pin, payload.new_pin
        )
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    if not ok:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    return {"ok": True, "message": "Hospital password updated."}


@router.post("/hospitals/{hospital_id}/doctors", response_model=DoctorProfile)
async def attach_doctor(hospital_id: str, payload: AttachDoctorRequest):
    hospital = None
    for item in await repo.list_hospitals():
        if item.id == hospital_id:
            hospital = item
            break
    if not hospital:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    try:
        await repo.update_hospital_page(hospital_id, payload.pin)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc

    doctor_id = payload.doctor_id
    if not doctor_id and payload.email:
        existing = await repo.get_user_by_email(payload.email.strip())
        if existing and existing.role == "Doctor":
            doctor_id = existing.id
        elif payload.full_name and payload.specialization:
            created = await repo.create_user(
                role="Doctor",
                full_name=payload.full_name.strip(),
                email=payload.email.strip(),
                password="prana123",
                hospital_id=hospital_id,
                specialization=payload.specialization.strip(),
                doctor_types=payload.doctor_types,
                skills=payload.skills,
            )
            doctor = await repo.get_doctor(created.id)
            if not doctor:
                raise HTTPException(status_code=500, detail="Doctor was not created.")
            return doctor
        else:
            raise HTTPException(status_code=404, detail="No doctor with that email.")
    if not doctor_id:
        raise HTTPException(status_code=400, detail="Pick a doctor or give a name, email, and specialty.")
    updated = await repo.set_doctor_hospital(doctor_id, hospital_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    if payload.doctor_types or payload.skills:
        updated = await repo.update_doctor_profile(
            doctor_id,
            doctor_types=payload.doctor_types if payload.doctor_types else None,
            skills=payload.skills if payload.skills else None,
        ) or updated
    return updated


@router.delete("/hospitals/{hospital_id}/doctors/{doctor_id}", response_model=DoctorProfile)
async def detach_doctor(hospital_id: str, doctor_id: str, pin: str):
    try:
        await repo.update_hospital_page(hospital_id, pin)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    updated = await repo.set_doctor_hospital(doctor_id, None)
    if not updated:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return updated


@router.put("/doctors/{doctor_id}/affiliation", response_model=DoctorProfile)
async def set_affiliation(doctor_id: str, payload: DoctorAffiliationRequest):
    try:
        updated = await repo.set_doctor_hospital(
            doctor_id,
            payload.hospital_id,
            payload.clinic_name,
            payload.clinic_city,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return updated


@router.put("/doctors/{doctor_id}/post-care", response_model=DoctorProfile)
async def set_post_care(doctor_id: str, payload: DoctorPostCareRequest):
    updated = await repo.set_post_care_enabled(doctor_id, payload.enabled)
    if not updated:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return updated


@router.put("/doctors/{doctor_id}/profile", response_model=DoctorProfile)
async def update_doctor_profile(doctor_id: str, payload: UpdateDoctorProfileRequest):
    updated = await repo.update_doctor_profile(
        doctor_id=doctor_id,
        full_name=payload.full_name,
        phone=payload.phone,
        specialization=payload.specialization,
        languages=payload.languages,
        communication_style=payload.communication_style,
        senior_friendly=payload.senior_friendly,
        bio=payload.bio,
        system_preferences=payload.system_preferences,
        doctor_types=payload.doctor_types,
        skills=payload.skills,
        post_care_enabled=payload.post_care_enabled,
        practice_start_year=payload.practice_start_year,
        hospital_associations=payload.hospital_associations,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return updated


@router.post("/doctors/{doctor_id}/certificates", response_model=DoctorProfile)
async def add_doctor_certificate(doctor_id: str, payload: DoctorCertificateRequest):
    updated = await repo.add_doctor_certificate(
        doctor_id=doctor_id,
        title=payload.title,
        issuer=payload.issuer,
        issued_year=payload.issued_year,
        filename=payload.filename,
        mime_type=payload.mime_type,
        data_url=payload.data_url,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return updated


@router.delete("/doctors/{doctor_id}/certificates/{cert_id}", response_model=DoctorProfile)
async def delete_doctor_certificate(doctor_id: str, cert_id: str):
    updated = await repo.delete_doctor_certificate(doctor_id, cert_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return updated


@router.post("/auth/forgot")
async def forgot_password(payload: ForgotPasswordRequest):
    code = await repo.record_password_reset(payload.email)
    return {"ok": True, "demo_reset_code": code, "message": "Reset code generated."}
