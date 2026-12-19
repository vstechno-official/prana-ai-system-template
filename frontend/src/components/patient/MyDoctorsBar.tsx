"use client";

import { Building2, CalendarCheck, Plus, Share2, Stethoscope } from "lucide-react";
import { usePatientLanguage } from "@/lib/patientLanguage";
import type { AppointmentRecord, DoctorProfile } from "@/lib/types";

interface MyDoctorsBarProps {
  careTeam: DoctorProfile[];
  activeDoctorId: string;
  appointments: AppointmentRecord[];
  onSelectDoctor: (doctorId: string) => void;
  onAddDoctor: () => void;
  onShareRecords?: () => void;
  canShareRecords?: boolean;
  seniorMode: boolean;
}

export function MyDoctorsBar({
  careTeam,
  activeDoctorId,
  appointments,
  onSelectDoctor,
  onAddDoctor,
  onShareRecords,
  canShareRecords = false,
  seniorMode,
}: MyDoctorsBarProps) {
  const { t } = usePatientLanguage();
  return (
    <div data-tour="patient-doctors" className="border-b border-[#CEDFD1] bg-white px-4 py-3 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Stethoscope className="h-4 w-4 text-[#166534]" />
            <span
              className={`font-title font-bold text-[#161A17] ${
                seniorMode ? "text-base" : "text-sm"
              }`}
            >
              {t("your_doctors", { count: careTeam.length })}
            </span>
          </div>

          {!seniorMode && (
            <div className="flex flex-wrap items-center gap-2">
              {canShareRecords && onShareRecords && (
                <button
                  type="button"
                  onClick={onShareRecords}
                  className="inline-flex items-center gap-1.5 border border-[#D8DDD6] bg-[#F8F7F3] px-3 py-1.5 text-xs font-bold text-black transition hover:bg-[#EDF4EE]"
                >
                  <Share2 className="h-3.5 w-3.5 text-[#166534]" />
                  {t("share_records")}
                </button>
              )}
              <button
                type="button"
                onClick={onAddDoctor}
                className="inline-flex items-center gap-1.5 border border-[#166534] bg-[#EDF4EE] px-3 py-1.5 text-xs font-bold text-[#166534] transition hover:bg-[#166534] hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                {t("add_doctor")}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {careTeam.map((doc) => {
            const isActive = doc.id === activeDoctorId;
            const latestAppt = appointments.find((a) => a.doctor_id === doc.id);

            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => onSelectDoctor(doc.id)}
                className={`flex flex-col items-start border text-left transition ${
                  seniorMode ? "min-w-[240px] px-4 py-3" : "min-w-[200px] px-3.5 py-2"
                } ${
                  isActive
                    ? "border-[#15803D] bg-[#15803D] text-white"
                    : "border-[#D7E2D5] bg-[#FAF8F2] text-[#17231C] hover:border-[#15803D]"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className={`font-bold ${seniorMode ? "text-base" : "text-sm"}`}>
                    {doc.full_name}
                  </span>
                  {isActive && (
                    <span className="border border-white/40 px-1.5 py-0.5 text-[10px] font-bold uppercase">
                      Active
                    </span>
                  )}
                </div>

                <span className={`text-xs ${isActive ? "text-emerald-100" : "text-[#4A6052]"}`}>
                  {doc.specialization}
                </span>

                {doc.hospital_name && (
                  <span
                    className={`mt-1 inline-flex items-center gap-1 text-[11px] ${
                      isActive ? "text-emerald-100" : "text-[#15803D]"
                    }`}
                  >
                    <Building2 className="h-3 w-3 shrink-0" />
                    <span className="max-w-[190px] truncate">{doc.hospital_name}</span>
                  </span>
                )}

                {latestAppt && (
                  <span
                    className={`mt-1.5 inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-bold ${
                      isActive
                        ? "border-white/30 bg-white/10 text-white"
                        : "border-[#D7E2D5] bg-[#ECF5EE] text-[#15803D]"
                    }`}
                  >
                    <CalendarCheck className="h-3 w-3" />
                    {latestAppt.scheduled_for}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
