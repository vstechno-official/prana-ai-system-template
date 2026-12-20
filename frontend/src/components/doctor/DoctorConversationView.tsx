"use client";

import { useState } from "react";
import {
  AlertOctagon,
  BellRing,
  CalendarCheck,
  ChevronDown,
  ChevronUp,
  FileText,
  MessageSquareText,
  Mic,
  Share2,
  ShieldCheck,
} from "lucide-react";
import type { LedgerEntry } from "@/lib/types";

interface DoctorConversationViewProps {
  patientName: string;
  entries: LedgerEntry[];
}

export function DoctorConversationView({ patientName, entries }: DoctorConversationViewProps) {
  const [expandedReportIds, setExpandedReportIds] = useState<Record<string, boolean>>({});

  function toggleReport(id: string) {
    setExpandedReportIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className="border border-[#D4DCE8] bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9E7E0] pb-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[#1E3A5F]">
          <MessageSquareText className="h-4 w-4" />
          Patient Intake &amp; Event Thread ({patientName})
        </div>
        <span className="bg-[#F7F8FA] px-3 py-0.5 text-xs font-bold text-[#1E3A5F] border border-[#D4DCE8]">
          {entries.length} record(s)
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="border border-dashed border-[#D4DCE8] bg-[#FAF9F6] p-8 text-center text-sm text-[#52504B]">
          No conversation messages or uploaded reports yet for {patientName}.
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => {
            const et = String(entry.content.entry_type || "event");
            const isPatient = entry.role === "User";
            const isSystem = entry.role === "System";
            const reportText = entry.content.report_text ? String(entry.content.report_text) : "";
            const reportName = entry.content.report_filename
              ? String(entry.content.report_filename)
              : "medical_report.pdf";
            const bodyText = String(
              entry.content.message ||
                entry.content.question ||
                entry.content.instructions ||
                entry.content.reason ||
                ""
            );

            return (
              <div
                key={entry.entry_id}
                className={`border p-4 ${
                  et === "emergency_beacon" || Boolean(entry.content.red_flag)
                    ? "border-rose-300 bg-rose-50"
                    : et === "doctor_escalation"
                    ? "border-amber-300 bg-amber-50"
                    : isPatient
                    ? "border-[#D4DCE8] bg-[#F7F8FA]"
                    : isSystem
                    ? "border-[#D6D3CB] bg-[#FAF9F6]"
                    : "border-[#CEDFD1] bg-[#EEF5F2]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                        isPatient
                          ? "bg-[#1D4ED8] text-white"
                          : isSystem
                          ? "bg-slate-700 text-white"
                          : "bg-[#15803D] text-white"
                      }`}
                    >
                      {isPatient ? patientName : isSystem ? "System Event" : "Prana AI"}
                    </span>
                    <span className="text-xs font-bold text-slate-700">{et}</span>
                    {entry.content.input_mode === "voice" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-blue-800 border border-blue-200">
                        <Mic className="h-3 w-3" /> Voice Input
                      </span>
                    )}
                    {Boolean(entry.content.red_flag) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">
                        <AlertOctagon className="h-3 w-3" /> Red Flag
                      </span>
                    )}
                    {et === "doctor_escalation" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-600 px-2 py-0.5 text-[11px] font-bold text-white">
                        <BellRing className="h-3 w-3" /> Escalated to Doctor
                      </span>
                    )}
                    {et === "appointment_booked" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                        <CalendarCheck className="h-3 w-3" /> {String(entry.content.scheduled_for || "")}
                      </span>
                    )}
                    {et === "post_care_protocol" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                        <ShieldCheck className="h-3 w-3" /> Locked Protocol
                      </span>
                    )}
                    {et === "shared_doctor_record" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                        <Share2 className="h-3 w-3" /> From {String(entry.content.source_doctor_name || "Colleague")}
                      </span>
                    )}
                  </div>
                  <span className="font-mono-hash text-[11px] text-slate-500">
                    {entry.timestamp.slice(0, 19)}Z
                  </span>
                </div>

                {bodyText && (
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                    {bodyText}
                  </p>
                )}

                {et === "clinical_brief" && (
                  <div className="mt-2 text-xs font-bold text-[#1D4ED8]">
                    Compiled HTML Clinical Brief stored in ledger (view formatted brief in Clinical Brief tab).
                  </div>
                )}

                {et === "shared_doctor_record" && (
                  <div className="mt-2 space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-slate-800">
                    <div className="font-bold text-indigo-900">
                      Shared from {String(entry.content.source_doctor_name || "Referring Physician")} (
                      {String(entry.content.source_specialization || "")})
                      {entry.content.note ? ` — "${String(entry.content.note)}"` : ""}
                    </div>
                    {Boolean(entry.content.shared_brief_text) && (
                      <div>
                        <span className="font-bold text-slate-900">Clinical Brief Summary: </span>
                        {String(entry.content.shared_brief_text)}
                      </div>
                    )}
                    {Array.isArray(entry.content.shared_intake_messages) &&
                      entry.content.shared_intake_messages.length > 0 && (
                        <div>
                          <span className="font-bold text-slate-900">Shared Patient Notes: </span>
                          {(entry.content.shared_intake_messages as string[]).join(" • ")}
                        </div>
                      )}
                  </div>
                )}

                {reportText && (
                  <div className="mt-3 rounded-xl border border-[#CBDDF5] bg-white p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1D4ED8]">
                        <FileText className="h-4 w-4" />
                        Extracted PDF Report: {reportName}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleReport(entry.entry_id)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-[#1D4ED8]"
                      >
                        {expandedReportIds[entry.entry_id] ? "Hide Full Text" : "Read Full PDF Text"}
                        {expandedReportIds[entry.entry_id] ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                    {expandedReportIds[entry.entry_id] ? (
                      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-[#FAF8F2] p-2.5 text-xs text-slate-800 border border-slate-200">
                        {reportText}
                      </pre>
                    ) : (
                      <p className="mt-1 line-clamp-2 text-xs text-slate-600">{reportText}</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
