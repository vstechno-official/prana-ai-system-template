"use client";

import { useEffect, useState } from "react";
import {
  Award,
  Building2,
  ClipboardList,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Settings,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserCheck,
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
import type { DoctorProfile, HospitalAssociation, HospitalProfile } from "@/lib/types";
import { DropdownTagPicker } from "@/components/shared/DropdownTagPicker";
import { HospitalAssociationsEditor } from "@/components/shared/HospitalAssociationsEditor";

interface DoctorSettingsModalProps {
  open: boolean;
  doctor: DoctorProfile;
  preferencesValue: string;
  onChangePreferences: (val: string) => void;
  onSavePreferences: () => Promise<void>;
  onSaveAndSynthesize?: () => Promise<void>;
  hasSelectedPatient: boolean;
  saving: boolean;
  synthesizing: boolean;
  onClose: () => void;
  hospitals: HospitalProfile[];
  patients: { patient_id: string; full_name: string }[];
  onDoctorUpdated: (doctor: DoctorProfile) => void;
  onOpenOnboarding?: () => void;
}

const RULE_PRESETS = [
  "Always place HbA1c history at the top, and ignore minor dietary complaints unless tied to gastric pain.",
  "Lead with neurological red flags (aura, focal deficit, syncope) and medication timeline. Keep bullet lists ultra-scannable.",
  "Prioritize blood pressure readings, resting heart rate, chest symptoms, and antiplatelet adherence in an HTML summary table.",
];

const MAX_CERT_BYTES = 2 * 1024 * 1024;

export function DoctorSettingsModal({
  open,
  doctor,
  preferencesValue,
  onChangePreferences,
  onSavePreferences,
  onSaveAndSynthesize,
  hasSelectedPatient,
  saving,
  synthesizing,
  onClose,
  hospitals,
  patients,
  onDoctorUpdated,
  onOpenOnboarding,
}: DoctorSettingsModalProps) {
  const [clinicName, setClinicName] = useState("");
  const [clinicCity, setClinicCity] = useState("");
  const [slotPatient, setSlotPatient] = useState(patients[0]?.patient_id || "");
  const [slotWhen, setSlotWhen] = useState("");
  const [slotReason, setSlotReason] = useState("Follow-up");
  const [note, setNote] = useState("");

  // Doctor profile dropdowns, experience & associations
  const yearOptions = getPracticeStartYearOptions();
  const [specialization, setSpecialization] = useState(doctor.specialization || "General Medicine");
  const [customSpecMode, setCustomSpecMode] = useState(
    !SPECIALIZATION_OPTIONS.includes(doctor.specialization || "General Medicine")
  );
  const [doctorTypes, setDoctorTypes] = useState<string[]>(doctor.doctor_types || []);
  const [skills, setSkills] = useState<string[]>(doctor.skills || []);
  const [languages, setLanguages] = useState<string[]>(doctor.languages || []);
  const [practiceStartYear, setPracticeStartYear] = useState<number>(
    doctor.practice_start_year || new Date().getFullYear() - 5
  );
  const [associations, setAssociations] = useState<HospitalAssociation[]>(
    doctor.hospital_associations || []
  );
  const [communicationStyle, setCommunicationStyle] = useState(doctor.communication_style || "");
  const [seniorFriendly, setSeniorFriendly] = useState(Boolean(doctor.senior_friendly));
  const [bio, setBio] = useState(doctor.bio || "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Certificates state
  const [certTitle, setCertTitle] = useState("");
  const [certIssuer, setCertIssuer] = useState("");
  const [certYear, setCertYear] = useState("");
  const [certFile, setCertFile] = useState<{
    filename: string;
    mime_type: string;
    data_url: string;
  } | null>(null);
  const [uploadingCert, setUploadingCert] = useState(false);
  const [deletingCertId, setDeletingCertId] = useState<string | null>(null);
  const [certError, setCertError] = useState<string | null>(null);
  const [certNotice, setCertNotice] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwNotice, setPwNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const initSpec = doctor.specialization || "General Medicine";
    setSpecialization(initSpec);
    setCustomSpecMode(!SPECIALIZATION_OPTIONS.includes(initSpec));
    setDoctorTypes(doctor.doctor_types || []);
    setSkills(doctor.skills || []);
    setLanguages(doctor.languages || []);
    setPracticeStartYear(doctor.practice_start_year || new Date().getFullYear() - 5);
    setAssociations(doctor.hospital_associations || []);
    setCommunicationStyle(doctor.communication_style || "");
    setSeniorFriendly(Boolean(doctor.senior_friendly));
    setBio(doctor.bio || "");
    setProfileNotice(null);
    setProfileError(null);
    setCertError(null);
    setCertNotice(null);
    setPwError(null);
    setPwNotice(null);
    setSlotPatient((prev) => prev || patients[0]?.patient_id || "");
  }, [open, doctor, patients]);

  if (!open) return null;

  async function handleSaveDoctorProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileNotice(null);
    setProfileError(null);
    try {
      const updated = await api.updateDoctorProfile(doctor.id, {
        specialization: specialization.trim() || "General Medicine",
        doctor_types: doctorTypes,
        skills,
        languages,
        practice_start_year: practiceStartYear,
        hospital_associations: associations,
        communication_style: communicationStyle.trim(),
        senior_friendly: seniorFriendly,
        bio: bio.trim(),
      });
      onDoctorUpdated(updated);
      setProfileNotice("Doctor profile, experience, and hospital history updated.");
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : "Failed to update doctor profile");
    } finally {
      setSavingProfile(false);
    }
  }

  function handleCertFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setCertError(null);
    const file = e.target.files?.[0];
    if (!file) {
      setCertFile(null);
      return;
    }
    if (file.size > MAX_CERT_BYTES) {
      setCertError("Certificate file exceeds 2 MB limit. Please upload a smaller PDF or image.");
      e.target.value = "";
      setCertFile(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCertFile({
          filename: file.name,
          mime_type: file.type || "application/pdf",
          data_url: reader.result,
        });
      }
    };
    reader.onerror = () => {
      setCertError("Unable to read the selected file.");
    };
    reader.readAsDataURL(file);
  }

  async function handleUploadCertificate(e: React.FormEvent) {
    e.preventDefault();
    if (!certTitle.trim() || !certFile) {
      setCertError("Provide a certificate title and select a PDF or image file.");
      return;
    }
    setUploadingCert(true);
    setCertError(null);
    setCertNotice(null);
    try {
      const updated = await api.addDoctorCertificate(doctor.id, {
        title: certTitle.trim(),
        issuer: certIssuer.trim() || undefined,
        issued_year: certYear.trim() || undefined,
        filename: certFile.filename,
        mime_type: certFile.mime_type,
        data_url: certFile.data_url,
      });
      onDoctorUpdated(updated);
      setCertTitle("");
      setCertIssuer("");
      setCertYear("");
      setCertFile(null);
      setCertNotice("Certificate uploaded and verified on your profile.");
    } catch (err: unknown) {
      setCertError(err instanceof Error ? err.message : "Failed to upload certificate");
    } finally {
      setUploadingCert(false);
    }
  }

  async function handleDeleteCertificate(certId: string) {
    setDeletingCertId(certId);
    setCertError(null);
    setCertNotice(null);
    try {
      const updated = await api.deleteDoctorCertificate(doctor.id, certId);
      onDoctorUpdated(updated);
      setCertNotice("Certificate removed.");
    } catch (err: unknown) {
      setCertError(err instanceof Error ? err.message : "Failed to remove certificate");
    } finally {
      setDeletingCertId(null);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwNotice(null);
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPwError("All password fields are required.");
      return;
    }
    if (newPassword.length < 4) {
      setPwError("New password must be at least 4 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("New password and confirmation do not match.");
      return;
    }
    setChangingPw(true);
    try {
      const res = await api.changePassword({
        user_id: doctor.id,
        current_password: currentPassword,
        new_password: newPassword,
      });
      setPwNotice(res.message || "Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: unknown) {
      setPwError(err instanceof Error ? err.message : "Failed to change password");
    } finally {
      setChangingPw(false);
    }
  }

  const certificates = doctor.certificates || [];
  const expLabel = formatExperienceLabel(practiceStartYear);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col border border-[#D6D3CB] bg-white">
        <div className="flex items-start justify-between gap-3 border-b border-[#E9E7E0] bg-[#FAF9F6] px-6 py-4 sm:px-7">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center bg-[#1E3A5F] text-white">
              <Settings className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-title text-xl font-bold text-[#111827]">Doctor Settings</h2>
              <p className="text-xs text-[#52504B]">
                {doctor.full_name} · {doctor.specialization}
                {doctor.hospital_name ? ` · ${doctor.hospital_name}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="border border-[#D6D3CB] bg-white p-1.5 text-[#52504B] hover:border-[#1C1B19] hover:text-[#1C1B19]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6 sm:p-7">
          {/* Practice Profile Summary */}
          <div className="border border-[#CBDDF5] bg-[#F7F8FA] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E3A5F] uppercase">
                <ClipboardList className="h-4 w-4" />
                Practice Profile
              </div>
              {onOpenOnboarding && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOnboarding();
                  }}
                  className="inline-flex items-center gap-1.5 bg-[#1E3A5F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#162C49]"
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  {doctor.persona ? "Update Practice Interview" : "Start Practice Interview"}
                </button>
              )}
            </div>

            {doctor.persona ? (
              <div className="border border-[#D6D3CB] bg-white p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-title text-sm font-bold text-[#0F172A]">
                    {doctor.persona.archetype}
                  </span>
                  <span className="border border-[#CEDFD1] bg-[#EEF5F2] px-2 py-0.5 text-[11px] font-bold text-[#0F5C52]">
                    Active
                  </span>
                </div>
                <p className="text-[#374151] leading-relaxed">{doctor.persona.summary}</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-[11px] text-[#374151] pt-1">
                  <div>
                    <strong className="text-[#1E3A5F]">Tone:</strong>{" "}
                    {doctor.persona.communication_tone || "—"}
                  </div>
                  <div>
                    <strong className="text-[#1E3A5F]">Triage Style:</strong>{" "}
                    {doctor.persona.triage_style || "—"}
                  </div>
                  <div>
                    <strong className="text-[#1E3A5F]">Diagnostic Focus:</strong>{" "}
                    {doctor.persona.diagnostic_focus || "—"}
                  </div>
                  <div>
                    <strong className="text-[#1E3A5F]">Treatment Philosophy:</strong>{" "}
                    {doctor.persona.treatment_philosophy || "—"}
                  </div>
                </div>
                {doctor.persona.strengths?.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {doctor.persona.strengths.map((s, idx) => (
                      <span
                        key={idx}
                        className="border border-[#CBD5E1] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-bold text-[#1E3A5F]"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#52504B]">
                Complete the practice interview to set your care style, specialty focus, and patient matching profile.
              </p>
            )}
          </div>

          {/* Brief Rules */}
          <div className="border border-[#CBDDF5] bg-[#F7F8FA] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E3A5F] uppercase">
              <SlidersHorizontal className="h-4 w-4" />
              Brief rules (clinical brief &amp; intake)
            </div>
            <p className="text-xs text-[#52504B]">
              Used when Prana asks the patient questions and when it writes your visit brief.
            </p>
            <textarea
              rows={3}
              value={preferencesValue}
              onChange={(e) => onChangePreferences(e.target.value)}
              placeholder="Specify how clinical briefs should be structured and filtered..."
              className="w-full border border-[#D6D3CB] bg-white p-3 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
            />

            <div className="flex flex-wrap gap-1.5">
              {RULE_PRESETS.map((preset, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onChangePreferences(preset)}
                  className="border border-[#D6D3CB] bg-white px-2.5 py-1 text-left text-[11px] text-[#52504B] hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
                >
                  {preset.slice(0, 62)}...
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={saving || synthesizing}
                onClick={async () => {
                  await onSavePreferences();
                }}
                className="inline-flex items-center gap-1.5 border border-[#D6D3CB] bg-white px-4 py-2 text-xs font-bold text-[#1C1B19] hover:border-[#1E3A5F] disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save Brief Rules
              </button>

              {hasSelectedPatient && onSaveAndSynthesize && (
                <button
                  type="button"
                  disabled={saving || synthesizing}
                  onClick={async () => {
                    await onSaveAndSynthesize();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 bg-[#1E3A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#162C49] disabled:opacity-50"
                >
                  {synthesizing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Save &amp; Rebuild Brief
                </button>
              )}
            </div>
          </div>

          {/* Specialisation, Doctor Types, Skills, Languages, Experience & Associations */}
          <form
            onSubmit={handleSaveDoctorProfile}
            className="border border-[#D6D3CB] bg-white p-4 space-y-4"
          >
            <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E3A5F] uppercase">
              <UserCheck className="h-4 w-4" />
              Specialty, Skills, Experience &amp; Hospital History
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                    placeholder="Enter specialization..."
                    className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-1.5 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-bold uppercase tracking-[0.05em] text-[#52504B]">
                    Practicing Since (Experience)
                  </label>
                  {expLabel && (
                    <span className="border border-[#CEDFD1] bg-[#EEF5F2] px-2 py-0.5 text-[11px] font-bold text-[#0F5C52]">
                      {expLabel}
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
            </div>

            <DropdownTagPicker
              label="Doctor Types"
              options={DOCTOR_TYPE_OPTIONS}
              selected={doctorTypes}
              onChange={setDoctorTypes}
              placeholder="Select doctor type..."
              customPlaceholder="Custom doctor type..."
              chipClassName="border-[#CBD5E1] bg-[#F8FAFC] text-[#1E3A5F]"
            />

            <DropdownTagPicker
              label="Clinical Skills"
              options={CLINICAL_SKILL_OPTIONS}
              selected={skills}
              onChange={setSkills}
              placeholder="Select clinical skill..."
              customPlaceholder="Custom clinical skill..."
              chipClassName="border-[#CEDFD1] bg-[#EEF5F2] text-[#0F5C52]"
            />

            <DropdownTagPicker
              label="Languages Spoken"
              options={LANGUAGE_OPTIONS}
              selected={languages}
              onChange={setLanguages}
              placeholder="Select language..."
              customPlaceholder="Other language..."
              chipClassName="border-[#D6D3CB] bg-[#FAF9F6] text-[#1C1B19]"
            />

            <HospitalAssociationsEditor
              associations={associations}
              onChange={setAssociations}
              hospitals={hospitals}
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-[#52504B] mb-1">
                  Communication Style
                </label>
                <input
                  value={communicationStyle}
                  onChange={(e) => setCommunicationStyle(e.target.value)}
                  placeholder="e.g. Empathetic, structured, plain-language"
                  className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-xs outline-none focus:border-[#1E3A5F]"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs font-bold text-[#1C1B19] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={seniorFriendly}
                    onChange={(e) => setSeniorFriendly(e.target.checked)}
                  />
                  Senior-Friendly Consultation Care
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#52504B] mb-1">Clinical Bio</label>
              <textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Brief clinical background and patient care approach..."
                className="w-full border border-[#D6D3CB] bg-[#FAF9F6] p-3 text-xs outline-none focus:border-[#1E3A5F]"
              />
            </div>

            {profileError && (
              <div className="border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                {profileError}
              </div>
            )}
            {profileNotice && (
              <div className="border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                {profileNotice}
              </div>
            )}

            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 bg-[#1E3A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#162C49] disabled:opacity-50"
            >
              {savingProfile ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save Profile Details
            </button>
          </form>

          {/* Certificates Upload & List */}
          <div className="border border-[#CBDDF5] bg-white p-4 space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E40AF] uppercase">
              <Award className="h-4 w-4" />
              Medical Certificates &amp; Credentials ({certificates.length})
            </div>

            <form onSubmit={handleUploadCertificate} className="space-y-3 bg-[#F7F8FA] p-3.5 border border-[#CBDDF5]">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <input
                  value={certTitle}
                  onChange={(e) => setCertTitle(e.target.value)}
                  placeholder="Certificate Title *"
                  className="border border-[#CBDDF5] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#1D4ED8]"
                />
                <input
                  value={certIssuer}
                  onChange={(e) => setCertIssuer(e.target.value)}
                  placeholder="Issuing Board / Body"
                  className="border border-[#CBDDF5] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#1D4ED8]"
                />
                <input
                  value={certYear}
                  onChange={(e) => setCertYear(e.target.value)}
                  placeholder="Year (e.g. 2023)"
                  className="border border-[#CBDDF5] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 border border-[#CBDDF5] bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-[#1D4ED8] cursor-pointer">
                  <Upload className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  <span>{certFile ? certFile.filename : "Select PDF or Image (max 2 MB)"}</span>
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    onChange={handleCertFileChange}
                    className="hidden"
                  />
                </label>

                <button
                  type="submit"
                  disabled={uploadingCert || !certTitle.trim() || !certFile}
                  className="inline-flex items-center gap-1.5 bg-[#1E40AF] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#1E3A8A] disabled:opacity-50"
                >
                  {uploadingCert ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Upload Certificate
                </button>
              </div>
            </form>

            {certError && (
              <div className="border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                {certError}
              </div>
            )}
            {certNotice && (
              <div className="border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                {certNotice}
              </div>
            )}

            {certificates.length === 0 ? (
              <p className="text-xs text-[#52504B]">
                No certificates uploaded yet. Uploaded credentials appear on your public doctor profile.
              </p>
            ) : (
              <div className="space-y-2">
                {certificates.map((cert) => (
                  <div
                    key={cert.id}
                    className="flex flex-wrap items-center justify-between gap-2 border border-[#CBDDF5] bg-[#F7F8FA] px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="h-4 w-4 text-[#1D4ED8] shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold text-[#0F172A] truncate">{cert.title}</div>
                        <div className="text-[11px] text-slate-600">
                          {cert.issuer || "Verified Credential"}
                          {cert.issued_year ? ` • ${cert.issued_year}` : ""} • {cert.filename}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {cert.data_url && (
                        <a
                          href={cert.data_url}
                          download={cert.filename}
                          target="_blank"
                          rel="noreferrer"
                          className="border border-[#CBDDF5] bg-white px-2.5 py-1 text-[11px] font-bold text-[#1D4ED8] hover:bg-[#EFF6FF]"
                        >
                          View / Download
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={deletingCertId === cert.id}
                        onClick={() => handleDeleteCertificate(cert.id)}
                        className="inline-flex items-center gap-1 border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        {deletingCertId === cert.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Hospital Affiliation & Scheduling */}
          <div className="space-y-3 border border-[#CBDDF5] p-4 text-sm">
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                checked={doctor.post_care_enabled !== false}
                onChange={async (e) => {
                  try {
                    const updated = await api.setPostCareEnabled(doctor.id, e.target.checked);
                    onDoctorUpdated(updated);
                    setNote(
                      e.target.checked
                        ? "After-visit patient Q&A enabled."
                        : "After-visit patient Q&A paused."
                    );
                  } catch (err: unknown) {
                    setNote(err instanceof Error ? err.message : "Could not update post-care toggle.");
                  }
                }}
              />
              After-visit questions for my patients
            </label>
            <div className="flex flex-wrap gap-2">
              <select
                className="border border-slate-300 bg-white px-2 py-1"
                value={doctor.hospital_id || ""}
                onChange={async (e) => {
                  try {
                    const nextId = e.target.value || null;
                    const updated = await api.setDoctorAffiliation(doctor.id, {
                      hospital_id: nextId,
                    });
                    onDoctorUpdated(updated);
                    setNote(nextId ? "Joined that hospital." : "Left the hospital.");
                  } catch (err: unknown) {
                    setNote(err instanceof Error ? err.message : "Could not update hospital affiliation.");
                  }
                }}
              >
                <option value="">No hospital</option>
                {hospitals.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="border border-slate-800 px-2 py-1 text-xs font-bold"
                onClick={async () => {
                  try {
                    const updated = await api.setDoctorAffiliation(doctor.id, { hospital_id: null });
                    onDoctorUpdated(updated);
                    setNote("Left the hospital.");
                  } catch (err: unknown) {
                    setNote(err instanceof Error ? err.message : "Could not leave hospital.");
                  }
                }}
              >
                Leave hospital
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
                placeholder="Own clinic name"
                className="border border-slate-300 px-2 py-1"
              />
              <input
                value={clinicCity}
                onChange={(e) => setClinicCity(e.target.value)}
                placeholder="City"
                className="border border-slate-300 px-2 py-1"
              />
              <button
                type="button"
                className="border border-slate-800 px-2 py-1 text-xs font-bold"
                onClick={async () => {
                  if (!clinicName.trim()) return;
                  try {
                    const updated = await api.setDoctorAffiliation(doctor.id, {
                      clinic_name: clinicName.trim(),
                      clinic_city: clinicCity.trim() || "Clinic",
                    });
                    onDoctorUpdated(updated);
                    setClinicName("");
                    setClinicCity("");
                    setNote("Clinic page created and linked.");
                  } catch (err: unknown) {
                    setNote(err instanceof Error ? err.message : "Could not create clinic.");
                  }
                }}
              >
                Add my clinic
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                className="border border-slate-300 bg-white px-2 py-1"
                value={slotPatient}
                onChange={(e) => setSlotPatient(e.target.value)}
              >
                <option value="">Patient</option>
                {patients.map((p) => (
                  <option key={p.patient_id} value={p.patient_id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
              <input
                value={slotWhen}
                onChange={(e) => setSlotWhen(e.target.value)}
                placeholder="2026-12-20 10:30 AM"
                className="border border-slate-300 px-2 py-1"
              />
              <input
                value={slotReason}
                onChange={(e) => setSlotReason(e.target.value)}
                className="border border-slate-300 px-2 py-1"
              />
              <button
                type="button"
                className="border border-slate-800 px-2 py-1 text-xs font-bold"
                onClick={async () => {
                  if (!slotPatient || !slotWhen.trim()) return;
                  try {
                    await api.bookAppointment({
                      patient_id: slotPatient,
                      doctor_id: doctor.id,
                      hospital_id: doctor.hospital_id || undefined,
                      scheduled_for: slotWhen.trim(),
                      reason: slotReason.trim() || "Scheduled by doctor",
                    });
                    setSlotWhen("");
                    setNote("Appointment saved. An assistant can use this same screen.");
                  } catch (err: unknown) {
                    setNote(err instanceof Error ? err.message : "Could not schedule appointment.");
                  }
                }}
              >
                Schedule
              </button>
            </div>
            {note ? <p className="text-xs">{note}</p> : null}
          </div>

          {/* Security & Change Password */}
          <form
            onSubmit={handleChangePassword}
            className="border border-[#CBDDF5] bg-white p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E40AF] uppercase">
              <KeyRound className="h-4 w-4" />
              Security &amp; Change Password
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Current Password
                </label>
                <div className="relative">
                  <input
                    type={showCurrentPw ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    className="w-full border border-[#CBDDF5] bg-[#F7F8FA] px-3 py-1.5 pr-8 text-xs outline-none focus:border-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPw((v) => !v)}
                    aria-label="Toggle current password visibility"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                  >
                    {showCurrentPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  New Password
                </label>
                <div className="relative">
                  <input
                    type={showNewPw ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 4 chars"
                    className="w-full border border-[#CBDDF5] bg-[#F7F8FA] px-3 py-1.5 pr-8 text-xs outline-none focus:border-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((v) => !v)}
                    aria-label="Toggle new password visibility"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                  >
                    {showNewPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPw ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full border border-[#CBDDF5] bg-[#F7F8FA] px-3 py-1.5 pr-8 text-xs outline-none focus:border-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((v) => !v)}
                    aria-label="Toggle confirm password visibility"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                  >
                    {showConfirmPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            {pwError && (
              <div className="border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                {pwError}
              </div>
            )}
            {pwNotice && (
              <div className="border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                {pwNotice}
              </div>
            )}

            <button
              type="submit"
              disabled={changingPw}
              className="inline-flex items-center gap-1.5 border border-[#1D4ED8] bg-white px-4 py-1.5 text-xs font-bold text-[#1D4ED8] hover:bg-[#EFF6FF] disabled:opacity-50"
            >
              {changingPw ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
              Update Password
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 border border-[#D6D3CB] bg-[#FAF9F6] p-4">
            <div className="flex items-center gap-2.5 text-xs text-[#52504B]">
              <Building2 className="h-4 w-4 text-[#1E3A5F]" />
              <span>
                Workspace: <strong className="text-[#1C1B19]">Prana AI</strong>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
