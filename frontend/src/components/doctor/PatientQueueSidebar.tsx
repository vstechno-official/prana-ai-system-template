"use client";

import { useState } from "react";
import {
  AlertOctagon,
  BellRing,
  Building2,
  Loader2,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { PatientQueueItem, UserProfile } from "@/lib/types";

interface PatientQueueSidebarProps {
  doctorId: string;
  queue: PatientQueueItem[];
  allPatients: UserProfile[];
  selectedPatientId: string;
  onSelectPatient: (patientId: string) => void;
  onRefresh: () => void;
  onPatientAdded: (patientId: string) => Promise<void>;
  refreshing: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

type QueueFilter = "all" | "alerts" | "post-care";

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return "just now";
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

export function PatientQueueSidebar({
  doctorId,
  queue,
  allPatients,
  selectedPatientId,
  onSelectPatient,
  onRefresh,
  onPatientAdded,
  refreshing,
  mobileOpen,
  onCloseMobile,
}: PatientQueueSidebarProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [addMode, setAddMode] = useState<"existing" | "new">("existing");
  const [existingId, setExistingId] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPassword, setNewPassword] = useState("prana123");
  const [reason, setReason] = useState("Physician-initiated care plan");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const queuedIds = new Set(queue.map((q) => q.patient_id));
  const unlinkedPatients = allPatients.filter((p) => !queuedIds.has(p.id));

  async function handleAddPatient(e: React.FormEvent) {
    e.preventDefault();
    setAdding(true);
    setAddError(null);
    try {
      const payload =
        addMode === "existing"
          ? { patient_id: existingId || unlinkedPatients[0]?.id, reason }
          : {
              full_name: newName.trim(),
              email: newEmail.trim(),
              phone: newPhone.trim() || undefined,
              password: newPassword || "prana123",
              reason,
            };
      const res = await api.doctorAddPatient(doctorId, payload);
      setShowAddPanel(false);
      setNewName("");
      setNewEmail("");
      setNewPhone("");
      await onPatientAdded(res.patient_id);
    } catch (err: unknown) {
      setAddError(err instanceof Error ? err.message : "Could not add patient");
    } finally {
      setAdding(false);
    }
  }

  const filtered = queue.filter((item) => {
    const matchesSearch =
      !search.trim() ||
      item.full_name.toLowerCase().includes(search.toLowerCase()) ||
      item.last_preview.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (filter === "alerts") return item.has_emergency || item.has_escalation;
    if (filter === "post-care") return item.has_post_care_protocol;
    return true;
  });

  const content = (
    <div className="flex h-full flex-col bg-white border-r border-[#CBDDF5]">
      <div className="flex items-center justify-between border-b border-[#CBDDF5] bg-[#EFF6FF]/60 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-[#1E40AF]" />
          <span className="font-title text-sm font-bold tracking-wider text-[#111827] uppercase">
            Patients ({queue.length})
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAddPanel((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#1E40AF]"
          >
            <UserPlus className="h-3 w-3" />
            Add
          </button>
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh queue"
            className="rounded-lg border border-[#CBDDF5] bg-white p-1.5 text-slate-600 hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg border border-[#CBDDF5] bg-white p-1.5 text-slate-600 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {showAddPanel && (
        <form
          onSubmit={handleAddPatient}
          className="border-b border-[#CBDDF5] bg-[#EFF6FF] p-3 space-y-2 text-xs"
        >
          <div className="flex items-center justify-between font-bold text-[#1E40AF]">
            <span>Add Patient to Your Queue</span>
            <button type="button" onClick={() => setShowAddPanel(false)} className="underline">
              Close
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-white p-0.5 border border-[#CBDDF5]">
            <button
              type="button"
              onClick={() => setAddMode("existing")}
              className={`rounded py-1 font-bold ${
                addMode === "existing" ? "bg-[#1D4ED8] text-white" : "text-slate-600"
              }`}
            >
              Existing Patient
            </button>
            <button
              type="button"
              onClick={() => setAddMode("new")}
              className={`rounded py-1 font-bold ${
                addMode === "new" ? "bg-[#1D4ED8] text-white" : "text-slate-600"
              }`}
            >
              New Patient
            </button>
          </div>

          {addMode === "existing" ? (
            <select
              value={existingId || unlinkedPatients[0]?.id || ""}
              onChange={(e) => setExistingId(e.target.value)}
              className="w-full rounded-lg border border-[#CBDDF5] bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
            >
              {unlinkedPatients.length === 0 ? (
                <option value="">All registered patients already in queue</option>
              ) : (
                unlinkedPatients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.email})
                  </option>
                ))
              )}
            </select>
          ) : (
            <div className="space-y-1.5">
              <input
                type="text"
                required
                placeholder="Patient Full Name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-lg border border-[#CBDDF5] bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="email"
                required
                placeholder="Patient Email ID"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full rounded-lg border border-[#CBDDF5] bg-white px-2.5 py-1.5 text-xs"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="tel"
                  placeholder="Phone"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="rounded-lg border border-[#CBDDF5] bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  required
                  placeholder="Password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="rounded-lg border border-[#CBDDF5] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          )}

          <input
            type="text"
            placeholder="Reason / Note"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-lg border border-[#CBDDF5] bg-white px-2.5 py-1.5 text-xs"
          />

          {addError && <div className="text-rose-700 font-bold">{addError}</div>}

          <button
            type="submit"
            disabled={adding || (addMode === "existing" && unlinkedPatients.length === 0)}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] py-2 font-bold text-white hover:bg-[#1E40AF] disabled:opacity-45"
          >
            {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
            Add to Clinical Queue
          </button>
        </form>
      )}

      <div className="space-y-2.5 border-b border-[#CBDDF5] p-3 bg-[#FAF8F2]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter patients or symptoms..."
            className="w-full rounded-xl border border-[#CBDDF5] bg-white py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-[#1D4ED8]"
          />
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {[
            { id: "all" as const, label: "All" },
            { id: "alerts" as const, label: "Alerts" },
            { id: "post-care" as const, label: "Post-Care" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-lg py-1 text-xs font-bold transition ${
                filter === f.id
                  ? "bg-[#1D4ED8] text-white"
                  : "bg-white text-slate-600 border border-[#CBDDF5] hover:text-[#1D4ED8]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No patients in this doctor&apos;s queue match the current filter.
          </div>
        ) : (
          filtered.map((item) => {
            const active = item.patient_id === selectedPatientId;
            return (
              <button
                key={item.patient_id}
                type="button"
                onClick={() => {
                  onSelectPatient(item.patient_id);
                  onCloseMobile();
                }}
                className={`w-full px-4 py-3.5 text-left transition ${
                  active
                    ? "bg-[#EFF6FF] border-l-4 border-l-[#1D4ED8]"
                    : "hover:bg-[#FAF8F2]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        item.urgency_level === "critical"
                          ? "bg-rose-500 animate-pulse"
                          : item.urgency_level === "elevated"
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                      }`}
                    />
                    <span className="truncate font-bold text-sm text-[#0F172A]">
                      {item.full_name}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono-hash text-[11px] text-slate-500">
                    {formatRelativeTime(item.last_timestamp)}
                  </span>
                </div>

                {item.hospital_name && (
                  <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8]">
                    <Building2 className="h-3 w-3" />
                    {item.hospital_name}
                  </div>
                )}

                <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                  {item.last_preview || "Added to physician queue"}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-[#FAF8F2] px-1.5 py-0.5 font-mono-hash text-[10px] text-slate-700 border border-[#CBDDF5]">
                    {item.entry_count} entries
                  </span>
                  {item.appointment_time && (
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 border border-blue-200">
                      {item.appointment_time}
                    </span>
                  )}
                  {item.has_emergency && (
                    <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-300">
                      <AlertOctagon className="h-3 w-3" /> SOS
                    </span>
                  )}
                  {item.has_escalation && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-300">
                      <BellRing className="h-3 w-3" /> Ping
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:w-80 lg:shrink-0">{content}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-80 max-w-[85vw] h-full shadow-2xl">{content}</div>
          <div className="flex-1 bg-slate-900/40 backdrop-blur-sm" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
}
