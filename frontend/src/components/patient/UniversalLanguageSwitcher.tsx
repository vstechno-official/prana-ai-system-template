"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe, Loader2 } from "lucide-react";
import { PATIENT_LANGUAGE_PRESETS, usePatientLanguage } from "@/lib/patientLanguage";

const QUICK_CODES = ["en-IN", "mr-IN", "hi-IN"];

export function UniversalLanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { lang, langLabel, setLang, t, translatingUi } = usePatientLanguage();
  const [open, setOpen] = useState(false);
  const [customInput, setCustomInput] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutside(ev: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const isQuick = QUICK_CODES.some((c) => c.toLowerCase() === lang.toLowerCase());
  const quickPresets = PATIENT_LANGUAGE_PRESETS.filter((p) => QUICK_CODES.includes(p.code));
  const extraPresets = PATIENT_LANGUAGE_PRESETS.filter((p) => !QUICK_CODES.includes(p.code));

  function applyCustomLanguage(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = customInput.trim();
    if (!trimmed) return;
    setLang(trimmed);
    setCustomInput("");
    setOpen(false);
  }

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <div className="inline-flex flex-wrap items-center border border-[#CEDFD1] bg-white p-0.5">
        {quickPresets.map((item) => {
          const active = lang.toLowerCase() === item.code.toLowerCase();
          return (
            <button
              key={item.code}
              type="button"
              onClick={() => setLang(item.code)}
              className={`px-2 py-1 text-xs font-bold transition ${
                active
                  ? "bg-[#166534] text-white"
                  : "text-[#3E4C43] hover:bg-[#EDF4EE] hover:text-[#161A17]"
              }`}
            >
              {compact && item.code === "en-IN" ? "EN" : item.nativeLabel}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="Choose any language"
          className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-bold transition ${
            !isQuick
              ? "bg-[#166534] text-white"
              : "text-[#3E4C43] hover:bg-[#EDF4EE] hover:text-[#161A17]"
          }`}
        >
          {translatingUi ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Globe className="h-3.5 w-3.5" />
          )}
          <span>{!isQuick ? langLabel : compact ? "Any" : t("choose_language")}</span>
          <ChevronDown className="h-3 w-3" />
        </button>
      </div>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-72 border border-[#CEDFD1] bg-white p-3 shadow-xl">
          <form onSubmit={applyCustomLanguage} className="flex gap-1.5 pb-2.5 border-b border-[#E6EFE8]">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder={t("any_language_placeholder")}
              className="min-w-0 flex-1 border border-[#D8DDD6] bg-[#FAF9F6] px-2.5 py-1.5 text-xs font-semibold text-[#161A17] outline-none focus:border-[#166534]"
            />
            <button
              type="submit"
              disabled={!customInput.trim()}
              className="bg-[#166534] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#14532D] disabled:opacity-45"
            >
              {t("apply_language")}
            </button>
          </form>

          <div className="mt-2 max-h-56 overflow-y-auto grid grid-cols-2 gap-1 pr-0.5">
            {extraPresets.map((item) => {
              const active =
                lang.toLowerCase() === item.code.toLowerCase() ||
                lang.toLowerCase() === item.label.toLowerCase();
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => {
                    setLang(item.code);
                    setOpen(false);
                  }}
                  className={`flex items-center justify-between gap-1 border px-2 py-1.5 text-left text-xs font-semibold transition ${
                    active
                      ? "border-[#166534] bg-[#EDF4EE] text-[#166534]"
                      : "border-[#E6EFE8] bg-[#FAF9F6] text-[#161A17] hover:border-[#166534]"
                  }`}
                >
                  <span className="truncate">
                    {item.nativeLabel}
                    {item.nativeLabel !== item.label ? ` (${item.label})` : ""}
                  </span>
                  {active && <Check className="h-3 w-3 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
