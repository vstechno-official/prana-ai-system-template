"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertOctagon,
  FileText,
  Loader2,
  Mic,
  Send,
} from "lucide-react";
import { api } from "@/lib/api";
import { renderFormattedMessage } from "@/lib/format";
import { usePatientLanguage } from "@/lib/patientLanguage";
import type { DoctorProfile, LedgerEntry, ParsedPdfReport, UserProfile } from "@/lib/types";
import { parseReportPdfFile, PdfAttachButton, PdfAttachedChip } from "./PdfReportUploader";
import {
  VoiceOrbOverlay,
  speakWithLanguage,
  type VoiceMessageItem,
} from "./VoiceOrbOverlay";

interface IntakeChatProps {
  patient: UserProfile;
  doctor: DoctorProfile;
  seniorMode: boolean;
  voiceOpen: boolean;
  onToggleVoice: (open: boolean) => void;
  onOpenProfile: () => void;
  refreshKey?: number;
}

export function IntakeChat({
  patient,
  doctor,
  seniorMode,
  voiceOpen,
  onToggleVoice,
  onOpenProfile: _onOpenProfile,
  refreshKey = 0,
}: IntakeChatProps) {
  const patientId = patient.id;
  const { lang, langLabel, t } = usePatientLanguage();
  const [messages, setMessages] = useState<VoiceMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [attachedReport, setAttachedReport] = useState<ParsedPdfReport | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [saveToMiniDrive, setSaveToMiniDrive] = useState(true);
  const [driveSavedNote, setDriveSavedNote] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [sending, setSending] = useState(false);
  const [redFlagReason, setRedFlagReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingHistory(true);
    setError(null);
    setRedFlagReason(null);
    api
      .getLedger(patientId, doctor.id)
      .then((res) => {
        if (!active) return;
        const parsed: VoiceMessageItem[] = [];
        for (const e of res.entries as LedgerEntry[]) {
          const et = String(e.content.entry_type || "");
          if (et === "intake_chat" || et === "intake_reply") {
            parsed.push({
              id: e.entry_id,
              role: e.role === "User" ? "User" : "Assistant",
              message: String(e.content.message || ""),
              reportFilename: e.content.report_filename
                ? String(e.content.report_filename)
                : undefined,
              inputMode: e.content.input_mode ? String(e.content.input_mode) : undefined,
              timestamp: e.timestamp,
            });
            if (e.content.red_flag && e.content.red_flag_reason) {
              setRedFlagReason(String(e.content.red_flag_reason));
            }
          }
        }
        setMessages(parsed);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load intake history");
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, [patientId, doctor.id, refreshKey]);

  useEffect(() => {
    if (seniorMode) {
      setAutoSpeak(true);
    }
  }, [seniorMode]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sending]);

  function speakText(text: string) {
    if (!autoSpeak) return;
    void speakWithLanguage(text, lang, seniorMode ? 0.9 : 1.0);
  }

  async function sendMessage(text: string, mode: "text" | "voice") {
    const trimmed = text.trim();
    if (!trimmed && !attachedReport) return;
    const finalMessage =
      trimmed || `Please review my attached medical report (${attachedReport?.filename}).`;

    const reportPayload = attachedReport;
    const shouldSaveToDrive = Boolean(reportPayload && saveToMiniDrive);
    setInput("");
    setAttachedReport(null);
    setDriveSavedNote(null);
    setSending(true);
    setError(null);

    const optimisticId = `optimistic-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        role: "User",
        message: finalMessage,
        reportFilename: reportPayload?.filename,
        inputMode: mode,
        timestamp: new Date().toISOString(),
      },
    ]);

    try {
      const res = await api.intakeChat({
        patient_id: patientId,
        doctor_id: doctor.id,
        message: finalMessage,
        report_text: reportPayload?.text,
        report_filename: reportPayload?.filename,
        input_mode: mode,
        language: lang,
      });

      if (shouldSaveToDrive && reportPayload) {
        api
          .uploadPatientReport(patientId, {
            title: reportPayload.filename.replace(/\.pdf$/i, "").replace(/[_-]+/g, " "),
            category: "lab_report",
            filename: reportPayload.filename,
            mime_type: "application/pdf",
            file_size: reportPayload.charCount || reportPayload.text.length,
            extracted_text: reportPayload.text,
          })
          .then(() => {
            setDriveSavedNote(`Saved "${reportPayload.filename}" to your Health Mini-Drive.`);
          })
          .catch(() => {});
      }

      if (res.red_flag_detected && res.red_flag_reason) {
        setRedFlagReason(res.red_flag_reason);
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticId),
        {
          id: res.user_entry.entry_id,
          role: "User",
          message: finalMessage,
          reportFilename: reportPayload?.filename,
          inputMode: mode,
          timestamp: res.user_entry.timestamp,
        },
        {
          id: res.assistant_entry.entry_id,
          role: "Assistant",
          message: res.reply,
          timestamp: res.assistant_entry.timestamp,
        },
      ]);

      if (mode === "voice" || voiceOpen) {
        speakText(res.reply);
      }
    } catch (err: unknown) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      if (trimmed) {
        setInput((prev) => prev || trimmed);
      }
      if (reportPayload) {
        setAttachedReport((prev) => prev ?? reportPayload);
      }
      setError(err instanceof Error ? err.message : "Unable to reach Prana Intake Engine");
    } finally {
      setSending(false);
    }
  }

  const lastAssistantReply =
    [...messages].reverse().find((m) => m.role === "Assistant")?.message || "";

  return (
    <div className="space-y-4">
      {redFlagReason && (
        <div className="flex flex-col gap-3 rounded-3xl border border-rose-500/40 bg-rose-50 p-4 text-rose-950 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0 text-rose-600" />
            <div>
              <div className="font-bold text-rose-900">
                Acute Warning Detected: {redFlagReason}
              </div>
              <div className="text-xs text-rose-800">
                If this is an emergency, call 112.
              </div>
            </div>
          </div>
        </div>
      )}

      {seniorMode || voiceOpen ? (
        <VoiceOrbOverlay
          open={true}
          seniorMode={seniorMode}
          lockedVoiceOnly={seniorMode}
          doctorName={doctor.full_name}
          doctorSpecialization={doctor.specialization}
          autoSpeak={autoSpeak}
          onToggleAutoSpeak={() => setAutoSpeak((v) => !v)}
          onClose={() => onToggleVoice(false)}
          onSendTranscript={(t) => sendMessage(t, "voice")}
          lastAssistantReply={lastAssistantReply}
          busy={sending}
          messages={messages}
          loadingHistory={loadingHistory}
          attachedReport={attachedReport}
          pdfError={pdfError}
          saveToMiniDrive={saveToMiniDrive}
          driveSavedNote={driveSavedNote}
          error={error}
          onAttachReport={(r) => {
            setAttachedReport(r);
            setPdfError(null);
            setDriveSavedNote(null);
          }}
          onRemoveReport={() => {
            setAttachedReport(null);
            setPdfError(null);
          }}
          onToggleSaveToDrive={setSaveToMiniDrive}
          onPdfError={setPdfError}
        />
      ) : (
        <div className="flex flex-col border border-[#D8DDD6] bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8DDD6] bg-[#EDF4EE]/80 px-5 py-3.5">
          <div>
            <div className="font-title text-sm font-bold text-[#161A17]">
              {t("chat_before_visit", { name: doctor.full_name })}
            </div>
            <div className="text-xs text-[#3E4C43]">
              {doctor.specialization}
            </div>
          </div>

          <span className="border border-[#CEDFD1] bg-white px-2.5 py-1 text-xs font-bold text-[#166534]">
            {langLabel}
          </span>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6 min-h-[340px] max-h-[500px] bg-[#F7F5F0]/45">
          {loadingHistory ? (
            <div className="flex items-center gap-2 py-10 justify-center text-sm text-[#3E4C43]">
              <Loader2 className="h-5 w-5 animate-spin text-[#166534]" />
              Loading your chat...
            </div>
          ) : messages.length === 0 ? (
            <div className="border border-[#CEDFD1] bg-white p-5 text-[#374C40] space-y-2">
              <div className={`font-bold text-[#111D16] ${seniorMode ? "text-lg" : "text-base"}`}>
                {t("chat_empty_title")}
              </div>
              <p className="text-sm">{t("chat_empty_desc")}</p>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === "User" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[78%] px-4 py-3.5 ${
                    m.role === "User"
                      ? "bg-[#1B4332] text-white"
                      : "border border-[#D6E0D9] bg-white text-[#17231C]"
                  }`}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] opacity-80">
                    <span className="font-bold uppercase tracking-wider">
                      {m.role === "User" ? "You" : "Prana Intake"}
                    </span>
                    {m.inputMode === "voice" && (
                      <span className="inline-flex items-center gap-1 bg-white/15 px-2 py-0.5">
                        <Mic className="h-3 w-3" /> Voice
                      </span>
                    )}
                    {m.reportFilename && (
                      <span className="inline-flex items-center gap-1 bg-[#D4754E]/90 px-2 py-0.5 text-white">
                        <FileText className="h-3 w-3" /> {m.reportFilename}
                      </span>
                    )}
                  </div>
                  <p
                    className={`whitespace-pre-wrap leading-relaxed ${
                      seniorMode ? "text-lg" : "text-[15px]"
                    }`}
                  >
                    {renderFormattedMessage(m.message)}
                  </p>
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 border border-[#D6E0D9] bg-white px-4 py-3 text-sm text-[#495E54]">
                <Loader2 className="h-4 w-4 animate-spin text-[#2D6A4F]" />
                Prana is logging &amp; analyzing symptoms...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div
          className="border-t border-[#D6E0D9] bg-white p-4 space-y-2.5"
          onDragOver={(e) => e.preventDefault()}
          onDrop={async (e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (!f) return;
            try {
              setPdfError(null);
              const parsed = await parseReportPdfFile(f);
              setAttachedReport(parsed);
              setDriveSavedNote(null);
            } catch (err: unknown) {
              setPdfError(err instanceof Error ? err.message : "Failed to parse PDF locally.");
            }
          }}
        >
          <PdfAttachedChip
            attachedReport={attachedReport}
            parseError={pdfError}
            saveToDrive={saveToMiniDrive}
            onToggleSaveToDrive={setSaveToMiniDrive}
            onRemove={() => {
              setAttachedReport(null);
              setPdfError(null);
            }}
          />

          {driveSavedNote && (
            <div className="border border-emerald-300 bg-[#ECF5EE] px-3.5 py-2 text-xs font-bold text-[#15803D]">
              {driveSavedNote}
            </div>
          )}

          {error && (
            <div className="border border-[#D4754E]/40 bg-[#FCECE5] px-3.5 py-2 text-xs font-semibold text-[#9A3412]">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input, "text");
            }}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <div className="flex flex-1 items-center gap-2">
              <PdfAttachButton
                disabled={sending}
                onAttach={(r) => {
                  setAttachedReport(r);
                  setPdfError(null);
                  setDriveSavedNote(null);
                }}
                onError={setPdfError}
              />
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t("chat_placeholder")}
                className={`h-12 flex-1 border border-[#D6E0D9] bg-[#F7F5F0] px-4 text-[#17231C] outline-none focus:border-[#1B4332] ${
                  seniorMode ? "text-lg" : "text-base"
                }`}
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-tour="patient-voice"
                onClick={() => onToggleVoice(!voiceOpen)}
                className={`inline-flex h-12 items-center justify-center gap-1.5 border px-4 text-sm font-bold transition ${
                  voiceOpen
                    ? "border-[#D4754E] bg-[#D4754E] text-white"
                    : "border-[#D6E0D9] bg-[#EBF3EE] text-[#1B4332] hover:bg-[#DCEAE1]"
                }`}
              >
                <Mic className="h-4 w-4" />
                {t("voice_button")}
              </button>
              <button
                type="submit"
                disabled={sending || (!input.trim() && !attachedReport)}
                className="flex-1 sm:flex-none inline-flex h-12 items-center justify-center gap-2 bg-[#1B4332] px-6 text-sm font-bold text-white transition hover:bg-[#133024] disabled:opacity-45"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {t("send_button")}
              </button>
            </div>
          </form>
        </div>
        </div>
      )}
    </div>
  );
}
