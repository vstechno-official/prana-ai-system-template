"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CalendarPlus,
  Download,
  Eye,
  FolderOpen,
  Loader2,
  MessageSquare,
  SearchCheck,
  Settings,
} from "lucide-react";
import { api } from "@/lib/api";
import { buildGoogleCalendarUrl, downloadAppointmentIcs } from "@/lib/calendar";
import {
  clearAuthSession,
  clearOnboardingPending,
  clearTourPending,
  getAuthSession,
  getHospitalBrand,
  hasAcceptedWarning,
  isOnboardingPending,
  isTourPending,
  setAcceptedWarning,
  setAuthSession,
  setHospitalBrand,
} from "@/lib/session";
import type { AppointmentRecord, DoctorProfile, HospitalProfile, UserProfile } from "@/lib/types";
import { AuthPortalCard } from "@/components/shared/AuthPortalCard";
import { ClinicalWarningGate } from "@/components/shared/ClinicalWarningGate";
import { FirstTimeTourModal } from "@/components/shared/FirstTimeTourModal";
import { ShareRecordModal } from "@/components/shared/ShareRecordModal";
import { IntakeChat } from "@/components/patient/IntakeChat";
import { MyDoctorsBar } from "@/components/patient/MyDoctorsBar";
import { ResonanceMatcher } from "@/components/patient/ResonanceMatcher";
import { PostCareSandbox } from "@/components/patient/PostCareSandbox";
import { PatientProfileModal } from "@/components/patient/PatientProfileModal";
import { PatientOnboardingModal } from "@/components/patient/PatientOnboardingModal";
import { AppointmentsPanel } from "@/components/patient/AppointmentsPanel";
import { PatientMiniDrive } from "@/components/patient/PatientMiniDrive";
import { UniversalLanguageSwitcher } from "@/components/patient/UniversalLanguageSwitcher";
import { PatientLanguageProvider, usePatientLanguage } from "@/lib/patientLanguage";

type PatientTab = "intake" | "match" | "drive" | "appointments";
type ChatMode = "pre" | "post";

