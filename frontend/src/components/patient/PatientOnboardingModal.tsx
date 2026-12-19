"use client";

import { useState } from "react";
import { Building2, CheckCircle2, Compass, Loader2, MapPin, Navigation } from "lucide-react";
import { api } from "@/lib/api";
import type { HospitalProfile, UserProfile } from "@/lib/types";

interface PatientOnboardingModalProps {
  open: boolean;
  user: UserProfile;
  hospitals: HospitalProfile[];
  onComplete: (updatedUser: UserProfile, chosenHospital: HospitalProfile | null) => void;
  onSkip: () => void;
}

export function PatientOnboardingModal({
  open,
  user,
  hospitals,
  onComplete,
  onSkip,
}: PatientOnboardingModalProps) {
  const cities = Array.from(new Set(hospitals.map((h) => h.city).filter(Boolean)));
  const [location, setLocation] = useState(user.location || cities[0] || "");
  const [preferredHospitalId, setPreferredHospitalId] = useState(
    user.preferred_hospital_id || ""
  );
  const [showAllHospitals, setShowAllHospitals] = useState(true);
  const [detectingLoc, setDetectingLoc] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const matchedHospitals =
    !showAllHospitals && location.trim()
      ? hospitals.filter((h) =>
          h.city.toLowerCase().includes(location.trim().toLowerCase())
        )
      : hospitals;

  const sortedHospitals = [...matchedHospitals].sort((a, b) => {
    const loc = location.trim().toLowerCase();
    if (!loc) return 0;
    const aMatch = a.city.toLowerCase().includes(loc) ? 0 : 1;
    const bMatch = b.city.toLowerCase().includes(loc) ? 0 : 1;
    return aMatch - bMatch;
  });

  function handleDetectLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    setDetectingLoc(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = `${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)}`;
        setLocation((prev) => prev || `Near ${coords}`);
        setDetectingLoc(false);
      },
      () => {
        setDetectingLoc(false);
      },
      { timeout: 3000 }
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateUserProfile(user.id, {
        location: location.trim(),
        preferred_hospital_id: preferredHospitalId,
      });
      const chosen = hospitals.find((h) => h.id === preferredHospitalId) || null;
      onComplete(updated, chosen);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save your preferences");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-sm">
      <div className="my-6 w-full max-w-xl rounded-2xl border border-[#D8DDD6] bg-white p-6 shadow-xl sm:p-7">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#166534]">
          <Compass className="h-4 w-4" />
          Quick Setup
        </div>
        <h2 className="mt-1.5 text-2xl font-bold text-[#161A17]">
          Where are you located, {user.full_name}?
        </h2>
        <p className="mt-1 text-sm text-[#3E4C43]">
          Pick your city and preferred hospital so Prana filters doctors near you automatically.
        </p>

        <form onSubmit={handleSave} className="mt-5 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase text-[#3E4C43]">
                <MapPin className="h-3.5 w-3.5 text-[#166534]" />
                Your Location / City
              </label>
              <button
                type="button"
                onClick={handleDetectLocation}
                disabled={detectingLoc}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#166534] hover:underline disabled:opacity-50"
              >
                <Navigation className="h-3 w-3" />
                {detectingLoc ? "Checking..." : "Use browser location"}
              </button>
            </div>

            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g., Mumbai, Pune, Bengaluru..."
              className="w-full rounded-xl border border-[#D8DDD6] bg-[#F8F7F3] px-3.5 py-2.5 text-sm font-semibold text-[#161A17] outline-none focus:border-[#166534]"
            />

            {cities.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {cities.map((city) => (
                  <button
                    key={city}
                    type="button"
                    onClick={() => setLocation(city)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                      location.toLowerCase() === city.toLowerCase()
                        ? "border-[#166534] bg-[#166534] text-white"
                        : "border-[#D8DDD6] bg-[#F8F7F3] text-[#3E4C43] hover:border-[#166534]"
                    }`}
                  >
                    {city}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase text-[#3E4C43]">
                <Building2 className="h-3.5 w-3.5 text-[#166534]" />
                Preferable Hospital
              </label>
              <button
                type="button"
                onClick={() => setShowAllHospitals((v) => !v)}
                className="text-xs font-bold text-[#166534] hover:underline"
              >
                {showAllHospitals ? "Filter by my city" : "Show all hospitals"}
              </button>
            </div>

            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
              {sortedHospitals.map((h) => {
                const selected = preferredHospitalId === h.id;
                const cityMatches =
                  location.trim() &&
                  h.city.toLowerCase().includes(location.trim().toLowerCase());
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setPreferredHospitalId(selected ? "" : h.id)}
                    className={`flex w-full items-center justify-between rounded-xl border p-3 text-left transition ${
                      selected
                        ? "border-[#166534] bg-[#EDF4EE]"
                        : "border-[#D8DDD6] bg-[#F8F7F3] hover:border-[#166534]/60"
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-title text-sm font-bold text-[#161A17]">{h.name}</span>
                        {cityMatches && (
                          <span className="rounded-md bg-[#EDF4EE] px-1.5 py-0.5 text-[10px] font-bold text-[#166534] border border-[#D8DDD6]">
                            Near you
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#3E4C43]">
                        {h.city} • {h.departments.slice(0, 3).join(", ")}
                      </div>
                    </div>
                    {selected && <CheckCircle2 className="h-5 w-5 shrink-0 text-[#166534]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={onSkip}
              className="rounded-xl border border-[#D8DDD6] bg-white px-4 py-2.5 text-xs font-bold text-[#3E4C43] hover:bg-slate-50"
            >
              Skip for now
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#166534] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#14532D] disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save &amp; Continue
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
