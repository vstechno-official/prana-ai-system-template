"use client";

import { useRef, useState } from "react";
import { ChevronDown, ChevronUp, FileCheck2, FolderHeart, Loader2, Paperclip, X } from "lucide-react";
import { extractPdfReportText } from "@/lib/pdfParser";
import type { ParsedPdfReport } from "@/lib/types";

export async function parseReportPdfFile(file: File): Promise<ParsedPdfReport> {
  if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
    throw new Error("Please select a valid PDF medical report.");
  }
  const parsed = await extractPdfReportText(file);
  if (!parsed.text) {
    throw new Error("No selectable text found in this PDF. Try a text-based lab report PDF.");
  }
  return parsed;
}

interface PdfAttachButtonProps {
  onAttach: (report: ParsedPdfReport) => void;
  onError: (msg: string | null) => void;
  disabled?: boolean;
}

export function PdfAttachButton({ onAttach, onError, disabled }: PdfAttachButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [parsing, setParsing] = useState(false);

  async function handleFile(file: File) {
    onError(null);
    setParsing(true);
    try {
      const parsed = await parseReportPdfFile(file);
      onAttach(parsed);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Failed to parse PDF locally.");
    } finally {
      setParsing(false);
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={disabled || parsing}
        onClick={() => inputRef.current?.click()}
        aria-label="Attach PDF report"
        title="Attach PDF report"
        className="inline-flex h-12 w-12 shrink-0 items-center justify-center border border-[#D6E0D9] bg-[#F7F5F0] text-[#1B4332] transition hover:border-[#1B4332] hover:bg-[#EBF3EE] disabled:opacity-50"
      >
        {parsing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
      </button>
    </>
  );
}

interface PdfAttachedChipProps {
  attachedReport: ParsedPdfReport | null;
  parseError: string | null;
  saveToDrive: boolean;
  onToggleSaveToDrive: (next: boolean) => void;
  onRemove: () => void;
}

export function PdfAttachedChip({
  attachedReport,
  parseError,
  saveToDrive,
  onToggleSaveToDrive,
  onRemove,
}: PdfAttachedChipProps) {
  const [expanded, setExpanded] = useState(false);

  if (!attachedReport && !parseError) return null;

  return (
    <div className="space-y-2">
      {attachedReport && (
        <div className="border border-[#15803D]/40 bg-[#ECF5EE] px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <FileCheck2 className="h-4 w-4 shrink-0 text-[#15803D]" />
              <span className="truncate text-xs font-bold text-[#17231C]">
                {attachedReport.filename}
              </span>
              <span className="shrink-0 text-[11px] text-[#4A6052]">
                ({attachedReport.pageCount} {attachedReport.pageCount === 1 ? "page" : "pages"})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex cursor-pointer items-center gap-1.5 border border-[#CEDFD1] bg-white px-2 py-1 text-[11px] font-bold text-[#166534]">
                <input
                  type="checkbox"
                  checked={saveToDrive}
                  onChange={(e) => onToggleSaveToDrive(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#15803D]"
                />
                <FolderHeart className="h-3.5 w-3.5 text-[#15803D]" />
                Save to Drive
              </label>

              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-1 border border-[#D7E2D5] bg-white px-2 py-1 text-[11px] font-semibold text-[#15803D]"
              >
                {expanded ? "Hide" : "Preview"}
                {expanded ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>

              <button
                type="button"
                aria-label="Remove attached PDF"
                onClick={onRemove}
                className="border border-[#D7E2D5] bg-white p-1 text-rose-600 hover:bg-rose-50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {expanded && (
            <pre className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap border border-[#D7E2D5] bg-white p-2 text-xs text-[#17231C]">
              {attachedReport.preview}
              {attachedReport.charCount > 320 ? "..." : ""}
            </pre>
          )}
        </div>
      )}

      {parseError && (
        <div className="border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          {parseError}
        </div>
      )}
    </div>
  );
}
