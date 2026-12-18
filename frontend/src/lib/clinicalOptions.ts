export const SPECIALIZATION_OPTIONS = [
  "General Medicine",
  "Internal Medicine",
  "Neurology",
  "Endocrinology & Diabetology",
  "Interventional Cardiology",
  "Cardiology",
  "Pediatrics",
  "Pulmonology",
  "Orthopedics",
  "Dermatology",
  "Psychiatry",
  "Obstetrics & Gynecology",
  "Gastroenterology",
  "Nephrology",
  "Oncology",
  "ENT (Otorhinolaryngology)",
  "Ophthalmology",
  "Geriatrics",
  "Family Medicine",
  "Emergency Medicine",
];

export const DOCTOR_TYPE_OPTIONS = [
  "MD General Medicine",
  "Internal Medicine Physician",
  "Neurologist",
  "Cardiologist",
  "Interventional Cardiologist",
  "Endocrinologist",
  "Diabetologist",
  "Pediatrician",
  "Pulmonologist",
  "Geriatric Specialist",
  "Stroke Consultant",
  "Preventive Care Physician",
  "Telemedicine Specialist",
  "Intensivist",
  "Family Physician",
];

export const LANGUAGE_OPTIONS = [
  "English",
  "Hindi",
  "Marathi",
  "Tamil",
  "Telugu",
  "Gujarati",
  "Bengali",
  "Kannada",
  "Malayalam",
  "Punjabi",
  "Urdu",
  "Odia",
];

export const CLINICAL_SKILL_OPTIONS = [
  "Chronic Disease Management",
  "ECG & Echocardiography",
  "HbA1c & CGM Optimization",
  "Hypertension Titration",
  "Migraine & Headache Management",
  "Stroke Prevention",
  "Geriatric Neuropathy",
  "Brain MRI Interpretation",
  "Thyroid Disorders",
  "Diabetic Neuropathy",
  "Post-Angioplasty DAPT Care",
  "Acute Fever Triage",
  "Multi-System Workups",
  "Diagnostic Triage",
  "Polypharmacy Review",
  "Preventive Diagnostics",
  "Lifestyle & Preventive Medicine",
  "Bilingual Family Counseling",
];

export const HOSPITAL_ROLE_OPTIONS = [
  "Consultant",
  "Senior Consultant",
  "Lead Specialist",
  "Attending Physician",
  "Visiting Consultant",
  "Department Head",
  "Resident / Registrar",
  "Clinical Fellow",
];

export const EXPERIENCE_FILTER_OPTIONS = [
  { label: "Any Experience", minYears: 0 },
  { label: "3+ years", minYears: 3 },
  { label: "5+ years", minYears: 5 },
  { label: "10+ years", minYears: 10 },
  { label: "15+ years", minYears: 15 },
];

export function getPracticeStartYearOptions(): number[] {
  const currentYear = new Date().getFullYear();
  const years: number[] = [];
  for (let y = currentYear; y >= 1970; y -= 1) {
    years.push(y);
  }
  return years;
}

export function computeExperienceYears(
  practiceStartYear?: number | null,
  fallbackYears?: number | null
): number | null {
  if (typeof practiceStartYear === "number" && Number.isFinite(practiceStartYear)) {
    return Math.max(0, new Date().getFullYear() - practiceStartYear);
  }
  if (typeof fallbackYears === "number" && Number.isFinite(fallbackYears)) {
    return Math.max(0, fallbackYears);
  }
  return null;
}

export function formatExperienceLabel(
  practiceStartYear?: number | null,
  fallbackYears?: number | null
): string | null {
  const yrs = computeExperienceYears(practiceStartYear, fallbackYears);
  if (yrs === null) return null;
  if (yrs === 0) return "< 1 yr experience";
  return yrs === 1 ? "1 yr experience" : `${yrs} yrs experience`;
}
