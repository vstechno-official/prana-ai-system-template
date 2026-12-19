"use client";

import { useState } from "react";
import { Building2, Plus, Trash2 } from "lucide-react";
import { getPracticeStartYearOptions, HOSPITAL_ROLE_OPTIONS } from "@/lib/clinicalOptions";
import type { HospitalAssociation, HospitalProfile } from "@/lib/types";

interface HospitalAssociationsEditorProps {
  associations: HospitalAssociation[];
  onChange: (next: HospitalAssociation[]) => void;
  hospitals: HospitalProfile[];
}

export function HospitalAssociationsEditor({
  associations,
  onChange,
  hospitals,
}: HospitalAssociationsEditorProps) {
  const yearOptions = getPracticeStartYearOptions();
  const [selectedHospId, setSelectedHospId] = useState<string>(hospitals[0]?.id || "__other__");
  const [customHospitalName, setCustomHospitalName] = useState("");
  const [customCity, setCustomCity] = useState("");
  const [role, setRole] = useState(HOSPITAL_ROLE_OPTIONS[0]);
  const [startYear, setStartYear] = useState<number>(new Date().getFullYear());
  const [endYear, setEndYear] = useState<number>(new Date().getFullYear());
  const [isCurrent, setIsCurrent] = useState(true);

  function handleAdd() {
    const matched = hospitals.find((h) => h.id === selectedHospId);
    const hospitalName = matched ? matched.name : customHospitalName.trim();
    const city = matched ? matched.city : customCity.trim();
    if (!hospitalName) return;

    const nextItem: HospitalAssociation = {
      hospital_id: matched ? matched.id : null,
      hospital_name: hospitalName,
      city,
      role,
      start_year: startYear,
      end_year: isCurrent ? null : endYear,
      is_current: isCurrent,
    };

    onChange([nextItem, ...associations]);
    setCustomHospitalName("");
    setCustomCity("");
  }

  function handleRemove(idx: number) {
    onChange(associations.filter((_, i) => i !== idx));
  }

  return (
    <div className="space-y-2.5">
      <label className="block text-xs font-bold uppercase tracking-[0.05em] text-[#52504B]">
        Hospital Associations — Past &amp; Current ({associations.length})
      </label>

      {associations.length > 0 && (
        <div className="divide-y divide-[#E9E7E0] border border-[#D6D3CB] bg-white">
          {associations.map((assoc, idx) => (
            <div
              key={`${assoc.hospital_name}-${idx}`}
              className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#1C1B19]">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-[#1E3A5F]" />
                  <span>{assoc.hospital_name}</span>
                  {assoc.city ? <span className="font-normal text-[#52504B]">({assoc.city})</span> : null}
                  {assoc.is_current && (
                    <span className="border border-[#CEDFD1] bg-[#EEF5F2] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#0F5C52]">
                      Current
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#52504B]">
                  {[
                    assoc.role,
                    assoc.start_year
                      ? `${assoc.start_year} – ${assoc.is_current ? "Present" : assoc.end_year || "Past"}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemove(idx)}
                aria-label={`Remove ${assoc.hospital_name}`}
                className="p-1 text-[#52504B] hover:text-[#8C1515]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="border border-[#D6D3CB] bg-[#FAF9F6] p-3 space-y-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select
            aria-label="Select hospital for association"
            value={selectedHospId}
            onChange={(e) => setSelectedHospId(e.target.value)}
            className="border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
          >
            {hospitals.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} ({h.city})
              </option>
            ))}
            <option value="__other__">Other / Past Hospital...</option>
          </select>

          <select
            aria-label="Role at hospital"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
          >
            {HOSPITAL_ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        {selectedHospId === "__other__" && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={customHospitalName}
              onChange={(e) => setCustomHospitalName(e.target.value)}
              placeholder="Hospital / clinic name"
              className="border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
            />
            <input
              type="text"
              value={customCity}
              onChange={(e) => setCustomCity(e.target.value)}
              placeholder="City"
              className="border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Association start year"
            value={startYear}
            onChange={(e) => setStartYear(Number(e.target.value))}
            className="border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1B19]"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                From {y}
              </option>
            ))}
          </select>

          {!isCurrent && (
            <select
              aria-label="Association end year"
              value={endYear}
              onChange={(e) => setEndYear(Number(e.target.value))}
              className="border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1B19]"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  To {y}
                </option>
              ))}
            </select>
          )}

          <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#1C1B19]">
            <input
              type="checkbox"
              checked={isCurrent}
              onChange={(e) => setIsCurrent(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#1E3A5F]"
            />
            Current
          </label>

          <button
            type="button"
            onClick={handleAdd}
            className="ml-auto inline-flex items-center gap-1 border border-[#1E3A5F] bg-[#1E3A5F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#162C49]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Association
          </button>
        </div>
      </div>
    </div>
  );
}
