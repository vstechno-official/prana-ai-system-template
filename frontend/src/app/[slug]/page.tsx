"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatExperienceLabel } from "@/lib/clinicalOptions";
import {
  HospitalCustomPageRenderer,
  HospitalLiveBookingWidget,
} from "@/components/shared/HospitalCustomPageRenderer";
import { ReviewsSection } from "@/components/shared/ReviewsSection";
import { StarRating } from "@/components/shared/StarRating";
import type { DoctorProfile, HospitalProfile } from "@/lib/types";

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

export default function HospitalPublicPage() {
  const params = useParams<{ slug: string }>();
  const slug = decodeURIComponent(params.slug || "");
  const [hospital, setHospital] = useState<HospitalProfile | null>(null);
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [ratingSummary, setRatingSummary] = useState<{ avg: number | null; count: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    api
      .hospitalBySlug(slug)
      .then(async (found) => {
        setHospital(found);
        const list = await api.listDoctors(found.id);
        setDoctors(list);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Hospital page not found");
      });
  }, [slug]);

  if (error) {
    return (
      <main className="min-h-screen bg-[#F4F3EF] p-8 text-[#1C1B19]">
        <p className="mb-3 font-bold text-rose-800">{error}</p>
        <Link href="/gateway" className="border border-[#1C1B19] bg-white px-4 py-2 text-xs font-bold">
          Back
        </Link>
      </main>
    );
  }

  if (!hospital) {
    return (
      <main className="min-h-screen bg-[#F4F3EF] p-8 text-[#1C1B19]">
        <p className="text-sm font-semibold">Loading hospital page...</p>
      </main>
    );
  }

  const mapSrc = hospital.address
    ? `https://maps.google.com/maps?q=${encodeURIComponent(hospital.address)}&output=embed`
    : "";
  const doctorTypes = hospital.doctor_types || [];
  const skills = hospital.skills || [];
  const certificates = hospital.certificates || [];
  const paymentOptions = hospital.payment_options || [];
  const displayAvg = ratingSummary ? ratingSummary.avg : hospital.average_rating;
  const displayCount = ratingSummary ? ratingSummary.count : hospital.review_count || 0;

  return (
    <main className="min-h-screen bg-[#F4F3EF] pb-14 text-[#1C1B19]">
      <header className="sticky top-0 z-30 border-b border-[#1C1B19] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/gateway"
              className="inline-flex min-w-0 items-center gap-2.5 text-[#1C1B19] no-underline"
            >
              <img src="/prana-mark.svg" alt="" width={28} height={28} className="h-7 w-7 shrink-0" />
              <span className="font-title truncate text-lg sm:text-xl">
                {`PRANA AI × ${hospital.name}`}
              </span>
            </Link>
            {hospital.logo_url ? (
              <img
                src={hospital.logo_url}
                alt={`${hospital.name} logo`}
                className="h-8 w-auto max-w-[72px] shrink-0 object-contain"
              />
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/patient"
              className="bg-[#0F5C52] px-3.5 py-1.5 text-xs font-bold uppercase text-white hover:bg-[#0A423B]"
            >
              Patient Portal
            </Link>
          </div>
        </div>
      </header>

      {hospital.use_custom_html && hospital.custom_html?.trim() ? (
        <HospitalCustomPageRenderer
          hospital={hospital}
          doctors={doctors}
          html={hospital.custom_html}
        />
      ) : (
        <div className="mx-auto max-w-4xl space-y-5 px-4 pt-6 sm:px-6">
          <section className="border border-[#D6D3CB] border-t-4 border-t-[#1E3A5F] bg-white p-6 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-[#52504B]">
                {hospital.city}
              </div>
              <StarRating averageRating={displayAvg} reviewCount={displayCount} size="md" />
            </div>
            <h1 className="font-title text-3xl text-[#111827] sm:text-4xl">{hospital.name}</h1>
            {hospital.address ? <p className="text-sm text-[#52504B]">{hospital.address}</p> : null}

            <div className="flex flex-wrap gap-2 pt-2 text-xs font-bold">
              {hospital.registration_fee ? (
                <span className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-1.5">
                  Registration Fee: {hospital.registration_fee}
                </span>
              ) : null}
              {hospital.consultation_fee ? (
                <span className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-1.5">
                  Consultation Fee: {hospital.consultation_fee}
                </span>
              ) : null}
              {paymentOptions.length > 0 ? (
                <span className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-1.5">
                  Payments: {paymentOptions.join(" · ")}
                </span>
              ) : null}
            </div>
          </section>

          <HospitalLiveBookingWidget hospital={hospital} doctors={doctors} />

          {(doctorTypes.length > 0 || skills.length > 0) && (
            <section className="border border-[#D6D3CB] bg-white p-6 space-y-3">
              <h2 className="font-title text-xl text-[#111827]">Specialties &amp; Capabilities</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {doctorTypes.length > 0 && (
                  <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-3.5 space-y-2">
                    <div className="text-xs font-bold uppercase text-[#52504B]">Doctor Types</div>
                    <div className="flex flex-wrap gap-1.5">
                      {doctorTypes.map((dt) => (
                        <span
                          key={dt}
                          className="border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-900"
                        >
                          {dt}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {skills.length > 0 && (
                  <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-3.5 space-y-2">
                    <div className="text-xs font-bold uppercase text-[#52504B]">Clinical Skills</div>
                    <div className="flex flex-wrap gap-1.5">
                      {skills.map((sk) => (
                        <span
                          key={sk}
                          className="border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900"
                        >
                          {sk}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {mapSrc ? (
            <section className="border border-[#D6D3CB] bg-white p-6 space-y-3">
              <h2 className="font-title text-xl text-[#111827]">Location</h2>
              <iframe
                className="h-60 w-full border border-[#1C1B19]"
                title={`Map of ${hospital.name}`}
                src={mapSrc}
              />
            </section>
          ) : null}

          {hospital.notices && hospital.notices.length > 0 ? (
            <section className="border border-[#D6D3CB] bg-white p-6 space-y-2">
              <h2 className="font-title text-xl text-[#111827]">Notices</h2>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {hospital.notices.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {certificates.length > 0 ? (
            <section className="border border-[#D6D3CB] bg-white p-6 space-y-3">
              <h2 className="font-title text-xl text-[#111827]">Accreditations &amp; Certificates</h2>
              <div className="divide-y divide-[#E9E7E0] border border-[#D6D3CB]">
                {certificates.map((cert) => (
                  <div
                    key={cert.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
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
                        className="border border-[#1C1B19] bg-white px-3 py-1 text-xs font-bold"
                      >
                        View
                      </button>
                      <a
                        href={cert.data_url}
                        download={cert.filename}
                        className="border border-[#1C1B19] bg-white px-3 py-1 text-xs font-bold text-[#1C1B19]"
                      >
                        Download
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="border border-[#D6D3CB] bg-white p-6 space-y-3">
            <h2 className="font-title text-xl text-[#111827]">Doctors ({doctors.length})</h2>
            {doctors.length === 0 ? (
              <p className="text-sm text-[#52504B]">No doctors listed on this page yet.</p>
            ) : (
              <div className="divide-y divide-[#E9E7E0] border border-[#D6D3CB]">
                {doctors.map((doc) => {
                  const docTypes = doc.doctor_types || [];
                  const docSkills = doc.skills || [];
                  const expLabel = formatExperienceLabel(doc.practice_start_year, doc.experience_years);
                  return (
                    <div key={doc.id} className="p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <Link
                            href={`/doctor/${encodeURIComponent(doc.id)}`}
                            className="font-title text-lg text-[#1C1B19] hover:text-[#1E3A5F] hover:underline"
                          >
                            {doc.full_name}
                          </Link>
                          <StarRating
                            averageRating={doc.average_rating}
                            reviewCount={doc.review_count}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="text-xs font-semibold text-[#1E3A5F]">
                            {doc.specialization}
                            {expLabel ? ` · ${expLabel}` : ""}
                            {doc.languages?.length ? ` · ${doc.languages.join(", ")}` : ""}
                          </span>
                          <Link
                            href={`/doctor/${encodeURIComponent(doc.id)}`}
                            className="border border-[#1E3A5F] bg-white px-2.5 py-1 text-xs font-bold uppercase text-[#1E3A5F] hover:bg-[#EFF4FF]"
                          >
                            View Profile
                          </Link>
                        </div>
                      </div>
                      {(docTypes.length > 0 || docSkills.length > 0) && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {docTypes.map((dt) => (
                            <span
                              key={`dt-${dt}`}
                              className="border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-900"
                            >
                              {dt}
                            </span>
                          ))}
                          {docSkills.map((sk) => (
                            <span
                              key={`sk-${sk}`}
                              className="border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900"
                            >
                              {sk}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <ReviewsSection
            targetType="hospital"
            targetId={hospital.id}
            targetName={hospital.name}
            onSummaryChange={(avg, count) => setRatingSummary({ avg, count })}
          />
        </div>
      )}
    </main>
  );
}
