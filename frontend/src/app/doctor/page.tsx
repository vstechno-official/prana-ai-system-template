"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Building2,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  FileCode2,
  FolderHeart,
  Loader2,
  LogOut,
  Menu,
  MessageSquareText,
  Settings,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  clearAuthSession,
  clearTourPending,
  getAuthSession,
  getHospitalBrand,
  hasAcceptedWarning,
  isTourPending,
  setAcceptedWarning,
  setAuthSession,
} from "@/lib/session";
import type {
  AppointmentRecord,
  DoctorProfile,
  HospitalProfile,
  LedgerEntry,
  PatientQueueItem,
  UserProfile,
} from "@/lib/types";
import { AuthPortalCard } from "@/components/shared/AuthPortalCard";
import { ClinicalWarningGate } from "@/components/shared/ClinicalWarningGate";
import { FirstTimeTourModal } from "@/components/shared/FirstTimeTourModal";
import { DoctorSettingsModal } from "@/components/doctor/DoctorSettingsModal";
import { DoctorOnboardingModal } from "@/components/doctor/DoctorOnboardingModal";
import { PatientQueueSidebar } from "@/components/doctor/PatientQueueSidebar";
import { ClinicalBriefView } from "@/components/doctor/ClinicalBriefView";
import { DoctorConversationView } from "@/components/doctor/DoctorConversationView";
import { PostCarePublisher } from "@/components/doctor/PostCarePublisher";
import { PatientMiniDriveViewer } from "@/components/doctor/PatientMiniDriveViewer";

type DoctorTab = "brief" | "drive" | "conversation" | "post-care" | "appointments";

