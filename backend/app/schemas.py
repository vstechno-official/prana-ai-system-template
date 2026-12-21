from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class CertificateItem(BaseModel):
    id: str
    title: str
    issuer: str = ""
    issued_year: Optional[str] = None
    filename: str
    mime_type: str = "application/pdf"
    data_url: str
    uploaded_at: str


class DoctorPersona(BaseModel):
    archetype: str
    summary: str
    ideal_patient_profiles: List[str] = Field(default_factory=list)
    communication_tone: str = ""
    diagnostic_focus: str = ""
    treatment_philosophy: str = ""
    strengths: List[str] = Field(default_factory=list)
    triage_style: str = ""
    generated_at: str = ""


class HospitalAssociation(BaseModel):
    hospital_id: Optional[str] = None
    hospital_name: str
    city: str = ""
    role: str = ""
    start_year: Optional[int] = None
    end_year: Optional[int] = None
    is_current: bool = False


class ReviewRecord(BaseModel):
    id: str
    target_type: Literal["doctor", "hospital"]
    target_id: str
    patient_id: str
    patient_name: str
    rating: int = Field(..., ge=1, le=5)
    comment: str = ""
    verified_visit: bool = False
    created_at: str
    updated_at: str


class CreateReviewRequest(BaseModel):
    target_type: Literal["doctor", "hospital"]
    target_id: str
    patient_id: str
    rating: int = Field(..., ge=1, le=5)
    comment: str = Field(default="", max_length=1500)


class ReviewSummaryResponse(BaseModel):
    target_type: Literal["doctor", "hospital"]
    target_id: str
    average_rating: Optional[float] = None
    review_count: int = 0
    reviews: List[ReviewRecord] = Field(default_factory=list)


class HospitalProfile(BaseModel):
    id: str
    name: str
    city: str
    departments: List[str] = Field(default_factory=list)
    doctor_types: List[str] = Field(default_factory=list)
    skills: List[str] = Field(default_factory=list)
    certificates: List[CertificateItem] = Field(default_factory=list)
    slug: str = ""
    address: str = ""
    logo_url: str = ""
    registration_fee: str = ""
    consultation_fee: str = ""
    hospital_share_pct: float = 20.0
    payment_options: List[str] = Field(default_factory=lambda: ["UPI", "Card", "Cash at Desk"])
    upi_id: str = ""
    custom_html: str = ""
    use_custom_html: bool = False
    notices: List[str] = Field(default_factory=list)
    average_rating: Optional[float] = None
    review_count: int = 0


class RegisterHospitalRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    city: str = Field(..., min_length=2, max_length=100)
    departments: List[str] = Field(default_factory=lambda: ["General Medicine", "Internal Medicine"])
    address: str = ""
    registration_fee: str = ""
    pin: Optional[str] = Field(default=None, min_length=4, max_length=128)
    doctor_types: List[str] = Field(default_factory=list)
    skills: List[str] = Field(default_factory=list)


class UpdateHospitalPageRequest(BaseModel):
    pin: str = Field(..., min_length=1, max_length=128)
    name: Optional[str] = None
    city: Optional[str] = None
    address: Optional[str] = None
    logo_url: Optional[str] = None
    registration_fee: Optional[str] = None
    consultation_fee: Optional[str] = None
    hospital_share_pct: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    payment_options: Optional[List[str]] = None
    upi_id: Optional[str] = None
    custom_html: Optional[str] = None
    use_custom_html: Optional[bool] = None
    notices: Optional[List[str]] = None
    departments: Optional[List[str]] = None
    doctor_types: Optional[List[str]] = None
    skills: Optional[List[str]] = None


class HospitalAIDesignRequest(BaseModel):
    pin: str = Field(..., min_length=1, max_length=128)
    prompt: str = Field(..., min_length=2, max_length=2000)
    current_html: str = ""


class HospitalAIDesignResponse(BaseModel):
    html: str
    used_ai: bool = True


class HospitalCertificateRequest(BaseModel):
    pin: str = Field(..., min_length=1, max_length=128)
    title: str = Field(..., min_length=1, max_length=200)
    issuer: str = ""
    issued_year: Optional[str] = None
    filename: str = Field(..., min_length=1, max_length=255)
    mime_type: str = "application/pdf"
    data_url: str = Field(..., min_length=1)


class ChangeHospitalPasswordRequest(BaseModel):
    current_pin: str = Field(..., min_length=1, max_length=128)
    new_pin: str = Field(..., min_length=4, max_length=128)


class HospitalDeskLoginRequest(BaseModel):
    slug: str
    pin: str


