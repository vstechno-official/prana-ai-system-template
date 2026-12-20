"use client";

import { useEffect, useState } from "react";
import { BellRing, CheckCircle2, Loader2, Lock, Send } from "lucide-react";
import { api } from "@/lib/api";
import type { LedgerEntry, PostCareProtocolResponse } from "@/lib/types";

interface PostCarePublisherProps {
  patientId: string;
  doctorId: string;
  entries: LedgerEntry[];
  onPublished: () => Promise<void>;
  pendingMedications?: string[];
  onConsumePendingMedications?: () => void;
}

export function PostCarePublisher({
  patientId,
  doctorId,
  entries,
  onPublished,
  pendingMedications = [],
  onConsumePendingMedications,
}: PostCarePublisherProps) {
  const [instructions, setInstructions] = useState("");
  const [medsText, setMedsText] = useState("");
  const [flagsText, setFlagsText] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [currentProtocol, setCurrentProtocol] = useState<PostCareProtocolResponse | null>(null);
  const [loadedPairKey, setLoadedPairKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [queuedNotice, setQueuedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pairKey = `${patientId}:${doctorId}`;

  useEffect(() => {
    let active = true;
    setLoadedPairKey(null);
    setQueuedNotice(null);

    api
      .getPostCareInstructions(patientId, doctorId)
      .then((res) => {
        if (!active) return;
        setCurrentProtocol(res);
        if (res.protocol) {
          setInstructions(res.protocol.instructions || "");
          setMedsText((res.protocol.medications || []).join("\n"));
          setFlagsText((res.protocol.red_flags || []).join("\n"));
          setFollowUp(res.protocol.follow_up || "");
        } else {
          setInstructions("");
          setMedsText("");
          setFlagsText("");
          setFollowUp("");
        }
      })
      .catch(() => {
        if (!active) return;
        setInstructions("");
        setMedsText("");
        setFlagsText("");
        setFollowUp("");
      })
      .finally(() => {
        if (active) setLoadedPairKey(pairKey);
      });

    return () => {
      active = false;
    };
  }, [patientId, doctorId, pairKey]);

  useEffect(() => {
    if (loadedPairKey !== pairKey || pendingMedications.length === 0) return;

    setMedsText((prev) => {
      const existing = prev
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const additions = pendingMedications.filter((m) => m.trim() && !existing.includes(m.trim()));
      if (additions.length === 0) return prev;
      return [...existing, ...additions].join("\n");
    });
    setQueuedNotice(
      `Imported ${pendingMedications.length} AI-recommended medication item(s) into Medications below.`
    );
    onConsumePendingMedications?.();
  }, [loadedPairKey, pairKey, pendingMedications, onConsumePendingMedications]);

  const escalations = entries.filter((e) => e.content.entry_type === "doctor_escalation");

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!instructions.trim()) return;
    setSaving(true);
    setSavedNotice(false);
    setError(null);
    try {
      const res = await api.publishPostCareInstructions({
        patient_id: patientId,
        doctor_id: doctorId,
        instructions: instructions.trim(),
        medications: medsText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        red_flags: flagsText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        follow_up: followUp.trim() || undefined,
      });
      setCurrentProtocol(res);
      setSavedNotice(true);
      setQueuedNotice(null);
      await onPublished();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to publish post-care protocol");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      <form
        onSubmit={handlePublish}
        className="xl:col-span-7 space-y-4 border border-[#D4DCE8] bg-white p-5"
      >
        <div className="flex items-center justify-between">
          <div className="font-title flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E40AF] uppercase">
            <Lock className="h-4 w-4" />
            After-Visit Instructions
          </div>
          {currentProtocol?.protocol && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
              <CheckCircle2 className="h-3 w-3" /> Active
            </span>
          )}
        </div>

        {queuedNotice && (
          <div className="border border-[#CBDDF5] bg-[#EFF6FF] px-3 py-2 text-xs font-bold text-[#1E40AF]">
            {queuedNotice}
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
            Explicit Consultation Protocol
          </label>
          <textarea
            rows={4}
            required
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Exact post-consultation guidance. Patient after-visit Q&A answers only from this text..."
            className="w-full border border-[#D6D3CB] bg-[#FAF9F6] p-3 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
              Medications (one per line)
            </label>
            <textarea
              rows={4}
              value={medsText}
              onChange={(e) => setMedsText(e.target.value)}
              placeholder="Metformin 500mg after dinner"
              className="w-full rounded-xl border border-[#CBDDF5] bg-[#FAF8F2] p-3 text-xs text-slate-900 outline-none focus:border-[#1D4ED8]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
              Red-Flag Escalation Triggers (one per line)
            </label>
            <textarea
              rows={4}
              value={flagsText}
              onChange={(e) => setFlagsText(e.target.value)}
              placeholder="Fever > 101°F&#10;New chest tightness"
              className="w-full rounded-xl border border-[#CBDDF5] bg-[#FAF8F2] p-3 text-xs text-slate-900 outline-none focus:border-[#1D4ED8]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
            Follow-up Window
          </label>
          <input
            type="text"
            value={followUp}
            onChange={(e) => setFollowUp(e.target.value)}
            placeholder="e.g., Review fasting glucose log in 14 days"
            className="w-full rounded-xl border border-[#CBDDF5] bg-[#FAF8F2] px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#1D4ED8]"
          />
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">
            {error}
          </div>
        )}
        {savedNotice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
            After-visit plan saved. The patient can now ask questions only about these notes.
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1E40AF] disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          Seal &amp; Publish Protocol
        </button>
      </form>

      <div className="xl:col-span-5 border border-[#D4DCE8] bg-white p-5 space-y-3">
        <div className="font-title flex items-center gap-2 text-xs font-bold tracking-wider text-amber-700 uppercase">
          <BellRing className="h-4 w-4" />
          Questions outside your notes ({escalations.length})
        </div>
        {escalations.length === 0 ? (
          <p className="text-xs text-[#374151]">
            None so far. When a patient asks something not covered in your notes, Prana flags it
            here instead of guessing.
          </p>
        ) : (
          <div className="space-y-2.5 max-h-96 overflow-y-auto">
            {escalations.map((esc) => (
              <div
                key={esc.entry_id}
                className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs"
              >
                <div className="flex justify-between text-amber-900 font-bold">
                  <span>{String(esc.content.reason || "Out-of-bounds query")}</span>
                  <span className="font-mono-hash text-[10px]">
                    {esc.timestamp.slice(0, 19)}
                  </span>
                </div>
                <p className="mt-1 text-slate-800">&ldquo;{String(esc.content.question || "")}&rdquo;</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
