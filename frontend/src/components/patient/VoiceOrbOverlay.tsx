"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  FileText,
  Loader2,
  MessageSquare,
  Mic,
  Play,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api } from "@/lib/api";
import { renderFormattedMessage } from "@/lib/format";
import { resolveLanguageLabel, usePatientLanguage } from "@/lib/patientLanguage";
import type { ParsedPdfReport, VoiceLanguage, VoiceSuggestionItem } from "@/lib/types";
import { parseReportPdfFile, PdfAttachButton, PdfAttachedChip } from "./PdfReportUploader";

export interface VoiceMessageItem {
  id: string;
  role: "User" | "Assistant";
  message: string;
  reportFilename?: string;
  inputMode?: string;
  timestamp: string;
}

interface VoiceOrbOverlayProps {
  open: boolean;
  seniorMode: boolean;
  lockedVoiceOnly?: boolean;
  doctorName?: string;
  doctorSpecialization?: string;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  onClose: () => void;
  onSendTranscript: (transcript: string) => void;
  lastAssistantReply: string;
  busy: boolean;
  messages: VoiceMessageItem[];
  loadingHistory?: boolean;
  attachedReport: ParsedPdfReport | null;
  pdfError: string | null;
  saveToMiniDrive: boolean;
  driveSavedNote: string | null;
  error: string | null;
  onAttachReport: (report: ParsedPdfReport) => void;
  onRemoveReport: () => void;
  onToggleSaveToDrive: (next: boolean) => void;
  onPdfError: (msg: string | null) => void;
}

const ttsCache = new Map<string, string>();
let activeAudio: HTMLAudioElement | null = null;
let playbackSeq = 0;

function pickBrowserSpeechVoice(lang: VoiceLanguage): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length === 0) return null;
  const lower = (s: string) => s.toLowerCase();
  const clean = lower(lang.trim());
  const prefix = clean.split("-")[0];
  const label = lower(resolveLanguageLabel(lang));

  return (
    voices.find((v) => lower(v.lang) === clean) ||
    voices.find((v) => prefix.length >= 2 && lower(v.lang).startsWith(prefix)) ||
    voices.find((v) => label && lower(v.name).includes(label)) ||
    voices.find((v) => lower(v.lang) === "en-in") ||
    voices.find((v) => lower(v.lang).startsWith("en")) ||
    null
  );
}

function fallbackBrowserSpeak(text: string, lang: VoiceLanguage, rate: number): void {
  if (!text || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = pickBrowserSpeechVoice(lang);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = lang;
  }
  utterance.rate = rate;
  window.speechSynthesis.speak(utterance);
}

export function stopVoiceAudio(): void {
  playbackSeq += 1;
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
    }
    activeAudio = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakWithLanguage(
  text: string,
  lang: VoiceLanguage,
  rate = 1.0
): Promise<void> {
  const clean = text.trim();
  if (!clean || typeof window === "undefined") return;

  stopVoiceAudio();
  const mySeq = playbackSeq;
  const cacheKey = `${lang}:${clean}`;

  try {
    let dataUrl = ttsCache.get(cacheKey);
    if (!dataUrl) {
      const res = await api.synthesizeVoiceSpeech({ text: clean, language: lang });
      if (mySeq !== playbackSeq) return;
      dataUrl = `data:${res.mime_type || "audio/wav"};base64,${res.audio_base64}`;
      if (ttsCache.size >= 30) {
        const oldestKey = ttsCache.keys().next().value;
        if (oldestKey) ttsCache.delete(oldestKey);
      }
      ttsCache.set(cacheKey, dataUrl);
    }

    const audio = new Audio(dataUrl);
    audio.playbackRate = rate;
    activeAudio = audio;
    audio.onended = () => {
      if (activeAudio === audio) activeAudio = null;
    };
    await audio.play();
  } catch {
    if (mySeq !== playbackSeq) return;
    fallbackBrowserSpeak(clean, lang, rate);
  }
}

function pickSupportedRecordingMime(): string {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read recorded audio."));
    reader.readAsDataURL(blob);
  });
}

