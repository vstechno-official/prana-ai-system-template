"use client";

import { useEffect, useState } from "react";
import { Building2, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, MapPin, Ruler, Save, Scale, UserCheck, X } from "lucide-react";
import { api } from "@/lib/api";
import { usePatientLanguage } from "@/lib/patientLanguage";
import type { HospitalProfile, UserProfile } from "@/lib/types";

interface PatientProfileModalProps {
  open: boolean;
  user: UserProfile;
  hospitals?: HospitalProfile[];
  onClose: () => void;
  onSaved: (updated: UserProfile) => void;
}

const GENDERS = ["Female", "Male", "Non-binary", "Prefer not to say"];

export function PatientProfileModal({
  open,
  user,
  hospitals = [],
  onClose,
  onSaved,
}: PatientProfileModalProps) {
  const { t } = usePatientLanguage();
  const [fullName, setFullName] = useState(user.full_name || "");
  const [phone, setPhone] = useState(user.phone || "");
  const [location, setLocation] = useState(user.location || "");
  const [preferredHospitalId, setPreferredHospitalId] = useState(user.preferred_hospital_id || "");
  const [age, setAge] = useState<string>(user.age != null ? String(user.age) : "");
  const [gender, setGender] = useState<string>(user.gender || "");
  const [weightUnit, setWeightUnit] = useState<"kg" | "lbs">(user.weight_unit || "kg");
  const [weightInput, setWeightInput] = useState<string>(
    user.weight_value != null ? String(user.weight_value) : ""
  );
  const [heightUnit, setHeightUnit] = useState<"cm" | "ft">(user.height_unit || "cm");
  const [heightInput, setHeightInput] = useState<string>(
    user.height_value != null ? String(user.height_value) : ""
  );
  const [isSenior, setIsSenior] = useState<boolean>(
    Boolean(user.is_senior || (user.age != null && user.age >= 60))
  );
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFullName(user.full_name || "");
    setPhone(user.phone || "");
    setLocation(user.location || "");
    setPreferredHospitalId(user.preferred_hospital_id || "");
    setAge(user.age != null ? String(user.age) : "");
    setGender(user.gender || "");
    const wu = user.weight_unit || "kg";
    setWeightUnit(wu);
    setWeightInput(user.weight_value != null ? String(user.weight_value) : "");
    const hu = user.height_unit || "cm";
    setHeightUnit(hu);
    setHeightInput(user.height_value != null ? String(user.height_value) : "");
    setIsSenior(Boolean(user.is_senior || (user.age != null && user.age >= 60)));
    setSavedBanner(false);
    setError(null);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPwError(null);
    setPwSuccess(null);
  }, [open, user]);

  if (!open) return null;

  function handleAgeChange(nextStr: string) {
    setAge(nextStr);
    const num = Number(nextStr);
    if (user.is_senior === undefined && !Number.isNaN(num) && num >= 60) {
      setIsSenior(true);
    }
  }

  function switchWeightUnit(nextUnit: "kg" | "lbs") {
    if (nextUnit === weightUnit) return;
    const num = Number(weightInput);
    if (weightInput.trim() && !Number.isNaN(num) && num > 0) {
      const converted =
        nextUnit === "lbs"
          ? Math.round(num * 2.20462)
          : Math.round((num / 2.20462) * 10) / 10;
      setWeightInput(String(converted));
    }
    setWeightUnit(nextUnit);
  }

  function switchHeightUnit(nextUnit: "cm" | "ft") {
    if (nextUnit === heightUnit) return;
    const num = Number(heightInput);
    if (heightInput.trim() && !Number.isNaN(num) && num > 0) {
      const converted =
        nextUnit === "ft"
          ? Math.round((num / 30.48) * 10) / 10
          : Math.round(num * 30.48);
      setHeightInput(String(converted));
    }
    setHeightUnit(nextUnit);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedBanner(false);
    setError(null);
    const parsedAge = age.trim() ? Number(age.trim()) : undefined;
    if (
      parsedAge === undefined ||
      !Number.isInteger(parsedAge) ||
      parsedAge < 1 ||
      parsedAge > 120
    ) {
      setError("Please enter a valid age between 1 and 120.");
      setSaving(false);
      return;
    }

    const parsedWeight = weightInput.trim() ? Number(weightInput.trim()) : undefined;
    if (parsedWeight !== undefined && (Number.isNaN(parsedWeight) || parsedWeight < 1 || parsedWeight > 600)) {
      setError("Please enter a valid weight between 1 and 600.");
      setSaving(false);
      return;
    }

    const parsedHeight = heightInput.trim() ? Number(heightInput.trim()) : undefined;
    if (parsedHeight !== undefined && (Number.isNaN(parsedHeight) || parsedHeight < 1 || parsedHeight > 300)) {
      setError("Please enter a valid height between 1 and 300.");
      setSaving(false);
      return;
    }

    try {
      const updated = await api.updateUserProfile(user.id, {
        full_name: fullName.trim() || user.full_name,
        phone: phone.trim(),
        age: parsedAge,
        gender: gender || undefined,
        weight_value: parsedWeight,
        weight_unit: weightUnit,
        height_value: parsedHeight,
        height_unit: heightUnit,
        is_senior: isSenior,
        location: location.trim(),
        preferred_hospital_id: preferredHospitalId,
      });
      onSaved(updated);
      setSavedBanner(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save profile settings");
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    if (!currentPassword) {
      setPwError("Please enter your current password.");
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
    setPwSaving(true);
    try {
      const res = await api.changePassword({
        user_id: user.id,
        current_password: currentPassword,
        new_password: newPassword,
      });
      setPwSuccess(res.message || "Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: unknown) {
      setPwError(err instanceof Error ? err.message : "Failed to change password");
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 py-8 backdrop-blur-sm">
      <div className="my-auto w-full max-w-2xl border border-[#CEDFD1] bg-white p-6 shadow-2xl sm:p-7">
        <div className="flex items-start justify-between gap-3 border-b border-[#DCECE0] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center border border-[#CEDFD1] bg-[#ECF5EE] text-[#15803D]">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-title text-xl font-bold text-[#111D16]">{t("patient_settings")}</h2>
              <p className="text-xs text-[#374C40]">
                {user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile settings"
            className="border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-[#374C40] uppercase mb-1">
                Full Name
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-[#CEDFD1] bg-[#F6F7F4] px-3.5 py-2.5 text-sm font-semibold text-[#111D16] outline-none focus:border-[#15803D]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#374C40] uppercase mb-1">
                Phone Number
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91-98190-77201"
                className="w-full rounded-xl border border-[#CEDFD1] bg-[#F6F7F4] px-3.5 py-2.5 text-sm font-semibold text-[#111D16] outline-none focus:border-[#15803D]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="flex items-center gap-1 text-xs font-bold text-[#374C40] uppercase mb-1">
                <MapPin className="h-3.5 w-3.5 text-[#166534]" />
                Location / City
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g., Mumbai, Pune"
                className="w-full rounded-xl border border-[#CEDFD1] bg-[#F6F7F4] px-3.5 py-2.5 text-sm font-semibold text-[#111D16] outline-none focus:border-[#15803D]"
              />
            </div>
            <div>
              <label className="flex items-center gap-1 text-xs font-bold text-[#374C40] uppercase mb-1">
                <Building2 className="h-3.5 w-3.5 text-[#166534]" />
                Preferable Hospital
              </label>
              <select
                value={preferredHospitalId}
                onChange={(e) => setPreferredHospitalId(e.target.value)}
                className="w-full rounded-xl border border-[#CEDFD1] bg-[#F6F7F4] px-3.5 py-2.5 text-sm font-semibold text-[#111D16] outline-none focus:border-[#15803D]"
              >
                <option value="">No preference</option>
                {hospitals.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.city})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-[#374C40] uppercase mb-1">
                Age (Years) *
              </label>
              <input
                type="number"
                required
                min={1}
                max={120}
                value={age}
                onChange={(e) => handleAgeChange(e.target.value)}
                placeholder="e.g. 42"
                className="w-full rounded-xl border border-[#CEDFD1] bg-[#F6F7F4] px-3.5 py-2.5 text-base font-bold text-[#111D16] outline-none focus:border-[#15803D]"
              />
              <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 border border-[#CEDFD1] bg-[#ECF5EE] px-3 py-2.5 text-xs font-bold text-[#15803D]">
                <span>Senior Mode (Voice Interface)</span>
                <input
                  type="checkbox"
                  checked={isSenior}
                  onChange={(e) => setIsSenior(e.target.checked)}
                  className="h-4 w-4 accent-[#15803D]"
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#374C40] uppercase mb-1">
                Gender
              </label>
              <div className="grid grid-cols-2 gap-2">
                {GENDERS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGender(g)}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      gender === g
                        ? "border-[#15803D] bg-[#15803D] text-white"
                        : "border-[#CEDFD1] bg-[#F6F7F4] text-[#111D16] hover:border-[#15803D]"
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-[#CEDFD1] bg-[#F6F7F4] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="patient-weight-input"
                  className="flex items-center gap-2 text-xs font-bold text-[#111D16] uppercase"
                >
                  <Scale className="h-4 w-4 text-[#15803D]" />
                  Weight
                </label>
                <div className="inline-flex rounded-xl border border-[#CEDFD1] bg-white p-0.5">
                  {(["kg", "lbs"] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => switchWeightUnit(u)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                        weightUnit === u ? "bg-[#15803D] text-white" : "text-[#374C40]"
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="patient-weight-input"
                type="number"
                step="0.1"
                min={1}
                max={600}
                value={weightInput}
                onChange={(e) => setWeightInput(e.target.value)}
                placeholder={weightUnit === "kg" ? "e.g. 68" : "e.g. 150"}
                className="w-full rounded-xl border border-[#CEDFD1] bg-white px-3.5 py-2.5 text-sm font-bold text-[#111D16] outline-none focus:border-[#15803D]"
              />
            </div>

            <div className="rounded-2xl border border-[#CEDFD1] bg-[#F6F7F4] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="patient-height-input"
                  className="flex items-center gap-2 text-xs font-bold text-[#111D16] uppercase"
                >
                  <Ruler className="h-4 w-4 text-[#15803D]" />
                  Height
                </label>
                <div className="inline-flex rounded-xl border border-[#CEDFD1] bg-white p-0.5">
                  {(["cm", "ft"] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => switchHeightUnit(u)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                        heightUnit === u ? "bg-[#15803D] text-white" : "text-[#374C40]"
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="patient-height-input"
                type="number"
                step="0.1"
                min={1}
                max={300}
                value={heightInput}
                onChange={(e) => setHeightInput(e.target.value)}
                placeholder={heightUnit === "cm" ? "e.g. 170" : "e.g. 5.7"}
                className="w-full rounded-xl border border-[#CEDFD1] bg-white px-3.5 py-2.5 text-sm font-bold text-[#111D16] outline-none focus:border-[#15803D]"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          {savedBanner && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-[#ECF5EE] px-3.5 py-2.5 text-xs font-bold text-[#15803D]">
              <CheckCircle2 className="h-4 w-4" />
              Profile saved! Prana intake and physician briefs will use these details automatically.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="border border-[#CEDFD1] bg-white px-4 py-2.5 text-xs font-bold text-[#374C40] hover:bg-slate-50"
            >
              {t("close")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 bg-[#15803D] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#166534] disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {t("save_settings")}
            </button>
          </div>
        </form>

        <form
          onSubmit={handleChangePassword}
          className="mt-6 space-y-4 rounded-2xl border border-[#CEDFD1] bg-[#F6F7F4] p-4 sm:p-5"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-[#111D16]">
            <KeyRound className="h-4 w-4 text-[#15803D]" />
            Security &amp; Change Password
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-[#374C40] mb-1">
                Current Password
              </label>
              <div className="relative">
                <input
                  type={showCurrentPw ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="w-full rounded-xl border border-[#CEDFD1] bg-white px-3 py-2 pr-9 text-xs font-semibold text-[#111D16] outline-none focus:border-[#15803D]"
                />
                <button
                  type="button"
                  aria-label={showCurrentPw ? "Hide current password" : "Show current password"}
                  onClick={() => setShowCurrentPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#374C40] hover:text-[#111D16]"
                >
                  {showCurrentPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-[#374C40] mb-1">
                New Password
              </label>
              <div className="relative">
                <input
                  type={showNewPw ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 4 characters"
                  className="w-full rounded-xl border border-[#CEDFD1] bg-white px-3 py-2 pr-9 text-xs font-semibold text-[#111D16] outline-none focus:border-[#15803D]"
                />
                <button
                  type="button"
                  aria-label={showNewPw ? "Hide new password" : "Show new password"}
                  onClick={() => setShowNewPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#374C40] hover:text-[#111D16]"
                >
                  {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-[#374C40] mb-1">
                Confirm Password
              </label>
              <div className="relative">
                <input
                  type={showConfirmPw ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full rounded-xl border border-[#CEDFD1] bg-white px-3 py-2 pr-9 text-xs font-semibold text-[#111D16] outline-none focus:border-[#15803D]"
                />
                <button
                  type="button"
                  aria-label={showConfirmPw ? "Hide confirm password" : "Show confirm password"}
                  onClick={() => setShowConfirmPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#374C40] hover:text-[#111D16]"
                >
                  {showConfirmPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          {pwError && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
              {pwError}
            </div>
          )}

          {pwSuccess && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-[#ECF5EE] px-3 py-2 text-xs font-bold text-[#15803D]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {pwSuccess}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pwSaving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#15803D] bg-white px-4 py-2 text-xs font-bold text-[#15803D] hover:bg-[#ECF5EE] disabled:opacity-50"
            >
              {pwSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              Update Password
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