class HospitalStats(BaseModel):
    appointments: int = 0
    interactions: int = 0
    doctors: int = 0


class HospitalDeskResponse(BaseModel):
    hospital: HospitalProfile
    doctors: List["DoctorProfile"]
    stats: HospitalStats
    appointments: List["AppointmentRecord"] = Field(default_factory=list)
    patients: List["UserProfile"] = Field(default_factory=list)


class AttachDoctorRequest(BaseModel):
    pin: str
    doctor_id: Optional[str] = None
    full_name: Optional[str] = None
    email: Optional[str] = None
    specialization: Optional[str] = None
    doctor_types: List[str] = Field(default_factory=list)
    skills: List[str] = Field(default_factory=list)


class DoctorAffiliationRequest(BaseModel):
    hospital_id: Optional[str] = None
    clinic_name: Optional[str] = None
    clinic_city: Optional[str] = None


class DoctorPostCareRequest(BaseModel):
    enabled: bool


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=160)


class ChangePasswordRequest(BaseModel):
    user_id: str
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=4, max_length=128)


class ResetPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=160)
    new_password: str = Field(..., min_length=4, max_length=128)
    reset_code: Optional[str] = None


class UserProfile(BaseModel):
    id: str
    role: Literal["Patient", "Doctor"]
    full_name: str
    phone: Optional[str] = None
    email: str
    created_at: str
    age: Optional[int] = None
    gender: Optional[str] = None
    weight_value: Optional[float] = None
    weight_unit: Literal["kg", "lbs"] = "kg"
    height_value: Optional[float] = None
    height_unit: Literal["cm", "ft"] = "cm"
    is_senior: bool = False
    location: Optional[str] = None
    preferred_hospital_id: Optional[str] = None


class DoctorProfile(BaseModel):
    id: str
    full_name: str
    email: str
    phone: Optional[str] = None
    hospital_id: Optional[str] = None
    hospital_name: str = ""
    hospital_city: str = ""
    specialization: str
    doctor_types: List[str] = Field(default_factory=list)
    skills: List[str] = Field(default_factory=list)
    certificates: List[CertificateItem] = Field(default_factory=list)
    persona: Optional[DoctorPersona] = None
    onboarding_completed: bool = False
    languages: List[str] = Field(default_factory=list)
    communication_style: str = ""
    senior_friendly: bool = True
    bio: str = ""
    system_preferences: str = ""
    post_care_enabled: bool = True
    practice_start_year: Optional[int] = None
    experience_years: Optional[int] = None
    hospital_associations: List[HospitalAssociation] = Field(default_factory=list)
    average_rating: Optional[float] = None
    review_count: int = 0


class UpdateDoctorProfileRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    phone: Optional[str] = None
    specialization: Optional[str] = None
    languages: Optional[List[str]] = None
    communication_style: Optional[str] = None
    senior_friendly: Optional[bool] = None
    bio: Optional[str] = None
    system_preferences: Optional[str] = None
    doctor_types: Optional[List[str]] = None
    skills: Optional[List[str]] = None
    post_care_enabled: Optional[bool] = None
    practice_start_year: Optional[int] = Field(default=None, ge=1950, le=2035)
    hospital_associations: Optional[List[HospitalAssociation]] = None


class DoctorCertificateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    issuer: str = ""
    issued_year: Optional[str] = None
    filename: str = Field(..., min_length=1, max_length=255)
    mime_type: str = "application/pdf"
    data_url: str = Field(..., min_length=1)


class DoctorInterviewMessage(BaseModel):
    role: Literal["assistant", "user"]
    content: str


class DoctorInterviewRequest(BaseModel):
    messages: List[DoctorInterviewMessage]
    specialization: Optional[str] = None
    doctor_types: Optional[List[str]] = None
    skills: Optional[List[str]] = None
    languages: Optional[List[str]] = None


class DoctorInterviewResponse(BaseModel):
    reply: str
    step: int
    total_steps: int
    ready_to_finalize: bool


class DoctorInterviewFinalizeRequest(BaseModel):
    transcript: List[DoctorInterviewMessage]
    specialization: Optional[str] = None
    doctor_types: Optional[List[str]] = None
    skills: Optional[List[str]] = None
    languages: Optional[List[str]] = None
    practice_start_year: Optional[int] = Field(default=None, ge=1950, le=2035)
    hospital_associations: Optional[List[HospitalAssociation]] = None
    system_preferences: Optional[str] = None


