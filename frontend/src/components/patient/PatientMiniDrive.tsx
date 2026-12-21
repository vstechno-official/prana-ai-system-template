"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileImage,
  FileText,
  FolderOpen,
  HardDrive,
  History,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { api } from "@/lib/api";
import { extractPdfReportText } from "@/lib/pdfParser";
import { usePatientLanguage } from "@/lib/patientLanguage";
import type {
  DoctorProfile,
  DriveAnalysisResponse,
  PatientAllergyItem,
  PatientDoctorConnection,
  PatientMiniDriveResponse,
  PatientReportRecord,
} from "@/lib/types";

interface PatientMiniDriveProps {
  patientId: string;
  doctors: DoctorProfile[];
  seniorMode?: boolean;
  onPendingCountChange?: (count: number) => void;
  onOpenIntake?: (doctorId: string) => void;
}

type DriveSection = "files" | "allergies" | "access" | "history";

const MAX_STORAGE_BYTES = 25 * 1024 * 1024;

const REPORT_CATEGORIES: {
  value: PatientReportRecord["category"];
  label: string;
}[] = [
  { value: "lab_report", label: "Lab Report" },
  { value: "imaging", label: "Imaging / MRI / X-Ray" },
  { value: "prescription", label: "Prescription" },
  { value: "discharge_summary", label: "Discharge Summary" },
  { value: "other", label: "Other Medical File" },
];

const SAMPLE_REPORTS: {
  label: string;
  path: string;
  title: string;
  category: PatientReportRecord["category"];
}[] = [
  {
    label: "Sample HbA1c Lab PDF",
    path: "/docs/Aarav_Mehta_Diabetes_Lab_Report.pdf",
    title: "Diabetes HbA1c & Metabolic Lab Panel",
    category: "lab_report",
  },
  {
    label: "Sample Neurology MRI PDF",
    path: "/docs/Sunita_Joshi_Neurology_MRI_Report.pdf",
    title: "Neurology Brain MRI Report",
    category: "imaging",
  },
  {
    label: "Sample Cardiology Discharge PDF",
    path: "/docs/Kabir_Sharma_Cardiology_Discharge_Summary.pdf",
    title: "Cardiology Discharge Summary",
    category: "discharge_summary",
  },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.readAsDataURL(file);
  });
}

function severityStyle(severity: PatientAllergyItem["severity"]): string {
  if (severity === "severe") return "border-rose-300 bg-rose-50 text-rose-800";
  if (severity === "moderate") return "border-amber-300 bg-amber-50 text-amber-800";
  return "border-[#D2E8DE] bg-[#E4F2EC] text-[#0B7A5C]";
}