function PatientPortalContent() {
  const { t } = usePatientLanguage();
  const searchParams = useSearchParams();
  const initialPatientId = searchParams.get("patientId") || "";
  const initialDoctorId = searchParams.get("doctorId") || "";

  const [patients, setPatients] = useState<UserProfile[]>([]);
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [hospitals, setHospitals] = useState<HospitalProfile[]>([]);
  const [authenticatedUser, setAuthenticatedUser] = useState<UserProfile | null>(null);
  const [warningAccepted, setWarningAccepted] = useState(false);
  const [hospitalBrand, setHospitalBrandState] = useState<HospitalProfile | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const lastSeenProtocolIdRef = useRef<string | null>(null);

  const [doctorId, setDoctorId] = useState<string>("");
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [ledgerDoctorIds, setLedgerDoctorIds] = useState<string[]>([]);
  const [protocolDoctorIds, setProtocolDoctorIds] = useState<string[]>([]);
  const [intakeRefreshKey, setIntakeRefreshKey] = useState(0);
  const [lastBookedAppt, setLastBookedAppt] = useState<AppointmentRecord | null>(null);
  const [bookingBanner, setBookingBanner] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<PatientTab>("intake");
  const [chatMode, setChatMode] = useState<ChatMode>("pre");
  const [pendingConnectionCount, setPendingConnectionCount] = useState(0);
  const [seniorMode, setSeniorMode] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setWarningAccepted(hasAcceptedWarning("Patient"));
    setHospitalBrandState(getHospitalBrand());
    const session = getAuthSession();
    if (session?.user?.role === "Patient") {
      setAuthenticatedUser(session.user);
    }

    let active = true;
    api
      .getProfiles()
      .then((res) => {
        if (!active) return;
        setPatients(res.patients);
        setDoctors(res.doctors);
        setHospitals(res.hospitals);
        if (!session?.user && initialPatientId) {
          const matched = res.patients.find((p) => p.id === initialPatientId);
          if (matched) setAuthenticatedUser(matched);
        }
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load patient portal");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialPatientId]);

  useEffect(() => {
    if (!authenticatedUser) return;
    if (authenticatedUser.is_senior || (authenticatedUser.age != null && authenticatedUser.age >= 60)) {
      setSeniorMode(true);
      setVoiceOpen(true);
    }
  }, [authenticatedUser]);

  useEffect(() => {
    if (!authenticatedUser || hospitals.length === 0) return;
    if (!hospitalBrand && authenticatedUser.preferred_hospital_id) {
      const pref = hospitals.find((h) => h.id === authenticatedUser.preferred_hospital_id);
      if (pref) {
        setHospitalBrandState(pref);
        setHospitalBrand(pref);
      }
    }
  }, [authenticatedUser, hospitals, hospitalBrand]);

  useEffect(() => {
    if (!authenticatedUser || doctors.length === 0) return;
    Promise.all([
      api.getLedger(authenticatedUser.id),
      api.listAppointments({ patientId: authenticatedUser.id }),
      api.getPatientMiniDrive(authenticatedUser.id).catch(() => null),
    ])
      .then(([ledgerRes, appts, miniDrive]) => {
        setAppointments(appts);
        if (miniDrive) {
          setPendingConnectionCount(
            miniDrive.connections.filter((c) => c.status === "pending").length
          );
        }
        const docIdsFromLedger = Array.from(
          new Set(ledgerRes.entries.map((e) => e.doctor_id).filter(Boolean))
        );
        setLedgerDoctorIds(docIdsFromLedger);

        const docsWithProtocols = Array.from(
          new Set(
            ledgerRes.entries
              .filter((e) => e.content.entry_type === "post_care_protocol")
              .map((e) => e.doctor_id)
              .filter(Boolean)
          )
        );
        setProtocolDoctorIds(docsWithProtocols);

        let resolvedDocId = "";
        if (initialDoctorId && doctors.some((d) => d.id === initialDoctorId)) {
          resolvedDocId = initialDoctorId;
          setActiveTab("intake");
        } else if (ledgerRes.entries.length > 0) {
          const latestDoctorId = ledgerRes.entries[ledgerRes.entries.length - 1].doctor_id;
          if (doctors.some((d) => d.id === latestDoctorId)) {
            resolvedDocId = latestDoctorId;
          }
        }
        if (!resolvedDocId && appts.length > 0 && doctors.some((d) => d.id === appts[0].doctor_id)) {
          resolvedDocId = appts[0].doctor_id;
        }

        if (!resolvedDocId) {
          setDoctorId("");
          setActiveTab("match");
          return;
        }

        setDoctorId(resolvedDocId);

        const docEntries = ledgerRes.entries.filter((e) => e.doctor_id === resolvedDocId);
        const protocols = docEntries.filter((e) => e.content.entry_type === "post_care_protocol");
        const latestProtocol = protocols[protocols.length - 1] || null;
        lastSeenProtocolIdRef.current = latestProtocol?.entry_id || null;

        if (latestProtocol) {
          const latestIntake = [...docEntries]
            .reverse()
            .find((e) => e.content.entry_type === "intake_chat");
          const latestAppt = appts.find((a) => a.doctor_id === resolvedDocId);
          const protocolNewerThanIntake =
            !latestIntake || latestProtocol.timestamp >= latestIntake.timestamp;
          if (protocolNewerThanIntake || latestAppt?.status === "completed") {
            const docObj = doctors.find((d) => d.id === resolvedDocId);
            if (docObj?.post_care_enabled === false) return;
            setActiveTab("intake");
            setChatMode("post");
            setBookingBanner(
              `Your after-visit instructions from ${docObj?.full_name || "your doctor"} are ready.`
            );
          }
        }
      })
      .catch(() => {});
  }, [authenticatedUser, doctors, initialDoctorId]);

  useEffect(() => {
    if (!authenticatedUser || !warningAccepted) return;
    if (isOnboardingPending(authenticatedUser.id)) {
      setOnboardingOpen(true);
      setTourOpen(false);
    } else if (isTourPending(authenticatedUser.id)) {
      setTourOpen(true);
    }
  }, [authenticatedUser, warningAccepted]);

  const activeDoctor = doctors.find((d) => d.id === doctorId) || null;

  useEffect(() => {
    if (!authenticatedUser || !activeDoctor) return;
    let active = true;
    const poll = () => {
      api
        .getPostCareInstructions(authenticatedUser.id, activeDoctor.id)
        .then((res) => {
          if (!active) return;
          const nextId = res.entry?.entry_id || null;
          if (nextId && nextId !== lastSeenProtocolIdRef.current) {
            const hadPrevious = lastSeenProtocolIdRef.current !== null;
            lastSeenProtocolIdRef.current = nextId;
            setProtocolDoctorIds((prev) =>
              prev.includes(activeDoctor.id) ? prev : [...prev, activeDoctor.id]
            );
            if (activeDoctor.post_care_enabled === false) return;
            setActiveTab("intake");
            setChatMode("post");
            if (hadPrevious || res.protocol) {
              setBookingBanner(
                `${activeDoctor.full_name} published your after-visit instructions.`
              );
              api
                .listAppointments({ patientId: authenticatedUser.id })
                .then((appts) => {
                  if (active) setAppointments(appts);
                })
                .catch(() => {});
            }
          }
        })
        .catch(() => {});
    };
    const timer = window.setInterval(poll, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [authenticatedUser, activeDoctor]);

  const brandHospitalName = activeDoctor?.hospital_name || hospitalBrand?.name || "";
  const brandHospitalObj = hospitals.find(
    (h) =>
      (activeDoctor?.hospital_id && h.id === activeDoctor.hospital_id) ||
      (brandHospitalName && h.name.toLowerCase() === brandHospitalName.toLowerCase())
  );
  const brandHospitalLogo = brandHospitalObj?.logo_url || hospitalBrand?.logo_url || "";
  const connectedIds = Array.from(
    new Set([
      ...appointments.map((a) => a.doctor_id),
      ...ledgerDoctorIds,
      ...(activeDoctor ? [activeDoctor.id] : []),
    ])
  );
  const careTeam = connectedIds
    .map((id) => doctors.find((d) => d.id === id))
    .filter((d): d is DoctorProfile => Boolean(d));

  const hasCompletedVisit = Boolean(
    activeDoctor &&
      activeDoctor.post_care_enabled !== false &&
      (appointments.some((a) => a.doctor_id === activeDoctor.id && a.status === "completed") ||
        protocolDoctorIds.includes(activeDoctor.id))
  );

  useEffect(() => {
    if (!hasCompletedVisit && chatMode === "post") {
      setChatMode("pre");
    }
  }, [hasCompletedVisit, chatMode]);

  if (loading) {
    return (
      <div className="theme-patient flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-3 border border-[var(--border-soft)] bg-[var(--bg-surface)] px-6 py-4">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-primary)]" />
          <span className="font-bold text-[var(--text-primary)]">Opening patient view...</span>
        </div>
      </div>
    );
  }

  if (!authenticatedUser) {
    return (
      <div className="theme-patient flex min-h-screen flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-lg space-y-4">
          <div className="flex items-center justify-between gap-2">
            <Link
              href="/gateway"
              className="inline-flex items-center gap-2 border border-[#CEDFD1] bg-white px-3.5 py-2 text-xs font-bold text-[#111D16] hover:bg-[#ECF5EE]"
            >
              <ArrowLeft className="h-4 w-4" />
              {t("back_to_home")}
            </Link>
            <UniversalLanguageSwitcher compact />
          </div>
          <div className="text-center">
            <img className="mx-auto" src="/prana-mark.svg" alt="" width={40} height={40} />
            <h1 className="mt-2 text-3xl font-bold text-[#161A17]">{t("patient_sign_in")}</h1>
            <p className="mt-1 text-sm text-[#3E4C43]">
              {t("patient_sign_in_sub")}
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
                className="bg-[#15803D] px-3 py-1 font-bold text-white hover:bg-[#166534]"
              >
                Retry
              </button>
            </div>
          )}
          <AuthPortalCard
            role="Patient"
            hospitals={hospitals}
            demoPatients={patients}
            onAuthenticated={(auth) => {
              setAuthSession(auth);
              setAuthenticatedUser(auth.user);
              setPatients((prev) =>
                prev.some((p) => p.id === auth.user.id) ? prev : [...prev, auth.user]
              );
            }}
          />
        </div>
      </div>
    );
  }

  if (!warningAccepted) {
    return (
      <div className="theme-patient min-h-screen">
        <div className="flex justify-end px-4 pt-4 sm:px-6">
          <UniversalLanguageSwitcher />
        </div>
        <ClinicalWarningGate
          role="Patient"
          userName={authenticatedUser.full_name}
          onAcknowledge={() => {
            setAcceptedWarning("Patient");
            setWarningAccepted(true);
          }}
        />
      </div>
    );
  }

  return (
    <div className="theme-patient min-h-screen pb-24 md:pb-10">
      <header className="sticky top-0 z-30 border-b border-[#CEDFD1] bg-[#F6F7F4]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/gateway"
              className="inline-flex h-9 w-9 items-center justify-center border border-[#CEDFD1] bg-white text-[#111D16] hover:bg-[#ECF5EE]"
              title="Back to Home"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2 whitespace-nowrap">
                <img src="/prana-mark.svg" alt="" width={22} height={22} className="shrink-0" />
                <span className="font-title text-lg text-[#161A17]">
                  {brandHospitalName ? `PRANA AI × ${brandHospitalName}` : "PRANA AI"}
                </span>
                {brandHospitalLogo ? (
                  <img
                    src={brandHospitalLogo}
                    alt={`${brandHospitalName} logo`}
                    className="h-6 w-auto max-w-[56px] shrink-0 object-contain"
                  />
                ) : null}
              </div>
              <div className="text-sm font-medium text-[#161A17]">{authenticatedUser.full_name}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <UniversalLanguageSwitcher compact />
            <button
              type="button"
              data-tour="patient-settings"
              onClick={() => setProfileOpen(true)}
              aria-label="Settings and Profile"
              title="Settings & Profile"
              className="inline-flex h-9 w-9 items-center justify-center border border-[#CEDFD1] bg-white text-[#111D16] hover:bg-[#ECF5EE]"
            >
              <Settings className="h-4 w-4 text-[#15803D]" />
            </button>

            {Boolean(
              seniorMode ||
                authenticatedUser.is_senior ||
                (authenticatedUser.age != null && authenticatedUser.age >= 60)
            ) && (
              <button
                type="button"
                onClick={() => {
                  const next = !seniorMode;
                  setSeniorMode(next);
                  if (next) {
                    setVoiceOpen(true);
                    setActiveTab("intake");
                    setChatMode("pre");
                  } else {
                    setVoiceOpen(false);
                  }
                }}
                className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-bold transition ${
                  seniorMode
                    ? "border-[#166534] bg-[#166534] text-white"
                    : "border-[#D8DDD6] bg-white text-[#161A17] hover:bg-[#EDF4EE]"
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                {seniorMode ? t("exit_senior_voice") : t("senior_voice")}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                clearAuthSession();
                setAuthenticatedUser(null);
              }}
              className="border border-red-700 bg-red-600 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-red-700"
            >
              {t("logout")}
            </button>
          </div>
        </div>
      </header>

      {activeDoctor && careTeam.length > 0 && (
        <MyDoctorsBar
          careTeam={careTeam}
          activeDoctorId={activeDoctor.id}
          appointments={appointments}
          onSelectDoctor={(id) => {
            setDoctorId(id);
            setChatMode("pre");
            setIntakeRefreshKey((k) => k + 1);
          }}
          onAddDoctor={() => setActiveTab("match")}
          onShareRecords={() => setShareOpen(true)}
          canShareRecords={doctors.length > 1}
          seniorMode={seniorMode}
        />
      )}

      {!seniorMode && (
        <nav className="border-b border-[#CEDFD1] bg-[#F6F7F4] hidden md:block">
          <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2.5 sm:px-6">
            {[
              { id: "match" as const, label: t("tab_find_doctor"), icon: SearchCheck, badge: 0, tour: "patient-match" },
              { id: "intake" as const, label: t("tab_chat"), icon: MessageSquare, badge: 0, tour: "patient-chat" },
              {
                id: "drive" as const,
                label: t("tab_drive"),
                icon: FolderOpen,
                badge: pendingConnectionCount,
                tour: "patient-drive",
              },
              {
                id: "appointments" as const,
                label: `${t("tab_appointments")} (${appointments.length})`,
                icon: Calendar,
                badge: 0,
                tour: "patient-appointments",
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-tour={tab.tour}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 border px-4 py-2 text-sm font-bold transition ${
                    active
                      ? "border-[#166534] bg-[#166534] text-white"
                      : "border-[#D8DDD6] bg-white text-[#3E4C43] hover:text-[#161A17]"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                  {tab.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                        active ? "bg-amber-400 text-[#111D16]" : "bg-amber-500 text-white"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {bookingBanner && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-emerald-300 bg-[#ECF5EE] px-4 py-3 text-sm font-bold text-[#15803D]">
            <span>{bookingBanner}</span>
            <div className="flex flex-wrap items-center gap-2">
              {lastBookedAppt && (
                <>
                  <a
                    href={buildGoogleCalendarUrl(lastBookedAppt)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 border border-[#15803D]/30 bg-white px-3 py-1 text-xs font-bold text-[#15803D] hover:bg-emerald-50"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    Google Calendar
                  </a>
                  <button
                    type="button"
                    onClick={() => downloadAppointmentIcs(lastBookedAppt)}
                    className="inline-flex items-center gap-1 border border-[#15803D]/30 bg-white px-3 py-1 text-xs font-bold text-[#15803D] hover:bg-emerald-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Save .ICS
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setBookingBanner(null)}
                className="text-xs underline"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 border border-rose-300 bg-rose-50 p-4 text-sm font-semibold text-rose-700">
            {error}
          </div>
        )}

        {activeDoctor && (seniorMode || activeTab === "intake") && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-title text-2xl text-[#161A17] sm:text-3xl">
              {activeDoctor.full_name}
            </h1>

            {!seniorMode && hasCompletedVisit && (
              <div className="inline-flex border border-[#CEDFD1] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setChatMode("pre")}
                  className={`px-3.5 py-1.5 text-xs font-bold transition ${
                    chatMode === "pre" ? "bg-[#166534] text-white" : "text-[#3E4C43] hover:bg-[#EDF4EE]"
                  }`}
                >
                  {t("mode_pre_visit")}
                </button>
                <button
                  type="button"
                  onClick={() => setChatMode("post")}
                  className={`px-3.5 py-1.5 text-xs font-bold transition ${
                    chatMode === "post" ? "bg-[#166534] text-white" : "text-[#3E4C43] hover:bg-[#EDF4EE]"
                  }`}
                >
                  {t("mode_after_visit")}
                </button>
              </div>
            )}
          </div>
        )}

        {!activeDoctor && seniorMode && (
          <div className="border border-[#D8DDD6] bg-white p-6 space-y-4">
            <h2 className="text-2xl font-bold text-[#161A17]">
              Choose who you want to talk to
            </h2>
            <p className="text-base text-[#3E4C43]">
              Tap a doctor below to start speaking with them.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {doctors.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    setDoctorId(doc.id);
                    setActiveTab("intake");
                  }}
                  className="border border-[#D8DDD6] bg-[#EDF4EE]/60 p-5 text-left transition hover:border-[#166534] hover:bg-[#EDF4EE]"
                >
                  <div className="text-lg font-bold text-[#161A17]">{doc.full_name}</div>
                  <div className="text-sm font-semibold text-[#166534]">{doc.specialization}</div>
                  <div className="mt-1 text-xs text-[#3E4C43]">
                    {doc.hospital_name} • {doc.languages.join(", ")}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {!activeDoctor && !seniorMode && activeTab === "intake" && (
          <div className="border border-dashed border-[#D8DDD6] bg-white p-10 text-center space-y-3">
            <SearchCheck className="mx-auto h-9 w-9 text-[#166534]" />
            <h2 className="text-xl font-bold text-[#161A17]">{t("pick_doctor_title")}</h2>
            <p className="mx-auto max-w-md text-sm text-[#3E4C43]">
              {t("pick_doctor_desc")}
            </p>
            <button
              type="button"
              onClick={() => setActiveTab("match")}
              className="inline-flex items-center gap-2 bg-[#166534] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#14532D]"
            >
              <SearchCheck className="h-4 w-4" />
              {t("tab_find_doctor")}
            </button>
          </div>
        )}

        {activeDoctor && (seniorMode || (activeTab === "intake" && (!hasCompletedVisit || chatMode === "pre"))) && (
          <IntakeChat
            patient={authenticatedUser}
            doctor={activeDoctor}
            seniorMode={seniorMode}
            voiceOpen={voiceOpen}
            onToggleVoice={setVoiceOpen}
            onOpenProfile={() => setProfileOpen(true)}
            refreshKey={intakeRefreshKey}
          />
        )}

        {!seniorMode && activeDoctor && activeTab === "intake" && hasCompletedVisit && chatMode === "post" && (
          <PostCareSandbox
            patientId={authenticatedUser.id}
            doctor={activeDoctor}
            seniorMode={seniorMode}
          />
        )}

        {!seniorMode && activeTab === "match" && (
          <ResonanceMatcher
            patientId={authenticatedUser.id}
            doctors={doctors}
            hospitals={hospitals}
            activeDoctorId={activeDoctor?.id || ""}
            initialHospitalId={authenticatedUser.preferred_hospital_id || ""}
            connectedDoctorIds={connectedIds}
            seniorMode={seniorMode}
            onSelectDoctor={(doc) => {
              setDoctorId(doc.id);
              setChatMode("pre");
              setActiveTab("intake");
            }}
            onBookedAppointment={(appt, doc) => {
              setAppointments((prev) => [appt, ...prev]);
              setLastBookedAppt(appt);
              setDoctorId(doc.id);
              setChatMode("pre");
              setIntakeRefreshKey((k) => k + 1);
              setBookingBanner(
                `Appointment booked with ${doc.full_name} (${appt.hospital_name || "Prana Network"}) for ${appt.scheduled_for}.`
              );
              setActiveTab("intake");
            }}
          />
        )}

        {!seniorMode && activeTab === "drive" && (
          <PatientMiniDrive
            patientId={authenticatedUser.id}
            doctors={doctors}
            seniorMode={seniorMode}
            onPendingCountChange={setPendingConnectionCount}
            onOpenIntake={(docId) => {
              setDoctorId(docId);
              setChatMode("pre");
              setActiveTab("intake");
            }}
          />
        )}

        {!seniorMode && activeTab === "appointments" && (
          <AppointmentsPanel
            appointments={appointments}
            onOpenIntake={(docId) => {
              setDoctorId(docId);
              setChatMode("pre");
              setActiveTab("intake");
            }}
            onOpenPostCare={(docId) => {
              setDoctorId(docId);
              setChatMode("post");
              setActiveTab("intake");
            }}
            onBookNew={() => setActiveTab("match")}
            onStatusUpdated={(updated) => {
              setAppointments((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
            }}
            onMarkCompleted={async (apptId) => {
              const updated = await api.updateAppointmentStatus(apptId, "completed");
              setAppointments((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
              setDoctorId(updated.doctor_id);
              const nextDoc = doctors.find((d) => d.id === updated.doctor_id);
              if (nextDoc?.post_care_enabled !== false) {
                setActiveTab("intake");
                setChatMode("post");
              }
            }}
            seniorMode={seniorMode}
          />
        )}
      </main>

      {!seniorMode && (
        <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[#CEDFD1] bg-white/95 py-2 backdrop-blur-md md:hidden">
          {[
            { id: "match" as const, label: t("tab_find_doctor"), icon: SearchCheck, badge: 0 },
            { id: "intake" as const, label: t("tab_chat"), icon: MessageSquare, badge: 0 },
            { id: "drive" as const, label: t("tab_drive"), icon: FolderOpen, badge: pendingConnectionCount },
            { id: "appointments" as const, label: t("tab_visits_short"), icon: Calendar, badge: 0 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center gap-0.5 px-3 py-1 text-xs font-bold ${
                  active ? "text-[#15803D]" : "text-[#374C40]"
                }`}
              >
                <Icon className="h-5 w-5" />
                {tab.badge > 0 && (
                  <span className="absolute right-1.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center bg-amber-500 px-1 text-[10px] font-extrabold text-white">
                    {tab.badge}
                  </span>
                )}
                {tab.label}
              </button>
            );
          })}
        </nav>
      )}

      <PatientProfileModal
        open={profileOpen}
        user={authenticatedUser}
        hospitals={hospitals}
        onClose={() => setProfileOpen(false)}
        onSaved={(updated) => {
          setAuthenticatedUser(updated);
          const session = getAuthSession();
          setAuthSession({ user: updated, doctor: session?.doctor });
          if (updated.is_senior) {
            setSeniorMode(true);
            setVoiceOpen(true);
            setActiveTab("intake");
            setChatMode("pre");
          } else if (seniorMode) {
            setSeniorMode(false);
            setVoiceOpen(false);
          }
          if (updated.preferred_hospital_id) {
            const pref = hospitals.find((h) => h.id === updated.preferred_hospital_id);
            if (pref) {
              setHospitalBrandState(pref);
              setHospitalBrand(pref);
            }
          }
        }}
      />

      <PatientOnboardingModal
        open={onboardingOpen}
        user={authenticatedUser}
        hospitals={hospitals}
        onComplete={(updated, chosenHospital) => {
          setAuthenticatedUser(updated);
          const session = getAuthSession();
          setAuthSession({ user: updated, doctor: session?.doctor });
          if (chosenHospital) {
            setHospitalBrandState(chosenHospital);
            setHospitalBrand(chosenHospital);
          }
          clearOnboardingPending(authenticatedUser.id);
          setOnboardingOpen(false);
          if (isTourPending(authenticatedUser.id)) {
            setTourOpen(true);
          }
        }}
        onSkip={() => {
          clearOnboardingPending(authenticatedUser.id);
          setOnboardingOpen(false);
          if (isTourPending(authenticatedUser.id)) {
            setTourOpen(true);
          }
        }}
      />

      {activeDoctor && (
        <ShareRecordModal
          open={shareOpen}
          patientId={authenticatedUser.id}
          patientName={authenticatedUser.full_name}
          doctors={doctors}
          initialSourceDoctorId={activeDoctor.id}
          accent="patient"
          onClose={() => setShareOpen(false)}
          onShared={(_, targetDoctorId) => {
            setLedgerDoctorIds((prev) =>
              prev.includes(targetDoctorId) ? prev : [...prev, targetDoctorId]
            );
          }}
        />
      )}

      {tourOpen && (
        <FirstTimeTourModal
          role="Patient"
          userName={authenticatedUser.full_name}
          hospitalName={brandHospitalName}
          onFinish={() => {
            clearTourPending(authenticatedUser.id);
            setTourOpen(false);
          }}
        />
      )}
    </div>
  );
}

export default function PatientPortalPage() {
  return (
    <Suspense
      fallback={
        <div className="theme-patient flex min-h-screen items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#15803D]" />
        </div>
      }
    >
      <PatientLanguageProvider>
        <PatientPortalContent />
      </PatientLanguageProvider>
    </Suspense>
  );
}
