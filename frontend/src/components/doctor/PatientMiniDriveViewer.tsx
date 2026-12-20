"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  FolderHeart,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  UserPlus,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  DriveAnalysisResponse,
  PatientDoctorConnection,
  PatientMiniDriveResponse,
  PatientReportRecord,
  ReportFinding,
} from "@/lib/types";

interface PatientMiniDriveViewerProps {
  patientId: string;
  doctorId: string;
  patientName: string;
}

type CategoryFilter =
  | "all"
  | "lab_report"
  | "imaging"
  | "prescription"
  | "discharge_summary"
  | "other";

const CATEGORY_LABELS: Record<CategoryFilter, string> = {
  all: "All Reports",
  lab_report: "Lab Reports",
  imaging: "Imaging",
  prescription: "Prescriptions",
  discharge_summary: "Discharge Summaries",
  other: "Other",
};

const FINDING_STATUS_STYLE: Record<ReportFinding["status"], string> = {
  normal: "border-emerald-200 bg-emerald-50 text-emerald-700",
  high: "border-amber-300 bg-amber-50 text-amber-800",
  low: "border-sky-300 bg-sky-50 text-sky-800",
  critical: "border-rose-300 bg-rose-50 text-rose-700",
  info: "border-slate-300 bg-slate-100 text-slate-700",
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PatientMiniDriveViewer({
  patientId,
  doctorId,
  patientName,
}: PatientMiniDriveViewerProps) {
  const [driveData, setDriveData] = useState<PatientMiniDriveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [connectionRequired, setConnectionRequired] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<PatientDoctorConnection | null>(null);
  const [requestingConnection, setRequestingConnection] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [analyzingDrive, setAnalyzingDrive] = useState(false);
  const [driveAnalysis, setDriveAnalysis] = useState<DriveAnalysisResponse | null>(null);
  const [driveAnalysisError, setDriveAnalysisError] = useState<string | null>(null);

  const [analyzingReportId, setAnalyzingReportId] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [expandedTextIds, setExpandedTextIds] = useState<Record<string, boolean>>({});
  const [previewReportId, setPreviewReportId] = useState<string | null>(null);

  const loadDrive = useCallback(async () => {
    if (!patientId || !doctorId) return;
    setLoading(true);
    setError(null);
    setConnectionRequired(false);
    try {
      const res = await api.getPatientMiniDrive(patientId, doctorId);
      setDriveData(res);
      const myConn = res.connections?.find((c) => c.doctor_id === doctorId) || null;
      setConnectionStatus(myConn);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load patient Mini-Drive";
      if (/403|not connected|connection|access denied|private|revoked|forbidden|unauthorized/i.test(msg)) {
        setConnectionRequired(true);
        setDriveData(null);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [patientId, doctorId]);

  useEffect(() => {
    setDriveAnalysis(null);
    setDriveAnalysisError(null);
    setReportError(null);
    setCategoryFilter("all");
    setExpandedTextIds({});
    setPreviewReportId(null);
    setConnectionStatus(null);
    loadDrive();
  }, [loadDrive]);

  async function handleRequestConnection() {
    if (requestingConnection) return;
    setRequestingConnection(true);
    setError(null);
    try {
      const conn = await api.requestDoctorConnection(doctorId, patientId);
      setConnectionStatus(conn);
      if (conn.status === "connected") {
        await loadDrive();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send connection request");
    } finally {
      setRequestingConnection(false);
    }
  }

  async function handleAnalyzeDrive() {
    if (analyzingDrive) return;
    setAnalyzingDrive(true);
    setDriveAnalysisError(null);
    try {
      const res = await api.analyzePatientDrive(patientId, { doctor_id: doctorId });
      setDriveAnalysis(res);
    } catch (err: unknown) {
      setDriveAnalysisError(
        err instanceof Error ? err.message : "Failed to run pooled Mini-Drive AI analysis"
      );
    } finally {
      setAnalyzingDrive(false);
    }
  }

  async function handleAnalyzeReport(report: PatientReportRecord) {
    if (analyzingReportId) return;
    setAnalyzingReportId(report.id);
    setReportError(null);
    try {
      const updatedReport = await api.analyzeReport(report.id, {
        patient_id: patientId,
        doctor_id: doctorId,
      });
      setDriveData((prev) =>
        prev
          ? {
              ...prev,
              reports: prev.reports.map((r) => (r.id === updatedReport.id ? updatedReport : r)),
            }
          : prev
      );
    } catch (err: unknown) {
      setReportError(err instanceof Error ? err.message : "Failed to analyze report with AI");
    } finally {
      setAnalyzingReportId(null);
    }
  }

  if (loading) {
    return (
      <div className="border border-[#CBDDF5] bg-white p-10 text-center">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1D4ED8]" />
        <p className="mt-2 text-xs font-bold text-slate-600">
          Loading {patientName}&apos;s Health Mini-Drive...
        </p>
      </div>
    );
  }

  if (connectionRequired) {
    const isPending = connectionStatus?.status === "pending";
    return (
      <div className="border border-[#CBDDF5] bg-white p-8 text-center shadow-sm space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center border border-[#CBDDF5] bg-[#EFF4FF] text-[#1E40AF]">
          <Lock className="h-7 w-7" />
        </div>
        <div className="space-y-1.5">
          <h3 className="font-title text-lg font-bold text-[#0F172A]">
            Connection Required for Patient Mini-Drive
          </h3>
          <p className="mx-auto max-w-lg text-xs leading-relaxed text-slate-600">
            <strong>{patientName}&apos;s</strong> Mini-Drive data (recorded allergies and pooled
            medical reports) is private until the patient is connected with you.
          </p>
        </div>

        {error && (
          <div className="mx-auto max-w-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          {isPending ? (
            <span className="inline-flex items-center gap-2 border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800">
              <CheckCircle2 className="h-4 w-4" />
              Connection Request Sent — Pending Patient Approval
            </span>
          ) : (
            <button
              type="button"
              disabled={requestingConnection}
              onClick={handleRequestConnection}
              className="inline-flex items-center gap-2 bg-[#1D4ED8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1E40AF] disabled:opacity-50"
            >
              {requestingConnection ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              Request Mini-Drive Connection
            </button>
          )}
          <button
            type="button"
            onClick={loadDrive}
            className="inline-flex items-center gap-1.5 border border-[#CBDDF5] bg-[#F7F8FA] px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-[#1D4ED8]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Check Status
          </button>
        </div>
      </div>
    );
  }

  if (error || !driveData) {
    return (
      <div className="border border-rose-300 bg-rose-50 p-5 text-xs font-bold text-rose-800 flex items-center justify-between gap-3">
        <span>{error || "Unable to load Mini-Drive data."}</span>
        <button
          type="button"
          onClick={loadDrive}
          className="border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
        >
          Retry
        </button>
      </div>
    );
  }

  const allergies = driveData.allergies || [];
  const reports = driveData.reports || [];
  const filteredReports =
    categoryFilter === "all"
      ? reports
      : reports.filter((r) => r.category === categoryFilter);

  return (
    <div className="space-y-5">
      {/* Header & Pooled Drive AI Action */}
      <div className="flex flex-col gap-3 border border-[#CBDDF5] bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="font-title flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E40AF] uppercase">
            <FolderHeart className="h-4 w-4" />
            Connected Patient Health Mini-Drive
          </div>
          <p className="mt-1 text-xs text-slate-600">
            {allergies.length} recorded allerg{allergies.length === 1 ? "y" : "ies"} •{" "}
            {reports.length} pooled report{reports.length === 1 ? "" : "s"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadDrive}
            className="inline-flex items-center gap-1.5 border border-[#CBDDF5] bg-[#F7F8FA] px-3 py-2 text-xs font-bold text-slate-700 hover:border-[#1D4ED8]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            disabled={analyzingDrive || reports.length === 0}
            onClick={handleAnalyzeDrive}
            className="inline-flex items-center gap-2 bg-[#1E3A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#162C49] disabled:opacity-50"
          >
            {analyzingDrive ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            {analyzingDrive ? "Summarizing Reports..." : "Summarize All Reports"}
          </button>
        </div>
      </div>

      {/* Allergies Alert Banner */}
      {allergies.length > 0 ? (
        <div className="border-2 border-rose-300 bg-rose-50/90 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-800">
            <ShieldAlert className="h-4 w-4 text-rose-700" />
            Patient Allergies Alert Banner ({allergies.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {allergies.map((a) => {
              const severeStyle =
                a.severity === "severe"
                  ? "border-rose-500 bg-rose-100 text-rose-900"
                  : a.severity === "moderate"
                  ? "border-amber-400 bg-amber-100 text-amber-950"
                  : "border-amber-300 bg-white text-amber-900";
              return (
                <div
                  key={a.id}
                  className={`border px-3 py-1.5 text-xs ${severeStyle}`}
                >
                  <span className="font-bold">{a.allergen}</span>{" "}
                  <span className="text-[10px] font-bold uppercase opacity-80">
                    ({a.allergy_type} • {a.severity})
                  </span>
                  {a.reaction && (
                    <span className="ml-1.5 text-[11px]">— {a.reaction}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          No drug, food, or environmental allergies currently recorded in {patientName}&apos;s Mini-Drive.
        </div>
      )}

      {/* Pooled Drive AI Analysis Result */}
      {driveAnalysisError && (
        <div className="border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
          {driveAnalysisError}
        </div>
      )}

      {driveAnalysis && (
        <div className="border border-[#1D4ED8] bg-[#EFF4FF]/70 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4DCE8] pb-3">
            <div className="font-title flex items-center gap-2 text-sm font-bold text-[#1E3A5F]">
              <FileText className="h-4 w-4" />
              Cross-Report Summary ({driveAnalysis.report_count} reports)
            </div>
            <span className="text-[11px] font-mono-hash text-slate-600">
              {driveAnalysis.analyzed_at?.slice(0, 19)}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-slate-800 bg-white border border-[#CBDDF5] p-3.5">
            {driveAnalysis.overall_summary}
          </p>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {driveAnalysis.critical_alerts?.length > 0 && (
              <div className="border border-rose-300 bg-rose-50 p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                  <AlertOctagon className="h-4 w-4" />
                  Critical Alerts
                </div>
                <ul className="list-disc pl-4 text-xs text-rose-900 space-y-1">
                  {driveAnalysis.critical_alerts.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {driveAnalysis.chronic_patterns?.length > 0 && (
              <div className="border border-[#CBDDF5] bg-white p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-[#1E40AF]">Chronic Patterns</div>
                <ul className="list-disc pl-4 text-xs text-slate-800 space-y-1">
                  {driveAnalysis.chronic_patterns.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {driveAnalysis.allergy_considerations?.length > 0 && (
              <div className="border border-amber-300 bg-amber-50 p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                  <AlertTriangle className="h-4 w-4" />
                  Allergy Considerations
                </div>
                <ul className="list-disc pl-4 text-xs text-amber-900 space-y-1">
                  {driveAnalysis.allergy_considerations.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {driveAnalysis.recommended_next_steps?.length > 0 && (
              <div className="border border-emerald-200 bg-emerald-50 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-emerald-900">Recommended Next Steps</div>
                <ul className="list-disc pl-4 text-xs text-emerald-900 space-y-1">
                  {driveAnalysis.recommended_next_steps.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pooled Reports List */}
      <div className="border border-[#CBDDF5] bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DBEAFE] pb-3">
          <div className="font-title flex items-center gap-2 text-xs font-bold tracking-wider text-[#1E40AF] uppercase">
            <FileText className="h-4 w-4" />
            All Pooled Reports ({filteredReports.length})
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(CATEGORY_LABELS) as CategoryFilter[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 text-[11px] font-bold border transition ${
                  categoryFilter === cat
                    ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                    : "border-[#CBDDF5] bg-[#F7F8FA] text-slate-700 hover:border-[#1D4ED8]"
                }`}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        </div>

        {reportError && (
          <div className="border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700">
            {reportError}
          </div>
        )}

        {filteredReports.length === 0 ? (
          <div className="border border-dashed border-[#D4DCE8] p-8 text-center text-xs text-slate-500">
            No reports found in this category.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredReports.map((report) => {
              const analysis = report.ai_analysis;
              const isAnalyzing = analyzingReportId === report.id;
              const isTextExpanded = Boolean(expandedTextIds[report.id]);
              const isPreviewOpen = previewReportId === report.id;
              const isImage = report.mime_type?.startsWith("image/");

              return (
                <div
                  key={report.id}
                  className="border border-[#CBDDF5] bg-[#F7F8FA] p-4 space-y-3"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-title text-sm font-bold text-[#0F172A]">
                          {report.title}
                        </h4>
                        <span className="border border-[#CBDDF5] bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-bold uppercase text-[#1E40AF]">
                          {CATEGORY_LABELS[report.category] || report.category}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {report.filename} • {formatBytes(report.file_size)} • Uploaded{" "}
                        {report.uploaded_at?.slice(0, 10)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {report.file_data_url && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewReportId(isPreviewOpen ? null : report.id)
                            }
                            className="inline-flex items-center gap-1 border border-[#CBDDF5] bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:border-[#1D4ED8]"
                          >
                            <Eye className="h-3.5 w-3.5 text-[#1D4ED8]" />
                            {isPreviewOpen ? "Hide File" : "Preview"}
                          </button>
                          <a
                            href={report.file_data_url}
                            download={report.filename}
                            className="inline-flex items-center gap-1 border border-[#CBDDF5] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#1D4ED8] hover:bg-[#EFF6FF]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download
                          </a>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={Boolean(analyzingReportId)}
                        onClick={() => handleAnalyzeReport(report)}
                        className="inline-flex items-center gap-1.5 bg-[#1E3A5F] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#162C49] disabled:opacity-50"
                      >
                        {isAnalyzing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FileText className="h-3.5 w-3.5" />
                        )}
                        {isAnalyzing
                          ? "Reading..."
                          : analysis
                          ? "Re-read Report"
                          : "Read Report"}
                      </button>
                    </div>
                  </div>

                  {isPreviewOpen && report.file_data_url && (
                    <div className="border border-[#CBDDF5] bg-white p-3">
                      {isImage ? (
                        <img
                          src={report.file_data_url}
                          alt={report.title}
                          className="max-h-80 object-contain mx-auto"
                        />
                      ) : (
                        <iframe
                          src={report.file_data_url}
                          title={report.title}
                          className="h-80 w-full border border-slate-200"
                        />
                      )}
                    </div>
                  )}

                  {report.extracted_text && (
                    <div className="border border-[#D4DCE8] bg-white p-3 text-xs">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Extracted Report Text
                        </span>
                        {report.extracted_text.length > 260 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTextIds((prev) => ({
                                ...prev,
                                [report.id]: !prev[report.id],
                              }))
                            }
                            className="text-[11px] font-bold text-[#1D4ED8] hover:underline"
                          >
                            {isTextExpanded ? "Show less" : "Show full text"}
                          </button>
                        )}
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 leading-relaxed">
                        {isTextExpanded || report.extracted_text.length <= 260
                          ? report.extracted_text
                          : `${report.extracted_text.slice(0, 260)}...`}
                      </pre>
                    </div>
                  )}

                  {analysis && (
                    <div className="border border-[#CBDDF5] bg-white p-4 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DBEAFE] pb-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-[#1E40AF]">
                          AI Clinical Report Analysis
                        </span>
                        <span className="text-[10px] font-mono-hash text-slate-500">
                          Analyzed {analysis.analyzed_at?.slice(0, 19)}
                        </span>
                      </div>

                      <div className="space-y-2 text-xs">
                        <div>
                          <strong className="text-[#0F172A]">Clinical Interpretation:</strong>{" "}
                          <span className="text-slate-700 leading-relaxed">
                            {analysis.clinical_interpretation || analysis.summary}
                          </span>
                        </div>
                      </div>

                      {analysis.key_findings?.length > 0 && (
                        <div className="overflow-x-auto border border-[#CBDDF5]">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-[#EFF6FF] text-[#1E40AF] uppercase text-[10px]">
                              <tr>
                                <th className="px-3 py-2">Biomarker / Parameter</th>
                                <th className="px-3 py-2">Value</th>
                                <th className="px-3 py-2">Reference Range</th>
                                <th className="px-3 py-2">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {analysis.key_findings.map((f, fIdx) => (
                                <tr key={fIdx} className="bg-white">
                                  <td className="px-3 py-2 font-bold text-[#0F172A]">
                                    {f.parameter}
                                  </td>
                                  <td className="px-3 py-2 text-slate-800">
                                    {f.value} {f.unit}
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">
                                    {f.reference_range || "—"}
                                  </td>
                                  <td className="px-3 py-2">
                                    <span
                                      className={`inline-block border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                        FINDING_STATUS_STYLE[f.status] || FINDING_STATUS_STYLE.info
                                      }`}
                                    >
                                      {f.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3 text-xs">
                        {analysis.abnormal_flags?.length > 0 && (
                          <div className="border border-amber-200 bg-amber-50 p-2.5">
                            <div className="font-bold text-amber-900 mb-1">Abnormal Flags</div>
                            <ul className="list-disc pl-4 text-amber-900 space-y-0.5">
                              {analysis.abnormal_flags.map((flag, i) => (
                                <li key={i}>{flag}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {analysis.allergy_interactions?.length > 0 && (
                          <div className="border border-rose-200 bg-rose-50 p-2.5">
                            <div className="font-bold text-rose-900 mb-1">
                              Allergy Interactions
                            </div>
                            <ul className="list-disc pl-4 text-rose-900 space-y-0.5">
                              {analysis.allergy_interactions.map((ai, i) => (
                                <li key={i}>{ai}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {analysis.recommended_follow_ups?.length > 0 && (
                          <div className="border border-[#CBDDF5] bg-[#EFF6FF] p-2.5">
                            <div className="font-bold text-[#1E40AF] mb-1">
                              Recommended Follow-ups
                            </div>
                            <ul className="list-disc pl-4 text-slate-800 space-y-0.5">
                              {analysis.recommended_follow_ups.map((fu, i) => (
                                <li key={i}>{fu}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
