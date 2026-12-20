"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Building2, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { buildGoogleCalendarUrl, downloadAppointmentIcs } from "@/lib/calendar";
import { formatExperienceLabel } from "@/lib/clinicalOptions";
import { getStoredPatientLanguage } from "@/lib/patientLanguage";
import { getAuthSession, setAuthSession, setHospitalBrand } from "@/lib/session";
import type { AppointmentRecord, DoctorProfile, HospitalProfile, UserProfile } from "@/lib/types";
import { StarRating } from "@/components/shared/StarRating";
import { ReviewsSection } from "@/components/shared/ReviewsSection";

const TIME_SLOTS = [
  "09:00 AM",
  "10:30 AM",
  "12:00 PM",
  "02:30 PM",
  "04:00 PM",
  "05:30 PM",
];

function getTodayDateString(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getDefaultDateString(): string {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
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

export default function DoctorPublicProfilePage() {
  const params = useParams<{ id: string }>();
  const doctorId = decodeURIComponent(params.id || "");

  const [doctor, setDoctor] = useState<DoctorProfile | null>(null);
  const [hospital, setHospital] = useState<HospitalProfile | null>(null);
  const [sessionUser, setSessionUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [patientName, setPatientName] = useState("");
  const [patientEmail, setPatientEmail] = useState("");
  const [patientAge, setPatientAge] = useState("");
  const [selectedDate, setSelectedDate] = useState<string>(getDefaultDateString);
  const [selectedTime, setSelectedTime] = useState<string>("10:30 AM");
  const [reason, setReason] = useState("Consultation");
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookedAppt, setBookedAppt] = useState<AppointmentRecord | null>(null);
  const [ratingSummary, setRatingSummary] = useState<{ avg: number | null; count: number } | null>(
    null
  );

  useEffect(() => {
    const session = getAuthSession();
    if (session?.user?.role === "Patient") {
      setSessionUser(session.user);
    }
  }, []);

  useEffect(() => {
    if (!doctorId) return;
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([api.getDoctor(doctorId), api.getProfiles().catch(() => null)])
      .then(([doc, profiles]) => {
        if (!active) return;
        setDoctor(doc);
        if (profiles && doc.hospital_id) {
          const matchedHosp = profiles.hospitals.find((h) => h.id === doc.hospital_id) || null;
          setHospital(matchedHosp);
          if (matchedHosp?.payment_options?.length) {
            setPaymentMethod(matchedHosp.payment_options[0]);
          }
        }
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Doctor profile not found.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [doctorId]);

  async function handleBook(e: React.FormEvent) {
    e.preventDefault();
    if (!doctor) return;
    setBookingError(null);
    setBookingBusy(true);

    try {
      let patient = sessionUser;
      if (!patient) {
        if (!patientName.trim() || !patientEmail.trim()) {
          setBookingError("Enter your name and email to book.");
          setBookingBusy(false);
          return;
        }
        const profiles = await api.getProfiles();
        const emailLower = patientEmail.trim().toLowerCase();
        patient = profiles.patients.find((p) => p.email.toLowerCase() === emailLower) || null;
        if (!patient) {
          const parsedAge = Number(patientAge.trim());
          if (!patientAge.trim() || !Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
            setBookingError("Enter a valid age (1–120) to register and book.");
            setBookingBusy(false);
            return;
          }
          const reg = await api.registerUser({
            role: "Patient",
            full_name: patientName.trim(),
            email: patientEmail.trim(),
            password: "prana123",
            age: parsedAge,
          });
          patient = reg.user;
          setAuthSession(reg);
        } else {
          setAuthSession({ user: patient });
        }
        setSessionUser(patient);
      }

      if (hospital) {
        setHospitalBrand(hospital);
      }

      const slot = `${selectedDate || getDefaultDateString()} ${selectedTime}`;
      const appt = await api.bookAppointment({
        patient_id: patient.id,
        doctor_id: doctor.id,
        hospital_id: doctor.hospital_id || undefined,
        scheduled_for: slot,
        reason: `${reason.trim() || "Consultation"} [Payment: ${paymentMethod}]`,
        language: getStoredPatientLanguage(),
      });
      setBookedAppt(appt);
    } catch (err: unknown) {
      setBookingError(err instanceof Error ? err.message : "Could not schedule appointment.");
    } finally {
      setBookingBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F4F3EF] text-[#1C1B19]">
        <div className="flex items-center gap-3 border border-[#D6D3CB] bg-white px-6 py-4">
          <Loader2 className="h-5 w-5 animate-spin text-[#0F5C52]" />
          <span className="font-bold">Loading doctor profile...</span>
        </div>
      </main>
    );
  }

  if (error || !doctor) {
    return (
      <main className="min-h-screen bg-[#F4F3EF] p-8 text-[#1C1B19]">
        <div className="mx-auto max-w-xl border border-[#D6D3CB] bg-white p-6 space-y-4">
          <p className="font-bold text-rose-800">{error || "Doctor not found."}</p>
          <Link
            href="/patient"
            className="inline-block border border-[#1C1B19] bg-white px-4 py-2 text-xs font-bold uppercase"
          >
            Back to Patient Portal
          </Link>
        </div>
      </main>
    );
  }

  const practiceName = hospital?.name || doctor.hospital_name || "Clinical Practice";
  const paymentOptions =
    hospital?.payment_options && hospital.payment_options.length > 0
      ? hospital.payment_options
      : ["UPI", "Card", "Cash at Desk"];
  const docTypes = doctor.doctor_types || [];
  const docSkills = doctor.skills || [];
  const certificates = doctor.certificates || [];
  const associations = doctor.hospital_associations || [];
  const expLabel = formatExperienceLabel(doctor.practice_start_year, doctor.experience_years);
  const displayAvg = ratingSummary ? ratingSummary.avg : doctor.average_rating;
  const displayCount = ratingSummary ? ratingSummary.count : doctor.review_count || 0;

  const commTone = doctor.persona?.communication_tone || doctor.communication_style;
  const diagFocus = doctor.persona?.diagnostic_focus;
  const treatPhilosophy = doctor.persona?.treatment_philosophy;
  const idealProfiles = doctor.persona?.ideal_patient_profiles || [];
  const hasApproach = Boolean(commTone || diagFocus || treatPhilosophy || idealProfiles.length > 0);

  return (
    <div className="min-h-screen bg-[#F4F3EF] pb-14 text-[#1C1B19]">
      {/* Single-line Institutional Header */}
      <header className="sticky top-0 z-30 border-b border-[#D6D3CB] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/patient"
              aria-label="Back to Patient Portal"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center border border-[#D6D3CB] bg-white text-[#1C1B19] hover:border-[#0F5C52] hover:text-[#0F5C52]"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <img src="/prana-mark.svg" alt="" width={26} height={26} className="h-6 w-6 shrink-0" />
            <span className="font-title truncate text-lg text-[#1C1B19] sm:text-xl">
              {`PRANA AI × ${practiceName}`}
            </span>
            {hospital?.logo_url ? (
              <img
                src={hospital.logo_url}
                alt={`${practiceName} logo`}
                className="h-7 w-auto max-w-[64px] shrink-0 object-contain"
              />
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hospital?.slug ? (
              <Link
                href={`/${hospital.slug}`}
                className="border border-[#1E3A5F] bg-white px-3 py-1.5 text-xs font-bold uppercase text-[#1E3A5F] hover:bg-[#EFF4FF]"
              >
                Hospital Page
              </Link>
            ) : null}
            <Link
              href={`/patient?doctorId=${encodeURIComponent(doctor.id)}`}
              className="bg-[#0F5C52] px-3.5 py-1.5 text-xs font-bold uppercase text-white hover:bg-[#0A423B]"
            >
              Open Chat
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl grid-cols-1 gap-6 px-4 pt-8 sm:px-6 lg:grid-cols-12">
        {/* Left Column: Doctor Profile */}
        <div className="space-y-5 lg:col-span-7">
          <section className="border border-[#D6D3CB] border-t-4 border-t-[#0F5C52] bg-white p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-[#0F5C52]">
                {doctor.specialization}
                {expLabel ? ` · ${expLabel}` : ""}
              </div>
              <StarRating averageRating={displayAvg} reviewCount={displayCount} size="md" />
            </div>
            <h1 className="font-title text-3xl text-[#111827] sm:text-4xl">{doctor.full_name}</h1>
            <div className="text-sm font-semibold text-[#52504B]">
              {doctor.hospital_name || "Independent Practice"}
              {doctor.hospital_city ? ` · ${doctor.hospital_city}` : ""}
            </div>
            <div className="text-xs font-bold text-[#1C1B19]">
              Languages: {doctor.languages.join(", ") || "English"}
            </div>
            {doctor.bio ? (
              <p className="border-t border-[#E9E7E0] pt-3 text-sm leading-relaxed text-[#374151]">
                {doctor.bio}
              </p>
            ) : null}
          </section>

          {(docTypes.length > 0 || docSkills.length > 0) && (
            <section className="border border-[#D6D3CB] bg-white p-6 space-y-4">
              <h2 className="font-title text-xl text-[#111827]">Specialties &amp; Clinical Skills</h2>
              {docTypes.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold uppercase text-[#52504B]">Practice Roles</div>
                  <div className="flex flex-wrap gap-1.5">
                    {docTypes.map((dt) => (
                      <span
                        key={dt}
                        className="border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1 text-xs font-bold text-[#1E3A5F]"
                      >
                        {dt}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {docSkills.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold uppercase text-[#52504B]">Clinical Focus</div>
                  <div className="flex flex-wrap gap-1.5">
                    {docSkills.map((sk) => (
                      <span
                        key={sk}
                        className="border border-[#CEDFD1] bg-[#EEF5F2] px-2.5 py-1 text-xs font-bold text-[#0F5C52]"
                      >
                        {sk}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {hasApproach && (
            <section className="border border-[#D6D3CB] bg-white p-6 space-y-3">
              <h2 className="font-title text-xl text-[#111827]">Clinical Approach</h2>
              {commTone ? (
                <div>
                  <div className="text-xs font-bold uppercase text-[#52504B]">
                    Communication Style
                  </div>
                  <p className="mt-0.5 text-sm text-[#1C1B19]">{commTone}</p>
                </div>
              ) : null}
              {diagFocus ? (
                <div>
                  <div className="text-xs font-bold uppercase text-[#52504B]">Diagnostic Focus</div>
                  <p className="mt-0.5 text-sm text-[#1C1B19]">{diagFocus}</p>
                </div>
              ) : null}
              {treatPhilosophy ? (
                <div>
                  <div className="text-xs font-bold uppercase text-[#52504B]">
                    Treatment Philosophy
                  </div>
                  <p className="mt-0.5 text-sm text-[#1C1B19]">{treatPhilosophy}</p>
                </div>
              ) : null}
              {idealProfiles.length > 0 && (
                <div>
                  <div className="text-xs font-bold uppercase text-[#52504B]">
                    Typical Consultations
                  </div>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-[#1C1B19]">
                    {idealProfiles.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {associations.length > 0 && (
            <section className="border border-[#D6D3CB] bg-white p-6 space-y-3">
              <h2 className="font-title text-xl text-[#111827]">
                Hospital Associations (Current &amp; Past)
              </h2>
              <div className="divide-y divide-[#E9E7E0] border border-[#D6D3CB]">
                {associations.map((assoc, idx) => (
                  <div
                    key={`${assoc.hospital_name}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div className="flex items-start gap-2.5">
                      <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A5F]" />
                      <div>
                        <div className="font-bold text-[#1C1B19]">
                          {assoc.hospital_name}
                          {assoc.city ? (
                            <span className="font-normal text-[#52504B]"> · {assoc.city}</span>
                          ) : null}
                        </div>
                        {assoc.role ? (
                          <div className="text-xs text-[#52504B]">{assoc.role}</div>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#52504B]">
                      {assoc.start_year ? (
                        <span>
                          {assoc.start_year} –{" "}
                          {assoc.is_current ? "Present" : assoc.end_year || "Past"}
                        </span>
                      ) : null}
                      {assoc.is_current && (
                        <span className="border border-[#CEDFD1] bg-[#EEF5F2] px-2 py-0.5 text-[11px] font-bold uppercase text-[#0F5C52]">
                          Current
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {certificates.length > 0 && (
            <section className="border border-[#D6D3CB] bg-white p-6 space-y-3">
              <h2 className="font-title text-xl text-[#111827]">Credentials &amp; Certificates</h2>
              <div className="divide-y divide-[#E9E7E0] border border-[#D6D3CB]">
                {certificates.map((cert) => (
                  <div
                    key={cert.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
                  >
                    <div>
                      <div className="font-bold">{cert.title}</div>
                      <div className="text-xs text-[#52504B]">
                        {[cert.issuer, cert.issued_year].filter(Boolean).join(" · ") || cert.filename}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => openDataUrlInNewTab(cert.data_url, cert.mime_type)}
                        className="border border-[#1C1B19] bg-white px-2.5 py-1 text-xs font-bold"
                      >
                        View
                      </button>
                      <a
                        href={cert.data_url}
                        download={cert.filename}
                        className="border border-[#1C1B19] bg-white px-2.5 py-1 text-xs font-bold text-[#1C1B19]"
                      >
                        Download
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <ReviewsSection
            targetType="doctor"
            targetId={doctor.id}
            targetName={doctor.full_name}
            onSummaryChange={(avg, count) => setRatingSummary({ avg, count })}
          />
        </div>

        {/* Right Column: Booking & Pre-Visit Chat */}
        <div className="lg:col-span-5">
          <div className="sticky top-20 space-y-4">
            <section className="border border-[#1C1B19] bg-white p-6 space-y-4">
              <div className="border-b border-[#E9E7E0] pb-3">
                <h2 className="font-title text-2xl text-[#111827]">Book Appointment</h2>
                {(hospital?.registration_fee || hospital?.consultation_fee) && (
                  <div className="mt-2 flex flex-wrap gap-2 text-xs font-bold">
                    {hospital.registration_fee ? (
                      <span className="border border-[#D6D3CB] bg-[#F4F3EF] px-2.5 py-1">
                        Registration: {hospital.registration_fee}
                      </span>
                    ) : null}
                    {hospital.consultation_fee ? (
                      <span className="border border-[#D6D3CB] bg-[#F4F3EF] px-2.5 py-1">
                        Consultation: {hospital.consultation_fee}
                      </span>
                    ) : null}
                  </div>
                )}
              </div>

              {bookedAppt ? (
                <div className="border border-emerald-300 bg-emerald-50 p-4 space-y-3 text-sm text-emerald-950">
                  <div className="font-bold">
                    Confirmed for {bookedAppt.scheduled_for} with {doctor.full_name}.
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/patient?doctorId=${encodeURIComponent(doctor.id)}`}
                      className="bg-[#0F5C52] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#0A423B]"
                    >
                      Open Pre-Visit Chat
                    </Link>
                    <a
                      href={buildGoogleCalendarUrl(bookedAppt)}
                      target="_blank"
                      rel="noreferrer"
                      className="border border-[#1C1B19] bg-white px-3 py-2 text-xs font-bold text-[#1C1B19]"
                    >
                      Google Calendar
                    </a>
                    <button
                      type="button"
                      onClick={() => downloadAppointmentIcs(bookedAppt)}
                      className="border border-[#1C1B19] bg-white px-3 py-2 text-xs font-bold text-[#1C1B19]"
                    >
                      Save .ICS
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleBook} className="space-y-3.5">
                  {sessionUser ? (
                    <div className="border border-[#CEDFD1] bg-[#EEF5F2] px-3 py-2 text-xs font-bold text-[#0F5C52]">
                      Booking as {sessionUser.full_name} ({sessionUser.email})
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5">
                      <div>
                        <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                          Your Name *
                        </label>
                        <input
                          required
                          value={patientName}
                          onChange={(e) => setPatientName(e.target.value)}
                          placeholder="Full Name"
                          className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                          Email *
                        </label>
                        <input
                          type="email"
                          required
                          value={patientEmail}
                          onChange={(e) => setPatientEmail(e.target.value)}
                          placeholder="patient@example.com"
                          className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                          Age (Years) *
                        </label>
                        <input
                          type="number"
                          required
                          min={1}
                          max={120}
                          value={patientAge}
                          onChange={(e) => setPatientAge(e.target.value)}
                          placeholder="e.g. 38"
                          className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Date
                    </label>
                    <input
                      type="date"
                      required
                      value={selectedDate}
                      min={getTodayDateString()}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Time Slot
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {TIME_SLOTS.map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setSelectedTime(slot)}
                          className={`border px-2 py-2 text-xs font-bold ${
                            selectedTime === slot
                              ? "border-[#0F5C52] bg-[#0F5C52] text-white"
                              : "border-[#D6D3CB] bg-[#FAF9F6] text-[#1C1B19] hover:border-[#0F5C52]"
                          }`}
                        >
                          {slot}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Reason for Visit
                    </label>
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Consultation"
                      className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
                      Payment Option
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {paymentOptions.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setPaymentMethod(opt)}
                          className={`border px-2.5 py-1.5 text-xs font-bold ${
                            paymentMethod === opt
                              ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                              : "border-[#D6D3CB] bg-[#FAF9F6] text-[#1C1B19]"
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                    {paymentMethod.toUpperCase() === "UPI" && hospital?.upi_id ? (
                      <div className="mt-1.5 font-mono-hash text-xs text-[#52504B]">
                        UPI ID: {hospital.upi_id}
                      </div>
                    ) : null}
                  </div>

                  {bookingError ? (
                    <div className="border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
                      {bookingError}
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    disabled={bookingBusy}
                    className="w-full bg-[#0F5C52] px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#0A423B] disabled:opacity-50"
                  >
                    {bookingBusy ? "Booking..." : `Book ${selectedDate} · ${selectedTime}`}
                  </button>
                </form>
              )}

              <div className="border-t border-[#E9E7E0] pt-3">
                <Link
                  href={`/patient?doctorId=${encodeURIComponent(doctor.id)}`}
                  className="block w-full border border-[#1C1B19] bg-white px-4 py-2 text-center text-xs font-bold uppercase tracking-wide text-[#1C1B19] hover:bg-[#F4F3EF]"
                >
                  Open Pre-Visit Chat with {doctor.full_name}
                </Link>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
