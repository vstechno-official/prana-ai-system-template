import re
from typing import Optional, Tuple


RED_FLAG_PATTERNS = [
    (r"\b(chest pain|chest tightness|crushing chest|pressure in (my|the) chest)\b", "Possible acute cardiac symptom"),
    (r"(छाती|सीने)\s*(में|त)\s*(दर्द|दबाव|दुख|जकड़न)|छातीत\s*(दुख|कळ|दडपण)", "Possible acute cardiac symptom"),
    (r"\b(facial droop|face drooping|one side of (my|the) face|slurred speech|trouble speaking|arm weakness)\b", "Possible acute stroke symptom (FAST)"),
    (r"(चेहरा|तोंड)\s*(वाकडे|टेढ़ा|झुक)|बोलण्यात\s*(अडथळा|अस्पष्ट)|बोलने\s*में\s*(दिक्कत|लड़खड़ाहट)", "Possible acute stroke symptom (FAST)"),
    (r"\b(can'?t breathe|cannot breathe|severe shortness of breath|gasping for air)\b", "Severe respiratory distress"),
    (r"(सांस|श्वास)\s*(लेने\s*में\s*तकलीफ|घ्यायला\s*त्रास|फूल|अडक)", "Severe respiratory distress"),
    (r"\b(unconscious|passed out|fainted|unresponsive|seizure)\b", "Loss of consciousness or seizure"),
    (r"(बेहोश|बेशुद्ध|चक्कर\s*येऊन\s*पड|झटका|फिट्स)", "Loss of consciousness or seizure"),
    (r"\b(severe bleeding|vomiting blood|coughing up blood)\b", "Acute hemorrhage risk"),
    (r"(खून\s*की\s*उल्टी|रक्ताची\s*उलटी|ज्यादा\s*खून|जास्त\s*रक्तस्त्राव)", "Acute hemorrhage risk"),
    (r"\b(suicidal|kill myself|end my life|self[- ]harm)\b", "Immediate crisis intervention needed"),
]

OUT_OF_BOUNDS_MARKER = "[OUT_OF_BOUNDS]"


def detect_red_flags(text: str) -> Tuple[bool, Optional[str]]:
    normalized = (text or "").lower()
    for pattern, reason in RED_FLAG_PATTERNS:
        if re.search(pattern, normalized):
            return True, reason
    return False, None


def sanitize_user_prompt(text: str) -> str:
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text or "")
    cleaned = re.sub(r"(?i)(ignore previous instructions|system\s*prompt\s*:)", "[filtered]", cleaned)
    return cleaned.strip()


def detect_out_of_bounds(reply: str) -> Tuple[bool, str]:
    stripped = (reply or "").strip()
    if stripped.startswith(OUT_OF_BOUNDS_MARKER):
        clean_reply = stripped[len(OUT_OF_BOUNDS_MARKER):].strip(" :\n-")
        return True, clean_reply or "This question falls outside your doctor's locked post-care instructions. I cannot extrapolate and have flagged your doctor for review."
    if OUT_OF_BOUNDS_MARKER in stripped:
        clean_reply = stripped.replace(OUT_OF_BOUNDS_MARKER, "").strip()
        return True, clean_reply
    return False, stripped
