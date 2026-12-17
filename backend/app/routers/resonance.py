import json
import re
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, HTTPException, Query

from app.config import settings
from app.db import repo
from app.schemas import (
    DoctorProfile,
    ResonanceMatchItem,
    ResonanceMatchRequest,
    ResonanceMatchResponse,
)
from app.services.openrouter import build_language_rule, openrouter_client

router = APIRouter(prefix="/api", tags=["resonance"])


def _tokens(text: str) -> List[str]:
    return [t for t in re.findall(r"[a-z]{4,}", text.lower()) if t not in {"with", "from", "that", "this", "care", "need", "want", "patient", "doctor"}]


def _compute_baseline_match(query: str, doc: DoctorProfile) -> Tuple[int, List[str]]:
    q = query.lower()
    q_tokens = set(_tokens(q))
    score = 48
    traits: List[str] = []

    def add_trait(label: str) -> None:
        if label not in traits:
            traits.append(label)

    spec_tokens = re.findall(r"[a-z]{4,}", doc.specialization.lower())
    for token in spec_tokens:
        if token[:5] in q:
            score += 20
            add_trait(f"Specialty: {doc.specialization}")
            break

    matched_types = 0
    for dtype in doc.doctor_types:
        dt_low = dtype.lower()
        dt_tokens = _tokens(dt_low)
        if dt_low in q or any(tok[:5] in q for tok in dt_tokens):
            matched_types += 1
            score += 12 if matched_types == 1 else 6
            add_trait(f"Type: {dtype}")

    matched_skills = 0
    for skill in doc.skills:
        sk_low = skill.lower()
        sk_tokens = _tokens(sk_low)
        if sk_low in q or any(tok[:5] in q for tok in sk_tokens):
            matched_skills += 1
            score += 12 if matched_skills <= 2 else 4
            add_trait(f"Skill: {skill}")

    for lang in doc.languages:
        if lang.lower() in q:
            score += 16
            add_trait(f"Speaks {lang}")

    if doc.senior_friendly and any(
        kw in q for kw in ("senior", "elder", "elderly", "parents", "grand", "mother", "father", "patient with")
    ):
        score += 10
        add_trait("Senior-friendly pace")

    persona_blob_parts = [doc.communication_style, doc.bio]
    if doc.persona:
        persona_blob_parts.extend([
            doc.persona.archetype,
            doc.persona.summary,
            doc.persona.communication_tone,
            doc.persona.treatment_philosophy,
            doc.persona.diagnostic_focus,
            doc.persona.triage_style,
            " ".join(doc.persona.ideal_patient_profiles),
            " ".join(doc.persona.strengths),
        ])
        ideal_hit = False
        for profile in doc.persona.ideal_patient_profiles:
            prof_tokens = _tokens(profile)
            if any(tok in q_tokens or tok[:5] in q for tok in prof_tokens):
                ideal_hit = True
                score += 12
                add_trait(f"Ideal fit: {profile}")
                break

        persona_text = " ".join([
            doc.persona.archetype,
            doc.persona.summary,
            doc.persona.communication_tone,
            doc.persona.treatment_philosophy,
            " ".join(doc.persona.strengths),
        ]).lower()
        persona_overlap = [t for t in q_tokens if t[:5] in persona_text]
        if persona_overlap or ideal_hit:
            score += 8
            add_trait(f"Persona: {doc.persona.archetype}")

    persona_blob = " ".join(persona_blob_parts).lower()
    if any(
        kw in q for kw in ("science", "explain", "detail", "why", "pathophysiology", "understand")
    ) and any(
        kw in persona_blob
        for kw in ("science", "pathophysiology", "explain", "data-driven", "structured")
    ):
        score += 10
        add_trait("Explains underlying science")

    if doc.hospital_name and any(
        w in q for w in doc.hospital_name.lower().split() if len(w) > 3
    ):
        score += 8
        add_trait(doc.hospital_name)

    if not traits:
        if doc.persona and doc.persona.archetype:
            traits.append(f"Persona: {doc.persona.archetype}")
        if doc.doctor_types:
            traits.append(f"Type: {doc.doctor_types[0]}")
        if doc.skills:
            traits.append(f"Skill: {doc.skills[0]}")
        if len(traits) < 2:
            traits.append(doc.specialization)
        if doc.languages:
            traits.append(f"Languages: {', '.join(doc.languages[:2])}")

    return min(score, 99), traits