function DoctorConsoleContent() {
  const searchParams = useSearchParams();
  const initialDoctorId = searchParams.get("doctorId") || "";

  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [hospitals, setHospitals] = useState<HospitalProfile[]>([]);
  const [allPatients, setAllPatients] = useState<UserProfile[]>([]);
  const [authenticatedDoctor, setAuthenticatedDoctor] = useState<DoctorProfile | null>(null);
  const [warningAccepted, setWarningAccepted] = useState(false);
  const [hospitalBrand, setHospitalBrandState] = useState<HospitalProfile | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  const [pendingMedications, setPendingMedications] = useState<string[]>([]);
  const [medNotice, setMedNotice] = useState<string | null>(null);

  const [preferencesInput, setPreferencesInput] = useState("");
  const [queue, setQueue] = useState<PatientQueueItem[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>("");
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [appointmentsLoading, setAppointmentsLoading] = useState(false);

  const [htmlBrief, setHtmlBrief] = useState<string | null>(null);
  const [preferencesUsed, setPreferencesUsed] = useState<string | null>(null);
  const [briefEntryCount, setBriefEntryCount] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useState<DoctorTab>("brief");
  const [mobileQueueOpen, setMobileQueueOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshingQueue, setRefreshingQueue] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setWarningAccepted(hasAcceptedWarning("Doctor"));
    setHospitalBrandState(getHospitalBrand());
    const session = getAuthSession();
    if (session?.user?.role === "Doctor" && session.doctor) {
      setAuthenticatedDoctor(session.doctor);
      setPreferencesInput(session.doctor.system_preferences || "");
    }

    let active = true;
    api
      .getProfiles()
      .then((res) => {
        if (!active) return;
        setDoctors(res.doctors);
        setHospitals(res.hospitals);
        setAllPatients(res.patients);
        if (!session?.doctor && initialDoctorId) {
          const matched = res.doctors.find((d) => d.id === initialDoctorId);
          if (matched) {
            setAuthenticatedDoctor(matched);
            setPreferencesInput(matched.system_preferences || "");
          }
        }
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load doctors");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialDoctorId]);

  const loadQueue = useCallback(async (docId: string, preferPatientId?: string) => {
    if (!docId) return;
    setRefreshingQueue(true);
    try {
      const q = await api.getDoctorQueue(docId);
      setQueue(q);
      setSelectedPatientId((prev) => {
        if (preferPatientId && q.some((item) => item.patient_id === preferPatientId)) {
          return preferPatientId;
        }
        if (prev && q.some((item) => item.patient_id === prev)) return prev;
        return q[0]?.patient_id || "";
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load patient queue");
    } finally {
      setRefreshingQueue(false);
    }
  }, []);

  const syncUpdatedDoctor = useCallback((updated: DoctorProfile) => {
    setAuthenticatedDoctor(updated);
    setPreferencesInput(updated.system_preferences || "");
    setDoctors((prev) =>
      prev.some((d) => d.id === updated.id)
        ? prev.map((d) => (d.id === updated.id ? updated : d))
        : [...prev, updated]
    );
    const session = getAuthSession();
    if (session) {
      setAuthSession({ ...session, doctor: updated });
    }
  }, []);

  useEffect(() => {
    if (!authenticatedDoctor) return;
    setPreferencesInput(authenticatedDoctor.system_preferences || "");
    loadQueue(authenticatedDoctor.id);
    const pendingTour = warningAccepted && isTourPending(authenticatedDoctor.id);
    if (pendingTour) {
      setTourOpen(true);
    } else if (
      warningAccepted &&
      !authenticatedDoctor.onboarding_completed &&
      !onboardingDismissed
    ) {
      setOnboardingOpen(true);
    }
  }, [authenticatedDoctor, warningAccepted, onboardingDismissed, loadQueue]);

  const loadPatientLedger = useCallback(async (pid: string, docId: string) => {
    if (!pid || !docId) {
      setEntries([]);
      setHtmlBrief(null);
      return;
    }
    try {
      const res = await api.getLedger(pid, docId);
      setEntries(res.entries);

      const latestBrief = [...res.entries]
        .reverse()
        .find((e) => e.content.entry_type === "clinical_brief");
      if (latestBrief) {
        setHtmlBrief(String(latestBrief.content.html_brief || ""));
        setPreferencesUsed(String(latestBrief.content.preferences_used || ""));
        setBriefEntryCount(
          typeof latestBrief.content.analyzed_entries === "number"
            ? latestBrief.content.analyzed_entries
            : null
        );
      } else {
        setHtmlBrief(null);
        setPreferencesUsed(null);
        setBriefEntryCount(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load patient ledger");
    }
  }, []);

  const loadAppointments = useCallback(async (pid: string, docId: string) => {
    if (!pid || !docId) {
      setAppointments([]);
      return;
    }
    setAppointmentsLoading(true);
    try {
      const list = await api.listAppointments({ patientId: pid, doctorId: docId });
      setAppointments(list);
    } catch {
      setAppointments([]);
    } finally {
      setAppointmentsLoading(false);
    }
  }, []);

  useEffect(() => {
    setPendingMedications([]);
    setMedNotice(null);
    if (selectedPatientId && authenticatedDoctor) {
      loadPatientLedger(selectedPatientId, authenticatedDoctor.id);
      loadAppointments(selectedPatientId, authenticatedDoctor.id);
    } else {
      setEntries([]);
      setAppointments([]);
      setHtmlBrief(null);
    }
  }, [selectedPatientId, authenticatedDoctor, loadPatientLedger, loadAppointments]);

  async function handleSavePreferences() {
    if (!authenticatedDoctor) return;
    setSavingPrefs(true);
    setError(null);
    try {
      const updated = await api.updateDoctorPreferences(authenticatedDoctor.id, preferencesInput);
      syncUpdatedDoctor(updated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save system preferences");
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleSynthesize(overridePrefs?: string) {
    if (!authenticatedDoctor || !selectedPatientId) return;
    setSynthesizing(true);
    setError(null);
    try {
      const res = await api.synthesizeClinicalBrief({
        patient_id: selectedPatientId,
        doctor_id: authenticatedDoctor.id,
        override_preferences: overridePrefs,
      });
      setHtmlBrief(res.html_brief);
      setPreferencesUsed(res.preferences_used);
      setBriefEntryCount(res.entry_count);
      if (overridePrefs !== undefined && authenticatedDoctor) {
        syncUpdatedDoctor({ ...authenticatedDoctor, system_preferences: overridePrefs });
      }
      await loadPatientLedger(selectedPatientId, authenticatedDoctor.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to synthesize clinical brief");
    } finally {
      setSynthesizing(false);
    }
  }

  const handleAddMedicationToPostCare = useCallback((medLine: string) => {
    setPendingMedications((prev) => (prev.includes(medLine) ? prev : [...prev, medLine]));
    setMedNotice(`Added "${medLine}" to After-Visit Plan medications.`);
  }, []);

  const handleConsumePendingMedications = useCallback(() => {
    setPendingMedications([]);
  }, []);

  const selectedPatient = queue.find((q) => q.patient_id === selectedPatientId);
  const activeHospitalBrand = authenticatedDoctor?.hospital_name || hospitalBrand?.name || "";
  const activeHospitalObj = hospitals.find(
    (h) =>
      (authenticatedDoctor?.hospital_id && h.id === authenticatedDoctor.hospital_id) ||
      (activeHospitalBrand && h.name.toLowerCase() === activeHospitalBrand.toLowerCase())
  );
  const activeHospitalLogo = activeHospitalObj?.logo_url || hospitalBrand?.logo_url || "";

  if (loading) {
    return (
      <div className="theme-doctor flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-3 border border-[var(--border-soft)] bg-[var(--bg-surface)] px-6 py-4">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-primary)]" />
          <span className="font-bold text-[var(--text-primary)]">Opening doctor view...</span>
        </div>
      </div>
    );
  }

  if (!authenticatedDoctor) {
    return (
      <div className="theme-doctor flex min-h-screen flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-lg space-y-4">
          <div className="flex items-center justify-between">
            <Link
              href="/gateway"
              className="inline-flex items-center gap-2 rounded-xl border border-[#CBDDF5] bg-white px-3.5 py-2 text-xs font-bold text-[#0F172A] hover:bg-[#EFF6FF]"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Home
            </Link>
            <Link
              href="/about"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1D4ED8] hover:underline"
            >
              <BookOpen className="h-3.5 w-3.5" />
              About
            </Link>
          </div>
          <div className="text-center">
            <Stethoscope className="mx-auto h-9 w-9 text-[#1E40AF]" />
            <h1 className="mt-2 text-3xl font-bold text-[#111827]">Doctor Portal</h1>
            <p className="mt-1 text-sm text-[#374151]">
              Sign in with your email or phone number, or register with your hospital.
            </p>
          </div>
          {error && (
            <div className="flex flex-wrap items-center justify-between gap-2 border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <span>
                <strong>Backend API offline ({error}).</strong> Start FastAPI on port 8000 (
                <code className="font-mono-hash">uvicorn main:app --reload --port 8000</code>) or
                check <code className="font-mono-hash">NEXT_PUBLIC_API_URL</code>.
              </span>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg bg-[#1D4ED8] px-3 py-1 font-bold text-white hover:bg-[#1E40AF]"
              >
                Retry
              </button>
            </div>
          )}
          <AuthPortalCard
            role="Doctor"
            hospitals={hospitals}
            demoDoctors={doctors}
            onAuthenticated={(auth) => {
              setAuthSession(auth);
              if (auth.doctor) {
                setOnboardingDismissed(false);
                setAuthenticatedDoctor(auth.doctor);
                setPreferencesInput(auth.doctor.system_preferences || "");
                setDoctors((prev) =>
                  prev.some((d) => d.id === auth.doctor!.id) ? prev : [...prev, auth.doctor!]
                );
              }
            }}
          />
        </div>
      </div>
    );
  }

  if (!warningAccepted) {
    return (
      <ClinicalWarningGate
        role="Doctor"
        userName={authenticatedDoctor.full_name}
        onAcknowledge={() => {
          setAcceptedWarning("Doctor");
          setWarningAccepted(true);
        }}
      />
    );
  }

  return (
    <div className="theme-doctor flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-[#D4DCE8] bg-[#F7F8FA] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileQueueOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4DCE8] bg-white text-[#1E40AF] lg:hidden"
              aria-label="Open Patient Queue"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link
              href="/gateway"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4DCE8] bg-white text-slate-700 hover:border-[#1E40AF]"
              title="Back to Home"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2 whitespace-nowrap">
                <img src="/prana-mark.svg" alt="" width={22} height={22} className="shrink-0" />
                <span className="font-title text-base font-bold text-[#111827]">
                  {activeHospitalBrand ? `PRANA AI × ${activeHospitalBrand}` : "PRANA AI"}
                </span>
                {activeHospitalLogo ? (
                  <img
                    src={activeHospitalLogo}
                    alt={`${activeHospitalBrand} logo`}
                    className="h-6 w-auto max-w-[56px] shrink-0 object-contain"
                  />
                ) : null}
                <span className="border border-[#D4DCE8] bg-[#EFF4FF] px-2.5 py-0.5 text-xs font-bold text-[#1E40AF]">
                  {authenticatedDoctor.full_name}
                </span>
              </div>
              {(authenticatedDoctor.specialization || authenticatedDoctor.hospital_name) && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#374151]">
                  {authenticatedDoctor.specialization && (
                    <span className="font-medium text-[#52504B]">
                      {authenticatedDoctor.specialization}
                    </span>
                  )}
                  {authenticatedDoctor.specialization && authenticatedDoctor.hospital_name && (
                    <span aria-hidden="true" className="text-[#9CA3AF]">
                      ·
                    </span>
                  )}
                  {authenticatedDoctor.hospital_name && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1E40AF]">
                      <Building2 className="h-3 w-3" /> {authenticatedDoctor.hospital_name}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4DCE8] bg-[#EFF4FF] px-3 py-1.5 text-xs font-bold text-[#1E40AF] hover:bg-blue-100"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
            <button
              type="button"
              onClick={() => {
                clearAuthSession();
                setAuthenticatedDoctor(null);
              }}
              title="Sign Out"
              className="inline-flex items-center gap-1 rounded-xl border border-[#CBDDF5] bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        <PatientQueueSidebar
          doctorId={authenticatedDoctor.id}
          queue={queue}
          allPatients={allPatients}
          selectedPatientId={selectedPatientId}
          onSelectPatient={setSelectedPatientId}
          onRefresh={() => loadQueue(authenticatedDoctor.id)}
          onPatientAdded={async (pid) => {
            const pts = await api.listPatients();
            setAllPatients(pts);
            await loadQueue(authenticatedDoctor.id, pid);
          }}
          refreshing={refreshingQueue}
          mobileOpen={mobileQueueOpen}
          onCloseMobile={() => setMobileQueueOpen(false)}
        />

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          {selectedPatient ? (
            <div className="mx-auto max-w-5xl space-y-5">
              {!authenticatedDoctor.onboarding_completed && (
                <div className="flex flex-wrap items-center justify-between gap-3 border border-[#1E3A5F] bg-[#F7F8FA] px-4 py-3 text-xs">
                  <div className="flex items-center gap-2 text-[#1E3A5F] font-bold">
                    <ClipboardList className="h-4 w-4 shrink-0" />
                    <span>
                      Complete your practice interview to set your specialty, languages, skills, experience, and past hospitals.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOnboardingOpen(true)}
                    className="bg-[#1E3A5F] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#162C49]"
                  >
                    Open Practice Interview
                  </button>
                </div>
              )}

              {medNotice && (
                <div className="flex flex-wrap items-center justify-between gap-3 border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
                  <div className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                    <span>{medNotice}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("post-care");
                        setMedNotice(null);
                      }}
                      className="bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                    >
                      Open After-Visit Plan
                    </button>
                    <button
                      type="button"
                      onClick={() => setMedNotice(null)}
                      className="text-[11px] font-bold text-emerald-800 hover:underline"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-3 border border-[#D4DCE8] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-bold text-[#0F172A]">{selectedPatient.full_name}</h1>
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider ${
                        selectedPatient.urgency_level === "critical"
                          ? "text-rose-600"
                          : selectedPatient.urgency_level === "elevated"
                          ? "text-amber-700"
                          : "text-emerald-600"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          selectedPatient.urgency_level === "critical"
                            ? "bg-rose-500"
                            : selectedPatient.urgency_level === "elevated"
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                        }`}
                      />
                      {selectedPatient.urgency_level}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">
                    {selectedPatient.email}
                    {selectedPatient.phone ? ` • ${selectedPatient.phone}` : ""}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: "brief" as const, label: "Brief", icon: Activity },
                    { id: "drive" as const, label: "Mini-Drive", icon: FolderHeart },
                    { id: "conversation" as const, label: "Full Chat", icon: MessageSquareText },
                    {
                      id: "post-care" as const,
                      label:
                        pendingMedications.length > 0
                          ? `After-Visit Plan (${pendingMedications.length})`
                          : "After-Visit Plan",
                      icon: ShieldCheck,
                    },
                    { id: "appointments" as const, label: "Appointments", icon: CalendarCheck, meta: appointments.length },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                          active
                            ? "bg-[#1D4ED8] text-white"
                            : "border border-[#CBDDF5] bg-[#F5F7FB] text-slate-700 hover:text-[#1D4ED8]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tab.label}
                        {"meta" in tab && tab.meta ? (
                          <span className="font-normal opacity-60">{tab.meta}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeTab === "brief" && (
                <ClinicalBriefView
                  patientId={selectedPatient.patient_id}
                  doctorId={authenticatedDoctor.id}
                  patientName={selectedPatient.full_name}
                  htmlBrief={htmlBrief}
                  preferencesUsed={preferencesUsed}
                  entryCount={briefEntryCount}
                  synthesizing={synthesizing}
                  onSynthesize={() => handleSynthesize()}
                  error={error}
                  onAddMedicationToPostCare={handleAddMedicationToPostCare}
                />
              )}

              {activeTab === "drive" && (
                <PatientMiniDriveViewer
                  patientId={selectedPatient.patient_id}
                  doctorId={authenticatedDoctor.id}
                  patientName={selectedPatient.full_name}
                />
              )}

              {activeTab === "conversation" && (
                <DoctorConversationView
                  patientName={selectedPatient.full_name}
                  entries={entries}
                />
              )}

              {activeTab === "post-care" && (
                <PostCarePublisher
                  patientId={selectedPatient.patient_id}
                  doctorId={authenticatedDoctor.id}
                  entries={entries}
                  pendingMedications={pendingMedications}
                  onConsumePendingMedications={handleConsumePendingMedications}
                  onPublished={async () => {
                    await loadPatientLedger(selectedPatient.patient_id, authenticatedDoctor.id);
                    await loadQueue(authenticatedDoctor.id);
                  }}
                />
              )}

              {activeTab === "appointments" && (
                <div className="border border-[#D4DCE8] bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9E7E0] pb-3">
                    <div className="font-title flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E3A5F] uppercase">
                      <CalendarCheck className="h-4 w-4" />
                      Appointments · {selectedPatient.full_name}
                    </div>
                  </div>

                  {appointmentsLoading ? (
                    <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading appointments...
                    </div>
                  ) : appointments.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No appointments booked with this patient yet.
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#E9E7E0]">
                      {appointments.map((appt) => (
                        <li
                          key={appt.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#0F172A]">
                              {appt.scheduled_for}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-600">
                              {appt.reason || "Consultation"}
                              {appt.hospital_name ? ` · ${appt.hospital_name}` : ""}
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 text-[11px]">
                            <span
                              className={`inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider ${
                                appt.status === "active"
                                  ? "text-emerald-600"
                                  : appt.status === "completed"
                                  ? "text-slate-500"
                                  : "text-[#1E40AF]"
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  appt.status === "active"
                                    ? "bg-emerald-500"
                                    : appt.status === "completed"
                                    ? "bg-slate-400"
                                    : "bg-blue-500"
                                }`}
                              />
                              {appt.status}
                            </span>
                            <span className="text-slate-400">booked by {appt.created_by}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-xl border border-[#D4DCE8] bg-white p-10 text-center">
              <FileCode2 className="mx-auto h-10 w-10 text-[#1D4ED8]" />
              <h2 className="mt-4 text-xl font-bold text-[#0F172A]">No Patients in Queue</h2>
              <p className="mt-2 text-xs text-slate-600">
                Use the <strong>+ Add</strong> button in the left Patient Queue sidebar to add an
                existing or new patient, or wait for a patient to book an appointment with you.
              </p>
            </div>
          )}
        </main>
      </div>
      <DoctorSettingsModal
        open={settingsOpen}
        doctor={authenticatedDoctor}
        preferencesValue={preferencesInput}
        onChangePreferences={setPreferencesInput}
        onSavePreferences={handleSavePreferences}
        onSaveAndSynthesize={() => handleSynthesize(preferencesInput)}
        hasSelectedPatient={Boolean(selectedPatient)}
        saving={savingPrefs}
        synthesizing={synthesizing}
        onClose={() => setSettingsOpen(false)}
        hospitals={hospitals}
        patients={queue.map((item) => ({ patient_id: item.patient_id, full_name: item.full_name }))}
        onDoctorUpdated={syncUpdatedDoctor}
        onOpenOnboarding={() => setOnboardingOpen(true)}
      />

      <DoctorOnboardingModal
        open={onboardingOpen}
        doctor={authenticatedDoctor}
        hospitals={hospitals}
        onClose={() => {
          setOnboardingDismissed(true);
          setOnboardingOpen(false);
        }}
        onCompleted={(updated) => {
          syncUpdatedDoctor(updated);
          setOnboardingDismissed(true);
          setOnboardingOpen(false);
        }}
      />

      {tourOpen && (
        <FirstTimeTourModal
          role="Doctor"
          userName={authenticatedDoctor.full_name}
          hospitalName={activeHospitalBrand}
          onFinish={() => {
            clearTourPending(authenticatedDoctor.id);
            setTourOpen(false);
            if (!authenticatedDoctor.onboarding_completed && !onboardingDismissed) {
              setOnboardingOpen(true);
            }
          }}
        />
      )}
    </div>
  );
}

export default function DoctorConsolePage() {
  return (
    <Suspense
      fallback={
        <div className="theme-doctor flex min-h-screen items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#1D4ED8]" />
        </div>
      }
    >
      <DoctorConsoleContent />
    </Suspense>
  );
}
