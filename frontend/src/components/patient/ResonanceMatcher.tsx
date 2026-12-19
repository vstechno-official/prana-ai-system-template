"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Search } from "lucide-react";
import { api } from "@/lib/api";
import { usePatientLanguage } from "@/lib/patientLanguage";
import {
  CLINICAL_SKILL_OPTIONS,
  computeExperienceYears,
  DOCTOR_TYPE_OPTIONS,
  EXPERIENCE_FILTER_OPTIONS,
  formatExperienceLabel,
  LANGUAGE_OPTIONS,
  SPECIALIZATION_OPTIONS,
} from "@/lib/clinicalOptions";
import type { AppointmentRecord, DoctorProfile, HospitalProfile, ResonanceMatchItem } from "@/lib/types";
import { StarRating } from "@/components/shared/StarRating";

interface ResonanceMatcherProps {
  patientId: string;
  doctors: DoctorProfile[];
  hospitals: HospitalProfile[];
  activeDoctorId: string;
  initialHospitalId?: string;
  connectedDoctorIds?: string[];
  onSelectDoctor: (doctor: DoctorProfile) => void;
  onBookedAppointment: (appointment: AppointmentRecord, doctor: DoctorProfile) => void;
  seniorMode: boolean;
}

export function ResonanceMatcher({
  doctors,
  hospitals,
  activeDoctorId,
  initialHospitalId = "",
  connectedDoctorIds = [],
  onSelectDoctor,
  seniorMode,
}: ResonanceMatcherProps) {
  const { lang, t } = usePatientLanguage();
  const [hospitalFilter, setHospitalFilter] = useState<string>(initialHospitalId);
  const [specialtyFilter, setSpecialtyFilter] = useState<string>("");
  const [doctorTypeFilter, setDoctorTypeFilter] = useState<string>("");
  const [languageFilter, setLanguageFilter] = useState<string>("");
  const [skillFilter, setSkillFilter] = useState<string>("");
  const [minExperience, setMinExperience] = useState<number>(0);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<ResonanceMatchItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialHospitalId) {
      setHospitalFilter((prev) => prev || initialHospitalId);
    }
  }, [initialHospitalId]);

  const specialties = useMemo(() => {
    const merged = new Set([
      ...SPECIALIZATION_OPTIONS,
      ...doctors.map((d) => d.specialization).filter(Boolean),
    ]);
    return Array.from(merged).sort();
  }, [doctors]);

  const doctorTypeOptions = useMemo(() => {
    const merged = new Set([
      ...DOCTOR_TYPE_OPTIONS,
      ...doctors.flatMap((d) => d.doctor_types || []).filter(Boolean),
    ]);
    return Array.from(merged).sort();
  }, [doctors]);

  const languages = useMemo(() => {
    const merged = new Set([
      ...LANGUAGE_OPTIONS,
      ...doctors.flatMap((d) => d.languages || []).filter(Boolean),
    ]);
    return Array.from(merged).sort();
  }, [doctors]);

  const skillOptions = useMemo(() => {
    const merged = new Set([
      ...CLINICAL_SKILL_OPTIONS,
      ...doctors.flatMap((d) => d.skills || []).filter(Boolean),
    ]);
    return Array.from(merged).sort();
  }, [doctors]);

  async function runMatch(e?: React.FormEvent) {
    e?.preventDefault();
    if (!query.trim()) {
      setMatches(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.matchResonance(query.trim(), hospitalFilter || undefined, lang);
      setMatches(res.matches);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to match doctors");
    } finally {
      setLoading(false);
    }
  }

  const displayedRows = useMemo(() => {
    const baseItems: { doctor: DoctorProfile; rationale?: string }[] = matches
      ? matches.map((m) => ({ doctor: m.doctor, rationale: m.rationale }))
      : doctors.map((d) => ({ doctor: d }));

    const q = query.trim().toLowerCase();

    return baseItems.filter(({ doctor }) => {
      if (hospitalFilter && doctor.hospital_id !== hospitalFilter) return false;
      if (specialtyFilter && doctor.specialization.toLowerCase() !== specialtyFilter.toLowerCase()) {
        return false;
      }
      if (
        doctorTypeFilter &&
        !(doctor.doctor_types || []).some((dt) => dt.toLowerCase() === doctorTypeFilter.toLowerCase())
      ) {
        return false;
      }
      if (
        languageFilter &&
        !(doctor.languages || []).some((l) => l.toLowerCase() === languageFilter.toLowerCase())
      ) {
        return false;
      }
      if (
        skillFilter &&
        !(doctor.skills || []).some((sk) => sk.toLowerCase() === skillFilter.toLowerCase())
      ) {
        return false;
      }
      if (minExperience > 0) {
        const yrs = computeExperienceYears(doctor.practice_start_year, doctor.experience_years);
        if (yrs === null || yrs < minExperience) return false;
      }
      if (!matches && q) {
        const haystack = [
          doctor.full_name,
          doctor.specialization,
          doctor.hospital_name,
          doctor.hospital_city,
          ...(doctor.languages || []),
          ...(doctor.doctor_types || []),
          ...(doctor.skills || []),
          ...(doctor.hospital_associations || []).map((a) => `${a.hospital_name} ${a.role || ""}`),
          doctor.bio,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    matches,
    doctors,
    hospitalFilter,
    specialtyFilter,
    doctorTypeFilter,
    languageFilter,
    skillFilter,
    minExperience,
    query,
  ]);

  const hasFilters = Boolean(
    hospitalFilter ||
      specialtyFilter ||
      doctorTypeFilter ||
      languageFilter ||
      skillFilter ||
      minExperience > 0 ||
      query ||
      matches
  );

  return (
    <div className="space-y-4">
      <div className="border border-[#D6D3CB] bg-white p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={`font-title text-[#161A17] ${seniorMode ? "text-2xl" : "text-xl"}`}>
            {t("find_doctor_count", { count: displayedRows.length })}
          </h2>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setHospitalFilter("");
                setSpecialtyFilter("");
                setDoctorTypeFilter("");
                setLanguageFilter("");
                setSkillFilter("");
                setMinExperience(0);
                setQuery("");
                setMatches(null);
                setError(null);
              }}
              className="border border-[#D6D3CB] bg-[#FAF9F6] px-2.5 py-1 text-xs font-bold text-[#52504B] hover:border-[#1C1B19] hover:text-[#1C1B19]"
            >
              {t("reset_filters")}
            </button>
          )}
        </div>

        <form onSubmit={runMatch} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52504B]" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) setMatches(null);
              }}
              placeholder={t("find_doctor_placeholder")}
              className={`w-full border border-[#D6D3CB] bg-[#FAF9F6] py-2.5 pl-9 pr-3 text-[#1C1B19] outline-none focus:border-[#0F5C52] ${
                seniorMode ? "text-base" : "text-sm"
              }`}
            />
          </div>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="inline-flex items-center justify-center gap-1.5 border border-[#0F5C52] bg-[#0F5C52] px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#0A423B] disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {t("match_button")}
          </button>
        </form>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <select
            aria-label="Filter by Hospital"
            value={hospitalFilter}
            onChange={(e) => {
              setHospitalFilter(e.target.value);
              setMatches(null);
            }}
            className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#0F5C52]"
          >
            <option value="">All Hospitals ({hospitals.length})</option>
            {hospitals.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} — {h.city}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Specialisation"
            value={specialtyFilter}
            onChange={(e) => setSpecialtyFilter(e.target.value)}
            className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#0F5C52]"
          >
            <option value="">All Specialisations</option>
            {specialties.map((spec) => (
              <option key={spec} value={spec}>
                {spec}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Doctor Type"
            value={doctorTypeFilter}
            onChange={(e) => setDoctorTypeFilter(e.target.value)}
            className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#0F5C52]"
          >
            <option value="">All Doctor Types</option>
            {doctorTypeOptions.map((dt) => (
              <option key={dt} value={dt}>
                {dt}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Language"
            value={languageFilter}
            onChange={(e) => setLanguageFilter(e.target.value)}
            className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#0F5C52]"
          >
            <option value="">All Languages</option>
            {languages.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Clinical Skill"
            value={skillFilter}
            onChange={(e) => setSkillFilter(e.target.value)}
            className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#0F5C52]"
          >
            <option value="">All Clinical Skills</option>
            {skillOptions.map((sk) => (
              <option key={sk} value={sk}>
                {sk}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Experience"
            value={minExperience}
            onChange={(e) => setMinExperience(Number(e.target.value))}
            className="border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#0F5C52]"
          >
            {EXPERIENCE_FILTER_OPTIONS.map((opt) => (
              <option key={opt.minYears} value={opt.minYears}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <div className="border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
            {error}
          </div>
        )}
      </div>

      <div className="divide-y divide-[#E9E7E0] border border-[#D6D3CB] bg-white">
        {displayedRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#52504B]">
            No doctors match your current filters.
          </div>
        ) : (
          displayedRows.map(({ doctor, rationale }) => {
            const isActive = doctor.id === activeDoctorId;
            const isConnected = connectedDoctorIds.includes(doctor.id);
            const expLabel = formatExperienceLabel(doctor.practice_start_year, doctor.experience_years);
            return (
              <div
                key={doctor.id}
                className={`flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5 ${
                  isActive ? "bg-[#EEF5F2]" : "hover:bg-[#FAF9F6]"
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Link
                      href={`/doctor/${encodeURIComponent(doctor.id)}`}
                      className={`font-title text-[#111827] hover:text-[#0F5C52] hover:underline ${
                        seniorMode ? "text-2xl" : "text-xl"
                      }`}
                    >
                      {doctor.full_name}
                    </Link>
                    <StarRating
                      averageRating={doctor.average_rating}
                      reviewCount={doctor.review_count}
                    />
                    {isConnected && (
                      <span className="border border-[#CEDFD1] bg-[#EEF5F2] px-2 py-0.5 text-[11px] font-bold uppercase text-[#0F5C52]">
                        Connected
                      </span>
                    )}
                  </div>

                  <div className="text-sm font-semibold text-[#374151]">
                    {doctor.specialization}
                    {expLabel ? ` · ${expLabel}` : ""}
                    {doctor.hospital_name
                      ? ` · ${doctor.hospital_name}${
                          doctor.hospital_city ? ` (${doctor.hospital_city})` : ""
                        }`
                      : ""}
                  </div>

                  <div className="text-xs text-[#52504B]">
                    Languages: {doctor.languages.join(", ") || "English"}
                  </div>

                  {rationale ? (
                    <p className="pt-1 text-xs leading-relaxed text-[#0F5C52]">{rationale}</p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Link
                    href={`/doctor/${encodeURIComponent(doctor.id)}`}
                    className="border border-[#0F5C52] bg-[#0F5C52] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#0A423B]"
                  >
                    View Profile &amp; Book
                  </Link>
                  <button
                    type="button"
                    onClick={() => onSelectDoctor(doctor)}
                    className="border border-[#1C1B19] bg-white px-4 py-2 text-xs font-bold uppercase tracking-wide text-[#1C1B19] hover:bg-[#F4F3EF]"
                  >
                    {isActive ? "Active Chat" : "Open Chat"}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