function applySuggestionToDraft(draft: string, item: VoiceSuggestionItem): string {
  if (item.replace_target) {
    const idx = draft.toLowerCase().indexOf(item.replace_target.toLowerCase());
    if (idx >= 0) {
      return (
        draft.slice(0, idx) +
        item.term +
        draft.slice(idx + item.replace_target.length)
      );
    }
  }
  const trimmed = draft.trimEnd();
  if (!trimmed) return item.term;
  const separator = /[\s,(/-]$/.test(trimmed) ? " " : ", ";
  return `${trimmed}${separator}${item.term}`;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function VoiceOrbOverlay({
  open,
  seniorMode,
  lockedVoiceOnly = false,
  doctorName,
  doctorSpecialization,
  autoSpeak,
  onToggleAutoSpeak,
  onClose,
  onSendTranscript,
  lastAssistantReply,
  busy,
  messages,
  loadingHistory = false,
  attachedReport,
  pdfError,
  saveToMiniDrive,
  driveSavedNote,
  error,
  onAttachReport,
  onRemoveReport,
  onToggleSaveToDrive,
  onPdfError,
}: VoiceOrbOverlayProps) {
  const { lang, langLabel, t } = usePatientLanguage();
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const streamBottomRef = useRef<HTMLDivElement | null>(null);
  const lastSuggestedTextRef = useRef<string>("");

  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [suggestions, setSuggestions] = useState<VoiceSuggestionItem[]>([]);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [micSupported, setMicSupported] = useState(true);

  function cleanupRecorderStream() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    const supported = Boolean(
      typeof MediaRecorder !== "undefined" &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === "function"
    );
    setMicSupported(supported);
    return () => {
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
          mediaRecorderRef.current.stop();
        }
      } catch {
      }
      cleanupRecorderStream();
      stopVoiceAudio();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    streamBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [open, messages.length, busy]);

  useEffect(() => {
    if (!open) return;
    const trimmed = draftText.trim();
    if (trimmed.length < 4 || recording || transcribing) return;
    if (trimmed === lastSuggestedTextRef.current) return;

    const timer = window.setTimeout(() => {
      void fetchSuggestionsForDraft(trimmed);
    }, 1100);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftText, open, lang, recording, transcribing]);

  if (!open) return null;

  async function fetchSuggestionsForDraft(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    lastSuggestedTextRef.current = trimmed;
    setSuggesting(true);
    try {
      const res = await api.suggestVoiceTerms({
        text: trimmed,
        language: lang,
        doctor_specialization: doctorSpecialization,
        context_prompt: lastAssistantReply || undefined,
      });
      setSuggestions(res.suggestions || []);
    } catch {
    } finally {
      setSuggesting(false);
    }
  }

  async function startRecording() {
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicSupported(false);
      setVoiceError("Audio recording is unavailable in this browser. Type your message below.");
      return;
    }

    stopVoiceAudio();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = pickSupportedRecordingMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const recordedMime = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: recordedMime });
        chunksRef.current = [];
        cleanupRecorderStream();
        setRecording(false);
        setRecordSeconds(0);

        if (blob.size < 200) {
          setVoiceError("No audio captured. Tap Speak and talk clearly into your microphone.");
          return;
        }

        setTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await api.transcribeVoice({
            audio_base64: audioBase64,
            mime_type: recordedMime,
            language: lang,
            doctor_specialization: doctorSpecialization,
            context_prompt: lastAssistantReply || undefined,
          });

          const spoken = (res.transcript || "").trim();
          if (!spoken) {
            setVoiceError("No clear speech detected. Try again or type directly below.");
          } else {
            setDraftText((prev) => {
              const next = prev.trim() ? `${prev.trimEnd()} ${spoken}` : spoken;
              lastSuggestedTextRef.current = next.trim();
              return next;
            });
          }
          if (res.suggestions && res.suggestions.length > 0) {
            setSuggestions(res.suggestions);
          }
        } catch (err: unknown) {
          setVoiceError(
            err instanceof Error ? err.message : "Could not transcribe voice recording."
          );
        } finally {
          setTranscribing(false);
        }
      };

      recorder.onerror = () => {
        cleanupRecorderStream();
        setRecording(false);
        setRecordSeconds(0);
        setVoiceError("Microphone recording stopped unexpectedly.");
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setRecordSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err: unknown) {
      cleanupRecorderStream();
      setRecording(false);
      setVoiceError(
        err instanceof Error && err.name === "NotAllowedError"
          ? "Microphone permission denied. Allow microphone access and try again."
          : err instanceof Error
          ? err.message
          : "Unable to access microphone."
      );
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        cleanupRecorderStream();
        setRecording(false);
      }
    } else {
      cleanupRecorderStream();
      setRecording(false);
    }
  }

  function handleConfirmSend() {
    const trimmed = draftText.trim();
    if (!trimmed && !attachedReport) return;
    if (recording) stopRecording();
    lastSuggestedTextRef.current = "";
    setDraftText("");
    setSuggestions([]);
    setVoiceError(null);
    onSendTranscript(trimmed);
  }

  function handleApplySuggestion(item: VoiceSuggestionItem) {
    setDraftText((prev) => {
      const updated = applySuggestionToDraft(prev, item);
      lastSuggestedTextRef.current = updated.trim();
      return updated;
    });
    setSuggestions((prev) => prev.filter((s) => s.term !== item.term));
  }

  const canSend = !busy && !transcribing && !recording && Boolean(draftText.trim() || attachedReport);

  return (
    <div className="flex flex-col border border-[#CEDFD1] bg-white overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CEDFD1] bg-[#EDF4EE]/85 px-4 py-3 sm:px-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-title text-sm font-bold text-[#161A17]">
              {lockedVoiceOnly
                ? `${t("voice_senior_title")}${doctorName ? ` • ${doctorName}` : ""}`
                : `${t("voice_live_title")}${doctorName ? ` • ${doctorName}` : ""}`}
            </span>
            <span className="border border-[#A7D3C5] bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#0F5C52]">
              {recording
                ? `${t("voice_recording")} ${formatTimer(recordSeconds)}`
                : transcribing
                ? t("voice_transcribing_short")
                : `${t("voice_ready")} • ${langLabel}`}
            </span>
          </div>
          {doctorSpecialization && (
            <div className="text-xs text-[#3E4C43]">{doctorSpecialization}</div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (autoSpeak) stopVoiceAudio();
              onToggleAutoSpeak();
            }}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-bold transition ${
              autoSpeak
                ? "border-[#166534] bg-[#166534] text-white"
                : "border-[#D8DDD6] bg-white text-[#3E4C43] hover:bg-[#EDF4EE]"
            }`}
          >
            {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            {autoSpeak ? t("voice_auto_speak_on") : t("voice_auto_speak_off")}
          </button>

          {!lockedVoiceOnly && (
            <button
              type="button"
              onClick={() => {
                if (recording) stopRecording();
                stopVoiceAudio();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 border border-[#D8DDD6] bg-white px-3 py-1.5 text-xs font-bold text-[#161A17] hover:bg-[#EDF4EE]"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {t("voice_text_chat")}
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Conversation Stream */}
      <div className="flex-1 space-y-3 overflow-y-auto bg-[#F7F5F0]/55 p-4 sm:p-5 min-h-[260px] max-h-[360px]">
        {loadingHistory ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-[#3E4C43]">
            <Loader2 className="h-5 w-5 animate-spin text-[#166534]" />
            Loading...
          </div>
        ) : messages.length === 0 ? (
          <div className="border border-[#CEDFD1] bg-white p-4 text-[#374C40] space-y-1.5">
            <div className={`font-bold text-[#111D16] ${seniorMode ? "text-lg" : "text-base"}`}>
              {t("voice_empty_title")}
            </div>
            <p className="text-sm">{t("voice_empty_desc")}</p>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === "User" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[90%] sm:max-w-[80%] px-4 py-3 ${
                  m.role === "User"
                    ? "bg-[#1B4332] text-white"
                    : "border border-[#D6E0D9] bg-white text-[#17231C]"
                }`}
              >
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2 opacity-80">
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

                  {m.role === "Assistant" && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void speakWithLanguage(m.message, lang, seniorMode ? 0.9 : 1.0)}
                        className="inline-flex items-center gap-1 border border-[#CEDFD1] bg-[#EDF4EE] px-2 py-0.5 text-[11px] font-bold text-[#166534] hover:bg-[#DCEAE1]"
                      >
                        <Play className="h-3 w-3" />
                        {t("replay_audio")}
                      </button>
                      <button
                        type="button"
                        onClick={stopVoiceAudio}
                        className="inline-flex items-center gap-1 border border-[#D6E0D9] bg-white px-2 py-0.5 text-[11px] font-bold text-[#3E4C43] hover:bg-slate-50"
                      >
                        <Square className="h-3 w-3" />
                        {t("stop_audio")}
                      </button>
                    </div>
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

        {busy && (
          <div className="flex justify-start">
            <div className="inline-flex items-center gap-2 border border-[#D6E0D9] bg-white px-4 py-2.5 text-sm text-[#495E54]">
              <Loader2 className="h-4 w-4 animate-spin text-[#2D6A4F]" />
              Prana is logging &amp; preparing reply...
            </div>
          </div>
        )}
        <div ref={streamBottomRef} />
      </div>

      {/* Editable Live Transcript & Voice Controls */}
      <div
        className="border-t border-[#D6E0D9] bg-white p-4 sm:p-5 space-y-3"
        onDragOver={(e) => e.preventDefault()}
        onDrop={async (e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (!f) return;
          try {
            onPdfError(null);
            const parsed = await parseReportPdfFile(f);
            onAttachReport(parsed);
          } catch (err: unknown) {
            onPdfError(err instanceof Error ? err.message : "Failed to parse PDF locally.");
          }
        }}
      >
        <PdfAttachedChip
          attachedReport={attachedReport}
          parseError={pdfError}
          saveToDrive={saveToMiniDrive}
          onToggleSaveToDrive={onToggleSaveToDrive}
          onRemove={onRemoveReport}
        />

        {driveSavedNote && (
          <div className="border border-emerald-300 bg-[#ECF5EE] px-3.5 py-2 text-xs font-bold text-[#15803D]">
            {driveSavedNote}
          </div>
        )}

        {(voiceError || error) && (
          <div className="border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800">
            {voiceError || error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-tour="patient-voice"
            disabled={!micSupported || transcribing || busy}
            onClick={recording ? stopRecording : startRecording}
            className={`inline-flex items-center gap-2 px-4 py-2.5 font-bold transition disabled:opacity-50 ${
              seniorMode ? "text-base" : "text-sm"
            } ${
              recording
                ? "bg-[#B45309] text-white hover:bg-[#92400E]"
                : "bg-[#166534] text-white hover:bg-[#14532D]"
            }`}
          >
            {transcribing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : recording ? (
              <Square className="h-4 w-4" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
            {transcribing
              ? t("voice_transcribing")
              : recording
              ? `${t("voice_stop_transcribe")} (${formatTimer(recordSeconds)})`
              : t("voice_tap_speak")}
          </button>

          <button
            type="button"
            disabled={!draftText.trim() || suggesting || recording || transcribing}
            onClick={() => void fetchSuggestionsForDraft(draftText)}
            className="inline-flex items-center gap-1.5 border border-[#CEDFD1] bg-[#EDF4EE] px-3 py-2 text-xs font-bold text-[#166534] hover:bg-[#DCEAE1] disabled:opacity-45"
          >
            {suggesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {t("voice_suggest_btn")}
          </button>
        </div>

        <textarea
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canSend) {
              e.preventDefault();
              handleConfirmSend();
            }
          }}
          rows={3}
          placeholder={t("voice_placeholder")}
          className={`w-full min-h-[92px] max-h-[180px] overflow-y-auto resize-y border border-[#CEDFD1] bg-[#FAF9F6] px-3.5 py-3 text-[#17231C] outline-none focus:border-[#166534] ${
            seniorMode ? "text-lg" : "text-base"
          }`}
        />

        {(suggestions.length > 0 || suggesting) && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#3E4C43]">
              <Sparkles className="h-3 w-3 text-[#166534]" />
              {t("voice_suggestions_label")}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((item) => {
                const isReplace = Boolean(
                  item.replace_target &&
                    draftText.toLowerCase().includes(item.replace_target.toLowerCase())
                );
                return (
                  <button
                    key={`${item.category}-${item.term}-${item.replace_target || ""}`}
                    type="button"
                    onClick={() => handleApplySuggestion(item)}
                    className="inline-flex items-center gap-1 border border-[#A7D3C5] bg-[#EEF5F2] px-2.5 py-1 text-xs font-bold text-[#0A423B] hover:bg-[#DCEAE1]"
                  >
                    {isReplace ? (
                      <>
                        <Check className="h-3 w-3" />
                        Fix &ldquo;{item.replace_target}&rdquo; → {item.term}
                      </>
                    ) : (
                      <>+ {item.term}</>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PdfAttachButton
              disabled={busy}
              onAttach={onAttachReport}
              onError={onPdfError}
            />
            {draftText.trim() && (
              <button
                type="button"
                onClick={() => {
                  lastSuggestedTextRef.current = "";
                  setDraftText("");
                  setSuggestions([]);
                }}
                className="border border-[#D6E0D9] bg-white px-3 py-2 text-xs font-bold text-[#3E4C43] hover:bg-slate-50"
              >
                {t("voice_clear")}
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={!canSend}
            onClick={handleConfirmSend}
            className="inline-flex h-11 items-center justify-center gap-2 bg-[#1B4332] px-5 text-sm font-bold text-white transition hover:bg-[#133024] disabled:opacity-45"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {t("voice_confirm_send")}
          </button>
        </div>
      </div>
    </div>
  );
}
