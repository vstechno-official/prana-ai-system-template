export interface CertificateItem {
  id: string;
  title: string;
  issuer: string;
  issued_year?: string | null;
  filename: string;
  mime_type: string;
  data_url: string;
  uploaded_at: string;
}

export interface DoctorPersona {
  archetype: string;
  summary: string;
  ideal_patient_profiles: string[];
  communication_tone: string;
  diagnostic_focus: string;
  treatment_philosophy: string;
  strengths: string[];
  triage_style: string;
  generated_at: string;
}

export interface HospitalAssociation {
  hospital_id?: string | null;
  hospital_name: string;
  city?: string;
  role?: string;
  start_year?: number | null;
  end_year?: number | null;
  is_current: boolean;
}

export interface ReviewRecord {
  id: string;
  target_type: "doctor" | "hospital";
  target_id: string;
  patient_id: string;
  patient_name: string;
  rating: number;
  comment: string;
  verified_visit: boolean;
  created_at: string;
  updated_at: string;
}

export interface ReviewSummaryResponse {
  target_type: "doctor" | "hospital";
  target_id: string;
  average_rating?: number | null;
  review_count: number;
  reviews: ReviewRecord[];
}

export interface HospitalProfile {
  id: string;
  name: string;
  city: string;
  departments: string[];
  slug?: string;
  address?: string;
  logo_url?: string;
  registration_fee?: string;
  consultation_fee?: string;
  hospital_share_pct?: number;
  payment_options?: string[];
  upi_id?: string;
  custom_html?: string;
  use_custom_html?: boolean;
  notices?: string[];
  doctor_types?: string[];
  skills?: string[];
  certificates?: CertificateItem[];
  average_rating?: number | null;
  review_count?: number;
}

export type VoiceLanguage = string;

export interface UITranslateResponse {
  target_language: string;
  translations: Record<string, string>;
}

export type VoiceSuggestionCategory = "medicine" | "dosage" | "symptom" | "term";

export interface VoiceSuggestionItem {
  term: string;
  replace_target?: string | null;
  category: VoiceSuggestionCategory;
}

export interface VoiceTranscribeResponse {
  transcript: string;
  suggestions: VoiceSuggestionItem[];
  model_used: string;
}

export interface VoiceSuggestResponse {
  suggestions: VoiceSuggestionItem[];
}

export interface VoiceTTSResponse {
  audio_base64: string;
  mime_type: string;
  model_used: string;
}

export interface UserProfile {
  id: string;
  role: "Patient" | "Doctor";
  full_name: string;
  phone?: string | null;
  email: string;
  created_at: string;
  age?: number | null;
  gender?: string | null;
  weight_value?: number | null;
  weight_unit?: "kg" | "lbs";
  height_value?: number | null;
  height_unit?: "cm" | "ft";
  is_senior?: boolean;
  location?: string | null;
  preferred_hospital_id?: string | null;
}

export interface DoctorProfile {
  id: string;
  full_name: string;
  email: string;
  phone?: string | null;
  hospital_id?: string | null;
  hospital_name: string;
  hospital_city: string;
  specialization: string;
  languages: string[];
  communication_style: string;
  senior_friendly: boolean;
  bio: string;
  system_preferences: string;
  post_care_enabled?: boolean;
  doctor_types?: string[];
  skills?: string[];
  certificates?: CertificateItem[];
  persona?: DoctorPersona | null;
  onboarding_completed?: boolean;
  practice_start_year?: number | null;
  experience_years?: number | null;
  hospital_associations?: HospitalAssociation[];
  average_rating?: number | null;
  review_count?: number;
}

export interface LoginResponse {
  user: UserProfile;
  doctor?: DoctorProfile | null;
}

export interface ProfilesResponse {
  patients: UserProfile[];
  doctors: DoctorProfile[];
  hospitals: HospitalProfile[];
}

export interface AppointmentRecord {
  id: string;
  patient_id: string;
  doctor_id: string;
  hospital_id?: string | null;
  hospital_name: string;
  doctor_name: string;
  patient_name: string;
  scheduled_for: string;
  reason: string;
  status: "scheduled" | "active" | "completed";
  created_by: "patient" | "doctor";
  created_at: string;
}

export interface LedgerEntry {
  entry_id: string;
  patient_id: string;
  doctor_id: string;
  role: "System" | "User" | "Assistant";
  content: Record<string, unknown>;
  entry_hash: string;
  prev_hash: string;
  timestamp: string;
}

export interface LedgerChainResponse {
  patient_id: string;
  doctor_id?: string | null;
  entries: LedgerEntry[];
  chain_valid: boolean;
  broken_at_entry_id?: string | null;
}

export interface ImmutabilityProofResult {
  storage_mode: string;
  update_blocked: boolean;
  delete_blocked: boolean;
  update_error: string;
  delete_error: string;
  verified_at: string;
}

