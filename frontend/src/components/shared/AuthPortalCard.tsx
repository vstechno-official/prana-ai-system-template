"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import { usePatientLanguage } from "@/lib/patientLanguage";
import { markOnboardingPending, markTourPending } from "@/lib/session";
import type { DoctorProfile, HospitalProfile, LoginResponse, UserProfile } from "@/lib/types";

interface AuthPortalCardProps {
  role: "Patient" | "Doctor";
  hospitals: HospitalProfile[];
  demoPatients?: UserProfile[];
  demoDoctors?: DoctorProfile[];
  onAuthenticated: (auth: LoginResponse) => void;
  forestBackdrop?: boolean;
}

function getPasswordStrength(pw: string): {
  label: "Weak" | "Fair" | "Strong";
  score: 1 | 2 | 3;
  barCls: string;
  textCls: string;
} {
  if (!pw || pw.length < 6) {
    return { label: "Weak", score: 1, barCls: "bg-[#8C1515]", textCls: "text-[#8C1515]" };
  }
  let checks = 0;
  if (pw.length >= 8) checks += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) checks += 1;
  if (/\d/.test(pw)) checks += 1;
  if (/[^A-Za-z0-9]/.test(pw)) checks += 1;
  if (pw.length >= 8 && checks >= 3) {
    return { label: "Strong", score: 3, barCls: "bg-[#0F5C52]", textCls: "text-[#0F5C52]" };
  }
  if (checks >= 1 || pw.length >= 7) {
    return { label: "Fair", score: 2, barCls: "bg-[#B45309]", textCls: "text-[#92400E]" };
  }
  return { label: "Weak", score: 1, barCls: "bg-[#8C1515]", textCls: "text-[#8C1515]" };
}

