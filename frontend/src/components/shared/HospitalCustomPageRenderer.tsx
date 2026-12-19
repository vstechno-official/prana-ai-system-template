"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import DOMPurify from "dompurify";
import { api } from "@/lib/api";
import { buildGoogleCalendarUrl, downloadAppointmentIcs } from "@/lib/calendar";
import { formatExperienceLabel } from "@/lib/clinicalOptions";
import { getStoredPatientLanguage } from "@/lib/patientLanguage";
import { setAuthSession, setHospitalBrand } from "@/lib/session";
import type { AppointmentRecord, DoctorProfile, HospitalProfile } from "@/lib/types";
import { ReviewsSection } from "@/components/shared/ReviewsSection";
import { StarRating } from "@/components/shared/StarRating";

function parseFeeNumber(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, "");
  const m = cleaned.match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function formatSlot(dateStr: string, timeStr: string): string {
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

interface HospitalLiveBookingWidgetProps {
  hospital: HospitalProfile;
  doctors: DoctorProfile[];
  previewMode?: boolean;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function HospitalLiveBookingWidget({
  hospital,
  doctors,
  previewMode = false,
}: HospitalLiveBookingWidgetProps) {
  const paymentOptions =
    hospital.payment_options && hospital.payment_options.length > 0
      ? hospital.payment_options
      : ["UPI", "Card", "Cash at Desk"];

  const [doctorId, setDoctorId] = useState(doctors[0]?.id || "");
  const [patientName, setPatientName] = useState("");
  const [patientEmail, setPatientEmail] = useState("");
  const [patientAge, setPatientAge] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [dateStr, setDateStr] = useState(getLocalTodayIso);
  const [timeStr, setTimeStr] = useState("10:30");
  const [reason, setReason] = useState("Consultation");
  const [paymentMethod, setPaymentMethod] = useState(paymentOptions[0] || "UPI");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<AppointmentRecord | null>(null);

  const regNum = parseFeeNumber(hospital.registration_fee);
  const conNum = parseFeeNumber(hospital.consultation_fee);
  const totalNum = regNum !== null || conNum !== null ? (regNum || 0) + (conNum || 0) : null;

  async function handleBook(e: React.FormEvent) {
    e.preventDefault();
    if (previewMode) {
      setError("Live booking is disabled in admin preview. Open the Public Page to book.");
      return;
    }
    const resolvedDocId = doctorId || doctors[0]?.id;
    if (!resolvedDocId) {
      setError("No doctor is available on this hospital roster yet.");
      return;
    }
    if (!patientName.trim() || !patientEmail.trim()) {
      setError("Enter your name and email to book.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const profiles = await api.getProfiles();
      const emailLower = patientEmail.trim().toLowerCase();
      let patient = profiles.patients.find((p) => p.email.toLowerCase() === emailLower);
      if (!patient) {
        const parsedAge = Number(patientAge.trim());
        if (!patientAge.trim() || !Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
          setError("Enter a valid age (1–120) to register and book.");
          setBusy(false);
          return;
        }
        const reg = await api.registerUser({
          role: "Patient",
          full_name: patientName.trim(),
          email: patientEmail.trim(),
          password: "prana123",
          phone: patientPhone.trim() || undefined,
          age: parsedAge,
        });
        patient = reg.user;
        setAuthSession(reg);
      } else {
        setAuthSession({ user: patient });
      }
      setHospitalBrand(hospital);

      const appt = await api.bookAppointment({
        patient_id: patient.id,
        doctor_id: resolvedDocId,
        hospital_id: hospital.id,
        scheduled_for: formatSlot(dateStr, timeStr),
        reason: `${reason.trim() || "Consultation"} [Payment: ${paymentMethod}]`,
        language: getStoredPatientLanguage(),
      });
      setBooked(appt);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not complete booking.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="border border-[#1E3A5F] bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <h2 className="font-title text-xl text-[#111827]">Book Consultation &amp; Fees</h2>
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          {hospital.registration_fee ? (
            <span className="border border-[#D6D3CB] bg-[#F4F3EF] px-2.5 py-1 text-[#1C1B19]">
              Registration: {hospital.registration_fee}
            </span>
          ) : null}
          {hospital.consultation_fee ? (
            <span className="border border-[#D6D3CB] bg-[#F4F3EF] px-2.5 py-1 text-[#1C1B19]">
              Consultation: {hospital.consultation_fee}
            </span>
          ) : null}
          {totalNum !== null ? (
            <span className="border border-[#1E3A5F] bg-[#EFF4FF] px-2.5 py-1 text-[#1E3A5F]">
              Total Payable: Rs {totalNum}
            </span>
          ) : null}
        </div>
      </div>

      {booked ? (
        <div className="border border-emerald-300 bg-emerald-50 p-4 space-y-3 text-sm text-emerald-950">
          <div className="font-bold">
            Appointment confirmed for {booked.scheduled_for} with {booked.doctor_name}.
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/patient?patientId=${encodeURIComponent(booked.patient_id)}`}
              className="bg-[#0F5C52] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#0A423B]"
            >
              Start Pre-Visit AI Chat
            </Link>
            <a
              href={buildGoogleCalendarUrl(booked)}
              target="_blank"
              rel="noreferrer"
              className="border border-[#1C1B19] bg-white px-3 py-2 text-xs font-bold text-[#1C1B19]"
            >
              Google Calendar
            </a>
            <button
              type="button"
              onClick={() => downloadAppointmentIcs(booked)}
              className="border border-[#1C1B19] bg-white px-3 py-2 text-xs font-bold text-[#1C1B19]"
            >
              Save .ICS
            </button>
            <button
              type="button"
              onClick={() => setBooked(null)}
              className="px-2 py-2 text-xs font-bold underline"
            >
              Book another
            </button>
          </div>
        </div>
      ) : doctors.length === 0 ? (
        <p className="text-sm text-[#52504B]">No doctors on roster yet for online booking.</p>
      ) : (
        <form onSubmit={handleBook} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">Doctor</label>
            <select
              value={doctorId || doctors[0]?.id || ""}
              onChange={(e) => setDoctorId(e.target.value)}
              className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#1C1B19]"
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name} — {d.specialization}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-4">
            <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
              Patient Name *
            </label>
            <input
              required
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="Full Name"
              className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#1C1B19]"
            />
          </div>

          <div className="sm:col-span-4">
            <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
              Email *
            </label>
            <input
              type="email"
              required
              value={patientEmail}
              onChange={(e) => setPatientEmail(e.target.value)}
              placeholder="patient@example.com"
              className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#1C1B19]"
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
              value={patientAge}
              onChange={(e) => setPatientAge(e.target.value)}
              placeholder="38"
              className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#1C1B19]"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">Phone</label>
            <input
              value={patientPhone}
              onChange={(e) => setPatientPhone(e.target.value)}
              placeholder="+91..."
              className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#1C1B19]"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">Date</label>
            <input
              type="date"
              required
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#1C1B19]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">Time</label>
            <input
              type="time"
              required
              value={timeStr}
              onChange={(e) => setTimeStr(e.target.value)}
              className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#1C1B19]"
            />
          </div>

          <div className="sm:col-span-4">
            <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
              Reason
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Consultation"
              className="w-full border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#1C1B19]"
            />
          </div>

          <div className="sm:col-span-8">
            <label className="mb-1 block text-xs font-bold uppercase text-[#52504B]">
              Payment Option
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {paymentOptions.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setPaymentMethod(opt)}
                  className={`border px-3 py-1.5 text-xs font-bold ${
                    paymentMethod === opt
                      ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                      : "border-[#D6D3CB] bg-[#FAF9F6] text-[#1C1B19]"
                  }`}
                >
                  {opt}
                </button>
              ))}
              {paymentMethod.toUpperCase() === "UPI" && hospital.upi_id ? (
                <span className="border border-[#D6D3CB] bg-[#F4F3EF] px-2.5 py-1.5 font-mono-hash text-xs text-[#1C1B19]">
                  UPI ID: {hospital.upi_id}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex items-end sm:col-span-4">
            <button
              type="submit"
              disabled={busy}
              className="w-full bg-[#1E3A5F] px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#162C48] disabled:opacity-50"
            >
              {busy ? "Booking..." : "Confirm Booking"}
            </button>
          </div>

          {error ? (
            <div className="sm:col-span-12 border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
              {error}
            </div>
          ) : null}
        </form>
      )}
    </section>
  );
}

interface HospitalCustomPageRendererProps {
  hospital: HospitalProfile;
  doctors: DoctorProfile[];
  html: string;
  previewMode?: boolean;
}

const TOKEN_SPLIT_RE = /(\{\{prana:(?:booking|doctors|intake|notices|capabilities|certificates|map|reviews)\}\})/gi;

export function HospitalCustomPageRenderer({
  hospital,
  doctors,
  html,
  previewMode = false,
}: HospitalCustomPageRendererProps) {
  const segments = useMemo(() => {
    const rawParts = (html || "").split(TOKEN_SPLIT_RE);
    return rawParts.map((part) => {
      const m = part.match(/^\{\{prana:(booking|doctors|intake|notices|capabilities|certificates|map|reviews)\}\}$/i);
      if (m) {
        return { kind: "widget" as const, widget: m[1].toLowerCase() };
      }
      const stripped = part
        .replace(/<(script|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
        .replace(/<(script|iframe|object|embed)\b[^>]*\/?>/gi, "")
        .replace(/\son[a-z]+\s*=\s*(?:(['"])[\s\S]*?\1|[^\s>]+)/gi, "")
        .replace(/((?:href|src)\s*=\s*['"]?)\s*javascript:[^'"\s>]*/gi, "$1#");
      const safe =
        typeof window !== "undefined"
          ? DOMPurify.sanitize(stripped, {
              ADD_TAGS: ["style"],
              ADD_ATTR: ["target"],
              FORBID_TAGS: ["script", "iframe", "object", "embed"],
            })
          : stripped;
      return { kind: "html" as const, content: safe };
    });
  }, [html]);

  function renderWidget(name: string, key: string) {
    if (name === "booking") {
      return (
        <div key={key} className="my-4">
          <HospitalLiveBookingWidget
            hospital={hospital}
            doctors={doctors}
            previewMode={previewMode}
          />
        </div>
      );
    }

    if (name === "intake") {
      return (
        <section
          key={key}
          className="my-4 flex flex-wrap items-center justify-between gap-3 border border-[#0F5C52] bg-[#EEF5F2] p-4"
        >
          <div>
            <div className="font-title text-lg text-[#0A423B]">
              Prana AI Pre-Visit &amp; Post-Care Integration
            </div>
            <div className="text-xs text-[#1C1B19]">
              Patients can start symptom intake and upload lab PDFs directly before seeing a doctor at{" "}
              {hospital.name}.
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/patient"
              className="bg-[#0F5C52] px-4 py-2 text-xs font-bold uppercase text-white hover:bg-[#0A423B]"
            >
              Open Patient Portal
            </Link>
            <Link
              href="/doctor"
              className="border border-[#1E3A5F] bg-white px-4 py-2 text-xs font-bold uppercase text-[#1E3A5F] hover:bg-[#EFF4FF]"
            >
              Doctor Workspace
            </Link>
          </div>
        </section>
      );
    }

    if (name === "doctors") {
      return (
        <section key={key} className="my-4 border border-[#D6D3CB] bg-white p-5 space-y-3">
          <h2 className="font-title text-xl text-[#1C1B19]">Doctors ({doctors.length})</h2>
          {doctors.length === 0 ? (
            <p className="text-sm text-[#52504B]">No doctors listed on this hospital yet.</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {doctors.map((doc) => {
                const expLabel = formatExperienceLabel(doc.practice_start_year, doc.experience_years);
                return (
                <div key={doc.id} className="border border-[#D6D3CB] bg-[#FAF9F6] p-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/doctor/${encodeURIComponent(doc.id)}`}
                        className="font-bold text-[#1C1B19] hover:text-[#1E3A5F] hover:underline"
                      >
                        {doc.full_name}
                      </Link>
                      <StarRating
                        averageRating={doc.average_rating}
                        reviewCount={doc.review_count}
                      />
                    </div>
                    <Link
                      href={`/doctor/${encodeURIComponent(doc.id)}`}
                      className="border border-[#1E3A5F] bg-white px-2 py-0.5 text-[11px] font-bold uppercase text-[#1E3A5F] hover:bg-[#EFF4FF]"
                    >
                      View Profile
                    </Link>
                  </div>
                  <div className="text-xs font-semibold text-[#1E3A5F]">
                    {doc.specialization}
                    {expLabel ? ` · ${expLabel}` : ""}
                    {doc.languages?.length ? ` · ${doc.languages.join(", ")}` : ""}
                  </div>
                  {(doc.doctor_types?.length || doc.skills?.length) ? (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {(doc.doctor_types || []).map((dt) => (
                        <span
                          key={dt}
                          className="border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-900"
                        >
                          {dt}
                        </span>
                      ))}
                      {(doc.skills || []).map((sk) => (
                        <span
                          key={sk}
                          className="border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900"
                        >
                          {sk}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                );
              })}
            </div>
          )}
        </section>
      );
    }

    if (name === "notices") {
      if (!hospital.notices?.length) return null;
      return (
        <section key={key} className="my-4 border border-[#D6D3CB] bg-white p-5 space-y-2">
          <h2 className="font-title text-xl text-[#1C1B19]">Notices</h2>
          <ul className="list-disc pl-5 text-sm text-[#1C1B19] space-y-1">
            {hospital.notices.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      );
    }

    if (name === "capabilities") {
      const types = hospital.doctor_types || [];
      const skills = hospital.skills || [];
      if (!types.length && !skills.length) return null;
      return (
        <section key={key} className="my-4 border border-[#D6D3CB] bg-white p-5 space-y-3">
          <h2 className="font-title text-xl text-[#1C1B19]">Specialties &amp; Capabilities</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {types.length > 0 && (
              <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-3 space-y-2">
                <div className="text-xs font-bold uppercase text-[#52504B]">Doctor Types</div>
                <div className="flex flex-wrap gap-1.5">
                  {types.map((t) => (
                    <span
                      key={t}
                      className="border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-900"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {skills.length > 0 && (
              <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-3 space-y-2">
                <div className="text-xs font-bold uppercase text-[#52504B]">Clinical Skills</div>
                <div className="flex flex-wrap gap-1.5">
                  {skills.map((s) => (
                    <span
                      key={s}
                      className="border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      );
    }

    if (name === "certificates") {
      const certs = hospital.certificates || [];
      if (!certs.length) return null;
      return (
        <section key={key} className="my-4 border border-[#D6D3CB] bg-white p-5 space-y-2">
          <h2 className="font-title text-xl text-[#1C1B19]">Accreditations &amp; Certificates</h2>
          <div className="divide-y divide-[#E9E7E0] border border-[#D6D3CB]">
            {certs.map((cert) => (
              <div key={cert.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <div>
                  <span className="font-bold">{cert.title}</span>
                  <span className="ml-2 text-xs text-[#52504B]">
                    {[cert.issuer, cert.issued_year].filter(Boolean).join(" · ") || cert.filename}
                  </span>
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
      );
    }

    if (name === "map") {
      if (!hospital.address) return null;
      const mapSrc = `https://maps.google.com/maps?q=${encodeURIComponent(hospital.address)}&output=embed`;
      return (
        <section key={key} className="my-4 border border-[#D6D3CB] bg-white p-5 space-y-2">
          <h2 className="font-title text-xl text-[#1C1B19]">Location</h2>
          <iframe
            className="h-64 w-full border border-[#1C1B19]"
            title={`Map of ${hospital.name}`}
            src={mapSrc}
          />
        </section>
      );
    }

    if (name === "reviews") {
      return (
        <div key={key} className="my-4">
          <ReviewsSection
            targetType="hospital"
            targetId={hospital.id}
            targetName={hospital.name}
          />
        </div>
      );
    }

    return null;
  }

  return (
    <div className="hosp-custom-canvas">
      {segments.map((seg, idx) =>
        seg.kind === "widget" ? (
          renderWidget(seg.widget, `w-${idx}`)
        ) : (
          <div key={`h-${idx}`} dangerouslySetInnerHTML={{ __html: seg.content }} />
        )
      )}
    </div>
  );
}