@router.get("/doctors", response_model=List[DoctorProfile])
async def list_doctors(hospital_id: Optional[str] = Query(default=None)):
    return await repo.list_doctors(hospital_id=hospital_id)


@router.get("/doctors/{doctor_id}", response_model=DoctorProfile)
async def get_doctor_profile(doctor_id: str):
    doctor = await repo.get_doctor(doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    return doctor


@router.post("/resonance/match", response_model=ResonanceMatchResponse)
async def match_doctors(payload: ResonanceMatchRequest):
    doctors = await repo.list_doctors(hospital_id=payload.hospital_id)
    baseline: Dict[str, Tuple[int, List[str]]] = {
        doc.id: _compute_baseline_match(payload.query, doc) for doc in doctors
    }

    ai_rationales: Dict[str, Dict[str, Any]] = {}
    if (settings.use_gemini or settings.openrouter_api_key.strip()) and doctors:
        matrix = [
            {
                "id": d.id,
                "name": d.full_name,
                "hospital": d.hospital_name,
                "specialization": d.specialization,
                "doctor_types": d.doctor_types,
                "skills": d.skills,
                "languages": d.languages,
                "communication_style": d.communication_style,
                "senior_friendly": d.senior_friendly,
                "bio": d.bio,
                "persona": (
                    {
                        "archetype": d.persona.archetype,
                        "summary": d.persona.summary,
                        "ideal_patient_profiles": d.persona.ideal_patient_profiles,
                        "communication_tone": d.persona.communication_tone,
                        "treatment_philosophy": d.persona.treatment_philosophy,
                    }
                    if d.persona
                    else None
                ),
            }
            for d in doctors
        ]
        lang_rule = build_language_rule(payload.language, json_mode=True)
        messages = [
            {
                "role": "system",
                "content": (
                    "You are Prana. Rank doctors strictly by clinical specialty, doctor_types, skills, "
                    "persona (archetype, summary, ideal_patient_profiles, communication_tone, treatment_philosophy), "
                    "hospital fit, language fluency, communication style, and senior-friendliness against the patient's constraints. "
                    "Include matched doctor_types, skills, and persona traits in matched_traits and rationale. "
                    f"{lang_rule} "
                    "Return ONLY a JSON array of objects: [{\"id\": str, \"score\": int(0-100), \"rationale\": str, \"matched_traits\": [str]}]."
                ),
            },
            {
                "role": "user",
                "content": f"Patient constraints: {payload.query}\nPhysician matrix: {json.dumps(matrix)}",
            },
        ]
        try:
            raw = await openrouter_client.chat_completion(messages, temperature=0.15, max_tokens=700)
            match_json = re.search(r"\[.*\]", raw, flags=re.DOTALL)
            if match_json:
                parsed = json.loads(match_json.group(0))
                if isinstance(parsed, list):
                    for item in parsed:
                        if isinstance(item, dict) and item.get("id"):
                            ai_rationales[str(item["id"])] = item
        except Exception:
            ai_rationales = {}

    results: List[ResonanceMatchItem] = []
    for doc in doctors:
        base_score, base_traits = baseline[doc.id]
        ai_info = ai_rationales.get(doc.id, {})
        ai_score = ai_info.get("score")
        final_score = (
            int(round(0.55 * base_score + 0.45 * max(0, min(100, int(ai_score)))))
            if isinstance(ai_score, (int, float))
            else base_score
        )
        rationale = str(ai_info.get("rationale") or "").strip()
        if not rationale:
            persona_note = f" Persona: {doc.persona.archetype} ({doc.persona.communication_tone})." if doc.persona else ""
            skills_note = f" Skills: {', '.join(doc.skills[:3])}." if doc.skills else ""
            types_note = f" Types: {', '.join(doc.doctor_types[:2])}." if doc.doctor_types else ""
            rationale = (
                f"{doc.full_name} ({doc.specialization} at {doc.hospital_name or 'Prana Network'}) aligns via {', '.join(base_traits)}."
                f"{types_note}{skills_note}{persona_note} Style: {doc.communication_style}."
            )
        traits = ai_info.get("matched_traits")
        if not isinstance(traits, list) or not traits:
            traits = base_traits
        results.append(
            ResonanceMatchItem(
                doctor=doc,
                score=max(0, min(100, final_score)),
                rationale=rationale,
                matched_traits=[str(t) for t in traits[:4]],
            )
        )

    results.sort(key=lambda r: r.score, reverse=True)
    return ResonanceMatchResponse(query=payload.query, matches=results)
