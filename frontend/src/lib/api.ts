import type {
  AppointmentRecord,
  ConversationSummaryResponse,
  DoctorInterviewMessage,
  DoctorInterviewResponse,
  DoctorProfile,
  DriveAnalysisResponse,
  HospitalAssociation,
  HospitalProfile,
  ImmutabilityProofResult,
  IntakeChatResponse,
  LedgerChainResponse,
  LoginResponse,
  PatientAllergyItem,
  PatientDoctorConnection,
  PatientMiniDriveResponse,
  PatientQueueItem,
  PatientReportRecord,
  PostCareChatResponse,
  PostCareProtocolResponse,
  ProfilesResponse,
  ResonanceMatchResponse,
  ReviewRecord,
  ReviewSummaryResponse,
  ShareRecordsResponse,
  SynthesizeResponse,
  TreatmentRecommendResponse,
  UITranslateResponse,
  UserProfile,
  VoiceLanguage,
  VoiceSuggestResponse,
  VoiceTTSResponse,
  VoiceTranscribeResponse,
} from "./types";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");

async function requestJson<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) {
        message = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      const text = await res.text();
      if (text) message = text;
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export const api = {
  registerHospital: (payload: {
    name: string;
    city: string;
    departments: string[];
    pin?: string;
    doctor_types?: string[];
    skills?: string[];
    address?: string;
    registration_fee?: string;
  }) =>
    requestJson<HospitalProfile>("/api/hospitals/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getProfiles: () => requestJson<ProfilesResponse>("/api/users/profiles"),

  listPatients: () => requestJson<UserProfile[]>("/api/users/patients"),

  login: (payload: {
    identifier?: string;
    email?: string;
    phone?: string;
    password: string;
    role?: "Patient" | "Doctor";
  }) =>
    requestJson<LoginResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  registerUser: (payload: {
    role: "Patient" | "Doctor";
    full_name: string;
    email: string;
    password: string;
    phone?: string;
    age?: number;
    gender?: string;
    is_senior?: boolean;
    hospital_id?: string;
    preferred_hospital_id?: string;
    specialization?: string;
    languages?: string[];
    system_preferences?: string;
    doctor_types?: string[];
    skills?: string[];
  }) =>
    requestJson<LoginResponse>("/api/users/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateUserProfile: (
    userId: string,
    payload: {
      full_name?: string;
      phone?: string;
      age?: number;
      gender?: string;
      weight_value?: number;
      weight_unit?: "kg" | "lbs";
      height_value?: number;
      height_unit?: "cm" | "ft";
      is_senior?: boolean;
      location?: string;
      preferred_hospital_id?: string;
    }
  ) =>
    requestJson<UserProfile>(`/api/users/${userId}/profile`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  listDoctors: (hospitalId?: string) => {
    const q = hospitalId ? `?hospital_id=${encodeURIComponent(hospitalId)}` : "";
    return requestJson<DoctorProfile[]>(`/api/doctors${q}`);
  },

  getDoctor: (doctorId: string) =>
    requestJson<DoctorProfile>(`/api/doctors/${encodeURIComponent(doctorId)}`),

  matchResonance: (query: string, hospitalId?: string, language?: VoiceLanguage) =>
    requestJson<ResonanceMatchResponse>("/api/resonance/match", {
      method: "POST",
      body: JSON.stringify({
        query,
        hospital_id: hospitalId || null,
        language: language || "en-IN",
      }),
    }),

  bookAppointment: (payload: {
    patient_id: string;
    doctor_id: string;
    hospital_id?: string;
    scheduled_for: string;
    reason: string;
    language?: VoiceLanguage;
  }) =>
    requestJson<AppointmentRecord>("/api/appointments/book", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listAppointments: (params: { patientId?: string; doctorId?: string }) => {
    const sp = new URLSearchParams();
    if (params.patientId) sp.set("patient_id", params.patientId);
    if (params.doctorId) sp.set("doctor_id", params.doctorId);
    const qs = sp.toString();
    return requestJson<AppointmentRecord[]>(`/api/appointments${qs ? `?${qs}` : ""}`);
  },

  updateAppointmentStatus: (
    appointmentId: string,
    status: "scheduled" | "active" | "completed"
  ) =>
    requestJson<AppointmentRecord>(`/api/appointments/${appointmentId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  doctorAddPatient: (
    doctorId: string,
    payload: {
      patient_id?: string;
      full_name?: string;
      email?: string;
      phone?: string;
      password?: string;
      reason?: string;
    }
  ) =>
    requestJson<AppointmentRecord>(`/api/doctors/${doctorId}/patients`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  intakeChat: (payload: {
    patient_id: string;
    doctor_id: string;
    message: string;
    report_text?: string;
    report_filename?: string;
    input_mode?: "text" | "voice";
    language?: VoiceLanguage;
  }) =>
    requestJson<IntakeChatResponse>("/api/chat/intake", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  transcribeVoice: (payload: {
    audio_base64: string;
    mime_type: string;
    language: VoiceLanguage;
    doctor_specialization?: string;
    context_prompt?: string;
  }) =>
    requestJson<VoiceTranscribeResponse>("/api/chat/voice-transcribe", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  suggestVoiceTerms: (payload: {
    text: string;
    language: VoiceLanguage;
    doctor_specialization?: string;
    context_prompt?: string;
  }) =>
    requestJson<VoiceSuggestResponse>("/api/chat/voice-suggest", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  synthesizeVoiceSpeech: (payload: {
    text: string;
    language: VoiceLanguage;
  }) =>
    requestJson<VoiceTTSResponse>("/api/chat/voice-tts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  translateUiStrings: (payload: {
    target_language: string;
    strings: Record<string, string>;
  }) =>
    requestJson<UITranslateResponse>("/api/chat/ui-translate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  postCareChat: (payload: {
    patient_id: string;
    doctor_id: string;
    question: string;
    language?: VoiceLanguage;
  }) =>
    requestJson<PostCareChatResponse>("/api/chat/post-care", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getDoctorQueue: (doctorId: string) =>
    requestJson<PatientQueueItem[]>(`/api/doctors/${doctorId}/queue`),

  updateDoctorPreferences: (doctorId: string, system_preferences: string) =>
    requestJson<DoctorProfile>(`/api/doctors/${doctorId}/preferences`, {
      method: "PUT",
      body: JSON.stringify({ system_preferences }),
    }),

  synthesizeClinicalBrief: (payload: {
    patient_id: string;
    doctor_id: string;
    override_preferences?: string;
  }) =>
    requestJson<SynthesizeResponse>("/api/clinical/synthesize", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  publishPostCareInstructions: (payload: {
    patient_id: string;
    doctor_id: string;
    instructions: string;
    medications: string[];
    red_flags: string[];
    follow_up?: string;
  }) =>
    requestJson<PostCareProtocolResponse>("/api/clinical/post-care-instructions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getPostCareInstructions: (patientId: string, doctorId: string) =>
    requestJson<PostCareProtocolResponse>(
      `/api/clinical/post-care-instructions/${patientId}?doctor_id=${encodeURIComponent(doctorId)}`
    ),

  shareRecords: (payload: {
    patient_id: string;
    source_doctor_id: string;
    target_doctor_id: string;
    note?: string;
    include_brief?: boolean;
    include_intake?: boolean;
    include_post_care?: boolean;
  }) =>
    requestJson<ShareRecordsResponse>("/api/clinical/share-records", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getLedger: (patientId: string, doctorId?: string) => {
    const query = doctorId ? `?doctor_id=${encodeURIComponent(doctorId)}` : "";
    return requestJson<LedgerChainResponse>(`/api/ledger/${patientId}${query}`);
  },

  testImmutability: () =>
    requestJson<ImmutabilityProofResult>("/api/ledger/test-immutability", {
      method: "POST",
    }),

  hospitalBySlug: (slug: string) =>
    requestJson<HospitalProfile>(`/api/hospitals/slug/${encodeURIComponent(slug)}`),

  openHospitalDesk: (slug: string, pin: string) =>
    requestJson<{
      hospital: HospitalProfile;
      doctors: DoctorProfile[];
      stats: { appointments: number; interactions: number; doctors: number };
      appointments: AppointmentRecord[];
      patients: UserProfile[];
    }>("/api/hospitals/desk", { method: "POST", body: JSON.stringify({ slug, pin }) }),

  saveHospitalPage: (
    hospitalId: string,
    payload: {
      pin: string;
      name?: string;
      city?: string;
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
      departments?: string[];
      doctor_types?: string[];
      skills?: string[];
    }
  ) =>
    requestJson<HospitalProfile>(`/api/hospitals/${hospitalId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  generateHospitalPageDesign: (
    hospitalId: string,
    payload: {
      pin: string;
      prompt: string;
      current_html?: string;
    }
  ) =>
    requestJson<{ html: string; used_ai: boolean }>(`/api/hospitals/${hospitalId}/ai-design`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  addHospitalCertificate: (
    hospitalId: string,
    payload: {
      pin: string;
      title: string;
      issuer?: string;
      issued_year?: string | null;
      filename: string;
      mime_type?: string;
      data_url: string;
    }
  ) =>
    requestJson<HospitalProfile>(`/api/hospitals/${hospitalId}/certificates`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteHospitalCertificate: (hospitalId: string, certId: string, pin: string) =>
    requestJson<HospitalProfile>(
      `/api/hospitals/${hospitalId}/certificates/${certId}?pin=${encodeURIComponent(pin)}`,
      { method: "DELETE" }
    ),

  attachHospitalDoctor: (
    hospitalId: string,
    payload: {
      pin: string;
      doctor_id?: string;
      full_name?: string;
      email?: string;
      specialization?: string;
      doctor_types?: string[];
      skills?: string[];
    }
  ) =>
    requestJson<DoctorProfile>(`/api/hospitals/${hospitalId}/doctors`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  detachHospitalDoctor: (hospitalId: string, doctorId: string, pin: string) =>
    requestJson<DoctorProfile>(
      `/api/hospitals/${hospitalId}/doctors/${doctorId}?pin=${encodeURIComponent(pin)}`,
      { method: "DELETE" }
    ),

  updateDoctorProfile: (
    doctorId: string,
    payload: {
      full_name?: string;
      phone?: string;
      specialization?: string;
      languages?: string[];
      communication_style?: string;
      senior_friendly?: boolean;
      bio?: string;
      system_preferences?: string;
      doctor_types?: string[];
      skills?: string[];
      post_care_enabled?: boolean;
      practice_start_year?: number | null;
      hospital_associations?: HospitalAssociation[];
    }
  ) =>
    requestJson<DoctorProfile>(`/api/doctors/${doctorId}/profile`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  addDoctorCertificate: (
    doctorId: string,
    payload: {
      title: string;
      issuer?: string;
      issued_year?: string | null;
      filename: string;
      mime_type?: string;
      data_url: string;
    }
  ) =>
    requestJson<DoctorProfile>(`/api/doctors/${doctorId}/certificates`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteDoctorCertificate: (doctorId: string, certId: string) =>
    requestJson<DoctorProfile>(`/api/doctors/${doctorId}/certificates/${certId}`, {
      method: "DELETE",
    }),

  doctorOnboardingInterview: (
    doctorId: string,
    payload: {
      messages: DoctorInterviewMessage[];
      specialization?: string;
      doctor_types?: string[];
      skills?: string[];
      languages?: string[];
    }
  ) =>
    requestJson<DoctorInterviewResponse>(`/api/doctors/${doctorId}/onboarding/interview`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  finalizeDoctorOnboarding: (
    doctorId: string,
    payload: {
      transcript: DoctorInterviewMessage[];
      specialization?: string;
      doctor_types?: string[];
      skills?: string[];
      languages?: string[];
      practice_start_year?: number | null;
      hospital_associations?: HospitalAssociation[];
      system_preferences?: string;
    }
  ) =>
    requestJson<DoctorProfile>(`/api/doctors/${doctorId}/onboarding/finalize`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  recommendTreatment: (payload: {
    patient_id: string;
    doctor_id: string;
    focus_notes?: string;
    language?: VoiceLanguage;
  }) =>
    requestJson<TreatmentRecommendResponse>("/api/clinical/recommend-treatment", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  setDoctorAffiliation: (doctorId: string, payload: { hospital_id?: string | null; clinic_name?: string; clinic_city?: string }) =>
    requestJson<DoctorProfile>(`/api/doctors/${doctorId}/affiliation`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  setPostCareEnabled: (doctorId: string, enabled: boolean) =>
    requestJson<DoctorProfile>(`/api/doctors/${doctorId}/post-care`, {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }),

  forgotPassword: (email: string) =>
    requestJson<{ ok: boolean; demo_reset_code?: string; message?: string }>("/api/auth/forgot", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),

  changePassword: (payload: { user_id: string; current_password: string; new_password: string }) =>
    requestJson<{ ok: boolean; message?: string }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  resetPassword: (payload: { email: string; new_password: string; reset_code?: string }) =>
    requestJson<{ ok: boolean; message?: string }>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  changeHospitalPassword: (
    hospitalId: string,
    payload: { current_pin: string; new_pin: string }
  ) =>
    requestJson<{ ok: boolean; message?: string }>(`/api/hospitals/${hospitalId}/password`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  getPatientMiniDrive: (patientId: string, doctorId?: string) => {
    const query = doctorId ? `?doctor_id=${encodeURIComponent(doctorId)}` : "";
    return requestJson<PatientMiniDriveResponse>(`/api/patients/${patientId}/drive${query}`);
  },

  addPatientAllergy: (
    patientId: string,
    payload: {
      allergen: string;
      allergy_type: "drug" | "food" | "environmental" | "other";
      severity: "mild" | "moderate" | "severe";
      reaction?: string;
    }
  ) =>
    requestJson<PatientAllergyItem>(`/api/patients/${patientId}/allergies`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deletePatientAllergy: (patientId: string, allergyId: string) =>
    requestJson<{ ok: boolean }>(`/api/patients/${patientId}/allergies/${allergyId}`, {
      method: "DELETE",
    }),

  uploadPatientReport: (
    patientId: string,
    payload: {
      title: string;
      category: "lab_report" | "imaging" | "prescription" | "discharge_summary" | "other";
      filename: string;
      mime_type: string;
      file_size: number;
      extracted_text: string;
      file_data_url?: string;
    }
  ) =>
    requestJson<PatientReportRecord>(`/api/patients/${patientId}/reports`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deletePatientReport: (patientId: string, reportId: string) =>
    requestJson<{ ok: boolean }>(`/api/patients/${patientId}/reports/${reportId}`, {
      method: "DELETE",
    }),

  setPatientDoctorConnection: (
    patientId: string,
    payload: { doctor_id: string; status: "pending" | "connected" | "revoked" }
  ) =>
    requestJson<PatientDoctorConnection>(`/api/patients/${patientId}/connections`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  requestDoctorConnection: (doctorId: string, patientId: string) =>
    requestJson<PatientDoctorConnection>(`/api/doctors/${doctorId}/request-connection`, {
      method: "POST",
      body: JSON.stringify({ patient_id: patientId }),
    }),

  analyzeReport: (
    reportId: string,
    payload: { patient_id: string; doctor_id?: string; language?: VoiceLanguage }
  ) =>
    requestJson<PatientReportRecord>(`/api/reports/${reportId}/analyze`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  analyzePatientDrive: (
    patientId: string,
    payload: { doctor_id?: string; language?: VoiceLanguage }
  ) =>
    requestJson<DriveAnalysisResponse>(`/api/patients/${patientId}/drive/analyze`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  summarizePatientHistory: (patientId: string, payload: { language?: VoiceLanguage }) =>
    requestJson<ConversationSummaryResponse>(`/api/patients/${patientId}/drive/history-summary`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  triggerEmergencyBeacon: (payload: {
    patient_id: string;
    doctor_id: string;
    protocol: "FAST" | "CPR" | "SOS";
    fast_findings: Record<string, unknown>;
    location?: string;
    notes?: string;
  }) =>
    requestJson<{ status: string; dispatched_to: string[] }>("/api/emergency/beacon", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listReviews: (targetType: "doctor" | "hospital", targetId: string) =>
    requestJson<ReviewSummaryResponse>(
      `/api/reviews?target_type=${encodeURIComponent(targetType)}&target_id=${encodeURIComponent(targetId)}`
    ),

  submitReview: (payload: {
    target_type: "doctor" | "hospital";
    target_id: string;
    patient_id: string;
    rating: number;
    comment?: string;
  }) =>
    requestJson<ReviewRecord>("/api/reviews", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteReview: (reviewId: string, patientId: string) =>
    requestJson<{ ok: boolean }>(
      `/api/reviews/${encodeURIComponent(reviewId)}?patient_id=${encodeURIComponent(patientId)}`,
      { method: "DELETE" }
    ),
};
