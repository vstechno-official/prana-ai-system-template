import type { DoctorProfile, HospitalProfile, UserProfile } from "./types";

const SESSION_KEY = "prana_auth_session_v1";
const HOSPITAL_BRAND_KEY = "prana_hospital_brand_v1";

export interface AuthSession {
  user: UserProfile;
  doctor?: DoctorProfile | null;
}

export function getAuthSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

export function setAuthSession(session: AuthSession): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearAuthSession(): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(SESSION_KEY);
}

export function hasAcceptedWarning(role: "Patient" | "Doctor"): boolean {
  if (typeof window === "undefined") return false;
  return window.sessionStorage.getItem(`prana_warning_accepted_${role}`) === "1";
}

export function setAcceptedWarning(role: "Patient" | "Doctor"): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(`prana_warning_accepted_${role}`, "1");
}

export function getHospitalBrand(): HospitalProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(HOSPITAL_BRAND_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as HospitalProfile;
  } catch {
    return null;
  }
}

export function setHospitalBrand(hospital: HospitalProfile): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(HOSPITAL_BRAND_KEY, JSON.stringify(hospital));
}

export function clearHospitalBrand(): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(HOSPITAL_BRAND_KEY);
}

export function markTourPending(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  if (window.localStorage.getItem(`prana_tour_completed_${userId}`) === "1") return;
  window.sessionStorage.setItem(`prana_tour_pending_${userId}`, "1");
}

export function isTourPending(userId: string): boolean {
  if (typeof window === "undefined" || !userId) return false;
  if (window.localStorage.getItem(`prana_tour_completed_${userId}`) === "1") return false;
  return window.sessionStorage.getItem(`prana_tour_pending_${userId}`) === "1";
}

export function clearTourPending(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  window.localStorage.setItem(`prana_tour_completed_${userId}`, "1");
  window.sessionStorage.removeItem(`prana_tour_pending_${userId}`);
}

export function markOnboardingPending(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  if (window.localStorage.getItem(`prana_onboarding_completed_${userId}`) === "1") return;
  window.sessionStorage.setItem(`prana_onboarding_pending_${userId}`, "1");
}

export function isOnboardingPending(userId: string): boolean {
  if (typeof window === "undefined" || !userId) return false;
  if (window.localStorage.getItem(`prana_onboarding_completed_${userId}`) === "1") return false;
  return window.sessionStorage.getItem(`prana_onboarding_pending_${userId}`) === "1";
}

export function clearOnboardingPending(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  window.localStorage.setItem(`prana_onboarding_completed_${userId}`, "1");
  window.sessionStorage.removeItem(`prana_onboarding_pending_${userId}`);
}
