"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Loader2,
  Send,
  Stethoscope,
  User,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  CLINICAL_SKILL_OPTIONS,
  DOCTOR_TYPE_OPTIONS,
  formatExperienceLabel,
  getPracticeStartYearOptions,
  LANGUAGE_OPTIONS,
  SPECIALIZATION_OPTIONS,
} from "@/lib/clinicalOptions";
import type {
  DoctorInterviewMessage,
  DoctorPersona,
  DoctorProfile,
  HospitalAssociation,
  HospitalProfile,
} from "@/lib/types";
import { DropdownTagPicker } from "@/components/shared/DropdownTagPicker";
import { HospitalAssociationsEditor } from "@/components/shared/HospitalAssociationsEditor";

interface DoctorOnboardingModalProps {
  open: boolean;
  doctor: DoctorProfile;
  hospitals?: HospitalProfile[];
  onClose: () => void;
  onCompleted: (updatedDoctor: DoctorProfile) => void;
}

const QUICK_REPLIES_BY_STEP: string[][] = [
  [
    "I focus on root-cause diagnostics, lab trends, and evidence-based protocols.",
    "I prefer conservative, lifestyle-first care paired with targeted medications.",
    "I specialize in acute triage, red-flag screening, and fast clinical clarity.",
  ],
  [
    "Warm, reassuring, and plain-language explanations for anxious or senior patients.",
    "Direct, structured, data-driven breakdowns with clear lab targets.",
    "Collaborative decision-making focused on long-term adherence.",
  ],
  [
    "Start with lifestyle guidance and lowest effective dose, then monitor closely.",
    "Prompt guideline-directed therapy when risk markers are elevated.",
    "Stepwise diagnostic workup first before escalating prescriptions.",
  ],
];

