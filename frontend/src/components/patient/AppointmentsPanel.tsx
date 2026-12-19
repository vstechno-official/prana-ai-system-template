"use client";

import { useState } from "react";
import {
  Building2,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  History,
  MessageCircleHeart,
  SearchCheck,
  ShieldCheck,
} from "lucide-react";
import { buildGoogleCalendarUrl, downloadAppointmentIcs, isPastAppointment } from "@/lib/calendar";
import { usePatientLanguage } from "@/lib/patientLanguage";
import type { AppointmentRecord } from "@/lib/types";

interface AppointmentsPanelProps {
  appointments: AppointmentRecord[];
  onOpenIntake: (doctorId: string) => void;
  onOpenPostCare: (doctorId: string) => void;
  onBookNew: () => void;
  onStatusUpdated: (updated: AppointmentRecord) => void;
  onMarkCompleted: (appointmentId: string) => Promise<void>;
  seniorMode: boolean;
}

export function AppointmentsPanel({
  appointments,
  onOpenIntake,
  onOpenPostCare,
  onBookNew,
  onMarkCompleted,
  seniorMode,
}: AppointmentsPanelProps) {
  const { t } = usePatientLanguage();
  const [busyId, setBusyId] = useState<string | null>(null);

  const upcoming = appointments.filter((a) => !isPastAppointment(a));
  const past = appointments.filter((a) => isPastAppointment(a));

  async function handleComplete(id: string) {
    setBusyId(id);
    try {
      await onMarkCompleted(id);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[#CEDFD1] bg-white p-5">
        <h2 className={`font-bold text-[#111D16] ${seniorMode ? "text-2xl" : "text-xl"}`}>
          {t("appointments_title", { count: appointments.length })}
        </h2>

        <button
          type="button"
          onClick={onBookNew}
          className="inline-flex items-center gap-2 bg-[#15803D] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#166534]"
        >
          <SearchCheck className="h-4 w-4" />
          {t("book_appointment")}
        </button>
      </div>

      {appointments.length === 0 ? (
        <div className="border border-dashed border-[#CEDFD1] bg-white p-10 text-center">
          <Calendar className="mx-auto h-10 w-10 text-[#15803D]" />
          <h3 className="mt-3 text-lg font-bold text-[#111D16]">No Appointments Scheduled Yet</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-[#374C40]">
            Choose a physician in Find Doctor to pick a date and time slot on the calendar.
          </p>
          <button
            type="button"
            onClick={onBookNew}
            className="mt-4 inline-flex items-center gap-2 bg-[#15803D] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#166534]"
          >
            Find a Doctor
          </button>
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold tracking-widest text-[#15803D] uppercase">
              <Clock className="h-4 w-4" />
              Upcoming &amp; Active ({upcoming.length})
            </div>

            {upcoming.length === 0 ? (
              <div className="border border-[#CEDFD1] bg-white p-4 text-sm text-[#374C40]">
                No upcoming visits right now.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {upcoming.map((appt) => (
                  <div
                    key={appt.id}
                    className="flex flex-col justify-between border border-[#CEDFD1] bg-white p-5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="bg-[#ECF5EE] px-2.5 py-0.5 text-xs font-bold text-[#15803D] border border-[#CEDFD1]">
                          {appt.scheduled_for}
                        </span>
                        <span className="bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold uppercase text-blue-800 border border-blue-200">
                          {appt.status}
                        </span>
                      </div>

                      <h3 className="mt-3 text-lg font-bold text-[#111D16]">{appt.doctor_name}</h3>
                      {appt.hospital_name && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                          <Building2 className="h-3.5 w-3.5" />
                          {appt.hospital_name}
                        </div>
                      )}
                      <p className="mt-2 text-sm text-[#374C40]">{appt.reason}</p>
                    </div>

                    <div className="mt-4 space-y-2 border-t border-[#E6EFE8] pt-3">
                      <div className="flex flex-wrap gap-2">
                        <a
                          href={buildGoogleCalendarUrl(appt)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 border border-[#CEDFD1] bg-[#F6F7F4] px-3 py-1.5 text-xs font-bold text-[#111D16] hover:bg-[#ECF5EE]"
                        >
                          <CalendarPlus className="h-3.5 w-3.5 text-[#15803D]" />
                          Google Calendar
                          <ExternalLink className="h-3 w-3 opacity-60" />
                        </a>
                        <button
                          type="button"
                          onClick={() => downloadAppointmentIcs(appt)}
                          className="inline-flex items-center gap-1.5 border border-[#CEDFD1] bg-[#F6F7F4] px-3 py-1.5 text-xs font-bold text-[#111D16] hover:bg-[#ECF5EE]"
                        >
                          <Download className="h-3.5 w-3.5 text-[#15803D]" />
                          Save .ICS
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenIntake(appt.doctor_id)}
                          className="inline-flex items-center gap-1.5 bg-[#15803D] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#166534]"
                        >
                          <MessageCircleHeart className="h-3.5 w-3.5" />
                          {t("open_intake")}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === appt.id}
                          onClick={() => handleComplete(appt.id)}
                          className="inline-flex items-center gap-1.5 border border-[#CEDFD1] bg-white px-3 py-1.5 text-xs font-bold text-[#374C40] hover:bg-slate-50 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
                          {busyId === appt.id ? "Updating..." : "Mark Completed"}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold tracking-widest text-[#374C40] uppercase">
              <History className="h-4 w-4" />
              Past Appointments ({past.length})
            </div>

            {past.length === 0 ? (
              <div className="rounded-2xl border border-[#CEDFD1] bg-white p-4 text-sm text-[#374C40]">
                Completed or past consultations will appear here for quick reference.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {past.map((appt) => (
                  <div
                    key={appt.id}
                    className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white/90 p-5 shadow-sm"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                          {appt.scheduled_for}
                        </span>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold uppercase text-emerald-800 border border-emerald-200">
                          {appt.status}
                        </span>
                      </div>

                      <h3 className="mt-3 text-lg font-bold text-[#111D16]">{appt.doctor_name}</h3>
                      {appt.hospital_name && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-[#374C40]">
                          <Building2 className="h-3.5 w-3.5" />
                          {appt.hospital_name}
                        </div>
                      )}
                      <p className="mt-2 text-sm text-[#374C40]">{appt.reason}</p>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => onOpenIntake(appt.doctor_id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#CEDFD1] bg-[#F6F7F4] px-3 py-1.5 text-xs font-bold text-[#111D16] hover:bg-[#ECF5EE]"
                      >
                        <MessageCircleHeart className="h-3.5 w-3.5 text-[#15803D]" />
                        View Intake
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPostCare(appt.doctor_id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#CEDFD1] bg-[#ECF5EE] px-3 py-1.5 text-xs font-bold text-[#15803D] hover:bg-[#DCECE0]"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Post-Care
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