export interface IntakeChatResponse {
  reply: string;
  user_entry: LedgerEntry;
  assistant_entry: LedgerEntry;
  red_flag_detected: boolean;
  red_flag_reason?: string | null;
}

export interface SynthesizeResponse {
  html_brief: string;
  preferences_used: string;
  entry_count: number;
  brief_entry: LedgerEntry;
}

export interface PostCareChatResponse {
  reply: string;
  out_of_bounds: boolean;
  doctor_pinged: boolean;
  protocol_present: boolean;
  user_entry: LedgerEntry;
  assistant_entry: LedgerEntry;
}

export interface PostCareProtocolResponse {
  patient_id: string;
  doctor_id: string;
  protocol?: {
    instructions?: string;
    medications?: string[];
    red_flags?: string[];
    follow_up?: string | null;
  } | null;
  entry?: LedgerEntry | null;
}

export interface ResonanceMatchItem {
  doctor: DoctorProfile;
  score: number;
  rationale: string;
  matched_traits: string[];
}

export interface ResonanceMatchResponse {
  query: string;
  matches: ResonanceMatchItem[];
}

export interface PatientQueueItem {
  patient_id: string;
  full_name: string;
  email: string;
  phone?: string | null;
  hospital_name?: string | null;
  appointment_time?: string | null;
  appointment_status?: string | null;
  entry_count: number;
  last_timestamp?: string | null;
  last_preview: string;
  has_post_care_protocol: boolean;
  has_escalation: boolean;
  has_emergency: boolean;
  urgency_level: "routine" | "elevated" | "critical";
}

export interface ParsedPdfReport {
  filename: string;
  pageCount: number;
  text: string;
  preview: string;
  charCount: number;
}

export interface ShareRecordsResponse {
  status: string;
  source_doctor_name: string;
  target_doctor_name: string;
  shared_entry_count: number;
  entry: LedgerEntry;
}

export interface DoctorInterviewMessage {
  role: "assistant" | "user";
  content: string;
}

export interface DoctorInterviewResponse {
  reply: string;
  step: number;
  total_steps: number;
  ready_to_finalize: boolean;
}

export interface RecommendationItem {
  name: string;
  category: "tablet" | "syrup_or_injection" | "topical" | "lifestyle_cure" | "diagnostic_workup";
  dosage_guidance: string;
  duration: string;
  clinical_rationale: string;
  doctor_alignment: string;
  allergy_safety: "safe" | "caution" | "contraindicated";
  allergy_note?: string;
}

export interface TreatmentRecommendResponse {
  patient_id: string;
  doctor_id: string;
  doctor_persona_used: string;
  patient_allergies_checked: string[];
  primary_assessment: string;
  recommendations: RecommendationItem[];
  cautions: string[];
  disclaimer: string;
  generated_at: string;
}

export interface PatientAllergyItem {
  id: string;
  patient_id: string;
  allergen: string;
  allergy_type: "drug" | "food" | "environmental" | "other";
  severity: "mild" | "moderate" | "severe";
  reaction: string;
  created_at: string;
}

export interface ReportFinding {
  parameter: string;
  value: string;
  unit: string;
  status: "normal" | "high" | "low" | "critical" | "info";
  reference_range: string;
}

export interface ReportAnalysis {
  summary: string;
  patient_friendly_summary: string;
  clinical_interpretation: string;
  key_findings: ReportFinding[];
  abnormal_flags: string[];
  allergy_interactions: string[];
  recommended_follow_ups: string[];
  analyzed_at: string;
}

export interface PatientReportRecord {
  id: string;
  patient_id: string;
  title: string;
  category: "lab_report" | "imaging" | "prescription" | "discharge_summary" | "other";
  filename: string;
  mime_type: string;
  file_size: number;
  extracted_text: string;
  file_data_url?: string;
  ai_analysis?: ReportAnalysis | null;
  uploaded_at: string;
}

export interface PatientDoctorConnection {
  id: string;
  patient_id: string;
  doctor_id: string;
  doctor_name: string;
  doctor_specialization: string;
  hospital_name: string;
  status: "pending" | "connected" | "revoked";
  initiated_by: "patient" | "doctor" | "appointment";
  created_at: string;
  updated_at: string;
}

export interface PatientMiniDriveResponse {
  patient: UserProfile;
  allergies: PatientAllergyItem[];
  reports: PatientReportRecord[];
  connections: PatientDoctorConnection[];
  intake_summary: string[];
}

export interface ConversationSummaryResponse {
  patient_id: string;
  summary: string;
  entry_count: number;
  summarized_at: string;
}

export interface DriveAnalysisResponse {
  patient_id: string;
  overall_summary: string;
  critical_alerts: string[];
  chronic_patterns: string[];
  allergy_considerations: string[];
  recommended_next_steps: string[];
  report_count: number;
  analyzed_at: string;
}