class RegisterUserRequest(BaseModel):
    role: Literal["Patient", "Doctor"] = "Patient"
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=4, max_length=160)
    password: str = Field(..., min_length=4, max_length=128)
    phone: Optional[str] = None
    age: Optional[int] = Field(default=None, ge=1, le=120)
    gender: Optional[str] = None
    is_senior: bool = False
    hospital_id: Optional[str] = None
    preferred_hospital_id: Optional[str] = None
    specialization: Optional[str] = None
    doctor_types: List[str] = Field(default_factory=list)
    skills: List[str] = Field(default_factory=list)
    languages: List[str] = Field(default_factory=lambda: ["English"])
    communication_style: Optional[str] = None
    senior_friendly: bool = True
    bio: Optional[str] = None
    system_preferences: Optional[str] = None


class UpdateUserProfileRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    phone: Optional[str] = None
    age: Optional[int] = Field(default=None, ge=1, le=120)
    gender: Optional[str] = Field(default=None, max_length=40)
    weight_value: Optional[float] = Field(default=None, ge=1, le=600)
    weight_unit: Literal["kg", "lbs"] = "kg"
    height_value: Optional[float] = Field(default=None, ge=1, le=300)
    height_unit: Literal["cm", "ft"] = "cm"
    is_senior: Optional[bool] = None
    location: Optional[str] = Field(default=None, max_length=120)
    preferred_hospital_id: Optional[str] = None


class LoginRequest(BaseModel):
    email: Optional[str] = Field(default=None, min_length=3, max_length=160)
    phone: Optional[str] = Field(default=None, min_length=4, max_length=40)
    identifier: Optional[str] = Field(default=None, min_length=3, max_length=160)
    password: str = Field(..., min_length=1, max_length=128)
    role: Optional[Literal["Patient", "Doctor"]] = None


class LoginResponse(BaseModel):
    user: UserProfile
    doctor: Optional[DoctorProfile] = None


class ProfilesResponse(BaseModel):
    patients: List[UserProfile]
    doctors: List[DoctorProfile]
    hospitals: List[HospitalProfile] = Field(default_factory=list)


class AppointmentRecord(BaseModel):
    id: str
    patient_id: str
    doctor_id: str
    hospital_id: Optional[str] = None
    hospital_name: str = ""
    doctor_name: str = ""
    patient_name: str = ""
    scheduled_for: str
    reason: str = ""
    status: Literal["scheduled", "active", "completed"] = "scheduled"
    created_by: Literal["patient", "doctor"] = "patient"
    created_at: str


class BookAppointmentRequest(BaseModel):
    patient_id: str
    doctor_id: str
    hospital_id: Optional[str] = None
    scheduled_for: str = Field(..., min_length=3, max_length=120)
    reason: str = Field(default="Consultation", max_length=500)
    language: str = Field(default="en-IN", max_length=80)


class UpdateAppointmentStatusRequest(BaseModel):
    status: Literal["scheduled", "active", "completed"]


class DoctorAddPatientRequest(BaseModel):
    patient_id: Optional[str] = None
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    password: Optional[str] = None
    reason: str = Field(default="Added to physician care roster", max_length=500)


class LedgerEntry(BaseModel):
    entry_id: str
    patient_id: str
    doctor_id: str
    role: Literal["System", "User", "Assistant"]
    content: Dict[str, Any]
    entry_hash: str
    prev_hash: str
    timestamp: str


class LedgerChainResponse(BaseModel):
    patient_id: str
    doctor_id: Optional[str] = None
    entries: List[LedgerEntry]
    chain_valid: bool
    broken_at_entry_id: Optional[str] = None


class ImmutabilityProofResult(BaseModel):
    storage_mode: str
    update_blocked: bool
    delete_blocked: bool
    update_error: str
    delete_error: str
    verified_at: str


class IntakeChatRequest(BaseModel):
    patient_id: str
    doctor_id: str
    message: str = Field(..., min_length=1, max_length=12000)
    report_text: Optional[str] = Field(default=None, max_length=30000)
    report_filename: Optional[str] = Field(default=None, max_length=255)
    input_mode: Literal["text", "voice"] = "text"
    language: str = Field(default="en-IN", min_length=2, max_length=80)


class IntakeChatResponse(BaseModel):
    reply: str
    user_entry: LedgerEntry
    assistant_entry: LedgerEntry
    red_flag_detected: bool
    red_flag_reason: Optional[str] = None


class VoiceSuggestionItem(BaseModel):
    term: str
    replace_target: Optional[str] = None
    category: Literal["medicine", "dosage", "symptom", "term"] = "medicine"


