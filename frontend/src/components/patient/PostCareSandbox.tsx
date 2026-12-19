"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Loader2,
  Lock,
  Pill,
  Send,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { api } from "@/lib/api";
import { renderFormattedMessage } from "@/lib/format";
import { usePatientLanguage } from "@/lib/patientLanguage";
import type {
  DoctorProfile,
  LedgerEntry,
  PostCareProtocolResponse,
  TreatmentRecommendResponse,
} from "@/lib/types";

interface PostCareSandboxProps {
  patientId: string;
  doctor: DoctorProfile;
  seniorMode: boolean;
}

interface SandboxMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  outOfBounds?: boolean;
  doctorPinged?: boolean;
  timestamp: string;
}

export function PostCareSandbox({ patientId, doctor, seniorMode }: PostCareSandboxProps) {
  const { lang, t } = usePatientLanguage();
  const [protocolData, setProtocolData] = useState<PostCareProtocolResponse | null>(null);
  const [messages, setMessages] = useState<SandboxMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [treatmentPreview, setTreatmentPreview] = useState<TreatmentRecommendResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setTreatmentPreview(null);
    setPreviewError(null);
    Promise.all([
      api.getPostCareInstructions(patientId, doctor.id),
      api.getLedger(patientId, doctor.id),
    ])
      .then(([protocolRes, ledgerRes]) => {
        if (!active) return;
        setProtocolData(protocolRes);
        const restored: SandboxMessage[] = ledgerRes.entries
          .filter((e: LedgerEntry) => {
            const et = String(e.content.entry_type || "");
            return et === "post_care_query" || et === "post_care_reply";
          })
          .map((e: LedgerEntry) => {
            const isUser = e.content.entry_type === "post_care_query";
            return {
              id: e.entry_id,
              sender: isUser ? "user" : "assistant",
              text: String(isUser ? e.content.question || "" : e.content.message || ""),
              outOfBounds: Boolean(e.content.out_of_bounds),
              doctorPinged: Boolean(e.content.doctor_pinged),
              timestamp: e.timestamp,
            };
          });
        setMessages(restored);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load post-care sandbox");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [patientId, doctor.id]);

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim() || sending) return;
    const q = question.trim();
    setQuestion("");
    setSending(true);
    setError(null);

    const tempId = `temp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: tempId, sender: "user", text: q, timestamp: new Date().toISOString() },
    ]);

    try {
      const res = await api.postCareChat({
        patient_id: patientId,
        doctor_id: doctor.id,
        question: q,
        language: lang,
      });
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempId),
        {
          id: res.user_entry.entry_id,
          sender: "user",
          text: q,
          timestamp: res.user_entry.timestamp,
        },
        {
          id: res.assistant_entry.entry_id,
          sender: "assistant",
          text: res.reply,
          outOfBounds: res.out_of_bounds,
          doctorPinged: res.doctor_pinged,
          timestamp: res.assistant_entry.timestamp,
        },
      ]);
    } catch (err: unknown) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setQuestion((prev) => prev || q);
      setError(err instanceof Error ? err.message : "Failed to query Post-Care Sandbox");
    } finally {
      setSending(false);
    }
  }

  async function handleLoadTreatmentPreview() {
    setLoadingPreview(true);
    setPreviewError(null);
    try {
      const res = await api.recommendTreatment({
        patient_id: patientId,
        doctor_id: doctor.id,
        language: lang,
      });
      setTreatmentPreview(res);
    } catch (err: unknown) {
      setPreviewError(
        err instanceof Error ? err.message : "Failed to generate recommended meds & cure preview"
      );
    } finally {
      setLoadingPreview(false);
    }
  }

  const protocol = protocolData?.protocol;
  const doctorDisplayName = doctor.full_name.replace(/^Dr\.?\s+/i, "");

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="lg:col-span-5 space-y-4">
        <div className="border border-[#D6D3CB] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#0F5C52] uppercase">
              <Lock className="h-3.5 w-3.5" />
              {t("doctors_care_plan")}
            </span>
            <span className="bg-[#EEF5F2] px-2.5 py-0.5 text-xs font-bold text-[#0F5C52]">
              {doctor.full_name}
            </span>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-[#495E54]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading locked instructions...
            </div>
          ) : protocol ? (
            <div className="mt-4 space-y-4">
              <div className="bg-[#FAF9F6] p-4 border border-[#D6D3CB]">
                <div className="text-xs font-bold tracking-wider text-[#495E54] uppercase">
                  Care Instructions
                </div>
                <p className={`mt-1.5 text-[#17231C] leading-relaxed ${seniorMode ? "text-base" : "text-sm"}`}>
                  {protocol.instructions}
                </p>
              </div>

              {protocol.medications && protocol.medications.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#1B4332] uppercase">
                    <Pill className="h-3.5 w-3.5" />
                    Prescribed Regimen
                  </div>
                  <ul className="mt-2 space-y-1.5">
                    {protocol.medications.map((med, i) => (
                      <li
                        key={i}
                        className="rounded-xl bg-[#EBF3EE] px-3 py-2 text-sm font-semibold text-[#17231C]"
                      >
                        {med}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {protocol.red_flags && protocol.red_flags.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#D4754E] uppercase">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Escalation Triggers
                  </div>
                  <ul className="mt-2 space-y-1.5">
                    {protocol.red_flags.map((flag, i) => (
                      <li
                        key={i}
                        className="rounded-xl border border-[#D4754E]/30 bg-[#FCECE5] px-3 py-2 text-xs font-semibold text-[#9A3412]"
                      >
                        {flag}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {protocol.follow_up && (
                <div className="text-xs font-semibold text-[#495E54]">
                  Follow-up: <span className="text-[#17231C]">{protocol.follow_up}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-4 border border-dashed border-[#D6D3CB] bg-[#FAF9F6] p-4 text-sm text-[#52504B]">
              {doctor.full_name} has not published a post-care protocol for this patient yet. Any
              question you ask here will safely escalate directly to the doctor.
            </div>
          )}
        </div>

        {/* Suggested Medications Preview Panel */}
        <div className="border border-[#D6D3CB] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Pill className="h-4 w-4 text-[#0F5C52]" />
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#0F5C52]">
                {t("recommended_meds_preview")}
              </h3>
            </div>
            <button
              type="button"
              disabled={loadingPreview}
              onClick={handleLoadTreatmentPreview}
              className="inline-flex items-center gap-1.5 bg-[#0F5C52] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0A423B] disabled:opacity-50"
            >
              {loadingPreview ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Pill className="h-3.5 w-3.5" />
              )}
              {treatmentPreview ? t("refresh_preview") : t("load_ai_preview")}
            </button>
          </div>

          <div className="border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-950 flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
            <span>
              Draft preview based on your profile and Dr. {doctorDisplayName}&apos;s specialty — wait
              for doctor confirmation before taking any medication.
            </span>
          </div>

          {previewError && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
              {previewError}
            </div>
          )}

          {treatmentPreview ? (
            <div className="space-y-3">
              <div className="rounded-xl bg-[#F6F7F4] border border-[#CEDFD1] p-3 text-xs text-[#17231C]">
                <div className="font-bold text-[#166534] mb-1">Primary Assessment</div>
                {treatmentPreview.primary_assessment}
              </div>

              {treatmentPreview.patient_allergies_checked.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-bold text-[#3E4C43]">Allergies checked:</span>
                  {treatmentPreview.patient_allergies_checked.map((al, idx) => (
                    <span
                      key={idx}
                      className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-bold text-rose-800"
                    >
                      {al}
                    </span>
                  ))}
                </div>
              )}

              <div className="space-y-2.5">
                {treatmentPreview.recommendations.map((rec, idx) => {
                  const safetyClass =
                    rec.allergy_safety === "contraindicated"
                      ? "border-rose-300 bg-rose-100 text-rose-800"
                      : rec.allergy_safety === "caution"
                      ? "border-amber-300 bg-amber-100 text-amber-900"
                      : "border-emerald-300 bg-emerald-100 text-emerald-800";

                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#D8DDD6] bg-[#FAF8F2] p-3.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-sm text-[#161A17]">{rec.name}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full border border-[#CEDFD1] bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-[#166534]">
                            {rec.category.replace(/_/g, " ")}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${safetyClass}`}
                          >
                            {rec.allergy_safety}
                          </span>
                        </div>
                      </div>
                      <div className="text-xs font-semibold text-[#15803D]">
                        {rec.dosage_guidance}
                        {rec.duration ? ` • ${rec.duration}` : ""}
                      </div>
                      <p className="text-xs text-[#3E4C43] leading-relaxed">
                        {rec.clinical_rationale}
                      </p>
                      {rec.allergy_note && (
                        <div className="text-[11px] font-semibold text-amber-900">
                          Allergy note: {rec.allergy_note}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {treatmentPreview.cautions.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                  <div className="text-[11px] font-bold uppercase text-amber-900">Cautions</div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-amber-900">
                    {treatmentPreview.cautions.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#3E4C43]">
              Click &ldquo;Load AI Cure Preview&rdquo; to preview potential medicines, lifestyle
              cures, and allergy-checked suggestions tailored to Dr. {doctorDisplayName}&apos;s
              specialty while waiting for official confirmation.
            </p>
          )}
        </div>
      </div>

      <div className="lg:col-span-7 flex flex-col border border-[#D8DDD6] bg-white overflow-hidden">
        <div className="border-b border-[#D8DDD6] bg-[#EDF4EE]/80 px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-title flex items-center gap-2 text-sm font-bold text-[#166534]">
              <ShieldCheck className="h-4 w-4" />
              {t("after_visit_questions")}
            </div>
            <span className="text-xs text-[#3E4C43]">
              {t("after_visit_subtitle", { name: doctor.full_name })}
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5 min-h-[320px] max-h-[460px]">
          {messages.length === 0 && (
            <div className="bg-[#F8F7F3] p-4 text-sm text-[#3E4C43]">
              Ask about medicine timing or daily care from your doctor&apos;s instructions. Anything
              not covered there gets flagged directly to{" "}
              <strong className="text-[#161A17]">{doctor.full_name}</strong>.
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.sender === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] px-4 py-3 ${
                  m.sender === "user"
                    ? "bg-[#1B4332] text-white"
                    : m.outOfBounds
                    ? "border border-[#D4754E]/50 bg-[#FCECE5] text-[#7C2D12]"
                    : "border border-[#D6E0D9] bg-[#F7F5F0] text-[#17231C]"
                }`}
              >
                {m.sender === "assistant" && (
                  <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider">
                    {m.outOfBounds ? (
                      <span className="inline-flex items-center gap-1 text-[#C2410C]">
                        <BellRing className="h-3.5 w-3.5" />
                        Outside Protocol • Doctor Notified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#2D6A4F]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Grounded in Doctor&apos;s Protocol
                      </span>
                    )}
                  </div>
                )}
                <p className={`whitespace-pre-wrap leading-relaxed ${seniorMode ? "text-base" : "text-sm"}`}>
                  {renderFormattedMessage(m.text)}
                </p>
              </div>
            </div>
          ))}
        </div>

        {error && (
          <div className="mx-5 mb-2 bg-[#FCECE5] px-3 py-2 text-xs font-semibold text-[#9A3412]">
            {error}
          </div>
        )}

        <form onSubmit={handleAsk} className="border-t border-[#D6E0D9] p-4 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g., Should I take Atorvastatin at night? or Can I take Ibuprofen for knee pain?"
            className={`flex-1 border border-[#D6E0D9] bg-[#F7F5F0] px-4 py-2.5 text-[#17231C] outline-none focus:border-[#1B4332] ${
              seniorMode ? "text-base" : "text-sm"
            }`}
          />
          <button
            type="submit"
            disabled={sending || !question.trim()}
            className="inline-flex items-center justify-center gap-2 bg-[#1B4332] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#133024] disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {t("ask_sandbox")}
          </button>
        </form>
      </div>
    </div>
  );
}
