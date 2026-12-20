"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import {
  CLINICAL_SKILL_OPTIONS,
  DOCTOR_TYPE_OPTIONS,
  SPECIALIZATION_OPTIONS,
} from "@/lib/clinicalOptions";
import { DropdownTagPicker } from "@/components/shared/DropdownTagPicker";
import { HospitalCustomPageRenderer } from "@/components/shared/HospitalCustomPageRenderer";
import type { AppointmentRecord, DoctorProfile, HospitalProfile, UserProfile } from "@/lib/types";

type NavSection =
  | "overview"
  | "doctors"
  | "appointments"
  | "patients"
  | "fees"
  | "studio"
  | "security";

const MAX_CERT_BYTES = 2 * 1024 * 1024;
const DESK_KEY = "prana_desk";
const DEFAULT_PAYMENT_PRESETS = ["UPI", "Card", "NetBanking", "Cash at Desk", "Insurance / TPA"];

const PRANA_WIDGET_TOKENS = [
  { label: "+ Booking & Payment", token: "{{prana:booking}}" },
  { label: "+ Doctors Roster", token: "{{prana:doctors}}" },
  { label: "+ Prana Intake Link", token: "{{prana:intake}}" },
  { label: "+ Notices", token: "{{prana:notices}}" },
  { label: "+ Capabilities", token: "{{prana:capabilities}}" },
  { label: "+ Certificates", token: "{{prana:certificates}}" },
  { label: "+ Reviews", token: "{{prana:reviews}}" },
  { label: "+ Location Map", token: "{{prana:map}}" },
];

function mergeTokens(existing: string[], raw: string): string[] {
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return existing;
  const seen = new Set(existing.map((x) => x.toLowerCase()));
  const next = [...existing];
  for (const part of parts) {
    if (!seen.has(part.toLowerCase())) {
      seen.add(part.toLowerCase());
      next.push(part);
    }
  }
  return next;
}