export function DoctorOnboardingModal({
  open,
  doctor,
  hospitals = [],
  onClose,
  onCompleted,
}: DoctorOnboardingModalProps) {
  const yearOptions = getPracticeStartYearOptions();

  const [specialization, setSpecialization] = useState(doctor.specialization || "General Medicine");
  const [customSpecMode, setCustomSpecMode] = useState(false);
  const [doctorTypes, setDoctorTypes] = useState<string[]>(doctor.doctor_types || []);
  const [skills, setSkills] = useState<string[]>(doctor.skills || []);
  const [languages, setLanguages] = useState<string[]>(doctor.languages || ["English"]);
  const [practiceStartYear, setPracticeStartYear] = useState<number>(
    doctor.practice_start_year || new Date().getFullYear() - 5
  );
  const [associations, setAssociations] = useState<HospitalAssociation[]>(
    doctor.hospital_associations || []
  );
  const [systemPreferences, setSystemPreferences] = useState(doctor.system_preferences || "");

  const [messages, setMessages] = useState<DoctorInterviewMessage[]>([]);
  const [replyInput, setReplyInput] = useState("");
  const [step, setStep] = useState(1);
  const [totalSteps, setTotalSteps] = useState(5);
  const [readyToFinalize, setReadyToFinalize] = useState(false);

  const [loadingStep, setLoadingStep] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [personaResult, setPersonaResult] = useState<DoctorPersona | null>(null);
  const [updatedDoctorRecord, setUpdatedDoctorRecord] = useState<DoctorProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const initSpec = doctor.specialization || "General Medicine";
    setSpecialization(initSpec);
    setCustomSpecMode(!SPECIALIZATION_OPTIONS.includes(initSpec));
    setDoctorTypes(doctor.doctor_types || []);
    setSkills(doctor.skills || []);
    setLanguages(doctor.languages && doctor.languages.length > 0 ? doctor.languages : ["English"]);
    setPracticeStartYear(doctor.practice_start_year || new Date().getFullYear() - 5);
    if (doctor.hospital_associations && doctor.hospital_associations.length > 0) {
      setAssociations(doctor.hospital_associations);
    } else if (doctor.hospital_name) {
      setAssociations([
        {
          hospital_id: doctor.hospital_id || null,
          hospital_name: doctor.hospital_name,
          city: doctor.hospital_city || "",
          role: "Consultant",
          start_year: new Date().getFullYear(),
          end_year: null,
          is_current: true,
        },
      ]);
    } else {
      setAssociations([]);
    }
    setSystemPreferences(doctor.system_preferences || "");
    setMessages([]);
    setReplyInput("");
    setStep(1);
    setTotalSteps(5);
    setReadyToFinalize(false);
    setPersonaResult(null);
    setUpdatedDoctorRecord(null);
    setError(null);

    let active = true;
    setLoadingStep(true);
    api
      .doctorOnboardingInterview(doctor.id, {
        messages: [],
        specialization: initSpec,
        doctor_types: doctor.doctor_types || [],
        skills: doctor.skills || [],
        languages: doctor.languages || ["English"],
      })
      .then((res) => {
        if (!active) return;
        setMessages([{ role: "assistant", content: res.reply }]);
        setStep(res.step || 1);
        setTotalSteps(res.total_steps || 5);
        setReadyToFinalize(Boolean(res.ready_to_finalize));
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load interview question");
        setMessages([
          {
            role: "assistant",
            content: `Welcome ${doctor.full_name}. Select your specialization, languages, clinical skills, experience, and hospital history on the left, then share your clinical focus and how you prefer to communicate with patients.`,
          },
        ]);
      })
      .finally(() => {
        if (active) setLoadingStep(false);
      });

    return () => {
      active = false;
    };
  }, [open, doctor.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loadingStep, personaResult]);

  if (!open) return null;

  const userAnswersCount = messages.filter((m) => m.role === "user").length;
  const progressPct = Math.min(100, Math.round((step / Math.max(1, totalSteps)) * 100));
  const quickReplies =
    QUICK_REPLIES_BY_STEP[Math.min(userAnswersCount, QUICK_REPLIES_BY_STEP.length - 1)] || [];
  const expPreview = formatExperienceLabel(practiceStartYear);

  async function handleSendAnswer(textOverride?: string) {
    const text = (textOverride ?? replyInput).trim();
    if (!text || loadingStep || finalizing) return;

    const nextMessages: DoctorInterviewMessage[] = [...messages, { role: "user", content: text }];
    setMessages(nextMessages);
    if (!textOverride) setReplyInput("");
    setError(null);
    setLoadingStep(true);

    try {
      const res = await api.doctorOnboardingInterview(doctor.id, {
        messages: nextMessages,
        specialization,
        doctor_types: doctorTypes,
        skills,
        languages,
      });
      setMessages([...nextMessages, { role: "assistant", content: res.reply }]);
      setStep(res.step);
      setTotalSteps(res.total_steps);
      setReadyToFinalize(Boolean(res.ready_to_finalize));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to advance interview");
    } finally {
      setLoadingStep(false);
    }
  }

  async function handleFinalize() {
    if (finalizing || loadingStep) return;
    setFinalizing(true);
    setError(null);
    try {
      const updated = await api.finalizeDoctorOnboarding(doctor.id, {
        transcript: messages,
        specialization: specialization.trim() || "General Medicine",
        doctor_types: doctorTypes,
        skills,
        languages,
        practice_start_year: practiceStartYear,
        hospital_associations: associations,
        system_preferences: systemPreferences.trim() || undefined,
      });
      setUpdatedDoctorRecord(updated);
      if (updated.persona) {
        setPersonaResult(updated.persona);
      } else {
        onCompleted(updated);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save practice profile");
    } finally {
      setFinalizing(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col border border-[#D6D3CB] bg-white">
        <div className="flex items-start justify-between gap-3 border-b border-[#D4DCE8] bg-[#F7F8FA] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center bg-[#1E3A5F] text-white">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-title text-lg font-bold text-[#111827]">
                Doctor Profile &amp; Practice Interview
              </h2>
              <p className="text-xs text-[#52504B]">
                Sets your specialty, credentials, experience, and care preferences for{" "}
                <strong className="text-[#1E3A5F]">{doctor.full_name}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs font-bold text-[#52504B] hover:border-[#1C1B19] hover:text-[#1C1B19]"
          >
            <X className="h-3.5 w-3.5" />
            {personaResult ? "Close" : "Later"}
          </button>
        </div>

        {!personaResult ? (
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            <div className="border border-[#D4DCE8] bg-[#F7F8FA] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-title text-xs font-bold uppercase tracking-wider text-[#1E3A5F]">
                  Step {step} of {totalSteps}
                </span>
                <span className="text-xs font-semibold text-[#52504B]">
                  {userAnswersCount} response{userAnswersCount === 1 ? "" : "s"} recorded
                  {readyToFinalize ? " · Ready to save" : ""}
                </span>
              </div>
              <div className="h-1.5 w-full bg-[#DCE4F0]">
                <div
                  className="h-1.5 bg-[#1E3A5F] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left column: Structured dropdowns */}
              <div className="lg:col-span-6 space-y-4 border border-[#D6D3CB] bg-[#FAF9F6] p-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold uppercase tracking-[0.05em] text-[#52504B]">
                    Specialisation
                  </label>
                  <select
                    aria-label="Specialisation"
                    value={customSpecMode ? "__custom__" : specialization}
                    onChange={(e) => {
                      if (e.target.value === "__custom__") {
                        setCustomSpecMode(true);
                        setSpecialization("");
                      } else {
                        setCustomSpecMode(false);
                        setSpecialization(e.target.value);
                      }
                    }}
                    className="w-full border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
                  >
                    {SPECIALIZATION_OPTIONS.map((spec) => (
                      <option key={spec} value={spec}>
                        {spec}
                      </option>
                    ))}
                    <option value="__custom__">Other (specify)...</option>
                  </select>
                  {customSpecMode && (
                    <input
                      type="text"
                      value={specialization}
                      onChange={(e) => setSpecialization(e.target.value)}
                      placeholder="Enter your specialization..."
                      className="w-full border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
                    />
                  )}
                </div>

                <DropdownTagPicker
                  label="Doctor Type"
                  options={DOCTOR_TYPE_OPTIONS}
                  selected={doctorTypes}
                  onChange={setDoctorTypes}
                  placeholder="Select doctor type..."
                  customPlaceholder="Custom doctor type..."
                  chipClassName="border-[#CBD5E1] bg-white text-[#1E3A5F]"
                />

                <DropdownTagPicker
                  label="Languages"
                  options={LANGUAGE_OPTIONS}
                  selected={languages}
                  onChange={setLanguages}
                  placeholder="Select language..."
                  customPlaceholder="Other language..."
                  chipClassName="border-[#CEDFD1] bg-[#EEF5F2] text-[#0F5C52]"
                />

                <DropdownTagPicker
                  label="Clinical Skills"
                  options={CLINICAL_SKILL_OPTIONS}
                  selected={skills}
                  onChange={setSkills}
                  placeholder="Select clinical skill..."
                  customPlaceholder="Custom clinical skill..."
                  chipClassName="border-[#D6D3CB] bg-white text-[#1C1B19]"
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-bold uppercase tracking-[0.05em] text-[#52504B]">
                      Practicing Since (Dynamic Experience)
                    </label>
                    {expPreview && (
                      <span className="border border-[#CEDFD1] bg-[#EEF5F2] px-2 py-0.5 text-[11px] font-bold text-[#0F5C52]">
                        {expPreview}
                      </span>
                    )}
                  </div>
                  <select
                    aria-label="Practicing Since"
                    value={practiceStartYear}
                    onChange={(e) => setPracticeStartYear(Number(e.target.value))}
                    className="w-full border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
                  >
                    {yearOptions.map((y) => {
                      const yrs = Math.max(0, new Date().getFullYear() - y);
                      return (
                        <option key={y} value={y}>
                          {y} ({yrs === 0 ? "Starting this year" : `${yrs} yrs experience`})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <HospitalAssociationsEditor
                  associations={associations}
                  onChange={setAssociations}
                  hospitals={hospitals}
                />

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold uppercase tracking-[0.05em] text-[#52504B]">
                    Visit Brief Rules
                  </label>
                  <textarea
                    rows={2}
                    value={systemPreferences}
                    onChange={(e) => setSystemPreferences(e.target.value)}
                    placeholder="What should patient visit briefs highlight first?"
                    className="w-full border border-[#D6D3CB] bg-white px-3 py-2 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
                  />
                </div>
              </div>

              {/* Right column: Interview conversation */}
              <div className="lg:col-span-6 flex flex-col border border-[#D6D3CB] bg-white">
                <div className="border-b border-[#E9E7E0] bg-[#FAF9F6] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-[#52504B]">
                  Clinical Approach Interview
                </div>

                <div className="flex-1 max-h-[420px] min-h-[280px] overflow-y-auto p-4 space-y-3 bg-[#F7F8FA]">
                  {messages.map((msg, idx) => {
                    const isAssistant = msg.role === "assistant";
                    return (
                      <div
                        key={idx}
                        className={`flex items-start gap-2.5 ${
                          isAssistant ? "justify-start" : "justify-end"
                        }`}
                      >
                        {isAssistant && (
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#1E3A5F] text-white">
                            <ClipboardList className="h-4 w-4" />
                          </div>
                        )}
                        <div
                          className={`max-w-[82%] px-3.5 py-2.5 text-xs leading-relaxed border ${
                            isAssistant
                              ? "border-[#D6D3CB] bg-white text-[#1C1B19]"
                              : "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                          }`}
                        >
                          {msg.content}
                        </div>
                        {!isAssistant && (
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#E9E7E0] text-[#1C1B19]">
                            <User className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {loadingStep && (
                    <div className="flex items-center gap-2 text-xs text-[#52504B]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#1E3A5F]" />
                      <span>Preparing the next question...</span>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {quickReplies.length > 0 && !readyToFinalize && (
                  <div className="border-t border-[#E9E7E0] bg-[#FAF9F6] px-3.5 py-2.5 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#52504B]">
                      Suggested Replies
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {quickReplies.map((qr, i) => (
                        <button
                          key={i}
                          type="button"
                          disabled={loadingStep || finalizing}
                          onClick={() => handleSendAnswer(qr)}
                          className="border border-[#D6D3CB] bg-white px-2.5 py-1 text-left text-[11px] text-[#1C1B19] hover:border-[#1E3A5F] disabled:opacity-50"
                        >
                          {qr}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {error && (
                  <div className="border-t border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700">
                    {error}
                  </div>
                )}

                <div className="border-t border-[#D6D3CB] bg-white p-3 space-y-2.5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendAnswer();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={replyInput}
                      onChange={(e) => setReplyInput(e.target.value)}
                      disabled={loadingStep || finalizing}
                      placeholder="Describe your clinical approach..."
                      className="flex-1 border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
                    />
                    <button
                      type="submit"
                      disabled={loadingStep || finalizing || !replyInput.trim()}
                      className="inline-flex items-center gap-1.5 bg-[#1E3A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#162C49] disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Send
                    </button>
                  </form>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[#52504B]">
                      {readyToFinalize
                        ? "Interview complete. Save your practice profile below."
                        : userAnswersCount >= 2
                        ? "You can save your practice profile now or answer more questions."
                        : `Answer at least ${Math.max(1, 2 - userAnswersCount)} question(s), or save directly once ready.`}
                    </span>
                    <button
                      type="button"
                      disabled={finalizing || loadingStep || (!readyToFinalize && userAnswersCount < 1)}
                      onClick={handleFinalize}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white transition disabled:opacity-40 ${
                        readyToFinalize
                          ? "bg-[#0F5C52] hover:bg-[#0A423B]"
                          : "bg-[#1E3A5F] hover:bg-[#162C49]"
                      }`}
                    >
                      {finalizing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      {finalizing ? "Saving Profile..." : "Save Practice Profile"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-[#F4F3EF]">
            <div className="border border-[#CEDFD1] bg-[#EEF5F2] px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-[#0F5C52]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Your practice profile has been saved.
            </div>

            <div className="border border-[#D6D3CB] bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E9E7E0] pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center bg-[#F4F3EF] border border-[#D6D3CB] text-[#1E3A5F]">
                    <Stethoscope className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#52504B]">
                      Practice Profile
                    </div>
                    <h3 className="font-title text-2xl text-[#111827]">
                      {personaResult.archetype}
                    </h3>
                  </div>
                </div>
                <span className="border border-[#CEDFD1] bg-[#EEF5F2] px-3 py-1 text-xs font-bold text-[#0F5C52]">
                  Profile Active
                </span>
              </div>

              <p className="text-sm leading-relaxed text-[#1C1B19]">{personaResult.summary}</p>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#52504B] mb-1">
                    Communication Tone
                  </div>
                  <p className="text-xs text-[#1C1B19]">{personaResult.communication_tone || "—"}</p>
                </div>
                <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#52504B] mb-1">
                    Diagnostic Focus
                  </div>
                  <p className="text-xs text-[#1C1B19]">{personaResult.diagnostic_focus || "—"}</p>
                </div>
                <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#52504B] mb-1">
                    Treatment Philosophy
                  </div>
                  <p className="text-xs text-[#1C1B19]">{personaResult.treatment_philosophy || "—"}</p>
                </div>
                <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#52504B] mb-1">
                    Triage Style
                  </div>
                  <p className="text-xs text-[#1C1B19]">{personaResult.triage_style || "—"}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#52504B] mb-2">
                    Patient Fit
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(personaResult.ideal_patient_profiles || []).map((prof, idx) => (
                      <span
                        key={idx}
                        className="border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1 text-xs font-bold text-[#1E3A5F]"
                      >
                        {prof}
                      </span>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#52504B] mb-2">
                    Core Clinical Strengths
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(personaResult.strengths || []).map((str, idx) => (
                      <span
                        key={idx}
                        className="border border-[#CEDFD1] bg-[#EEF5F2] px-2.5 py-1 text-xs font-bold text-[#0F5C52]"
                      >
                        {str}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-end border-t border-[#E9E7E0] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    if (updatedDoctorRecord) {
                      onCompleted(updatedDoctorRecord);
                    }
                    onClose();
                  }}
                  className="inline-flex items-center gap-2 bg-[#1E3A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#162C49]"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Save &amp; Enter Portal
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
