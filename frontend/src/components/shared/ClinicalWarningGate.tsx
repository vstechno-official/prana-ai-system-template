"use client";

import { useState } from "react";
import { AlertTriangle, CheckSquare, Square } from "lucide-react";
import { usePatientLanguage } from "@/lib/patientLanguage";

interface ClinicalWarningGateProps {
  role: "Patient" | "Doctor";
  userName: string;
  onAcknowledge: () => void;
}

export function ClinicalWarningGate({ role, userName, onAcknowledge }: ClinicalWarningGateProps) {
  const { t } = usePatientLanguage();
  const [checked, setChecked] = useState(false);
  const isDoctor = role === "Doctor";

  return (
    <div
      className={`${
        isDoctor ? "theme-doctor" : "theme-patient"
      } flex min-h-screen items-center justify-center p-4 sm:p-6`}
    >
      <div
        className={`w-full max-w-xl rounded-2xl border bg-white p-6 shadow-sm sm:p-8 ${
          isDoctor ? "border-[#D4DCE8]" : "border-[#D8DDD6]"
        }`}
      >
        <div
          className={`text-xs font-bold tracking-wider uppercase ${
            isDoctor ? "text-[#1E40AF]" : "text-[#166534]"
          }`}
        >
          {isDoctor ? "Physician Notice" : t("warning_before_start")}
        </div>

        <h1 className="mt-2 text-2xl font-bold text-[#111827] sm:text-3xl">
          {isDoctor ? `Quick note, ${userName}` : t("warning_quick_note", { name: userName })}
        </h1>

        <div
          className={`mt-4 rounded-xl border p-4 space-y-3 text-sm leading-relaxed ${
            isDoctor
              ? "border-[#D4DCE8] bg-[#EFF4FF] text-[#374151]"
              : "border-[#D8DDD6] bg-[#EDF4EE] text-[#161A17]"
          }`}
        >
          {isDoctor ? (
            <>
              <p className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#1E40AF]" />
                <span>
                  <strong>Assistant only:</strong> Patient summaries and extracted reports help you
                  prepare faster, but they never replace your clinical judgment or exam.
                </span>
              </p>
              <ul className="list-disc pl-7 space-y-1.5 text-xs sm:text-sm">
                <li>
                  <strong>Append-only record:</strong> Briefs, notes, and after-visit instructions
                  are saved permanently and cannot be edited or deleted later.
                </li>
                <li>
                  <strong>Locked after-visit chat:</strong> Patient follow-up answers stay strictly
                  within what you publish; questions outside your plan ping your queue.
                </li>
              </ul>
            </>
          ) : (
            <>
              <p className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <span>
                  <strong>Not a doctor or diagnosis:</strong> Prana helps you organize symptoms and
                  reports before your visit. It does not diagnose or prescribe medicine.
                </span>
              </p>
              <ul className="list-disc pl-7 space-y-1.5 text-xs sm:text-sm">
                <li>
                  <strong>Emergencies:</strong> If you have chest pain, trouble breathing, face
                  droop, or slurred speech, call <strong>112</strong> immediately. Red-flag chat
                  alerts only flag your doctor&apos;s queue and do not contact emergency services.
                </li>
                <li>
                  <strong>Saved record:</strong> Messages and uploaded PDF text are saved in an
                  append-only record for your doctor and cannot be erased later.
                </li>
              </ul>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setChecked((v) => !v)}
          className="mt-5 flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-[#F8F7F3] px-4 py-3 text-left text-sm font-bold text-[#161A17] hover:border-slate-300"
        >
          {checked ? (
            <CheckSquare
              className={`h-5 w-5 shrink-0 ${isDoctor ? "text-[#1E40AF]" : "text-[#166534]"}`}
            />
          ) : (
            <Square className="h-5 w-5 shrink-0 text-slate-400" />
          )}
          <span>{isDoctor ? "Got it — I understand these guidelines." : t("warning_acknowledge")}</span>
        </button>

        <button
          type="button"
          disabled={!checked}
          onClick={onAcknowledge}
          className={`mt-4 w-full rounded-xl px-6 py-3 text-base font-bold text-white transition disabled:opacity-45 ${
            isDoctor ? "bg-[#1E40AF] hover:bg-[#1E3A8A]" : "bg-[#166534] hover:bg-[#14532D]"
          }`}
        >
          {isDoctor ? "Open Doctor Portal" : t("warning_continue")}
        </button>
      </div>
    </div>
  );
}