class VoiceTranscribeRequest(BaseModel):
    audio_base64: str = Field(..., min_length=8)
    mime_type: str = "audio/webm"
    language: str = Field(default="en-IN", min_length=2, max_length=80)
    doctor_specialization: Optional[str] = None
    context_prompt: Optional[str] = Field(default=None, max_length=1000)


class VoiceTranscribeResponse(BaseModel):
    transcript: str
    suggestions: List[VoiceSuggestionItem] = Field(default_factory=list)
    model_used: str


class VoiceSuggestRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)
    language: str = Field(default="en-IN", min_length=2, max_length=80)
    doctor_specialization: Optional[str] = None
    context_prompt: Optional[str] = Field(default=None, max_length=1000)


class VoiceSuggestResponse(BaseModel):
    suggestions: List[VoiceSuggestionItem] = Field(default_factory=list)


class VoiceTTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2500)
    language: str = Field(default="en-IN", min_length=2, max_length=80)


class VoiceTTSResponse(BaseModel):
    audio_base64: str
    mime_type: str = "audio/wav"
    model_used: str


class UITranslateRequest(BaseModel):
    target_language: str = Field(..., min_length=2, max_length=80)
    strings: Dict[str, str]


class UITranslateResponse(BaseModel):
    target_language: str
    translations: Dict[str, str]


class SynthesizeRequest(BaseModel):
    patient_id: str
    doctor_id: str
    override_preferences: Optional[str] = Field(default=None, max_length=2000)


class SynthesizeResponse(BaseModel):
    html_brief: str
    preferences_used: str
    entry_count: int
    brief_entry: LedgerEntry


class PostCareChatRequest(BaseModel):
    patient_id: str
    doctor_id: str
    question: str = Field(..., min_length=1, max_length=4000)
    instructions_override: Optional[str] = Field(default=None, max_length=8000)
    language: str = Field(default="en-IN", max_length=80)


class PostCareChatResponse(BaseModel):
    reply: str
    out_of_bounds: bool
    doctor_pinged: bool
    protocol_present: bool
    user_entry: LedgerEntry
    assistant_entry: LedgerEntry


class PostCareInstructionsRequest(BaseModel):
    patient_id: str
    doctor_id: str
    instructions: str = Field(..., min_length=5, max_length=8000)
    medications: List[str] = Field(default_factory=list)
    red_flags: List[str] = Field(default_factory=list)
    follow_up: Optional[str] = None


class PostCareProtocolResponse(BaseModel):
    patient_id: str
    doctor_id: str
    protocol: Optional[Dict[str, Any]] = None
    entry: Optional[LedgerEntry] = None


class UpdatePreferencesRequest(BaseModel):
    system_preferences: str = Field(..., max_length=2000)


class ShareRecordsRequest(BaseModel):
    patient_id: str
    source_doctor_id: str
    target_doctor_id: str
    note: Optional[str] = Field(default=None, max_length=1000)
    include_brief: bool = True
    include_intake: bool = True
    include_post_care: bool = True


class ShareRecordsResponse(BaseModel):
    status: str
    source_doctor_name: str
    target_doctor_name: str
    shared_entry_count: int
    entry: LedgerEntry


class ResonanceMatchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=1500)
    hospital_id: Optional[str] = None
    language: str = Field(default="en-IN", max_length=80)


class ResonanceMatchItem(BaseModel):
    doctor: DoctorProfile
    score: int = Field(..., ge=0, le=100)
    rationale: str
    matched_traits: List[str] = Field(default_factory=list)


class ResonanceMatchResponse(BaseModel):
    query: str
    matches: List[ResonanceMatchItem]


class EmergencyBeaconRequest(BaseModel):
    patient_id: str
    doctor_id: str
    protocol: Literal["FAST", "CPR", "SOS"] = "FAST"
    fast_findings: Dict[str, Any] = Field(default_factory=dict)
    location: Optional[str] = None
    notes: Optional[str] = None


class EmergencyBeaconResponse(BaseModel):
    status: str
    dispatched_to: List[str]
    entry: LedgerEntry


class PatientQueueItem(BaseModel):
    patient_id: str
    full_name: str
    email: str
    phone: Optional[str] = None
    hospital_name: Optional[str] = None
    appointment_time: Optional[str] = None
    appointment_status: Optional[str] = None
    entry_count: int
    last_timestamp: Optional[str] = None
    last_preview: str = ""
    has_post_care_protocol: bool = False
    has_escalation: bool = False
    has_emergency: bool = False
    urgency_level: Literal["routine", "elevated", "critical"] = "routine"