function parseFeeNumber(raw: string): number | null {
  const cleaned = (raw || "").replace(/,/g, "");
  const m = cleaned.match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function formatSlotString(dateStr: string, timeStr: string): string {
  if (!dateStr) return "";
  if (!timeStr) return dateStr;
  const [hhRaw, mmRaw] = timeStr.split(":");
  const hh = Number(hhRaw);
  if (Number.isNaN(hh)) return `${dateStr} ${timeStr}`;
  const period = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${dateStr} ${String(h12).padStart(2, "0")}:${mmRaw || "00"} ${period}`;
}

function openDataUrlInNewTab(dataUrl: string, mimeType?: string) {
  try {
    const [header, base64] = dataUrl.split(",");
    if (!base64) {
      window.open(dataUrl, "_blank", "noopener,noreferrer");
      return;
    }
    const mime = mimeType || header.match(/:(.*?);/)?.[1] || "application/octet-stream";
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    window.open(dataUrl, "_blank", "noopener,noreferrer");
  }
}

function escapeHtmlText(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildStarterHtml(hospital: HospitalProfile): string {
  const safeCity = escapeHtmlText(hospital.city || "");
  const safeName = escapeHtmlText(hospital.name || "");
  const safeAddr = escapeHtmlText(hospital.address || hospital.city || "");
  return `<style>
  .hosp-custom-canvas {
    font-family: "Jura", sans-serif;
    color: #1c1b19;
    background: #f4f3ef;
    padding: 2rem 1.25rem 3.5rem;
  }
  .hosp-custom-wrap {
    max-width: 68rem;
    margin: 0 auto;
    display: grid;
    gap: 1.5rem;
  }
  .hosp-hero {
    border: 1px solid #1e3a5f;
    border-top: 5px solid #1e3a5f;
    background: #ffffff;
    padding: 2rem;
  }
  .hosp-hero h1 {
    font-family: "Sledge", "Jura", sans-serif;
    font-size: clamp(2rem, 4vw, 3rem);
    margin: 0 0 0.5rem;
    color: #111827;
  }
</style>
<div class="hosp-custom-canvas">
  <div class="hosp-custom-wrap">
    <section class="hosp-hero">
      <div style="font-size:0.75rem;font-weight:700;text-transform:uppercase;color:#52504b;">${safeCity}</div>
      <h1>${safeName}</h1>
      <p>${safeAddr}</p>
    </section>

    {{prana:intake}}
    {{prana:booking}}
    {{prana:doctors}}
    {{prana:capabilities}}
    {{prana:notices}}
    {{prana:certificates}}
    {{prana:map}}
  </div>
</div>`;
}

function statusBadgeCls(status: AppointmentRecord["status"]): string {
  if (status === "completed") return "border-emerald-300 bg-emerald-50 text-emerald-800";
  if (status === "active") return "border-amber-300 bg-amber-50 text-amber-900";
  return "border-slate-300 bg-slate-100 text-slate-800";
}

export default function HospitalAdminDeskPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const routeSlug = decodeURIComponent(params.slug || "");

  const [allDoctors, setAllDoctors] = useState<DoctorProfile[]>([]);
  const [allPatients, setAllPatients] = useState<UserProfile[]>([]);
  const [pin, setPin] = useState("");
  const [hospital, setHospital] = useState<HospitalProfile | null>(null);
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [patients, setPatients] = useState<UserProfile[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [stats, setStats] = useState({ appointments: 0, interactions: 0, doctors: 0 });
  const [section, setSection] = useState<NavSection>("overview");

  // Profile, fees, payments & custom HTML studio state
  const [address, setAddress] = useState("");
  const [fee, setFee] = useState("");
  const [consultationFee, setConsultationFee] = useState("");
  const [hospitalSharePct, setHospitalSharePct] = useState(20);
  const [paymentOptions, setPaymentOptions] = useState<string[]>(["UPI", "Card", "Cash at Desk"]);
  const [customPaymentInput, setCustomPaymentInput] = useState("");
  const [upiId, setUpiId] = useState("");
  const [customHtml, setCustomHtml] = useState("");
  const [useCustomHtml, setUseCustomHtml] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [studioView, setStudioView] = useState<"split" | "code" | "preview">("split");
  const codeRef = useRef<HTMLTextAreaElement | null>(null);

  const [noticeInput, setNoticeInput] = useState("");
  const [notices, setNotices] = useState<string[]>([]);
  const [logo, setLogo] = useState("");
  const [doctorTypes, setDoctorTypes] = useState<string[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [savingPage, setSavingPage] = useState(false);

  // Doctor onboarding state
  const [showAddDoctor, setShowAddDoctor] = useState(false);
  const [doctorAddMode, setDoctorAddMode] = useState<"create" | "existing">("create");
  const [doctorEmail, setDoctorEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newSpec, setNewSpec] = useState("General Medicine");
  const [customNewSpec, setCustomNewSpec] = useState(false);
  const [attachDoctorTypes, setAttachDoctorTypes] = useState<string[]>([]);
  const [attachSkills, setAttachSkills] = useState<string[]>([]);
  const [doctorBusy, setDoctorBusy] = useState(false);

  // Patient directory & walk-in registration state
  const [patientSearch, setPatientSearch] = useState("");
  const [showWalkInForm, setShowWalkInForm] = useState(false);
  const [walkInName, setWalkInName] = useState("");
  const [walkInEmail, setWalkInEmail] = useState("");
  const [walkInAge, setWalkInAge] = useState("");
  const [walkInPhone, setWalkInPhone] = useState("");
  const [walkInBusy, setWalkInBusy] = useState(false);

  // Appointments state
  const [apptFilter, setApptFilter] = useState<"all" | AppointmentRecord["status"]>("all");
  const [slotPatient, setSlotPatient] = useState("");
  const [slotDoctor, setSlotDoctor] = useState("");
  const [slotDate, setSlotDate] = useState(getLocalTodayIso);
  const [slotTime, setSlotTime] = useState("10:30");
  const [slotReason, setSlotReason] = useState("Consultation");
  const [bookingBusy, setBookingBusy] = useState(false);

  // Certificates state
  const [certTitle, setCertTitle] = useState("");
  const [certIssuer, setCertIssuer] = useState("");
  const [certYear, setCertYear] = useState("");
  const [certFile, setCertFile] = useState<{
    filename: string;
    mime_type: string;
    data_url: string;
  } | null>(null);
  const [certBusy, setCertBusy] = useState(false);

  // Security password state
  const [currentPinInput, setCurrentPinInput] = useState("");
  const [nextPinInput, setNextPinInput] = useState("");
  const [showChangePins, setShowChangePins] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState("");

  const outsideDoctors = useMemo(
    () => allDoctors.filter((d) => d.hospital_id !== hospital?.id),
    [allDoctors, hospital?.id]
  );

  const selectablePatients = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const p of patients) map.set(p.id, p);
    for (const p of allPatients) {
      if (!map.has(p.id)) map.set(p.id, p);
    }
    return Array.from(map.values());
  }, [patients, allPatients]);

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(
      (p) =>
        p.full_name.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        (p.phone || "").toLowerCase().includes(q)
    );
  }, [patients, patientSearch]);

  const filteredAppointments = useMemo(() => {
    if (apptFilter === "all") return appointments;
    return appointments.filter((a) => a.status === apptFilter);
  }, [appointments, apptFilter]);

  const applyDesk = useCallback(
    (
      next: HospitalProfile,
      docs: DoctorProfile[],
      nextStats: { appointments: number; interactions: number; doctors: number },
      nextAppointments: AppointmentRecord[],
      nextPatients: UserProfile[]
    ) => {
      setHospital(next);
      setDoctors(docs);
      setStats(nextStats);
      setAppointments(nextAppointments);
      setPatients(nextPatients);
      setAddress(next.address || "");
      setFee(next.registration_fee || "");
      setConsultationFee(next.consultation_fee || "");
      setHospitalSharePct(next.hospital_share_pct ?? 20);
      setPaymentOptions(
        next.payment_options && next.payment_options.length > 0
          ? next.payment_options
          : ["UPI", "Card", "Cash at Desk"]
      );
      setUpiId(next.upi_id || "");
      setCustomHtml(next.custom_html || buildStarterHtml(next));
      setUseCustomHtml(Boolean(next.use_custom_html));
      setNotices(next.notices || []);
      setLogo(next.logo_url || "");
      setDoctorTypes(next.doctor_types || []);
      setSkills(next.skills || []);
      setSlotDoctor((prev) => (prev && docs.some((d) => d.id === prev) ? prev : docs[0]?.id || ""));
      setSlotPatient((prev) => prev || nextPatients[0]?.id || "");
    },
    []
  );

  const openDesk = useCallback(
    async (targetSlug = hospital?.slug || routeSlug, targetPin = pin) => {
      setError(null);
      const res = await api.openHospitalDesk(targetSlug, targetPin);
      applyDesk(res.hospital, res.doctors, res.stats, res.appointments || [], res.patients || []);
      const profiles = await api.getProfiles();
      setAllDoctors(profiles.doctors);
      setAllPatients(profiles.patients);
      setSlotPatient((prev) => prev || res.patients?.[0]?.id || profiles.patients[0]?.id || "");
    },
    [applyDesk, hospital?.slug, pin, routeSlug]
  );

  useEffect(() => {
    const raw = window.sessionStorage.getItem(DESK_KEY);
    if (!raw || !routeSlug) {
      router.replace("/hospital");
      return;
    }
    let parsed: { slug?: string; pin?: string } | null = null;
    try {
      parsed = JSON.parse(raw) as { slug?: string; pin?: string };
    } catch {
      window.sessionStorage.removeItem(DESK_KEY);
      router.replace("/hospital");
      return;
    }
    if (!parsed?.slug || !parsed?.pin || parsed.slug.toLowerCase() !== routeSlug.toLowerCase()) {
      router.replace("/hospital");
      return;
    }

    const activePin = parsed.pin;
    const activeSlug = parsed.slug;
    setPin(activePin);

    let cancelled = false;
    openDesk(activeSlug, activePin).catch(() => {
      if (cancelled) return;
      window.sessionStorage.removeItem(DESK_KEY);
      router.replace("/hospital");
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSlug, router]);

  function signOut() {
    window.sessionStorage.removeItem(DESK_KEY);
    router.replace("/hospital");
  }

  async function saveHospitalSettings(
    overrides?: { notices?: string[]; useCustomHtml?: boolean; customHtml?: string },
    successMsg?: string
  ) {
    if (!hospital) return;
    setSavingPage(true);
    setError(null);
    setSaved("");
    const finalDoctorTypes = doctorTypes;
    const finalSkills = skills;
    const finalPayments = mergeTokens(paymentOptions, customPaymentInput);
    const nextNotices = overrides?.notices ?? notices;
    const nextUseCustom = overrides?.useCustomHtml ?? useCustomHtml;
    const nextCustomHtml = overrides?.customHtml ?? customHtml;

    setPaymentOptions(finalPayments);
    setCustomPaymentInput("");

    try {
      const savedHospital = await api.saveHospitalPage(hospital.id, {
        pin,
        address,
        registration_fee: fee,
        consultation_fee: consultationFee,
        hospital_share_pct: hospitalSharePct,
        payment_options: finalPayments,
        upi_id: upiId,
        custom_html: nextCustomHtml,
        use_custom_html: nextUseCustom,
        notices: nextNotices,
        logo_url: logo,
        doctor_types: finalDoctorTypes,
        skills: finalSkills,
      });
      setHospital(savedHospital);
      setNotices(savedHospital.notices || []);
      setDoctorTypes(savedHospital.doctor_types || []);
      setSkills(savedHospital.skills || []);
      setPaymentOptions(savedHospital.payment_options || finalPayments);
      setSaved(successMsg || "Saved.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSavingPage(false);
    }
  }

  async function handlePublishNotice(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = noticeInput.trim();
    if (!trimmed) return;
    const next = [trimmed, ...notices];
    setNotices(next);
    setNoticeInput("");
    await saveHospitalSettings({ notices: next }, "Notice published.");
  }

  async function handleRemoveNotice(target: string) {
    const next = notices.filter((n) => n !== target);
    setNotices(next);
    await saveHospitalSettings({ notices: next }, "Notice removed.");
  }

  async function handleGenerateAiPage(event: React.FormEvent) {
    event.preventDefault();
    if (!hospital || !aiPrompt.trim()) return;
    setAiBusy(true);
    setError(null);
    setSaved("");
    try {
      const res = await api.generateHospitalPageDesign(hospital.id, {
        pin,
        prompt: aiPrompt.trim(),
        current_html: customHtml,
      });
      setCustomHtml(res.html);
      setUseCustomHtml(true);
      setSaved(
        res.used_ai
          ? "HTML design generated. Review preview and click Save & Publish."
          : "Starter HTML template loaded. Review preview and click Save & Publish."
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not generate design.");
    } finally {
      setAiBusy(false);
    }
  }

  function insertWidgetToken(token: string) {
    const el = codeRef.current;
    if (!el) {
      setCustomHtml((prev) => `${prev}\n${token}`);
      return;
    }
    const start = el.selectionStart ?? customHtml.length;
    const end = el.selectionEnd ?? customHtml.length;
    const updated = `${customHtml.slice(0, start)}\n${token}\n${customHtml.slice(end)}`;
    setCustomHtml(updated);
    window.setTimeout(() => {
      el.focus();
      const pos = start + token.length + 2;
      el.setSelectionRange(pos, pos);
    }, 0);
  }

  function onLogoFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setLogo(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function onCertificateFile(file: File | undefined) {
    if (!file) {
      setCertFile(null);
      return;
    }
    if (file.size > MAX_CERT_BYTES) {
      setError("Certificate file must be 2MB or smaller.");
      setCertFile(null);
      return;
    }
    setError(null);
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
    reader.readAsDataURL(file);
  }

  async function uploadCertificate(event: React.FormEvent) {
    event.preventDefault();
    if (!hospital) return;
    if (!certTitle.trim() || !certFile) {
      setError("Provide a certificate title and select a PDF or image file.");
      return;
    }
    setCertBusy(true);
    setError(null);
    setSaved("");
    try {
      const updated = await api.addHospitalCertificate(hospital.id, {
        pin,
        title: certTitle.trim(),
        issuer: certIssuer.trim() || undefined,
        issued_year: certYear.trim() || null,
        filename: certFile.filename,
        mime_type: certFile.mime_type,
        data_url: certFile.data_url,
      });
      setHospital(updated);
      setCertTitle("");
      setCertIssuer("");
      setCertYear("");
      setCertFile(null);
      setSaved("Certificate uploaded.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not upload certificate");
    } finally {
      setCertBusy(false);
    }
  }

  async function removeCertificate(certId: string) {
    if (!hospital) return;
    setError(null);
    setSaved("");
    try {
      const updated = await api.deleteHospitalCertificate(hospital.id, certId, pin);
      setHospital(updated);
      setSaved("Certificate removed.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not remove certificate");
    }
  }

  async function changeDeskPassword(event: React.FormEvent) {
    event.preventDefault();
    if (!hospital) return;
    if (!currentPinInput.trim() || nextPinInput.trim().length < 4) {
      setError("Enter current password and a new password of at least 4 characters.");
      return;
    }
    setPinBusy(true);
    setError(null);
    setSaved("");
    try {
      const nextPin = nextPinInput.trim();
      await api.changeHospitalPassword(hospital.id, {
        current_pin: currentPinInput,
        new_pin: nextPin,
      });
      setPin(nextPin);
      window.sessionStorage.setItem(
        DESK_KEY,
        JSON.stringify({ slug: hospital.slug || routeSlug, pin: nextPin })
      );
      setCurrentPinInput("");
      setNextPinInput("");
      setSaved("Desk password updated.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update desk password");
    } finally {
      setPinBusy(false);
    }
  }

  async function addDoctor(event: React.FormEvent) {
    event.preventDefault();
    if (!hospital) return;
    setError(null);
    setSaved("");

    const trimmedEmail = doctorEmail.trim();
    if (!trimmedEmail) {
      setError("Doctor email is required.");
      return;
    }
    if (doctorAddMode === "create" && (!newName.trim() || !newSpec.trim())) {
      setError("Provide full name and specialization.");
      return;
    }

    setDoctorBusy(true);
    const known = allDoctors.find((d) => d.email.toLowerCase() === trimmedEmail.toLowerCase());
    const finalDocTypes = attachDoctorTypes;
    const finalSkills = attachSkills;

    try {
      await api.attachHospitalDoctor(hospital.id, {
        pin,
        doctor_id: known?.id,
        email: trimmedEmail,
        full_name: doctorAddMode === "create" ? newName.trim() : undefined,
        specialization: doctorAddMode === "create" ? newSpec.trim() : undefined,
        doctor_types: finalDocTypes.length > 0 ? finalDocTypes : undefined,
        skills: finalSkills.length > 0 ? finalSkills : undefined,
      });
      setDoctorEmail("");
      setNewName("");
      setNewSpec("General Medicine");
      setCustomNewSpec(false);
      setAttachDoctorTypes([]);
      setAttachSkills([]);
      setShowAddDoctor(false);
      await openDesk(hospital.slug || routeSlug, pin);
      setSaved("Doctor added to roster.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not add doctor");
    } finally {
      setDoctorBusy(false);
    }
  }

  async function removeDoctor(doctorId: string) {
    if (!hospital) return;
    setError(null);
    setSaved("");
    try {
      await api.detachHospitalDoctor(hospital.id, doctorId, pin);
      await openDesk(hospital.slug || routeSlug, pin);
      setSaved("Doctor removed from roster.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not remove doctor");
    }
  }

  async function togglePostCare(doctor: DoctorProfile, enabled: boolean) {
    setError(null);
    try {
      const updated = await api.setPostCareEnabled(doctor.id, enabled);
      setDoctors((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update post-care setting");
    }
  }

  async function registerWalkInPatient(event: React.FormEvent) {
    event.preventDefault();
    if (!walkInName.trim() || !walkInEmail.trim()) return;
    const parsedAge = Number(walkInAge.trim());
    if (!walkInAge.trim() || !Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
      setError("Enter a valid patient age (1–120).");
      return;
    }
    setWalkInBusy(true);
    setError(null);
    setSaved("");
    try {
      const res = await api.registerUser({
        role: "Patient",
        full_name: walkInName.trim(),
        email: walkInEmail.trim(),
        password: "prana123",
        phone: walkInPhone.trim() || undefined,
        age: parsedAge,
        preferred_hospital_id: hospital?.id,
      });
      setAllPatients((prev) =>
        prev.some((p) => p.id === res.user.id) ? prev : [res.user, ...prev]
      );
      setPatients((prev) =>
        prev.some((p) => p.id === res.user.id) ? prev : [res.user, ...prev]
      );
      setSlotPatient(res.user.id);
      setWalkInName("");
      setWalkInEmail("");
      setWalkInAge("");
      setWalkInPhone("");
      setShowWalkInForm(false);
      setSaved(`Registered ${res.user.full_name} (default password: prana123).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not register patient");
    } finally {
      setWalkInBusy(false);
    }
  }

  async function bookSlot(event: React.FormEvent) {
    event.preventDefault();
    if (!hospital || !slotPatient || !slotDoctor || !slotDate) return;
    setBookingBusy(true);
    setError(null);
    setSaved("");
    const scheduledFor = formatSlotString(slotDate, slotTime);
    try {
      await api.bookAppointment({
        patient_id: slotPatient,
        doctor_id: slotDoctor,
        hospital_id: hospital.id,
        scheduled_for: scheduledFor,
        reason: slotReason.trim() || "Hospital Desk Booking",
      });
      await openDesk(hospital.slug || routeSlug, pin);
      setSection("appointments");
      setSaved(`Scheduled for ${scheduledFor}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not schedule appointment");
    } finally {
      setBookingBusy(false);
    }
  }

  async function markStatus(id: string, status: AppointmentRecord["status"]) {
    setError(null);
    try {
      await api.updateAppointmentStatus(id, status);
      await openDesk(hospital?.slug || routeSlug, pin);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update status");
    }
  }

  function visitsFor(patientId: string) {
    return appointments.filter((a) => a.patient_id === patientId);
  }

  function toggleOption(list: string[], setList: (next: string[]) => void, value: string) {
    if (list.some((x) => x.toLowerCase() === value.toLowerCase())) {
      setList(list.filter((x) => x.toLowerCase() !== value.toLowerCase()));
    } else {
      setList([...list, value]);
    }
  }

  if (!hospital) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F4F3EF] text-[#1C1B19]">
        <div className="flex items-center gap-3 border border-[#D6D3CB] bg-white px-6 py-4">
          <Loader2 className="h-5 w-5 animate-spin text-[#1E3A5F]" />
          <span className="font-bold">Opening hospital admin desk...</span>
        </div>
      </main>
    );
  }

  const certificates = hospital.certificates || [];
  const conFeeNum = parseFeeNumber(consultationFee);
  const hospCut = conFeeNum !== null ? Math.round((conFeeNum * hospitalSharePct) / 100) : null;
  const docCut = conFeeNum !== null && hospCut !== null ? conFeeNum - hospCut : null;

  const previewHospital: HospitalProfile = {
    ...hospital,
    address,
    registration_fee: fee,
    consultation_fee: consultationFee,
    hospital_share_pct: hospitalSharePct,
    payment_options: paymentOptions,
    upi_id: upiId,
    notices,
    logo_url: logo,
    doctor_types: doctorTypes,
    skills,
    custom_html: customHtml,
    use_custom_html: useCustomHtml,
  };

  return (
    <div className="min-h-screen bg-[#F4F3EF] text-[#1C1B19]">
      {/* Single-line Institutional Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#D6D3CB] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/gateway"
              aria-label="Back to Home"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center border border-[#D6D3CB] bg-white text-[#1C1B19] hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <img src="/prana-mark.svg" alt="" width={26} height={26} className="h-6 w-6 shrink-0" />
            <span className="font-title truncate text-lg text-[#1C1B19] sm:text-xl">
              {`PRANA AI × ${hospital.name}`}
            </span>
            {logo ? (
              <img
                src={logo}
                alt={`${hospital.name} logo`}
                className="h-7 w-auto max-w-[64px] shrink-0 object-contain"
              />
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hospital.slug ? (
              <Link
                href={`/${hospital.slug}`}
                className="border border-[#1E3A5F] bg-white px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide text-[#1E3A5F] hover:bg-[#EFF4FF]"
              >
                Public Page
              </Link>
            ) : null}
            <button
              type="button"
              onClick={signOut}
              className="border border-red-700 bg-red-600 px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-red-700"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* Clean Left Navigation */}
        <aside className="lg:col-span-3">
          <div className="border border-[#D6D3CB] bg-white p-2 space-y-1">
            {(
              [
                { id: "overview", label: "Overview", count: null },
                { id: "doctors", label: "Doctors Roster", count: doctors.length },
                { id: "appointments", label: "Appointments", count: appointments.length },
                { id: "patients", label: "Patients", count: patients.length },
                { id: "fees", label: "Fees & Payments", count: null },
                { id: "studio", label: "Page Studio & HTML", count: null },
                { id: "security", label: "Certificates & Security", count: certificates.length },
              ] as const
            ).map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm font-bold transition ${
                    active
                      ? "border-l-4 border-[#1E3A5F] bg-[#EFF4FF] text-[#1E3A5F]"
                      : "text-[#52504B] hover:bg-[#F4F3EF] hover:text-[#1C1B19]"
                  }`}
                >
                  <span>{item.label}</span>
                  {item.count !== null && (
                    <span
                      className={`border px-1.5 py-0.5 text-[11px] font-bold ${
                        active
                          ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                          : "border-[#D6D3CB] bg-[#F4F3EF] text-[#1C1B19]"
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="lg:col-span-9 space-y-5">
          {error ? (
            <div role="alert" className="border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">
              {error}
            </div>
          ) : null}

          {saved ? (
            <div role="status" className="flex items-center justify-between border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900">
              <span>{saved}</span>
              <button type="button" onClick={() => setSaved("")} className="text-xs underline">
                Dismiss
              </button>
            </div>
          ) : null}

          {/* OVERVIEW */}
          {section === "overview" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[
                  { label: "Doctors", value: doctors.length },
                  { label: "Patients", value: patients.length },
                  { label: "Appointments", value: stats.appointments },
                  { label: "Interactions", value: stats.interactions },
                ].map((kpi) => (
                  <div key={kpi.label} className="border border-[#D6D3CB] bg-white p-4">
                    <div className="text-xs font-bold uppercase tracking-wide text-[#52504B]">
                      {kpi.label}
                    </div>
                    <div className="mt-1.5 font-title text-3xl text-[#1C1B19]">{kpi.value}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="border border-[#D6D3CB] bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between border-b border-[#E9E7E0] pb-2.5">
                    <h2 className="font-title text-lg text-[#1C1B19]">Recent Appointments</h2>
                    <button
                      type="button"
                      onClick={() => setSection("appointments")}
                      className="text-xs font-bold text-[#1E3A5F] hover:underline"
                    >
                      Open
                    </button>
                  </div>
                  {appointments.length === 0 ? (
                    <p className="py-3 text-sm text-[#52504B]">No appointments scheduled.</p>
                  ) : (
                    <div className="divide-y divide-[#E9E7E0]">
                      {appointments.slice(0, 5).map((appt) => (
                        <div key={appt.id} className="flex items-center justify-between gap-2 py-2.5">
                          <div>
                            <div className="text-sm font-bold text-[#1C1B19]">{appt.patient_name}</div>
                            <div className="text-xs text-[#52504B]">
                              {appt.doctor_name} · {appt.scheduled_for}
                            </div>
                          </div>
                          <span
                            className={`border px-2 py-0.5 text-[11px] font-bold uppercase ${statusBadgeCls(
                              appt.status
                            )}`}
                          >
                            {appt.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border border-[#D6D3CB] bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between border-b border-[#E9E7E0] pb-2.5">
                    <h2 className="font-title text-lg text-[#1C1B19]">Doctors Roster</h2>
                    <button
                      type="button"
                      onClick={() => setSection("doctors")}
                      className="text-xs font-bold text-[#1E3A5F] hover:underline"
                    >
                      Manage
                    </button>
                  </div>
                  {doctors.length === 0 ? (
                    <div className="py-3 space-y-2">
                      <p className="text-sm text-[#52504B]">No doctors assigned yet.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setSection("doctors");
                          setShowAddDoctor(true);
                        }}
                        className="bg-[#1E3A5F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#162C48]"
                      >
                        Add Doctor
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E9E7E0]">
                      {doctors.slice(0, 5).map((doc) => (
                        <div key={doc.id} className="flex items-center justify-between gap-2 py-2.5">
                          <div>
                            <div className="text-sm font-bold text-[#1C1B19]">{doc.full_name}</div>
                            <div className="text-xs text-[#52504B]">{doc.specialization}</div>
                          </div>
                          <span className="border border-[#D6D3CB] bg-[#F4F3EF] px-2 py-0.5 text-[11px] font-bold">
                            {doc.post_care_enabled !== false ? "Post-care On" : "Post-care Off"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* DOCTORS ROSTER */}
          {section === "doctors" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border border-[#D6D3CB] bg-white p-5">
                <h1 className="font-title text-2xl text-[#1C1B19]">
                  Doctors Roster ({doctors.length})
                </h1>
                <button
                  type="button"
                  onClick={() => setShowAddDoctor((v) => !v)}
                  className="bg-[#1E3A5F] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#162C48]"
                >
                  {showAddDoctor ? "Close" : "+ Add Doctor"}
                </button>
              </div>

              {showAddDoctor && (
                <form onSubmit={addDoctor} className="border border-[#1E3A5F] bg-white p-5 space-y-4">
                  <div className="grid grid-cols-2 border border-[#D6D3CB] bg-[#F4F3EF] p-1 sm:max-w-md">
                    <button
                      type="button"
                      onClick={() => {
                        setDoctorAddMode("create");
                        setDoctorEmail("");
                      }}
                      className={`py-2 text-xs font-bold uppercase tracking-wide ${
                        doctorAddMode === "create"
                          ? "bg-[#1E3A5F] text-white"
                          : "text-[#52504B] hover:text-[#1C1B19]"
                      }`}
                    >
                      Create New Doctor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDoctorAddMode("existing");
                        setDoctorEmail("");
                      }}
                      className={`py-2 text-xs font-bold uppercase tracking-wide ${
                        doctorAddMode === "existing"
                          ? "bg-[#1E3A5F] text-white"
                          : "text-[#52504B] hover:text-[#1C1B19]"
                      }`}
                    >
                      Link Existing Doctor
                    </button>
                  </div>

                  {doctorAddMode === "create" ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                          Full Name *
                        </label>
                        <input
                          required
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="Dr. Kavita Rao"
                          className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                          Login Email *
                        </label>
                        <input
                          type="email"
                          required
                          value={doctorEmail}
                          onChange={(e) => setDoctorEmail(e.target.value)}
                          placeholder="kavita.rao@hospital.org"
                          className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                          Specialisation *
                        </label>
                        <select
                          aria-label="New Doctor Specialisation"
                          value={customNewSpec ? "__custom__" : newSpec}
                          onChange={(e) => {
                            if (e.target.value === "__custom__") {
                              setCustomNewSpec(true);
                              setNewSpec("");
                            } else {
                              setCustomNewSpec(false);
                              setNewSpec(e.target.value);
                            }
                          }}
                          className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm font-semibold text-[#1C1B19]"
                        >
                          {SPECIALIZATION_OPTIONS.map((spec) => (
                            <option key={spec} value={spec}>
                              {spec}
                            </option>
                          ))}
                          <option value="__custom__">Other (specify)...</option>
                        </select>
                        {customNewSpec && (
                          <input
                            required
                            value={newSpec}
                            onChange={(e) => setNewSpec(e.target.value)}
                            placeholder="Enter specialization"
                            className="mt-1.5 w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-1.5 text-sm"
                          />
                        )}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                        Doctor *
                      </label>
                      <select
                        required
                        value={doctorEmail}
                        onChange={(e) => setDoctorEmail(e.target.value)}
                        className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                      >
                        <option value="">Select doctor...</option>
                        {outsideDoctors.map((d) => (
                          <option key={d.id} value={d.email}>
                            {d.full_name} · {d.specialization} ({d.email})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <DropdownTagPicker
                      label="Doctor Types"
                      options={Array.from(new Set([...DOCTOR_TYPE_OPTIONS, ...doctorTypes]))}
                      selected={attachDoctorTypes}
                      onChange={setAttachDoctorTypes}
                      placeholder="Select doctor type..."
                      customPlaceholder="Custom doctor type..."
                      chipClassName="border-blue-200 bg-blue-50 text-blue-900"
                    />
                    <DropdownTagPicker
                      label="Clinical Skills"
                      options={Array.from(new Set([...CLINICAL_SKILL_OPTIONS, ...skills]))}
                      selected={attachSkills}
                      onChange={setAttachSkills}
                      placeholder="Select clinical skill..."
                      customPlaceholder="Custom clinical skill..."
                      chipClassName="border-emerald-200 bg-emerald-50 text-emerald-900"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-[#52504B]">
                      {doctorAddMode === "create" ? (
                        <>
                          Default login password:{" "}
                          <code className="font-mono-hash font-bold text-[#1C1B19]">prana123</code>
                        </>
                      ) : (
                        ""
                      )}
                    </span>
                    <button
                      type="submit"
                      disabled={doctorBusy}
                      className="bg-[#1E3A5F] px-5 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#162C48] disabled:opacity-50"
                    >
                      {doctorBusy ? "Saving..." : "Save to Roster"}
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto border border-[#D6D3CB] bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#D6D3CB] bg-[#F4F3EF] text-xs uppercase text-[#52504B]">
                      <th className="px-4 py-3 font-bold">Doctor</th>
                      <th className="px-4 py-3 font-bold">Specialty &amp; Types</th>
                      <th className="px-4 py-3 font-bold">Skills</th>
                      <th className="px-4 py-3 font-bold">Languages</th>
                      <th className="px-4 py-3 font-bold">Post-Care</th>
                      <th className="px-4 py-3 font-bold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9E7E0]">
                    {doctors.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#52504B]">
                          No doctors on roster.
                        </td>
                      </tr>
                    ) : (
                      doctors.map((doc) => {
                        const docTypes = doc.doctor_types || [];
                        const docSkills = doc.skills || [];
                        return (
                          <tr key={doc.id} className="align-top hover:bg-[#FAF9F6]">
                            <td className="px-4 py-3">
                              <div className="font-bold text-[#1C1B19]">{doc.full_name}</div>
                              <div className="text-xs text-[#52504B]">{doc.email}</div>
                              {doc.phone ? (
                                <div className="text-xs text-[#52504B]">{doc.phone}</div>
                              ) : null}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-[#1C1B19]">{doc.specialization}</div>
                              {docTypes.length > 0 && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {docTypes.map((dt) => (
                                    <span
                                      key={dt}
                                      className="border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-900"
                                    >
                                      {dt}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {docSkills.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {docSkills.map((sk) => (
                                    <span
                                      key={sk}
                                      className="border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900"
                                    >
                                      {sk}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-[#52504B]">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs text-[#52504B]">
                              {doc.languages.join(", ") || "—"}
                            </td>
                            <td className="px-4 py-3">
                              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                                <input
                                  type="checkbox"
                                  checked={doc.post_care_enabled !== false}
                                  aria-label={`Post-care for ${doc.full_name}`}
                                  onChange={(e) => togglePostCare(doc, e.target.checked)}
                                  className="h-4 w-4 accent-[#1E3A5F]"
                                />
                                {doc.post_care_enabled !== false ? "On" : "Off"}
                              </label>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => removeDoctor(doc.id)}
                                className="border border-rose-300 bg-white px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* APPOINTMENTS */}
          {section === "appointments" && (
            <div className="space-y-4">
              <div className="border border-[#D6D3CB] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h1 className="font-title text-2xl text-[#1C1B19]">Schedule Consultation</h1>
                  {doctors.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSection("doctors");
                        setShowAddDoctor(true);
                      }}
                      className="border border-[#1E3A5F] bg-white px-3 py-1.5 text-xs font-bold text-[#1E3A5F] hover:bg-[#EFF4FF]"
                    >
                      + Add Doctor First
                    </button>
                  )}
                </div>

                <form onSubmit={bookSlot} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Patient *
                    </label>
                    <select
                      required
                      value={slotPatient}
                      onChange={(e) => setSlotPatient(e.target.value)}
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    >
                      <option value="">Select patient...</option>
                      {selectablePatients.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.full_name} ({p.email})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Doctor *
                    </label>
                    <select
                      required
                      value={slotDoctor}
                      onChange={(e) => setSlotDoctor(e.target.value)}
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    >
                      <option value="">Select doctor...</option>
                      {doctors.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={slotDate}
                      onChange={(e) => setSlotDate(e.target.value)}
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-2.5 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Time *
                    </label>
                    <input
                      type="time"
                      required
                      value={slotTime}
                      onChange={(e) => setSlotTime(e.target.value)}
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-2.5 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-9">
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Reason
                    </label>
                    <input
                      value={slotReason}
                      onChange={(e) => setSlotReason(e.target.value)}
                      placeholder="Consultation"
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="flex items-end sm:col-span-3">
                    <button
                      type="submit"
                      disabled={bookingBusy || doctors.length === 0}
                      className="w-full bg-[#1E3A5F] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#162C48] disabled:opacity-50"
                    >
                      {bookingBusy ? "Booking..." : "Schedule"}
                    </button>
                  </div>
                </form>
              </div>

              <div className="border border-[#D6D3CB] bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D6D3CB] px-4 py-3">
                  <span className="font-title text-lg text-[#1C1B19]">
                    Consultations ({filteredAppointments.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(["all", "scheduled", "active", "completed"] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setApptFilter(status)}
                        className={`border px-2.5 py-1 text-xs font-bold uppercase ${
                          apptFilter === status
                            ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                            : "border-[#D6D3CB] bg-[#FAF9F6] text-[#52504B]"
                        }`}
                      >
                        {status}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#D6D3CB] bg-[#F4F3EF] text-xs uppercase text-[#52504B]">
                        <th className="px-4 py-2.5 font-bold">When</th>
                        <th className="px-4 py-2.5 font-bold">Patient</th>
                        <th className="px-4 py-2.5 font-bold">Doctor</th>
                        <th className="px-4 py-2.5 font-bold">Reason</th>
                        <th className="px-4 py-2.5 font-bold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E9E7E0]">
                      {filteredAppointments.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-sm text-[#52504B]">
                            No appointments found.
                          </td>
                        </tr>
                      ) : (
                        filteredAppointments.map((appt) => (
                          <tr key={appt.id} className="hover:bg-[#FAF9F6]">
                            <td className="whitespace-nowrap px-4 py-2.5 font-semibold">
                              {appt.scheduled_for}
                            </td>
                            <td className="px-4 py-2.5">{appt.patient_name}</td>
                            <td className="px-4 py-2.5">{appt.doctor_name}</td>
                            <td className="px-4 py-2.5 text-[#52504B]">{appt.reason}</td>
                            <td className="px-4 py-2.5">
                              <select
                                value={appt.status}
                                aria-label={`Status for ${appt.patient_name}`}
                                onChange={(e) =>
                                  markStatus(appt.id, e.target.value as AppointmentRecord["status"])
                                }
                                className="border border-[#D6D3CB] bg-white px-2 py-1 text-xs font-bold uppercase"
                              >
                                <option value="scheduled">scheduled</option>
                                <option value="active">active</option>
                                <option value="completed">completed</option>
                              </select>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* PATIENTS */}
          {section === "patients" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border border-[#D6D3CB] bg-white p-5">
                <h1 className="font-title text-2xl text-[#1C1B19]">
                  Patients ({patients.length})
                </h1>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                    placeholder="Search patients..."
                    className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-1.5 text-sm outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowWalkInForm((v) => !v)}
                    className="bg-[#1E3A5F] px-3.5 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#162C48]"
                  >
                    {showWalkInForm ? "Close" : "+ Register Walk-In"}
                  </button>
                </div>
              </div>

              {showWalkInForm && (
                <form
                  onSubmit={registerWalkInPatient}
                  className="grid grid-cols-1 gap-3 border border-[#1E3A5F] bg-white p-5 sm:grid-cols-12"
                >
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Full Name *
                    </label>
                    <input
                      required
                      value={walkInName}
                      onChange={(e) => setWalkInName(e.target.value)}
                      placeholder="Rohan Kulkarni"
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={walkInEmail}
                      onChange={(e) => setWalkInEmail(e.target.value)}
                      placeholder="rohan@example.com"
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Age *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={120}
                      value={walkInAge}
                      onChange={(e) => setWalkInAge(e.target.value)}
                      placeholder="38"
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Phone
                    </label>
                    <input
                      value={walkInPhone}
                      onChange={(e) => setWalkInPhone(e.target.value)}
                      placeholder="+91..."
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <button
                      type="submit"
                      disabled={walkInBusy}
                      className="w-full bg-[#1E3A5F] px-3 py-2 text-xs font-bold uppercase text-white hover:bg-[#162C48] disabled:opacity-50"
                    >
                      {walkInBusy ? "Saving..." : "Register"}
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto border border-[#D6D3CB] bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#D6D3CB] bg-[#F4F3EF] text-xs uppercase text-[#52504B]">
                      <th className="px-4 py-3 font-bold">Patient</th>
                      <th className="px-4 py-3 font-bold">Contact</th>
                      <th className="px-4 py-3 font-bold">Age</th>
                      <th className="px-4 py-3 font-bold">Visits</th>
                      <th className="px-4 py-3 font-bold">Latest</th>
                      <th className="px-4 py-3 font-bold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9E7E0]">
                    {filteredPatients.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#52504B]">
                          No patients linked yet.
                        </td>
                      </tr>
                    ) : (
                      filteredPatients.map((patient) => {
                        const visits = visitsFor(patient.id);
                        return (
                          <tr key={patient.id} className="hover:bg-[#FAF9F6]">
                            <td className="px-4 py-3 font-bold text-[#1C1B19]">
                              {patient.full_name}
                            </td>
                            <td className="px-4 py-3 text-xs text-[#52504B]">
                              <div>{patient.email}</div>
                              {patient.phone ? <div>{patient.phone}</div> : null}
                            </td>
                            <td className="px-4 py-3 text-xs">{patient.age ?? "—"}</td>
                            <td className="px-4 py-3 font-semibold">{visits.length}</td>
                            <td className="px-4 py-3 text-xs text-[#52504B]">
                              {visits[0]?.scheduled_for || "—"}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setSlotPatient(patient.id);
                                  setSection("appointments");
                                }}
                                className="border border-[#1E3A5F] bg-white px-2.5 py-1 text-xs font-bold text-[#1E3A5F] hover:bg-[#EFF4FF]"
                              >
                                Book Slot
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* FEES & PAYMENTS */}
          {section === "fees" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveHospitalSettings(undefined, "Fees & payment options saved.");
              }}
              className="border border-[#D6D3CB] bg-white p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9E7E0] pb-3">
                <h1 className="font-title text-2xl text-[#1C1B19]">Fees &amp; Payment Controls</h1>
                <button
                  type="submit"
                  disabled={savingPage}
                  className="bg-[#1E3A5F] px-5 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#162C48] disabled:opacity-50"
                >
                  {savingPage ? "Saving..." : "Save Fees & Payments"}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                    Registration / OPD Fee
                  </label>
                  <input
                    value={fee}
                    onChange={(e) => setFee(e.target.value)}
                    placeholder="Rs 200"
                    className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                    Consultation Fee
                  </label>
                  <input
                    value={consultationFee}
                    onChange={(e) => setConsultationFee(e.target.value)}
                    placeholder="Rs 800"
                    className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                    UPI ID / VPA
                  </label>
                  <input
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="hospital@upi"
                    className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold uppercase text-[#52504B]">
                    Hospital Revenue Share (%)
                  </label>
                  <span className="font-title text-lg text-[#1E3A5F]">
                    {hospitalSharePct}% Hospital · {100 - hospitalSharePct}% Doctor
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={hospitalSharePct}
                    onChange={(e) => setHospitalSharePct(Number(e.target.value))}
                    className="flex-1 accent-[#1E3A5F]"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={hospitalSharePct}
                    onChange={(e) =>
                      setHospitalSharePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                    }
                    className="w-20 border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-sm font-bold"
                  />
                </div>
                {conFeeNum !== null && hospCut !== null && docCut !== null && (
                  <div className="flex flex-wrap gap-4 border-t border-[#E9E7E0] pt-2 text-xs font-bold text-[#1C1B19]">
                    <span>Per Rs {conFeeNum} consultation:</span>
                    <span>Hospital Share: Rs {hospCut}</span>
                    <span>Doctor Payout: Rs {docCut}</span>
                  </div>
                )}
              </div>

              <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-4 space-y-3">
                <label className="block text-xs font-bold uppercase text-[#52504B]">
                  Accepted Payment Options
                </label>
                <div className="flex flex-wrap gap-2">
                  {Array.from(new Set([...DEFAULT_PAYMENT_PRESETS, ...paymentOptions])).map((opt) => {
                    const active = paymentOptions.some(
                      (p) => p.toLowerCase() === opt.toLowerCase()
                    );
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleOption(paymentOptions, setPaymentOptions, opt)}
                        className={`border px-3 py-1.5 text-xs font-bold ${
                          active
                            ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                            : "border-[#D6D3CB] bg-white text-[#1C1B19]"
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    value={customPaymentInput}
                    onChange={(e) => setCustomPaymentInput(e.target.value)}
                    placeholder="Add custom payment option (e.g. Corporate Cashless)"
                    className="flex-1 border border-[#D6D3CB] bg-white px-3 py-1.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentOptions((prev) => mergeTokens(prev, customPaymentInput));
                      setCustomPaymentInput("");
                    }}
                    className="border border-[#1E3A5F] bg-white px-3 py-1.5 text-xs font-bold text-[#1E3A5F]"
                  >
                    Add
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* PAGE STUDIO & HTML */}
          {section === "studio" && (
            <div className="space-y-5">
              {/* Custom HTML + AI Designer & Coder */}
              <div className="border border-[#D6D3CB] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E9E7E0] pb-3">
                  <h1 className="font-title text-2xl text-[#1C1B19]">Page Studio &amp; Custom HTML</h1>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex cursor-pointer items-center gap-2 border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-1.5 text-xs font-bold">
                      <input
                        type="checkbox"
                        checked={useCustomHtml}
                        onChange={(e) => setUseCustomHtml(e.target.checked)}
                        className="h-4 w-4 accent-[#1E3A5F]"
                      />
                      Use Custom HTML on Public Page
                    </label>
                    <button
                      type="button"
                      disabled={savingPage}
                      onClick={() =>
                        saveHospitalSettings(
                          { useCustomHtml, customHtml },
                          "Hospital page published."
                        )
                      }
                      className="bg-[#1E3A5F] px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#162C48] disabled:opacity-50"
                    >
                      {savingPage ? "Saving..." : "Save & Publish"}
                    </button>
                  </div>
                </div>

                {/* AI Designer & Coder Prompt */}
                <form
                  onSubmit={handleGenerateAiPage}
                  className="flex flex-wrap gap-2 border border-[#1E3A5F] bg-[#EFF4FF] p-3"
                >
                  <input
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="AI Designer & Coder: e.g. 'Create a warm clinical cardiology page with dark navy hero and booking desk first'"
                    className="flex-1 border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#1C1B19]"
                  />
                  <button
                    type="submit"
                    disabled={aiBusy || !aiPrompt.trim()}
                    className="bg-[#1E3A5F] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#162C48] disabled:opacity-50"
                  >
                    {aiBusy ? "Generating..." : "AI Design & Code"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomHtml(buildStarterHtml(previewHospital))}
                    className="border border-[#1E3A5F] bg-white px-3 py-2 text-xs font-bold text-[#1E3A5F] hover:bg-white/80"
                  >
                    Starter Template
                  </button>
                </form>

                {/* Prana Widget Integration Tokens */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold uppercase text-[#52504B]">
                    Insert Prana Feature:
                  </span>
                  {PRANA_WIDGET_TOKENS.map((w) => (
                    <button
                      key={w.token}
                      type="button"
                      onClick={() => insertWidgetToken(w.token)}
                      className="border border-[#D6D3CB] bg-[#FAF9F6] px-2.5 py-1 text-xs font-bold text-[#1E3A5F] hover:border-[#1E3A5F] hover:bg-[#EFF4FF]"
                    >
                      {w.label}
                    </button>
                  ))}
                  <div className="ml-auto flex border border-[#D6D3CB]">
                    {(["split", "code", "preview"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setStudioView(mode)}
                        className={`px-2.5 py-1 text-xs font-bold uppercase ${
                          studioView === mode
                            ? "bg-[#1C1B19] text-white"
                            : "bg-white text-[#52504B]"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={`grid gap-4 ${
                    studioView === "split" ? "grid-cols-1 xl:grid-cols-2" : "grid-cols-1"
                  }`}
                >
                  {(studioView === "split" || studioView === "code") && (
                    <textarea
                      ref={codeRef}
                      value={customHtml}
                      onChange={(e) => setCustomHtml(e.target.value)}
                      spellCheck={false}
                      rows={18}
                      aria-label="Hospital Custom HTML Code"
                      className="w-full border border-[#1C1B19] bg-[#151413] p-3 font-mono-hash text-xs leading-relaxed text-[#F4F3EF] outline-none"
                    />
                  )}
                  {(studioView === "split" || studioView === "preview") && (
                    <div className="max-h-[480px] overflow-y-auto border border-[#D6D3CB] bg-[#F4F3EF]">
                      <HospitalCustomPageRenderer
                        hospital={previewHospital}
                        doctors={doctors}
                        html={customHtml}
                        previewMode
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Hospital Details, Capabilities & Notices */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveHospitalSettings(undefined, "Hospital profile updated.");
                }}
                className="border border-[#D6D3CB] bg-white p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9E7E0] pb-2.5">
                  <h2 className="font-title text-xl text-[#1C1B19]">Hospital Profile &amp; Tags</h2>
                  <button
                    type="submit"
                    disabled={savingPage}
                    className="bg-[#1E3A5F] px-4 py-1.5 text-xs font-bold uppercase text-white hover:bg-[#162C48] disabled:opacity-50"
                  >
                    Save Details
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Address
                    </label>
                    <input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="124 SV Road, Andheri West, Mumbai"
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Hospital Logo
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => onLogoFile(e.target.files?.[0])}
                        className="border border-[#D6D3CB] bg-[#FAF9F6] px-2.5 py-1.5 text-xs"
                      />
                      {logo ? (
                        <button
                          type="button"
                          onClick={() => setLogo("")}
                          className="border border-rose-300 px-2.5 py-1.5 text-xs font-bold text-rose-700"
                        >
                          Clear
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-3.5">
                    <DropdownTagPicker
                      label="Doctor Types"
                      options={DOCTOR_TYPE_OPTIONS}
                      selected={doctorTypes}
                      onChange={setDoctorTypes}
                      placeholder="Select doctor type..."
                      customPlaceholder="Custom doctor type..."
                      chipClassName="border-blue-200 bg-blue-50 text-blue-900"
                    />
                  </div>

                  <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-3.5">
                    <DropdownTagPicker
                      label="Clinical Capabilities"
                      options={CLINICAL_SKILL_OPTIONS}
                      selected={skills}
                      onChange={setSkills}
                      placeholder="Select clinical skill..."
                      customPlaceholder="Custom clinical capability..."
                      chipClassName="border-emerald-200 bg-emerald-50 text-emerald-900"
                    />
                  </div>
                </div>
              </form>

              <div className="border border-[#D6D3CB] bg-white p-5 space-y-3">
                <h2 className="font-title text-xl text-[#1C1B19]">Public Notices</h2>
                <form onSubmit={handlePublishNotice} className="flex flex-wrap gap-2">
                  <input
                    value={noticeInput}
                    onChange={(e) => setNoticeInput(e.target.value)}
                    placeholder="OPD hours: Mon–Sat, 9 AM to 6 PM"
                    className="flex-1 border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingPage || !noticeInput.trim()}
                    className="bg-[#1E3A5F] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#162C48] disabled:opacity-50"
                  >
                    Publish
                  </button>
                </form>
                {notices.length > 0 && (
                  <ul className="divide-y divide-[#E9E7E0] border border-[#D6D3CB]">
                    {notices.map((item) => (
                      <li key={item} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                        <span>{item}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveNotice(item)}
                          className="border border-rose-300 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* CERTIFICATES & SECURITY */}
          {section === "security" && (
            <div className="space-y-5">
              <div className="border border-[#D6D3CB] bg-white p-5 space-y-4">
                <h1 className="font-title text-2xl text-[#1C1B19]">
                  Accreditations &amp; Certificates ({certificates.length})
                </h1>

                <form
                  onSubmit={uploadCertificate}
                  className="grid grid-cols-1 gap-3 border border-[#D6D3CB] bg-[#FAF9F6] p-4 sm:grid-cols-12"
                >
                  <input
                    required
                    value={certTitle}
                    onChange={(e) => setCertTitle(e.target.value)}
                    placeholder="Certificate title"
                    className="border border-[#D6D3CB] bg-white px-3 py-2 text-sm sm:col-span-4"
                  />
                  <input
                    value={certIssuer}
                    onChange={(e) => setCertIssuer(e.target.value)}
                    placeholder="Issuer"
                    className="border border-[#D6D3CB] bg-white px-3 py-2 text-sm sm:col-span-3"
                  />
                  <input
                    value={certYear}
                    onChange={(e) => setCertYear(e.target.value)}
                    placeholder="Year"
                    className="border border-[#D6D3CB] bg-white px-3 py-2 text-sm sm:col-span-2"
                  />
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    onChange={(e) => onCertificateFile(e.target.files?.[0])}
                    className="border border-[#D6D3CB] bg-white px-2 py-1.5 text-xs sm:col-span-3"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-12">
                    <span className="text-xs text-[#52504B]">
                      {certFile ? `Selected: ${certFile.filename}` : "PDF or image, max 2 MB"}
                    </span>
                    <button
                      type="submit"
                      disabled={certBusy}
                      className="bg-[#1E3A5F] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#162C48] disabled:opacity-50"
                    >
                      {certBusy ? "Uploading..." : "Upload"}
                    </button>
                  </div>
                </form>

                <div className="overflow-x-auto border border-[#D6D3CB]">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#D6D3CB] bg-[#F4F3EF] text-xs uppercase text-[#52504B]">
                        <th className="px-4 py-2.5 font-bold">Title</th>
                        <th className="px-4 py-2.5 font-bold">Issuer</th>
                        <th className="px-4 py-2.5 font-bold">Year</th>
                        <th className="px-4 py-2.5 font-bold">File</th>
                        <th className="px-4 py-2.5 font-bold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E9E7E0]">
                      {certificates.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-sm text-[#52504B]">
                            No certificates uploaded yet.
                          </td>
                        </tr>
                      ) : (
                        certificates.map((cert) => (
                          <tr key={cert.id} className="hover:bg-[#FAF9F6]">
                            <td className="px-4 py-2.5 font-bold">{cert.title}</td>
                            <td className="px-4 py-2.5 text-xs text-[#52504B]">
                              {cert.issuer || "—"}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-[#52504B]">
                              {cert.issued_year || "—"}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-[#52504B]">{cert.filename}</td>
                            <td className="px-4 py-2.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openDataUrlInNewTab(cert.data_url, cert.mime_type)}
                                  className="border border-[#D6D3CB] bg-white px-2.5 py-1 text-xs font-bold hover:bg-[#EFF4FF]"
                                >
                                  View
                                </button>
                                <a
                                  href={cert.data_url}
                                  download={cert.filename}
                                  className="border border-[#D6D3CB] bg-white px-2.5 py-1 text-xs font-bold text-[#1C1B19] hover:bg-[#EFF4FF]"
                                >
                                  Download
                                </a>
                                <button
                                  type="button"
                                  onClick={() => removeCertificate(cert.id)}
                                  className="border border-rose-300 bg-white px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <form
                onSubmit={changeDeskPassword}
                className="border border-[#D6D3CB] bg-white p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-title text-lg text-[#1C1B19]">Desk Password</span>
                  <button
                    type="button"
                    onClick={() => setShowChangePins((v) => !v)}
                    className="inline-flex items-center gap-1 border border-[#D6D3CB] px-2.5 py-1 text-xs font-bold"
                  >
                    {showChangePins ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                    {showChangePins ? "Hide" : "Show"}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    type={showChangePins ? "text" : "password"}
                    value={currentPinInput}
                    onChange={(e) => setCurrentPinInput(e.target.value)}
                    placeholder="Current password"
                    required
                    className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                  />
                  <input
                    type={showChangePins ? "text" : "password"}
                    value={nextPinInput}
                    onChange={(e) => setNextPinInput(e.target.value)}
                    placeholder="New password (min 4)"
                    minLength={4}
                    required
                    className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={pinBusy}
                    className="bg-[#1E3A5F] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#162C48] disabled:opacity-50"
                  >
                    {pinBusy ? "Updating..." : "Update Password"}
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