export function PatientMiniDrive({
  patientId,
  doctors,
  seniorMode = false,
  onPendingCountChange,
  onOpenIntake,
}: PatientMiniDriveProps) {
  const { lang, t } = usePatientLanguage();
  const [drive, setDrive] = useState<PatientMiniDriveResponse | null>(null);
  const [section, setSection] = useState<DriveSection>("files");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [allergen, setAllergen] = useState("");
  const [allergyType, setAllergyType] = useState<PatientAllergyItem["allergy_type"]>("drug");
  const [severity, setSeverity] = useState<PatientAllergyItem["severity"]>("moderate");
  const [reaction, setReaction] = useState("");
  const [addingAllergy, setAddingAllergy] = useState(false);
  const [deletingAllergyId, setDeletingAllergyId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [reportTitle, setReportTitle] = useState("");
  const [reportCategory, setReportCategory] =
    useState<PatientReportRecord["category"]>("lab_report");
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [deletingReportId, setDeletingReportId] = useState<string | null>(null);
  const [expandedTextIds, setExpandedTextIds] = useState<Record<string, boolean>>({});

  const [analyzingReportId, setAnalyzingReportId] = useState<string | null>(null);
  const [analyzingDrive, setAnalyzingDrive] = useState(false);
  const [driveAnalysis, setDriveAnalysis] = useState<DriveAnalysisResponse | null>(null);
  const [summarizingHistory, setSummarizingHistory] = useState(false);
  const [historySummary, setHistorySummary] = useState<string | null>(null);

  const [busyDoctorId, setBusyDoctorId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getPatientMiniDrive(patientId)
      .then((res) => {
        if (!active) return;
        setDrive(res);
        const pendingCount = res.connections.filter((c) => c.status === "pending").length;
        onPendingCountChange?.(pendingCount);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load Drive");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [patientId, onPendingCountChange]);

  function updateConnections(nextConnections: PatientDoctorConnection[]) {
    setDrive((prev) => (prev ? { ...prev, connections: nextConnections } : prev));
    onPendingCountChange?.(nextConnections.filter((c) => c.status === "pending").length);
  }

  async function handleAddAllergy(e: React.FormEvent) {
    e.preventDefault();
    if (!allergen.trim() || addingAllergy) return;
    setAddingAllergy(true);
    setError(null);
    try {
      const created = await api.addPatientAllergy(patientId, {
        allergen: allergen.trim(),
        allergy_type: allergyType,
        severity,
        reaction: reaction.trim(),
      });
      setDrive((prev) =>
        prev ? { ...prev, allergies: [created, ...prev.allergies] } : prev
      );
      setAllergen("");
      setReaction("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add allergy");
    } finally {
      setAddingAllergy(false);
    }
  }

  async function handleDeleteAllergy(allergyId: string) {
    setDeletingAllergyId(allergyId);
    setError(null);
    try {
      await api.deletePatientAllergy(patientId, allergyId);
      setDrive((prev) =>
        prev ? { ...prev, allergies: prev.allergies.filter((a) => a.id !== allergyId) } : prev
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to remove allergy");
    } finally {
      setDeletingAllergyId(null);
    }
  }

  async function processAndUploadFile(
    file: File,
    overrideTitle?: string,
    overrideCategory?: PatientReportRecord["category"]
  ) {
    setUploading(true);
    setError(null);
    setUploadNotice(null);
    try {
      const lower = file.name.toLowerCase();
      const isPdf = lower.endsWith(".pdf") || file.type === "application/pdf";
      const isImage = file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(lower);
      const isText =
        /\.(txt|csv|json|md|tsv)$/i.test(lower) ||
        file.type.startsWith("text/") ||
        file.type === "application/json";

      let extractedText = "";
      let fileDataUrl = "";

      if (isPdf) {
        const parsed = await extractPdfReportText(file);
        extractedText = parsed.text || `[PDF uploaded: ${file.name}]`;
        if (file.size <= 3 * 1024 * 1024) {
          fileDataUrl = await readFileAsDataUrl(file);
        }
      } else if (isText) {
        const rawText = await file.text();
        extractedText = rawText.slice(0, 28000).trim() || `[Empty text file: ${file.name}]`;
      } else if (isImage) {
        if (file.size > 3 * 1024 * 1024) {
          throw new Error("Image file exceeds 3 MB limit for Drive storage.");
        }
        fileDataUrl = await readFileAsDataUrl(file);
        extractedText = `[Medical Image uploaded: ${file.name} (${formatBytes(file.size)})]`;
      } else {
        throw new Error(
          "Unsupported file type. Please upload a PDF, text/CSV/JSON file, or medical image (PNG/JPG/WEBP)."
        );
      }

      const finalTitle =
        overrideTitle?.trim() ||
        reportTitle.trim() ||
        file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");

      const uploaded = await api.uploadPatientReport(patientId, {
        title: finalTitle,
        category: overrideCategory || reportCategory,
        filename: file.name,
        mime_type: file.type || (isPdf ? "application/pdf" : "text/plain"),
        file_size: file.size,
        extracted_text: extractedText,
        file_data_url: fileDataUrl,
      });

      setDrive((prev) =>
        prev ? { ...prev, reports: [uploaded, ...prev.reports] } : prev
      );
      if (!overrideTitle) setReportTitle("");
      setUploadNotice(`Uploaded "${uploaded.title}".`);
      setSection("files");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to upload file");
    } finally {
      setUploading(false);
    }
  }

  async function handleLoadSample(sample: (typeof SAMPLE_REPORTS)[number]) {
    setUploading(true);
    setError(null);
    setUploadNotice(null);
    try {
      const res = await fetch(sample.path);
      if (!res.ok) throw new Error("Unable to fetch sample PDF");
      const blob = await res.blob();
      const filename = sample.path.split("/").pop() || "sample_report.pdf";
      const file = new File([blob], filename, { type: "application/pdf" });
      await processAndUploadFile(file, sample.title, sample.category);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load sample report");
      setUploading(false);
    }
  }

  async function handleDeleteReport(reportId: string) {
    setDeletingReportId(reportId);
    setError(null);
    try {
      await api.deletePatientReport(patientId, reportId);
      setDrive((prev) =>
        prev ? { ...prev, reports: prev.reports.filter((r) => r.id !== reportId) } : prev
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete file");
    } finally {
      setDeletingReportId(null);
    }
  }

  async function handleAnalyzeReport(reportId: string) {
    setAnalyzingReportId(reportId);
    setError(null);
    try {
      const updated = await api.analyzeReport(reportId, { patient_id: patientId, language: lang });
      setDrive((prev) =>
        prev
          ? {
              ...prev,
              reports: prev.reports.map((r) => (r.id === updated.id ? updated : r)),
            }
          : prev
      );
      setExpandedTextIds((prev) => ({ ...prev, [reportId]: true }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to analyze report");
    } finally {
      setAnalyzingReportId(null);
    }
  }

  async function handleAnalyzeAllReports() {
    setAnalyzingDrive(true);
    setError(null);
    try {
      const res = await api.analyzePatientDrive(patientId, { language: lang });
      setDriveAnalysis(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to summarize Drive files");
    } finally {
      setAnalyzingDrive(false);
    }
  }

  async function handleSummarizeHistory() {
    setSummarizingHistory(true);
    setError(null);
    try {
      const res = await api.summarizePatientHistory(patientId, { language: lang });
      setHistorySummary(res.summary);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to summarize conversation history");
    } finally {
      setSummarizingHistory(false);
    }
  }

  async function handleConnectionChange(
    docId: string,
    status: "pending" | "connected" | "revoked"
  ) {
    setBusyDoctorId(docId);
    setError(null);
    try {
      const updatedConn = await api.setPatientDoctorConnection(patientId, {
        doctor_id: docId,
        status,
      });
      const existing = drive?.connections || [];
      const exists = existing.some((c) => c.doctor_id === docId);
      const next = exists
        ? existing.map((c) => (c.doctor_id === docId ? updatedConn : c))
        : [updatedConn, ...existing];
      updateConnections(next);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update doctor access");
    } finally {
      setBusyDoctorId(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 border border-[#D8E0DB] bg-white p-10">
        <Loader2 className="h-5 w-5 animate-spin text-[#0B7A5C]" />
        <span className="font-bold text-[#1A2421]">Loading Drive...</span>
      </div>
    );
  }

  const allergies = drive?.allergies || [];
  const reports = drive?.reports || [];
  const connections = drive?.connections || [];
  const intakeSummary = drive?.intake_summary || [];
  const pendingCount = connections.filter((c) => c.status === "pending").length;
  const totalBytes = reports.reduce((acc, r) => acc + (r.file_size || 0), 0);
  const storagePct = Math.min(100, Math.round((totalBytes / MAX_STORAGE_BYTES) * 100));

  const connectionMap = new Map(connections.map((c) => [c.doctor_id, c]));

  return (
    <div className="border border-[#D8E0DB] bg-white">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,image/*,.txt,.csv,.json,.md,.tsv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) processAndUploadFile(f);
          e.target.value = "";
        }}
      />

      <div className="grid grid-cols-1 md:grid-cols-12">
        {/* Google Drive-style Left Sidebar */}
        <aside className="border-b border-[#D8E0DB] bg-[#F2F5F3] p-4 md:col-span-3 md:border-b-0 md:border-r">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 border border-[#0B7A5C] bg-[#0B7A5C] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#085C46] disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Upload File
          </button>

          <nav className="mt-4 space-y-1">
            {[
              { id: "files" as const, label: `${t("drive_files")} (${reports.length})`, icon: FolderOpen },
              { id: "allergies" as const, label: `${t("drive_allergies")} (${allergies.length})`, icon: AlertTriangle },
              {
                id: "access" as const,
                label: pendingCount > 0 ? `${t("drive_access")} (${pendingCount} new)` : t("drive_access"),
                icon: Users,
              },
              { id: "history" as const, label: `${t("drive_history")} (${intakeSummary.length})`, icon: History },
            ].map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm font-semibold transition ${
                    active
                      ? "bg-[#D2E8DE] text-[#0B7A5C] border-l-4 border-[#0B7A5C]"
                      : "text-[#5C6B65] hover:bg-[#E4F2EC]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-6 border-t border-[#D8E0DB] pt-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#5C6B65]">
              <HardDrive className="h-3.5 w-3.5 text-[#0B7A5C]" />
              Storage
            </div>
            <div className="mt-2 h-2 w-full bg-[#D8E0DB]">
              <div
                className="h-2 bg-[#0B7A5C]"
                style={{ width: `${Math.max(storagePct, totalBytes > 0 ? 4 : 0)}%` }}
              />
            </div>
            <div className="mt-1.5 text-xs text-[#5C6B65]">
              {formatBytes(totalBytes)} of 25 MB used
            </div>
          </div>
        </aside>

        {/* Main Drive Content */}
        <div className="p-4 sm:p-6 md:col-span-9 space-y-4">
          {error && (
            <div className="border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800">
              {error}
            </div>
          )}

          {uploadNotice && (
            <div className="border border-emerald-300 bg-[#E4F2EC] px-3.5 py-2.5 text-xs font-bold text-[#0B7A5C]">
              {uploadNotice}
            </div>
          )}

          {section === "files" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7EBE8] pb-3">
                <h2 className={`font-title text-[#1A2421] ${seniorMode ? "text-2xl" : "text-xl"}`}>
                  My Files
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  {reports.length > 0 && (
                    <button
                      type="button"
                      disabled={analyzingDrive}
                      onClick={handleAnalyzeAllReports}
                      className="inline-flex items-center gap-1.5 border border-[#D8E0DB] bg-[#F2F5F3] px-3 py-1.5 text-xs font-bold text-[#1A2421] hover:bg-[#E4F2EC] disabled:opacity-50"
                    >
                      {analyzingDrive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 text-[#0B7A5C]" />
                      )}
                      Summarize All
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 border border-[#0B7A5C] bg-white px-3 py-1.5 text-xs font-bold text-[#0B7A5C] hover:bg-[#E4F2EC] disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Choose File
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 border border-[#E7EBE8] bg-[#F2F5F3] p-3 sm:grid-cols-12">
                <input
                  type="text"
                  value={reportTitle}
                  onChange={(e) => setReportTitle(e.target.value)}
                  placeholder="Document title (optional)"
                  className="border border-[#D8E0DB] bg-white px-3 py-1.5 text-sm text-[#1A2421] outline-none focus:border-[#0B7A5C] sm:col-span-6"
                />
                <select
                  value={reportCategory}
                  onChange={(e) =>
                    setReportCategory(e.target.value as PatientReportRecord["category"])
                  }
                  className="border border-[#D8E0DB] bg-white px-3 py-1.5 text-sm text-[#1A2421] outline-none focus:border-[#0B7A5C] sm:col-span-4"
                >
                  {REPORT_CATEGORIES.map((cat) => (
                    <option key={cat.value} value={cat.value}>
                      {cat.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="bg-[#0B7A5C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#085C46] disabled:opacity-50 sm:col-span-2"
                >
                  Upload
                </button>
              </div>

              {reports.length === 0 ? (
                <div className="border border-dashed border-[#D8E0DB] p-8 text-center space-y-3">
                  <FolderOpen className="mx-auto h-8 w-8 text-[#0B7A5C]" />
                  <div className="text-sm font-bold text-[#1A2421]">No files uploaded yet</div>
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    {SAMPLE_REPORTS.map((sample) => (
                      <button
                        key={sample.path}
                        type="button"
                        disabled={uploading}
                        onClick={() => handleLoadSample(sample)}
                        className="border border-[#D2E8DE] bg-[#F2F5F3] px-3 py-1.5 text-xs font-semibold text-[#0B7A5C] hover:bg-[#E4F2EC] disabled:opacity-50"
                      >
                        {sample.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#D8E0DB]">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#D8E0DB] bg-[#F2F5F3] text-xs uppercase text-[#5C6B65]">
                        <th className="px-3 py-2.5 font-bold">Name</th>
                        <th className="px-3 py-2.5 font-bold">Category</th>
                        <th className="px-3 py-2.5 font-bold">Size</th>
                        <th className="px-3 py-2.5 font-bold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7EBE8]">
                      {reports.map((rep) => {
                        const isImage = rep.mime_type?.startsWith("image/");
                        const expanded = Boolean(expandedTextIds[rep.id]);
                        return (
                          <tr key={rep.id} className="align-top hover:bg-[#F2F5F3]">
                            <td className="px-3 py-2.5">
                              <div className="flex items-start gap-2">
                                {isImage ? (
                                  <FileImage className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A5C]" />
                                ) : (
                                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A5C]" />
                                )}
                                <div>
                                  <div className="font-bold text-[#1A2421]">{rep.title}</div>
                                  <div className="text-xs text-[#5C6B65]">{rep.filename}</div>
                                  {expanded && (
                                    <div className="mt-2 space-y-2 border border-[#D8E0DB] bg-white p-3 text-xs text-[#1A2421]">
                                      {rep.file_data_url && isImage && (
                                        <img
                                          src={rep.file_data_url}
                                          alt={rep.title}
                                          className="max-h-56 border border-[#D8E0DB] object-contain"
                                        />
                                      )}
                                      {rep.ai_analysis && (
                                        <div className="border-b border-[#E7EBE8] pb-2 space-y-1">
                                          <div className="font-bold text-[#0B7A5C]">Summary</div>
                                          <p className="text-xs text-[#1A2421]">
                                            {rep.ai_analysis.patient_friendly_summary ||
                                              rep.ai_analysis.summary}
                                          </p>
                                        </div>
                                      )}
                                      <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] text-[#5C6B65]">
                                        {rep.extracted_text}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-xs text-[#5C6B65]">
                              {REPORT_CATEGORIES.find((c) => c.value === rep.category)?.label ||
                                rep.category}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-xs text-[#5C6B65]">
                              {formatBytes(rep.file_size)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedTextIds((prev) => ({
                                      ...prev,
                                      [rep.id]: !prev[rep.id],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 border border-[#D8E0DB] bg-white px-2.5 py-1 text-xs font-bold text-[#1A2421] hover:bg-[#E4F2EC]"
                                >
                                  {expanded ? (
                                    <ChevronUp className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  )}
                                  {expanded ? "Hide" : "View"}
                                </button>
                                <button
                                  type="button"
                                  disabled={analyzingReportId === rep.id}
                                  onClick={() => handleAnalyzeReport(rep.id)}
                                  className="inline-flex items-center gap-1 border border-[#D8E0DB] bg-white px-2.5 py-1 text-xs font-bold text-[#0B7A5C] hover:bg-[#E4F2EC] disabled:opacity-50"
                                >
                                  {analyzingReportId === rep.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <FileText className="h-3.5 w-3.5" />
                                  )}
                                  Read
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingReportId === rep.id}
                                  onClick={() => handleDeleteReport(rep.id)}
                                  aria-label={`Delete ${rep.title}`}
                                  className="inline-flex items-center border border-[#D8E0DB] bg-white px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {driveAnalysis && (
                <div className="border border-[#D2E8DE] bg-[#F2F5F3] p-4 space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#0B7A5C]">Pooled File Summary</span>
                    <button
                      type="button"
                      onClick={() => setDriveAnalysis(null)}
                      className="text-xs underline text-[#5C6B65]"
                    >
                      Close
                    </button>
                  </div>
                  <p className="text-sm text-[#1A2421]">{driveAnalysis.overall_summary}</p>
                  {driveAnalysis.critical_alerts.length > 0 && (
                    <ul className="list-disc pl-5 text-xs font-semibold text-rose-800">
                      {driveAnalysis.critical_alerts.map((alert, i) => (
                        <li key={i}>{alert}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {section === "allergies" && (
            <div className="space-y-4">
              <h2 className={`font-title border-b border-[#E7EBE8] pb-3 text-[#1A2421] ${seniorMode ? "text-2xl" : "text-xl"}`}>
                Allergies
              </h2>

              <form onSubmit={handleAddAllergy} className="grid grid-cols-1 gap-2 border border-[#E7EBE8] bg-[#F2F5F3] p-3 sm:grid-cols-12">
                <input
                  type="text"
                  required
                  value={allergen}
                  onChange={(e) => setAllergen(e.target.value)}
                  placeholder="Allergen (e.g. Penicillin)"
                  className="border border-[#D8E0DB] bg-white px-3 py-1.5 text-sm text-[#1A2421] sm:col-span-4"
                />
                <select
                  value={allergyType}
                  onChange={(e) => setAllergyType(e.target.value as PatientAllergyItem["allergy_type"])}
                  className="border border-[#D8E0DB] bg-white px-2.5 py-1.5 text-sm text-[#1A2421] sm:col-span-2"
                >
                  <option value="drug">Drug</option>
                  <option value="food">Food</option>
                  <option value="environmental">Environmental</option>
                  <option value="other">Other</option>
                </select>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as PatientAllergyItem["severity"])}
                  className="border border-[#D8E0DB] bg-white px-2.5 py-1.5 text-sm text-[#1A2421] sm:col-span-2"
                >
                  <option value="mild">Mild</option>
                  <option value="moderate">Moderate</option>
                  <option value="severe">Severe</option>
                </select>
                <input
                  type="text"
                  value={reaction}
                  onChange={(e) => setReaction(e.target.value)}
                  placeholder="Reaction (optional)"
                  className="border border-[#D8E0DB] bg-white px-3 py-1.5 text-sm text-[#1A2421] sm:col-span-2"
                />
                <button
                  type="submit"
                  disabled={addingAllergy || !allergen.trim()}
                  className="bg-[#0B7A5C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#085C46] disabled:opacity-50 sm:col-span-2"
                >
                  {addingAllergy ? "Saving..." : "Add"}
                </button>
              </form>

              {allergies.length === 0 ? (
                <p className="text-sm text-[#5C6B65]">No allergies recorded.</p>
              ) : (
                <div className="divide-y divide-[#E7EBE8] border border-[#D8E0DB]">
                  {allergies.map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#1A2421]">{item.allergen}</span>
                        <span className={`border px-2 py-0.5 text-[11px] font-bold uppercase ${severityStyle(item.severity)}`}>
                          {item.severity}
                        </span>
                        <span className="text-xs text-[#5C6B65]">
                          {item.allergy_type}
                          {item.reaction ? ` Â· ${item.reaction}` : ""}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={deletingAllergyId === item.id}
                        onClick={() => handleDeleteAllergy(item.id)}
                        className="inline-flex items-center gap-1 border border-[#D8E0DB] bg-white px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {section === "access" && (
            <div className="space-y-4">
              <h2 className={`font-title border-b border-[#E7EBE8] pb-3 text-[#1A2421] ${seniorMode ? "text-2xl" : "text-xl"}`}>
                Doctor Access
              </h2>

              <div className="divide-y divide-[#E7EBE8] border border-[#D8E0DB]">
                {doctors.map((doc) => {
                  const conn = connectionMap.get(doc.id);
                  const status = conn?.status || "none";
                  const busy = busyDoctorId === doc.id;
                  return (
                    <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <div className="font-bold text-[#1A2421]">{doc.full_name}</div>
                        <div className="text-xs text-[#5C6B65]">
                          {doc.specialization}
                          {doc.hospital_name ? ` Â· ${doc.hospital_name}` : ""}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {status === "connected" && (
                          <>
                            <span className="inline-flex items-center gap-1 border border-[#D2E8DE] bg-[#E4F2EC] px-2.5 py-1 text-xs font-bold text-[#0B7A5C]">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Connected
                            </span>
                            {onOpenIntake && (
                              <button
                                type="button"
                                onClick={() => onOpenIntake(doc.id)}
                                className="border border-[#D8E0DB] bg-white px-3 py-1 text-xs font-bold text-[#1A2421] hover:bg-[#E4F2EC]"
                              >
                                Open Chat
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleConnectionChange(doc.id, "revoked")}
                              className="border border-rose-300 bg-white px-3 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            >
                              Revoke
                            </button>
                          </>
                        )}
                        {status === "pending" && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleConnectionChange(doc.id, "connected")}
                              className="bg-[#0B7A5C] px-3 py-1 text-xs font-bold text-white hover:bg-[#085C46] disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleConnectionChange(doc.id, "revoked")}
                              className="border border-[#D8E0DB] bg-white px-3 py-1 text-xs font-bold text-[#5C6B65] hover:bg-slate-50 disabled:opacity-50"
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {(status === "none" || status === "revoked") && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleConnectionChange(doc.id, "connected")}
                            className="border border-[#0B7A5C] bg-white px-3 py-1 text-xs font-bold text-[#0B7A5C] hover:bg-[#E4F2EC] disabled:opacity-50"
                          >
                            Grant Access
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {section === "history" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EBE8] pb-3">
                <h2 className={`font-title text-[#1A2421] ${seniorMode ? "text-2xl" : "text-xl"}`}>
                  Intake History
                </h2>
                <button
                  type="button"
                  disabled={summarizingHistory}
                  onClick={handleSummarizeHistory}
                  className="flex items-center gap-2 border border-[#0B7A5C] bg-[#0B7A5C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#085C46] disabled:opacity-50"
                >
                  {summarizingHistory ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Summarize All Conversations
                </button>
              </div>
              {historySummary && (
                <div className="border border-[#D2E8DE] bg-[#E4F2EC] p-4">
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#0B7A5C]">
                    <Sparkles className="h-3.5 w-3.5" /> AI History Summary
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-[#1A2421]">{historySummary}</p>
                </div>
              )}
              {intakeSummary.length === 0 ? (
                <p className="text-sm text-[#5C6B65]">No intake messages logged yet.</p>
              ) : (
                <ul className="divide-y divide-[#E7EBE8] border border-[#D8E0DB]">
                  {intakeSummary.map((item, idx) => (
                    <li key={idx} className="px-4 py-3 text-sm text-[#1A2421]">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
