"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Share2, X } from "lucide-react";
import { api } from "@/lib/api";
import type { DoctorProfile, ShareRecordsResponse } from "@/lib/types";

interface ShareRecordModalProps {
  open: boolean;
  patientId: string;
  patientName: string;
  doctors: DoctorProfile[];
  initialSourceDoctorId?: string;
  lockSourceDoctor?: boolean;
  accent?: "patient" | "doctor";
  onClose: () => void;
  onShared?: (res: ShareRecordsResponse, targetDoctorId: string) => void;
}

export function ShareRecordModal({
  open,
  patientId,
  patientName,
  doctors,
  initialSourceDoctorId,
  lockSourceDoctor = false,
  accent = "patient",
  onClose,
  onShared,
}: ShareRecordModalProps) {
  const [sourceId, setSourceId] = useState(initialSourceDoctorId || doctors[0]?.id || "");
  const [targetId, setTargetId] = useState("");
  const [note, setNote] = useState("");
  const [includeBrief, setIncludeBrief] = useState(true);
  const [includeIntake, setIncludeIntake] = useState(true);
  const [includePostCare, setIncludePostCare] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ShareRecordsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const src = initialSourceDoctorId || doctors[0]?.id || "";
    setSourceId(src);
    const firstTarget = doctors.find((d) => d.id !== src)?.id || "";
    setTargetId(firstTarget);
    setNote("");
    setResult(null);
    setError(null);
  }, [open, initialSourceDoctorId, doctors]);

  if (!open) return null;

  const isDoc = accent === "doctor";
  const targetOptions = doctors.filter((d) => d.id !== sourceId);

  async function handleShare(e: React.FormEvent) {
    e.preventDefault();
    if (!sourceId || !targetId) return;
    setSubmitting(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.shareRecords({
        patient_id: patientId,
        source_doctor_id: sourceId,
        target_doctor_id: targetId,
        note: note.trim() || undefined,
        include_brief: includeBrief,
        include_intake: includeIntake,
        include_post_care: includePostCare,
      });
      setResult(res);
      onShared?.(res, targetId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to share clinical records");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div
        className={`w-full max-w-lg rounded-3xl border bg-white p-6 shadow-2xl ${
          isDoc ? "border-[#CBDDF5]" : "border-[#CEDFD1]"
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
                isDoc ? "bg-[#EFF6FF] text-[#1D4ED8]" : "bg-[#ECF5EE] text-[#15803D]"
              }`}
            >
              <Share2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#0F172A]">Share Clinical Records</h2>
              <p className="text-xs text-slate-600">
                Patient: <strong>{patientName}</strong> • Cross-doctor handoff sealed in the ledger
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleShare} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
              From Physician (Source Records)
            </label>
            <select
              disabled={lockSourceDoctor}
              value={sourceId}
              onChange={(e) => {
                const nextSrc = e.target.value;
                setSourceId(nextSrc);
                if (targetId === nextSrc) {
                  setTargetId(doctors.find((d) => d.id !== nextSrc)?.id || "");
                }
              }}
              className="w-full rounded-xl border border-slate-300 bg-[#F6F7F4] px-3 py-2.5 text-sm font-semibold text-slate-900 disabled:opacity-75"
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name} — {d.specialization}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
              Share With Physician (Receiving Doctor)
            </label>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-[#F6F7F4] px-3 py-2.5 text-sm font-semibold text-slate-900"
            >
              {targetOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name} — {d.specialization}
                  {d.hospital_name ? ` (${d.hospital_name})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-[#F6F7F4] p-3">
            <div className="text-xs font-bold text-slate-700 uppercase">Include in Handoff</div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={includeBrief}
                onChange={(e) => setIncludeBrief(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              Latest Clinical Brief summary
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={includeIntake}
                onChange={(e) => setIncludeIntake(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              Patient intake messages &amp; PDF lab/MRI excerpts
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={includePostCare}
                onChange={(e) => setIncludePostCare(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              Active post-care medications &amp; instructions
            </label>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
              Referral / Context Note (Optional)
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Sharing recent HbA1c & cardiac discharge summary for neurology review..."
              className="w-full rounded-xl border border-slate-300 bg-[#F6F7F4] p-2.5 text-xs text-slate-900 outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          {result && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-[#ECF5EE] px-3.5 py-2.5 text-xs font-bold text-[#15803D]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Shared {result.shared_entry_count} record(s) from {result.source_doctor_name} to{" "}
                {result.target_doctor_name}. It will appear in their ledger and clinical brief!
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting || !targetId}
              className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50 ${
                isDoc ? "bg-[#1D4ED8] hover:bg-[#1E40AF]" : "bg-[#15803D] hover:bg-[#166534]"
              }`}
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Share2 className="h-3.5 w-3.5" />}
              Share Records
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
