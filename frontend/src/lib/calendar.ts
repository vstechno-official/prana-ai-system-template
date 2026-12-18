import type { AppointmentRecord } from "./types";

export function parseScheduledDate(scheduledFor: string): Date | null {
  const raw = (scheduledFor || "").trim();
  if (!raw) return null;

  const match = raw.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[\sT]+(\d{1,2}):(\d{2})(?:\s*(AM|PM))?)?$/i
  );
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    let hour = match[4] ? Number(match[4]) : 10;
    const minute = match[5] ? Number(match[5]) : 0;
    const meridiem = match[6]?.toUpperCase();
    if (meridiem === "PM" && hour < 12) hour += 12;
    if (meridiem === "AM" && hour === 12) hour = 0;
    const parsed = new Date(year, month, day, hour, minute, 0, 0);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export function isPastAppointment(appt: AppointmentRecord): boolean {
  if (appt.status === "completed") return true;
  const parsed = parseScheduledDate(appt.scheduled_for);
  if (!parsed) return false;
  return parsed.getTime() < Date.now() - 1000 * 60 * 60;
}

function toGCalTimestamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildGoogleCalendarUrl(appt: AppointmentRecord): string {
  const start = parseScheduledDate(appt.scheduled_for) || new Date(Date.now() + 24 * 3600 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const title = `Prana AI Consultation — ${appt.doctor_name || "Physician"}`;
  const details = [
    `Reason: ${appt.reason || "Clinical consultation"}`,
    appt.hospital_name ? `Hospital: ${appt.hospital_name}` : "",
    "Booked via Prana AI",
  ]
    .filter(Boolean)
    .join("\n");

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${toGCalTimestamp(start)}/${toGCalTimestamp(end)}`,
    details,
    location: appt.hospital_name || "Prana Health Network",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function downloadAppointmentIcs(appt: AppointmentRecord): void {
  if (typeof window === "undefined") return;
  const start = parseScheduledDate(appt.scheduled_for) || new Date(Date.now() + 24 * 3600 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  const escapeIcs = (val: string) =>
    val.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");

  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Prana AI//Patient//EN",
    "BEGIN:VEVENT",
    `UID:${appt.id}@prana.health`,
    `DTSTAMP:${toGCalTimestamp(new Date())}`,
    `DTSTART:${toGCalTimestamp(start)}`,
    `DTEND:${toGCalTimestamp(end)}`,
    `SUMMARY:${escapeIcs(`Consultation with ${appt.doctor_name || "Doctor"}`)}`,
    `LOCATION:${escapeIcs(appt.hospital_name || "Prana Health Network")}`,
    `DESCRIPTION:${escapeIcs(`Reason: ${appt.reason || "Consultation"}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `prana-appointment-${appt.id.slice(0, 8)}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
