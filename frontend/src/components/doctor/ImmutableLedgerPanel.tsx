"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import type { ImmutabilityProofResult, LedgerEntry } from "@/lib/types";

interface ImmutableLedgerPanelProps {
  entries: LedgerEntry[];
  chainValid: boolean;
  brokenAtEntryId?: string | null;
}

export function ImmutableLedgerPanel({
  entries,
  chainValid,
  brokenAtEntryId,
}: ImmutableLedgerPanelProps) {
  const [testing, setTesting] = useState(false);
  const [proof, setProof] = useState<ImmutabilityProofResult | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  async function runImmutabilityProbe() {
    setTesting(true);
    setProbeError(null);
    try {
      const res = await api.testImmutability();
      setProof(res);
    } catch (err) {
      setProof(null);
      setProbeError(err instanceof Error ? err.message : "Lock test failed. Is the API running?");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 border border-[#D4DCE8] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          {chainValid ? (
            <ShieldCheck className="h-6 w-6 text-emerald-600 shrink-0" />
          ) : (
            <ShieldAlert className="h-6 w-6 text-rose-600 shrink-0" />
          )}
          <div>
            <div className="font-title text-sm font-bold text-[#111827]">
              {chainValid
                ? "Record Log Verified"
                : `Hash Mismatch at ${brokenAtEntryId}`}
            </div>
            <div className="text-xs text-[#374151]">
              Append-only log ({entries.length} entries). Edits and deletes are blocked at the
              database level.
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={testing}
          onClick={runImmutabilityProbe}
          className="inline-flex items-center justify-center gap-2 border border-[#D4DCE8] bg-[#F7F8FA] px-4 py-2 text-xs font-bold text-[#1E3A5F] hover:border-[#1E3A5F] disabled:opacity-50"
        >
          {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
          Verify append-only lock
        </button>
      </div>

      {probeError && (
        <div className="border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          {probeError}
        </div>
      )}

      {proof && (
        <div className="border border-emerald-200 bg-emerald-50 p-4 text-xs space-y-2">
          <div className="flex items-center justify-between font-bold text-emerald-800">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" />
              Database Immutability Enforcement Verified
            </span>
            <span className="font-mono-hash text-[11px]">{proof.verified_at}</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-emerald-200 bg-white p-3">
              <div className="font-bold text-slate-900">
                UPDATE Blocked: {proof.update_blocked ? "TRUE" : "FALSE"}
              </div>
              <div className="mt-1 font-mono-hash text-[11px] text-amber-700">
                {proof.update_error || "No error returned"}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-white p-3">
              <div className="font-bold text-slate-900">
                DELETE Blocked: {proof.delete_blocked ? "TRUE" : "FALSE"}
              </div>
              <div className="mt-1 font-mono-hash text-[11px] text-amber-700">
                {proof.delete_error || "No error returned"}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        {entries.map((entry, idx) => {
          const isExpanded = expandedId === entry.entry_id;
          const etype = String(entry.content.entry_type || "event");
          return (
            <div
              key={entry.entry_id}
              className="border border-[#D4DCE8] bg-white p-4 transition hover:border-[#1E3A5F]/50"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-hash text-xs text-slate-500">#{idx + 1}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                      entry.role === "System"
                        ? "bg-slate-100 text-slate-800 border border-slate-300"
                        : entry.role === "User"
                        ? "bg-blue-50 text-[#1D4ED8] border border-blue-200"
                        : "bg-emerald-50 text-[#15803D] border border-emerald-200"
                    }`}
                  >
                    {entry.role}
                  </span>
                  <span className="text-xs font-bold text-[#0F172A]">{etype}</span>
                  {Boolean(entry.content.red_flag) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                      <AlertTriangle className="h-3 w-3" /> Red Flag
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-mono-hash text-[11px] text-slate-500">
                    {entry.timestamp.slice(0, 19)}Z
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : entry.entry_id)}
                    className="text-xs font-bold text-[#1D4ED8] hover:underline"
                  >
                    {isExpanded ? "Hide JSON" : "Inspect JSON"}
                  </button>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono-hash text-[11px] text-slate-500">
                <span>hash: {entry.entry_hash.slice(0, 18)}...</span>
                <span>prev: {entry.prev_hash.slice(0, 18)}...</span>
              </div>

              {isExpanded && (
                <pre className="mt-3 max-h-60 overflow-auto rounded-xl border border-[#CBDDF5] bg-[#FAF8F2] p-3 font-mono-hash text-[11px] text-slate-800">
                  {JSON.stringify(entry.content, null, 2)}
                </pre>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