export function AuthPortalCard({
  role,
  hospitals,
  demoPatients = [],
  demoDoctors = [],
  onAuthenticated,
  forestBackdrop: _forestBackdrop = false,
}: AuthPortalCardProps) {
  const isDoctor = role === "Doctor";
  const { t } = usePatientLanguage();
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [identifier, setIdentifier] = useState(
    isDoctor
      ? demoDoctors[0]?.email || "ananya.deshmukh@prana.health"
      : demoPatients[0]?.email || "aarav.mehta@patient.prana.health"
  );
  const [password, setPassword] = useState("prana123");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [ageInput, setAgeInput] = useState("");
  const [isSenior, setIsSenior] = useState(false);
  const [hospitalId, setHospitalId] = useState(hospitals[0]?.id || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [forgotEmail, setForgotEmail] = useState("");
  const [demoResetCode, setDemoResetCode] = useState<string | null>(null);
  const [resetCode, setResetCode] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");
  const [showResetNewPw, setShowResetNewPw] = useState(false);
  const [showResetConfirmPw, setShowResetConfirmPw] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.login({ identifier: identifier.trim(), password, role });
      onAuthenticated(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const parsedAge = ageInput.trim() ? Number(ageInput.trim()) : undefined;
      if (
        !isDoctor &&
        (parsedAge === undefined || !Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120)
      ) {
        setError("Please enter a valid age between 1 and 120.");
        setSubmitting(false);
        return;
      }
      const res = await api.registerUser({
        role,
        full_name: fullName.trim(),
        email: email.trim(),
        password,
        phone: phone.trim() || undefined,
        age: !isDoctor ? parsedAge : undefined,
        is_senior: !isDoctor ? isSenior || Boolean(parsedAge && parsedAge >= 60) : false,
        hospital_id: isDoctor ? hospitalId || hospitals[0]?.id : undefined,
      });
      markTourPending(res.user.id);
      if (!isDoctor) {
        markOnboardingPending(res.user.id);
      }
      onAuthenticated(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestResetCode() {
    if (!forgotEmail.trim()) {
      setResetError("Enter the account email first.");
      return;
    }
    setResetBusy(true);
    setResetError(null);
    setResetSuccess(null);
    try {
      const res = await api.forgotPassword(forgotEmail.trim());
      setDemoResetCode(res.demo_reset_code || null);
      setForgotStep(2);
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : "Could not request reset code");
    } finally {
      setResetBusy(false);
    }
  }

  async function handleConfirmResetPassword() {
    if (!forgotEmail.trim()) {
      setResetError("Email is required.");
      return;
    }
    if (!resetCode.trim()) {
      setResetError("Enter the 6-digit reset code.");
      return;
    }
    if (resetNewPassword.length < 4) {
      setResetError("New password must be at least 4 characters.");
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setResetError("Passwords do not match.");
      return;
    }
    setResetBusy(true);
    setResetError(null);
    setResetSuccess(null);
    try {
      await api.resetPassword({
        email: forgotEmail.trim(),
        new_password: resetNewPassword,
        reset_code: resetCode.trim(),
      });
      setIdentifier(forgotEmail.trim());
      setPassword(resetNewPassword);
      setResetSuccess("Password updated. You can sign in with your new password right away.");
      setResetCode("");
      setResetNewPassword("");
      setResetConfirmPassword("");
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : "Could not reset password");
    } finally {
      setResetBusy(false);
    }
  }

  const demoList = isDoctor
    ? demoDoctors.map((d) => ({
        id: d.id,
        label: d.full_name,
        sub: d.specialization,
        email: d.email,
        phone: d.phone || "",
      }))
    : demoPatients.map((p) => ({
        id: p.id,
        label: p.full_name,
        sub: p.email,
        email: p.email,
        phone: p.phone || "",
      }));

  const focusCls = isDoctor ? "focus:border-[#0F5C52]" : "focus:border-[#8C1515]";
  const btnCls = isDoctor
    ? "bg-[#0F5C52] hover:bg-[#0A423B]"
    : "bg-[#8C1515] hover:bg-[#6E0F0F]";
  const activeTabCls = isDoctor
    ? "bg-[#0F5C52] text-white"
    : "bg-[#8C1515] text-white";
  const pillActiveCls = isDoctor
    ? "border-[#0F5C52] bg-[#EEF5F2] text-[#0A423B]"
    : "border-[#8C1515] bg-[#F9EFEF] text-[#6E0F0F]";
  const inputCls = `w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2.5 text-base sm:text-sm text-[#1C1B19] transition-colors ${focusCls}`;
  const passwordStrength = getPasswordStrength(password);

  if (!mounted) {
    return (
      <div className="bg-white p-5 sm:p-6">
        <div className="h-10 border border-[#D6D3CB] bg-[#F4F3EF]" />
        <div className="mt-4 space-y-3">
          <div className="h-11 bg-[#F4F3EF]" />
          <div className="h-11 bg-[#F4F3EF]" />
          <div className="h-11 bg-[#E9E7E0]" />
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white p-5 sm:p-6">
      <div className="grid grid-cols-2 border border-[#D6D3CB] bg-[#F4F3EF] p-1">
        <button
          type="button"
          onClick={() => {
            setMode("login");
            setError(null);
          }}
          className={`inline-flex items-center justify-center py-2 text-xs font-semibold uppercase tracking-[0.06em] transition-colors ${
            mode === "login" ? activeTabCls : "text-[#52504B] hover:text-[#1C1B19]"
          }`}
        >
          {isDoctor ? "Sign in" : t("sign_in")}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("register");
            setError(null);
            setEmail("");
            setPassword("");
          }}
          className={`inline-flex items-center justify-center py-2 text-xs font-semibold uppercase tracking-[0.06em] transition-colors ${
            mode === "register" ? activeTabCls : "text-[#52504B] hover:text-[#1C1B19]"
          }`}
        >
          {isDoctor ? "Create account" : t("create_account")}
        </button>
      </div>

      {mode === "login" ? (
        <form onSubmit={handleLogin} className="mt-4 space-y-3.5">
          {demoList.length > 0 && (
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#52504B]">
                Sample accounts (password: <code className="font-mono-hash text-[#1C1B19]">prana123</code>)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {demoList.map((item) => {
                  const isSelected =
                    identifier.toLowerCase() === item.email.toLowerCase() ||
                    (item.phone && identifier === item.phone);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setIdentifier(item.email);
                        setPassword("prana123");
                      }}
                      className={`border px-2.5 py-1 text-left text-xs font-medium transition-colors ${
                        isSelected
                          ? pillActiveCls
                          : "border-[#D6D3CB] bg-[#FAF9F6] text-[#1C1B19] hover:border-[#52504B]"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor={`auth-id-${role}`}
              className="mb-1 block text-xs font-semibold uppercase tracking-[0.06em] text-[#52504B]"
            >
              Email or phone number
            </label>
            <input
              id={`auth-id-${role}`}
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={
                isDoctor ? "doctor@prana.health or +91-98201-44101" : "patient@example.com or +91-98190-77201"
              }
              className={inputCls}
            />
          </div>

          <div>
            <label
              htmlFor={`auth-pw-${role}`}
              className="mb-1 block text-xs font-semibold uppercase tracking-[0.06em] text-[#52504B]"
            >
              Password
            </label>
            <div className="relative">
              <input
                id={`auth-pw-${role}`}
                type={showLoginPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className={`${inputCls} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowLoginPassword((v) => !v)}
                aria-label={showLoginPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#52504B] hover:text-[#1C1B19]"
              >
                {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="border border-[#E0B4B4] bg-[#F9EFEF] px-3 py-2 text-xs font-semibold text-[#6E0F0F]"
            >
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setForgotOpen((v) => !v);
              setForgotStep(1);
              setDemoResetCode(null);
              setResetError(null);
              setResetSuccess(null);
              setForgotEmail(identifier.includes("@") ? identifier : "");
            }}
            className="text-xs font-semibold text-[#52504B] underline hover:text-[#1C1B19]"
          >
            Forgot password?
          </button>

          {forgotOpen && (
            <div className="space-y-2.5 border border-[#D6D3CB] bg-[#F4F3EF] p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#1C1B19]">
                  Reset Password — Step {forgotStep} of 2
                </span>
                <button
                  type="button"
                  onClick={() => setForgotOpen(false)}
                  className="p-0.5 text-[#52504B] hover:text-[#1C1B19]"
                  aria-label="Close reset password panel"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {forgotStep === 1 ? (
                <div className="space-y-2">
                  <input
                    type="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="Email on the account"
                    className="w-full border border-[#D6D3CB] bg-white px-3 py-2 text-base sm:text-sm text-[#1C1B19]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={resetBusy}
                      onClick={handleRequestResetCode}
                      className="inline-flex items-center gap-1.5 border border-[#1C1B19] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1B19] hover:bg-[#1C1B19] hover:text-white disabled:opacity-50"
                    >
                      {resetBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      Send reset code
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetError(null);
                        setForgotStep(2);
                      }}
                      className="text-xs font-semibold text-[#52504B] underline hover:text-[#1C1B19]"
                    >
                      Already have a code?
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {demoResetCode ? (
                    <div className="flex items-center justify-between border border-[#A7D3C5] bg-[#EEF5F2] px-2.5 py-1.5 text-xs text-[#0A423B]">
                      <span>
                        Demo reset code: <code className="font-mono-hash font-semibold">{demoResetCode}</code>
                      </span>
                      <button
                        type="button"
                        onClick={() => setResetCode(demoResetCode)}
                        className="text-[11px] font-semibold underline"
                      >
                        Fill code
                      </button>
                    </div>
                  ) : null}

                  <input
                    type="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="Email on the account"
                    className="w-full border border-[#D6D3CB] bg-white px-3 py-2 text-base sm:text-sm text-[#1C1B19]"
                  />
                  <input
                    type="text"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="Reset code"
                    className="w-full border border-[#D6D3CB] bg-white px-3 py-2 text-base sm:text-sm text-[#1C1B19]"
                  />
                  <div className="relative">
                    <input
                      type={showResetNewPw ? "text" : "password"}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="New password (min 4 chars)"
                      className="w-full border border-[#D6D3CB] bg-white px-3 py-2 pr-9 text-base sm:text-sm text-[#1C1B19]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetNewPw((v) => !v)}
                      aria-label={showResetNewPw ? "Hide new password" : "Show new password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#52504B] hover:text-[#1C1B19]"
                    >
                      {showResetNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showResetConfirmPw ? "text" : "password"}
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      placeholder="Confirm new password"
                      className="w-full border border-[#D6D3CB] bg-white px-3 py-2 pr-9 text-base sm:text-sm text-[#1C1B19]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetConfirmPw((v) => !v)}
                      aria-label={showResetConfirmPw ? "Hide confirm password" : "Show confirm password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#52504B] hover:text-[#1C1B19]"
                    >
                      {showResetConfirmPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={resetBusy}
                      onClick={handleConfirmResetPassword}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${btnCls}`}
                    >
                      {resetBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      Reset password
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetError(null);
                        setForgotStep(1);
                      }}
                      className="text-xs font-semibold text-[#52504B] underline"
                    >
                      Back to step 1
                    </button>
                  </div>
                </div>
              )}

              {resetError ? (
                <p role="alert" className="border border-[#E0B4B4] bg-[#F9EFEF] px-2.5 py-1.5 text-xs font-semibold text-[#6E0F0F]">
                  {resetError}
                </p>
              ) : null}
              {resetSuccess ? (
                <p role="status" className="border border-[#A7D3C5] bg-[#EEF5F2] px-2.5 py-1.5 text-xs font-semibold text-[#0A423B]">
                  {resetSuccess}
                </p>
              ) : null}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`flex w-full items-center justify-center gap-2 px-6 py-3 text-sm font-semibold uppercase tracking-[0.06em] text-white transition-colors disabled:opacity-50 ${btnCls}`}
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {isDoctor ? "Sign in" : t("sign_in")}
          </button>
        </form>
      ) : (
        <form onSubmit={handleRegister} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              required
              autoComplete="name"
              placeholder={isDoctor ? "Dr. Full Name" : "Full Name"}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={inputCls}
            />
            <input
              type="tel"
              autoComplete="tel"
              placeholder="Phone (optional)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 items-start gap-2.5 sm:grid-cols-2">
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="Email ID"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputCls}
            />
            <div>
              <div className="relative">
                <input
                  type={showRegisterPassword ? "text" : "password"}
                  required
                  minLength={4}
                  autoComplete="new-password"
                  placeholder="Create password (min 4 chars)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputCls} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowRegisterPassword((v) => !v)}
                  aria-label={showRegisterPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#52504B] hover:text-[#1C1B19]"
                >
                  {showRegisterPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {password.length > 0 && (
                <div className="mt-1.5 space-y-1">
                  <div className="grid grid-cols-3 gap-1">
                    {[1, 2, 3].map((level) => (
                      <div
                        key={level}
                        className={`h-1.5 transition-colors ${
                          passwordStrength.score >= level ? passwordStrength.barCls : "bg-[#E9E7E0]"
                        }`}
                      />
                    ))}
                  </div>
                  <p className={`text-[11px] font-semibold ${passwordStrength.textCls}`}>
                    Password strength: {passwordStrength.label}
                  </p>
                </div>
              )}
            </div>
          </div>

          {!isDoctor && (
            <div className="grid grid-cols-1 items-center gap-2.5 sm:grid-cols-2">
              <input
                type="number"
                required
                min={1}
                max={120}
                placeholder="Age (years) *"
                value={ageInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setAgeInput(val);
                  const n = Number(val);
                  if (!Number.isNaN(n) && n >= 60) setIsSenior(true);
                }}
                className={inputCls}
              />
              <label className="flex cursor-pointer items-center gap-2 border border-[#A7D3C5] bg-[#EEF5F2] px-3 py-2.5 text-xs font-semibold text-[#0A423B]">
                <input
                  type="checkbox"
                  checked={isSenior}
                  onChange={(e) => setIsSenior(e.target.checked)}
                  className="h-4 w-4 accent-[#0F5C52]"
                />
                Senior Citizen (60+ Voice Mode)
              </label>
            </div>
          )}

          {isDoctor && (
            <div className="space-y-2">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-[0.06em] text-[#52504B]">
                  Primary Hospital
                </label>
                <select
                  value={hospitalId || hospitals[0]?.id || ""}
                  onChange={(e) => setHospitalId(e.target.value)}
                  className={`${inputCls} font-semibold`}
                >
                  {hospitals.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.city})
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-[#52504B]">
                Specialty, doctor type, languages, clinical skills, experience, and past hospitals are set up in the next step.
              </p>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="border border-[#E0B4B4] bg-[#F9EFEF] px-3 py-2 text-xs font-semibold text-[#6E0F0F]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`flex w-full items-center justify-center gap-2 px-6 py-3 text-sm font-semibold uppercase tracking-[0.06em] text-white transition-colors disabled:opacity-50 ${btnCls}`}
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Create {role} Account &amp; Enter
          </button>
        </form>
      )}
    </div>
  );
}