class RecommendationItem(BaseModel):
    name: str
    category: Literal["tablet", "syrup_or_injection", "topical", "lifestyle_cure", "diagnostic_workup"]
    dosage_guidance: str
    duration: str
    clinical_rationale: str
    doctor_alignment: str
    allergy_safety: Literal["safe", "caution", "contraindicated"] = "safe"
    allergy_note: str = ""


class TreatmentRecommendRequest(BaseModel):
    patient_id: str
    doctor_id: str
    focus_notes: Optional[str] = None
    language: str = Field(default="en-IN", max_length=80)


class TreatmentRecommendResponse(BaseModel):
    patient_id: str
    doctor_id: str
    doctor_persona_used: str
    patient_allergies_checked: List[str] = Field(default_factory=list)
    primary_assessment: str
    recommendations: List[RecommendationItem] = Field(default_factory=list)
    cautions: List[str] = Field(default_factory=list)
    disclaimer: str
    generated_at: str


class PatientAllergyItem(BaseModel):
    id: str
    patient_id: str
    allergen: str
    allergy_type: Literal["drug", "food", "environmental", "other"]
    severity: Literal["mild", "moderate", "severe"]
    reaction: str = ""
    created_at: str


class AddAllergyRequest(BaseModel):
    allergen: str = Field(..., min_length=1, max_length=160)
    allergy_type: Literal["drug", "food", "environmental", "other"] = "drug"
    severity: Literal["mild", "moderate", "severe"] = "moderate"
    reaction: str = ""


class ReportFinding(BaseModel):
    parameter: str
    value: str
    unit: str = ""
    status: Literal["normal", "high", "low", "critical", "info"] = "info"
    reference_range: str = ""


class ReportAnalysis(BaseModel):
    summary: str
    patient_friendly_summary: str
    clinical_interpretation: str
    key_findings: List[ReportFinding] = Field(default_factory=list)
    abnormal_flags: List[str] = Field(default_factory=list)
    allergy_interactions: List[str] = Field(default_factory=list)
    recommended_follow_ups: List[str] = Field(default_factory=list)
    analyzed_at: str


class PatientReportRecord(BaseModel):
    id: str
    patient_id: str
    title: str
    category: Literal["lab_report", "imaging", "prescription", "discharge_summary", "other"]
    filename: str
    mime_type: str
    file_size: int
    extracted_text: str
    file_data_url: str = ""
    ai_analysis: Optional[ReportAnalysis] = None
    uploaded_at: str


class UploadReportRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    category: Literal["lab_report", "imaging", "prescription", "discharge_summary", "other"] = "other"
    filename: str = Field(..., min_length=1, max_length=255)
    mime_type: str = "text/plain"
    file_size: int = Field(default=0, ge=0)
    extracted_text: str = ""
    file_data_url: str = ""


class AnalyzeReportRequest(BaseModel):
    patient_id: str
    doctor_id: Optional[str] = None
    language: str = Field(default="en-IN", max_length=80)


class AnalyzeDriveRequest(BaseModel):
    doctor_id: Optional[str] = None
    language: str = Field(default="en-IN", max_length=80)


class DriveAnalysisResponse(BaseModel):
    patient_id: str
    overall_summary: str
    critical_alerts: List[str] = Field(default_factory=list)
    chronic_patterns: List[str] = Field(default_factory=list)
    allergy_considerations: List[str] = Field(default_factory=list)
    recommended_next_steps: List[str] = Field(default_factory=list)
    report_count: int
    analyzed_at: str


class PatientDoctorConnection(BaseModel):
    id: str
    patient_id: str
    doctor_id: str
    doctor_name: str = ""
    doctor_specialization: str = ""
    hospital_name: str = ""
    status: Literal["pending", "connected", "revoked"]
    initiated_by: Literal["patient", "doctor", "appointment"]
    created_at: str
    updated_at: str


class ConnectionActionRequest(BaseModel):
    doctor_id: str
    status: Literal["pending", "connected", "revoked"] = "connected"


class PatientMiniDriveResponse(BaseModel):
    patient: UserProfile
    allergies: List[PatientAllergyItem] = Field(default_factory=list)
    reports: List[PatientReportRecord] = Field(default_factory=list)
    connections: List[PatientDoctorConnection] = Field(default_factory=list)
    intake_summary: List[str] = Field(default_factory=list)


class SummarizeHistoryRequest(BaseModel):
    language: str = Field(default="en-IN", max_length=80)


class ConversationSummaryResponse(BaseModel):
    patient_id: str
    summary: str
    entry_count: int
    summarized_at: str


HospitalDeskResponse.model_rebuild()
