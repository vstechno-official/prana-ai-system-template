"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";

interface DropdownTagPickerProps {
  label: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  customPlaceholder?: string;
  chipClassName?: string;
  allowCustom?: boolean;
}

export function DropdownTagPicker({
  label,
  options,
  selected,
  onChange,
  placeholder = "Select to add...",
  customPlaceholder = "Enter custom value...",
  chipClassName = "border-[#CBDDF5] bg-[#EFF6FF] text-[#1E40AF]",
  allowCustom = true,
}: DropdownTagPickerProps) {
  const [selectValue, setSelectValue] = useState("");
  const [customMode, setCustomMode] = useState(false);
  const [customInput, setCustomInput] = useState("");

  const availableOptions = options.filter(
    (opt) => !selected.some((s) => s.toLowerCase() === opt.toLowerCase())
  );

  function addValue(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (!selected.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      onChange([...selected, trimmed]);
    }
  }

  function handleSelectChange(val: string) {
    if (!val) return;
    if (val === "__custom__") {
      setCustomMode(true);
      setSelectValue("");
      return;
    }
    addValue(val);
    setSelectValue("");
  }

  function handleAddCustom() {
    if (!customInput.trim()) return;
    addValue(customInput);
    setCustomInput("");
    setCustomMode(false);
  }

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-bold uppercase tracking-[0.05em] text-[#52504B]">
        {label} ({selected.length})
      </label>

      <select
        aria-label={label}
        value={selectValue}
        onChange={(e) => handleSelectChange(e.target.value)}
        className="w-full border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
      >
        <option value="">{placeholder}</option>
        {availableOptions.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
        {allowCustom && <option value="__custom__">+ Add custom...</option>}
      </select>

      {customMode && (
        <div className="flex gap-1.5">
          <input
            type="text"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddCustom();
              }
            }}
            placeholder={customPlaceholder}
            className="flex-1 border border-[#D6D3CB] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#1C1B19] outline-none focus:border-[#1E3A5F]"
          />
          <button
            type="button"
            onClick={handleAddCustom}
            className="inline-flex items-center gap-1 border border-[#1E3A5F] bg-[#1E3A5F] px-2.5 py-1.5 text-xs font-bold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
          <button
            type="button"
            onClick={() => {
              setCustomMode(false);
              setCustomInput("");
            }}
            className="border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#52504B]"
          >
            Cancel
          </button>
        </div>
      )}

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {selected.map((item) => (
            <span
              key={item}
              className={`inline-flex items-center gap-1 border px-2 py-0.5 text-xs font-semibold ${chipClassName}`}
            >
              {item}
              <button
                type="button"
                onClick={() => onChange(selected.filter((x) => x !== item))}
                aria-label={`Remove ${item}`}
                className="opacity-70 hover:opacity-100 hover:text-[#8C1515]"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
