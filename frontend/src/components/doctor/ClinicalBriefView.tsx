"use client";

import { useEffect, useMemo, useState } from "react";
import DOMPurify from "dompurify";
import {
  AlertTriangle,
  Check,
  Copy,
  FileText,
  Loader2,
  Pill,
  Plus,
  Printer,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { api } from "@/lib/api";
import type { RecommendationItem, TreatmentRecommendResponse } from "@/lib/types";

interface ClinicalBriefViewProps {
  patientId: string;
  doctorId: string;
  patientName: string;
  htmlBrief: string | null;
  preferencesUsed: string | null;
  entryCount: number | null;
  synthesizing: boolean;
  onSynthesize: () => Promise<void>;
  error: string | null;
  onAddMedicationToPostCare?: (medLine: string) => void;
}

const CATEGORY_LABELS: Record<RecommendationItem["category"], string> = {
  tablet: "Tablet",
  syrup_or_injection: "Syrup / Injection",
  topical: "Topical",
  lifestyle_cure: "Lifestyle Cure",
  diagnostic_workup: "Diagnostic Workup",
};

const ALLERGY_BADGE_STYLES: Record<
  RecommendationItem["allergy_safety"],
  { bg: string; label: string }
> = {
  safe: {
    bg: "border-emerald-200 bg-emerald-50 text-emerald-700",
    label: "Allergy Safe",
  },
  caution: {
    bg: "border-amber-300 bg-amber-50 text-amber-800",
    label: "Allergy Caution",
  },
  contraindicated: {
    bg: "border-rose-300 bg-rose-50 text-rose-700",
    label: "Contraindicated",
  },
};

export function ClinicalBriefView({
  patientId,
  doctorId,
  patientName,
  htmlBrief,
  preferencesUsed,
  entryCount,
  synthesizing,
  onSynthesize,
  error,
  onAddMedicationToPostCare,
}: ClinicalBriefViewProps) {
  const [copied, setCopied] = useState(false);

  const [focusNotes, setFocusNotes] = useState("");
  const [recommending, setRecommending] = useState(false);
  const [recommendError, setRecommendError] = useState<string | null>(null);
  const [treatmentPlan, setTreatmentPlan] = useState<TreatmentRecommendResponse | null>(null);
  const [addedMedKeys, setAddedMedKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setTreatmentPlan(null);
    setRecommendError(null);
    setAddedMedKeys({});
    setFocusNotes("");
  }, [patientId, doctorId]);

  const sanitizedHtml = useMemo(() => {
    if (!htmlBrief) return "";
    if (typeof window === "undefined") return htmlBrief;
    return DOMPurify.sanitize(htmlBrief, {
      ALLOWED_TAGS: [
        "section",
        "article",
        "header",
        "div",
        "span",
        "h1",
        "h2",
        "h3",
        "h4",
        "p",
        "ul",
        "ol",
        "li",
        "table",
        "thead",
        "tbody",
        "tr",
        "th",
        "td",
        "strong",
        "b",
        "em",
        "i",
        "mark",
        "code",
        "hr",
        "br",
        "small",
        "blockquote",
      ],
      ALLOWED_ATTR: ["class", "colspan", "rowspan"],
    });
  }, [htmlBrief]);

  function copyBriefText() {
    if (!htmlBrief) return;
    const temp = document.createElement("div");
    temp.innerHTML = sanitizedHtml;
    navigator.clipboard.writeText(temp.innerText || htmlBrief);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleRecommendTreatment() {
    if (!patientId || !doctorId || recommending) return;
    setRecommending(true);
    setRecommendError(null);
    try {
      const res = await api.recommendTreatment({
        patient_id: patientId,
        doctor_id: doctorId,
        focus_notes: focusNotes.trim() || undefined,
      });
      setTreatmentPlan(res);
      setAddedMedKeys({});
    } catch (err: unknown) {
      setRecommendError(
        err instanceof Error ? err.message : "Failed to generate medicine and cure recommendations"
      );
    } finally {
      setRecommending(false);
    }
  }

  function handleQueueMedication(rec: RecommendationItem, idx: number) {
    const line = `${rec.name} — ${rec.dosage_guidance} (${rec.duration})`;
    if (onAddMedicationToPostCare) {
      onAddMedicationToPostCare(line);
    }
    setAddedMedKeys((prev) => ({ ...prev, [`${idx}:${rec.name}`]: true }));
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border border-[#D4DCE8] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="font-title flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E3A5F] uppercase">
          <ShieldCheck className="h-4 w-4" />
          Clinical Brief
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {htmlBrief && (
            <>
              <button
                type="button"
                onClick={copyBriefText}
                className="inline-flex items-center gap-1.5 border border-[#D4DCE8] bg-[#F7F8FA] px-3 py-2 text-xs font-bold text-[#1C1B19] hover:border-[#1E3A5F]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 border border-[#D4DCE8] bg-[#F7F8FA] px-3 py-2 text-xs font-bold text-[#1C1B19] hover:border-[#1E3A5F]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
            </>
          )}
          <button
            type="button"
            disabled={synthesizing}
            onClick={onSynthesize}
            className="inline-flex items-center gap-2 bg-[#1E3A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#162C49] disabled:opacity-50"
          >
            {synthesizing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            {synthesizing ? "Building Brief..." : "Generate Brief"}
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
          {error}
        </div>
      )}

      {htmlBrief ? (
        <div className="border border-[#D4DCE8] bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E9E7E0] pb-3 text-xs text-[#52504B]">
            <span>
              Visit Brief for <strong className="text-[#111827]">{patientName}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#52504B]">
              {entryCount !== null && <span>{entryCount} records included</span>}
              {entryCount !== null && preferencesUsed && <span aria-hidden="true">·</span>}
              {preferencesUsed && <span>brief rules applied</span>}
            </div>
          </div>

          <div
            className="clinical-brief"
            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
          />
        </div>
      ) : (
        <div className="border border-dashed border-[#D4DCE8] bg-white p-8 text-center">
          <FileText className="mx-auto h-8 w-8 text-[#1E3A5F]" />
          <h3 className="mt-3 text-lg font-bold text-[#111827]">
            No brief yet for {patientName}
          </h3>
          <p className="mx-auto mt-1 max-w-lg text-xs text-[#52504B]">
            Click <strong>Generate Brief</strong> to summarize {patientName}&apos;s intake notes and lab
            reports using your brief rules.
          </p>
        </div>
      )}

      {/* Suggested Medications & Care Options */}
      <div className="border border-[#D4DCE8] bg-white p-5 space-y-4">
        <div className="flex flex-col gap-3 border-b border-[#E9E7E0] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="font-title flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E3A5F] uppercase">
              <Pill className="h-4 w-4" />
              Suggested Medications &amp; Care Options
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            value={focusNotes}
            onChange={(e) => setFocusNotes(e.target.value)}
            placeholder="Optional notes (e.g., avoid NSAIDs, prefer non-sedating options)..."
            className="flex-1 border border-[#D6D3CB] bg-[#FAF9F6] px-3 py-2 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
          />
          <button
            type="button"
            disabled={recommending}
            onClick={handleRecommendTreatment}
            className="inline-flex items-center justify-center gap-2 bg-[#1E3A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#162C49] disabled:opacity-50"
          >
            {recommending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Pill className="h-4 w-4" />
            )}
            {recommending ? "Checking Patient & Allergies..." : "Suggest Medications & Care"}
          </button>
        </div>

        <div className="border border-amber-200 bg-amber-50 px-3.5 py-2 text-[11px] font-bold text-amber-900 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
          <span>Decision Support Only — Physician Confirmation Required</span>
        </div>

        {recommendError && (
          <div className="border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
            {recommendError}
          </div>
        )}

        {treatmentPlan && (
          <div className="space-y-4 pt-1">
            <div className="border border-[#D4DCE8] bg-[#F7F8FA] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#1E3A5F]">
                  Primary Clinical Assessment
                </span>
                {treatmentPlan.doctor_persona_used && (
                  <span className="border border-[#D4DCE8] bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#1E3A5F]">
                    Practice Profile: {treatmentPlan.doctor_persona_used}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-slate-800">
                {treatmentPlan.primary_assessment}
              </p>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-bold text-slate-600">Allergies Checked:</span>
                {treatmentPlan.patient_allergies_checked?.length > 0 ? (
                  treatmentPlan.patient_allergies_checked.map((allergy, idx) => (
                    <span
                      key={idx}
                      className="border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-800"
                    >
                      {allergy}
                    </span>
                  ))
                ) : (
                  <span className="border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                    No recorded allergies
                  </span>
                )}
              </div>
            </div>

            {treatmentPlan.cautions?.length > 0 && (
              <div className="border border-amber-300 bg-amber-50 p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  Clinical Cautions
                </div>
                <ul className="list-disc pl-5 text-xs text-amber-900 space-y-0.5">
                  {treatmentPlan.cautions.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {treatmentPlan.recommendations.map((rec, idx) => {
                const safety = ALLERGY_BADGE_STYLES[rec.allergy_safety] || ALLERGY_BADGE_STYLES.safe;
                const categoryLabel = CATEGORY_LABELS[rec.category] || rec.category;
                const added = Boolean(addedMedKeys[`${idx}:${rec.name}`]);

                return (
                  <div
                    key={`${rec.name}-${idx}`}
                    className="flex flex-col justify-between border border-[#CBDDF5] bg-[#F7F8FA] p-4 space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h4 className="font-title text-sm font-bold text-[#0F172A]">{rec.name}</h4>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="border border-[#CBDDF5] bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-bold uppercase text-[#1E40AF]">
                              {categoryLabel}
                            </span>
                            <span className={`border px-2 py-0.5 text-[10px] font-bold ${safety.bg}`}>
                              {safety.label}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="border border-[#D4DCE8] bg-white px-3 py-2 text-xs space-y-1">
                        <div>
                          <strong className="text-[#1E40AF]">Dosage / Plan:</strong>{" "}
                          <span className="text-slate-800">{rec.dosage_guidance}</span>
                        </div>
                        <div>
                          <strong className="text-[#1E40AF]">Duration:</strong>{" "}
                          <span className="text-slate-800">{rec.duration}</span>
                        </div>
                      </div>

                      <p className="text-xs text-slate-700 leading-relaxed">
                        <strong className="text-slate-900">Rationale:</strong> {rec.clinical_rationale}
                      </p>

                      {rec.doctor_alignment && (
                        <p className="text-[11px] text-[#1E3A5F]">
                          <strong>Practice Alignment:</strong> {rec.doctor_alignment}
                        </p>
                      )}

                      {rec.allergy_note && (
                        <p className="border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900">
                          Allergy Note: {rec.allergy_note}
                        </p>
                      )}
                    </div>

                    {onAddMedicationToPostCare && (
                      <div className="pt-1 border-t border-[#D4DCE8]">
                        <button
                          type="button"
                          onClick={() => handleQueueMedication(rec, idx)}
                          className={`inline-flex w-full items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold transition ${
                            added
                              ? "border border-emerald-300 bg-emerald-50 text-emerald-800"
                              : "bg-[#1E40AF] text-white hover:bg-[#1E3A8A]"
                          }`}
                        >
                          {added ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Added to Post-Care Meds
                            </>
                          ) : (
                            <>
                              <Plus className="h-3.5 w-3.5" />
                              + Add to Post-Care Meds
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {treatmentPlan.disclaimer && (
              <p className="text-[11px] text-slate-500">{treatmentPlan.disclaimer}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
