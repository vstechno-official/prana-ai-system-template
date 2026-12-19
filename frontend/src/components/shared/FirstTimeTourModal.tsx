"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, X } from "lucide-react";

interface FirstTimeTourModalProps {
  role: "Patient" | "Doctor";
  userName: string;
  hospitalName?: string | null;
  onFinish: () => void;
}

interface TourStep {
  title: string;
  description: string;
  selector?: string;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function FirstTimeTourModal({
  role,
  userName,
  hospitalName,
  onFinish,
}: FirstTimeTourModalProps) {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const isDoctor = role === "Doctor";

  const patientSteps: TourStep[] = [
    {
      title: "Settings & Profile",
      selector: '[data-tour="patient-settings"]',
      description:
        "Save your age, gender, weight, height, and preferred hospital here so every doctor and chat uses it automatically.",
    },
    {
      title: "Your Doctors",
      selector: '[data-tour="patient-doctors"]',
      description:
        "Switch between doctors you have booked or chatted with, add another specialist, or share records.",
    },
    {
      title: "Find Doctor & Book",
      selector: '[data-tour="patient-match"]',
      description:
        "Filter by hospital, language, or specialty and book a date and time slot.",
    },
    {
      title: "Unified Visit Chat",
      selector: '[data-tour="patient-chat"]',
      description:
        "Answer pre-visit questions in English, Hindi, or Marathi and upload PDF reports. After your visit, the After-Visit tab unlocks here automatically.",
    },
    {
      title: "Drive & Appointments",
      selector: '[data-tour="patient-drive"]',
      description:
        "Store medical reports and allergies in Drive, manage doctor access, and sync booked visits to Google Calendar or .ICS.",
    },
    {
      title: "Voice & Senior Mode",
      selector: '[data-tour="patient-voice"]',
      description:
        "Use Voice or Senior Voice anytime to speak instead of typing.",
    },
  ];

  const doctorSteps: TourStep[] = [
    {
      title: `Welcome, ${userName}`,
      description: `This is your workspace${
        hospitalName ? ` for ${hospitalName}` : ""
      }. Patient chats stay separate from your clinical brief so you can scan what matters fast.`,
    },
    {
      title: "Patient queue",
      description:
        "Out-of-bounds pings rise to the top. Use + Add in the left sidebar to add an existing or new patient.",
    },
    {
      title: "Your brief rules",
      description:
        "Settings holds your brief rules, the after-visit switch, joining or leaving a hospital, your own clinic, and a slot you or an assistant can book.",
    },
    {
      title: "Patient Mini-Drive & reports",
      description:
        "Once a patient connects with you, review their allergy alerts, lab PDFs, and pooled AI findings in the Mini-Drive tab.",
    },
    {
      title: "After-visit plan & schedule",
      description:
        "Publish clear after-visit instructions, approved medications, and red flags so follow-up questions stay strictly within your plan.",
    },
  ];

  const steps = isDoctor ? doctorSteps : patientSteps;
  const current = steps[step];
  const isLast = step === steps.length - 1;
  const accent = isDoctor ? "#1E40AF" : "#166534";

  useEffect(() => {
    const selector = current.selector;
    if (!selector) {
      setRect(null);
      return;
    }

    const measure = () => {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) {
        setRect(null);
        return;
      }
      const pad = 6;
      setRect({
        top: Math.max(4, r.top - pad),
        left: Math.max(4, r.left - pad),
        width: Math.min(window.innerWidth - 8, r.width + pad * 2),
        height: Math.min(window.innerHeight - 8, r.height + pad * 2),
      });
    };

    const target = document.querySelector(selector) as HTMLElement | null;
    if (target) {
      target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    }
    const timer = window.setTimeout(measure, 90);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step, current.selector]);

  const cardWidth = 360;
  let cardTop: number | undefined;
  let cardLeft: number | undefined;

  if (rect && typeof window !== "undefined") {
    const spaceBelow = window.innerHeight - (rect.top + rect.height);
    const placeBelow = spaceBelow >= 210 || rect.top < 220;
    cardTop = placeBelow
      ? Math.min(window.innerHeight - 230, rect.top + rect.height + 12)
      : Math.max(12, rect.top - 220);
    cardLeft = Math.min(
      Math.max(12, rect.left),
      Math.max(12, window.innerWidth - cardWidth - 12)
    );
  }

  return (
    <div className="fixed inset-0 z-[70]">
      {rect ? (
        <>
          {/* Top dim/blur */}
          <div
            className="fixed inset-x-0 top-0 bg-slate-950/55 backdrop-blur-[2px]"
            style={{ height: rect.top }}
            onClick={onFinish}
          />
          {/* Bottom dim/blur */}
          <div
            className="fixed inset-x-0 bottom-0 bg-slate-950/55 backdrop-blur-[2px]"
            style={{ top: rect.top + rect.height }}
            onClick={onFinish}
          />
          {/* Left dim/blur */}
          <div
            className="fixed left-0 bg-slate-950/55 backdrop-blur-[2px]"
            style={{ top: rect.top, height: rect.height, width: rect.left }}
            onClick={onFinish}
          />
          {/* Right dim/blur */}
          <div
            className="fixed right-0 bg-slate-950/55 backdrop-blur-[2px]"
            style={{
              top: rect.top,
              height: rect.height,
              left: rect.left + rect.width,
            }}
            onClick={onFinish}
          />
          {/* Spotlight border */}
          <div
            className="pointer-events-none fixed"
            style={{
              top: rect.top,
              left: rect.left,
              width: rect.width,
              height: rect.height,
              border: `2px solid ${accent}`,
              boxShadow: "0 0 0 1px rgba(255,255,255,0.85)",
            }}
          />
        </>
      ) : (
        <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]" onClick={onFinish} />
      )}

      <div
        className={`fixed z-[75] w-full max-w-[360px] border bg-white p-5 shadow-2xl ${
          isDoctor ? "border-[#1E40AF]" : "border-[#166534]"
        }`}
        style={
          rect && cardTop !== undefined && cardLeft !== undefined
            ? { top: cardTop, left: cardLeft }
            : { top: "50%", left: "50%", transform: "translate(-50%, -50%)" }
        }
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-xs font-bold uppercase tracking-wider"
            style={{ color: accent }}
          >
            Tour {step + 1} / {steps.length}
          </span>

          <button
            type="button"
            onClick={onFinish}
            aria-label="Skip tour"
            className="inline-flex items-center gap-1 border border-slate-300 px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <X className="h-3.5 w-3.5" />
            Skip
          </button>
        </div>

        <h2 className="mt-3 font-title text-lg font-bold text-[#111827]">{current.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-[#374151]">{current.description}</p>

        <div className="mt-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {steps.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Go to step ${idx + 1}`}
                onClick={() => setStep(idx)}
                className="h-2 transition-all"
                style={{
                  width: idx === step ? "1.25rem" : "0.5rem",
                  backgroundColor: idx === step ? accent : "#CBD5E1",
                }}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => s - 1)}
                className="inline-flex items-center gap-1 border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}

            {isLast ? (
              <button
                type="button"
                onClick={onFinish}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white"
                style={{ backgroundColor: accent }}
              >
                <CheckCircle2 className="h-4 w-4" />
                Done
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white"
                style={{ backgroundColor: accent }}
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
