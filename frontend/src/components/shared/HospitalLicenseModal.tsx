"use client";

import { useState } from "react";
import { Building2, CheckCircle2, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import type { HospitalProfile } from "@/lib/types";

interface HospitalLicenseModalProps {
  open: boolean;
  hospitals: HospitalProfile[];
  activeBrand: HospitalProfile | null;
  onClose: () => void;
  onSelectBrand: (hospital: HospitalProfile | null) => void;
  onHospitalCreated: (hospital: HospitalProfile) => void;
}

export function HospitalLicenseModal({
  open,
  hospitals,
  activeBrand,
  onClose,
  onSelectBrand,
  onHospitalCreated,
}: HospitalLicenseModalProps) {
  const [tab, setTab] = useState<"activate" | "existing">("activate");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [departments, setDepartments] = useState("Internal Medicine, Cardiology, Neurology");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleRegisterHospital(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !city.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.registerHospital({
        name: name.trim(),
        city: city.trim(),
        departments: departments
          .split(",")
          .map((d) => d.trim())
          .filter(Boolean),
      });
      onHospitalCreated(created);
      onSelectBrand(created);
      setName("");
      setCity("");
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to register hospital");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-[#D4DCE8] bg-white p-6 shadow-xl sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#1E40AF] uppercase">
              <Building2 className="h-3.5 w-3.5" />
              Hospitals
            </div>
            <h2 className="mt-1 text-2xl font-bold text-[#111827]">
              Prana AI × Your Hospital
            </h2>
            <p className="mt-1 text-xs text-[#374151]">
              Set up a hospital workspace with your name across both patient and doctor portals.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close hospital modal"
            className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-[#F8F7F3] p-1">
          <button
            type="button"
            onClick={() => setTab("activate")}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              tab === "activate" ? "bg-[#1E40AF] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Add a Hospital
          </button>
          <button
            type="button"
            onClick={() => setTab("existing")}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              tab === "existing" ? "bg-[#1E40AF] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Existing Hospitals ({hospitals.length})
          </button>
        </div>

        {tab === "activate" ? (
          <form onSubmit={handleRegisterHospital} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Hospital Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Apollo City Care"
                  className="w-full rounded-xl border border-[#CBDDF5] bg-[#FAF8F2] px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  City
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g., Mumbai"
                  className="w-full rounded-xl border border-[#CBDDF5] bg-[#FAF8F2] px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Departments (comma separated)
              </label>
              <input
                type="text"
                value={departments}
                onChange={(e) => setDepartments(e.target.value)}
                className="w-full rounded-xl border border-[#CBDDF5] bg-[#FAF8F2] px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#1D4ED8]"
              />
            </div>

            {name.trim() && (
              <div className="rounded-2xl border border-emerald-200 bg-[#ECF5EE] px-4 py-3 text-xs font-bold text-[#15803D]">
                Preview Co-Branding: <span className="uppercase">Prana AI × {name.trim()}</span>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1E40AF] px-5 py-3 text-sm font-bold text-white hover:bg-[#1E3A8A] disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Building2 className="h-4 w-4" />}
              Launch Hospital Workspace
            </button>
          </form>
        ) : (
          <div className="mt-4 space-y-2 max-h-72 overflow-y-auto">
            {hospitals.map((h) => {
              const selected = activeBrand?.id === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => {
                    onSelectBrand(h);
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between rounded-2xl border p-3.5 text-left transition ${
                    selected
                      ? "border-[#1D4ED8] bg-[#EFF6FF]"
                      : "border-slate-200 bg-[#FAF8F2] hover:border-[#1D4ED8]/50"
                  }`}
                >
                  <div>
                    <div className="font-bold text-sm text-[#0F172A]">
                      Prana AI × {h.name}
                    </div>
                    <div className="text-xs text-slate-600">
                      {h.city} • {h.departments.join(", ")}
                    </div>
                  </div>
                  {selected && <CheckCircle2 className="h-5 w-5 shrink-0 text-[#1D4ED8]" />}
                </button>
              );
            })}
            {activeBrand && (
              <button
                type="button"
                onClick={() => {
                  onSelectBrand(null);
                  onClose();
                }}
                className="w-full rounded-xl border border-slate-200 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                Reset to Default Prana AI Branding
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
