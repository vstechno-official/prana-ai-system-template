"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api";

export interface LanguagePreset {
  code: string;
  label: string;
  nativeLabel: string;
}

export const PATIENT_LANGUAGE_PRESETS: LanguagePreset[] = [
  { code: "en-IN", label: "English", nativeLabel: "English" },
  { code: "mr-IN", label: "Marathi", nativeLabel: "मराठी" },
  { code: "hi-IN", label: "Hindi", nativeLabel: "हिंदी" },
  { code: "gu-IN", label: "Gujarati", nativeLabel: "ગુજરાતી" },
  { code: "ta-IN", label: "Tamil", nativeLabel: "தமிழ்" },
  { code: "te-IN", label: "Telugu", nativeLabel: "తెలుగు" },
  { code: "bn-IN", label: "Bengali", nativeLabel: "বাংলা" },
  { code: "kn-IN", label: "Kannada", nativeLabel: "ಕನ್ನಡ" },
  { code: "ml-IN", label: "Malayalam", nativeLabel: "മലയാളം" },
  { code: "pa-IN", label: "Punjabi", nativeLabel: "ਪੰਜਾਬੀ" },
  { code: "ur-IN", label: "Urdu", nativeLabel: "اردو" },
  { code: "or-IN", label: "Odia", nativeLabel: "ଓଡ଼ିଆ" },
  { code: "kok-IN", label: "Konkani", nativeLabel: "कोंकणी" },
  { code: "as-IN", label: "Assamese", nativeLabel: "অসমীয়া" },
  { code: "es-ES", label: "Spanish", nativeLabel: "Español" },
  { code: "fr-FR", label: "French", nativeLabel: "Français" },
  { code: "ar-SA", label: "Arabic", nativeLabel: "العربية" },
  { code: "de-DE", label: "German", nativeLabel: "Deutsch" },
  { code: "ja-JP", label: "Japanese", nativeLabel: "日本語" },
  { code: "zh-CN", label: "Chinese", nativeLabel: "中文" },
];

const LANG_STORAGE_KEY = "prana_patient_language_v1";
const UI_PACK_CACHE_PREFIX = "prana_ui_pack_v1:";

export const PATIENT_UI_EN = {
  patient_sign_in: "Patient Sign In",
  patient_sign_in_sub: "Sign in with your email or phone number, or create a new account.",
  back_to_home: "Back to Home",
  sign_in: "Sign in",
  create_account: "Create account",
  logout: "Logout",
  senior_voice: "Senior Voice",
  exit_senior_voice: "Exit Senior Voice",
  tab_find_doctor: "Find Doctor",
  tab_chat: "Chat",
  tab_drive: "Drive",
  tab_appointments: "Appointments",
  tab_visits_short: "Visits",
  mode_pre_visit: "Pre-Visit",
  mode_after_visit: "After-Visit",
  pick_doctor_title: "Pick a doctor first",
  pick_doctor_desc: "You choose which doctor you want to see—we don't assign one automatically.",
  your_doctors: "Your doctors ({count})",
  share_records: "Share records",
  add_doctor: "Add doctor",
  chat_before_visit: "Chat before your visit with {name}",
  chat_placeholder: "Describe symptoms, duration, medications, or attach a PDF...",
  voice_button: "Voice",
  send_button: "Send",
  chat_empty_title: "Namaskar. I'll ask one simple question at a time.",
  chat_empty_desc: "Tell me what symptom or concern brings you in today (or attach a PDF report below).",
  voice_live_title: "Live Voice Intake",
  voice_senior_title: "Senior Voice Care",
  voice_ready: "Voice Ready",
  voice_transcribing_short: "Transcribing...",
  voice_transcribing: "Transcribing speech...",
  voice_recording: "Recording",
  voice_auto_speak_on: "Auto-Speak ON",
  voice_auto_speak_off: "Auto-Speak OFF",
  voice_text_chat: "Text Chat",
  voice_tap_speak: "Tap to Speak",
  voice_stop_transcribe: "Stop & Transcribe",
  voice_suggest_btn: "Suggest Meds / Fix Terms",
  voice_placeholder:
    "Your spoken text appears here. You can scroll, edit typos, fix medicine names, or type directly...",
  voice_empty_title: "Namaskar. Speak naturally — I'll ask one question at a time.",
  voice_empty_desc:
    "Tap the microphone to record in your chosen language. Review or fix any words before sending.",
  voice_suggestions_label: "AI Suggestions (Tap to insert or fix)",
  voice_confirm_send: "Confirm & Send",
  voice_clear: "Clear",
  replay_audio: "Replay",
  stop_audio: "Stop",
  after_visit_questions: "After-Visit Questions",
  after_visit_subtitle: "Answers stay strictly inside what {name} wrote.",
  ask_sandbox: "Ask Sandbox",
  doctors_care_plan: "Doctor's Care Plan",
  recommended_meds_preview: "Recommended Meds & Cure Preview",
  load_ai_preview: "Load AI Cure Preview",
  refresh_preview: "Refresh Preview",
  find_doctor_count: "Find Doctor ({count})",
  find_doctor_placeholder: "Search doctor, specialty, language, or describe symptoms...",
  match_button: "Match",
  reset_filters: "Reset Filters",
  patient_settings: "Patient Settings",
  save_settings: "Save Settings",
  close: "Close",
  appointments_title: "Appointments ({count})",
  book_appointment: "Book Appointment",
  open_intake: "Open Intake",
  drive_files: "Reports & Files",
  drive_allergies: "Allergies",
  drive_access: "Doctor Access",
  drive_history: "Intake Log",
  analyze_drive: "Analyze All Reports",
  warning_before_start: "Before you start",
  warning_quick_note: "Quick note, {name}",
  warning_acknowledge: "Got it — I understand these guidelines.",
  warning_continue: "Continue",
  choose_language: "Language",
  any_language_placeholder: "Type any language (e.g. Nepali, Tulu)...",
  apply_language: "Apply",
};

export type PatientUIKey = keyof typeof PATIENT_UI_EN;

const PATIENT_UI_MR: Record<PatientUIKey, string> = {
  patient_sign_in: "रुग्ण लॉगिन",
  patient_sign_in_sub: "ईमेल किंवा फोन नंबरने साइन इन करा किंवा नवीन खाते तयार करा.",
  back_to_home: "मुख्य पृष्ठावर जा",
  sign_in: "साइन इन",
  create_account: "खाते तयार करा",
  logout: "लॉगआउट",
  senior_voice: "वरिष्ठ व्हॉइस मोड",
  exit_senior_voice: "व्हॉइस मोड बंद करा",
  tab_find_doctor: "डॉक्टर शोधा",
  tab_chat: "चॅट",
  tab_drive: "ड्राईव्ह",
  tab_appointments: "भेटी",
  tab_visits_short: "भेटी",
  mode_pre_visit: "भेटीपूर्वी",
  mode_after_visit: "भेटीनंतर",
  pick_doctor_title: "आधी डॉक्टर निवडा",
  pick_doctor_desc: "तुम्हाला ज्या डॉक्टरांना भेटायचे आहे ते निवडा — आम्ही आपोआप नेमणूक करत नाही.",
  your_doctors: "तुमचे डॉक्टर ({count})",
  share_records: "नोंदी शेअर करा",
  add_doctor: "डॉक्टर जोडा",
  chat_before_visit: "{name} यांच्या भेटीपूर्वी चॅट करा",
  chat_placeholder: "लक्षणे, कालावधी, औषधे लिहा किंवा PDF रिपोर्ट जोडा...",
  voice_button: "आवाज",
  send_button: "पाठवा",
  chat_empty_title: "नमस्कार. आम्ही एक-एक करून सोपे प्रश्न विचारू.",
  chat_empty_desc: "सुरुवात करण्यासाठी आजचा मुख्य त्रास किंवा लक्षणे सांगा (किंवा खाली PDF रिपोर्ट जोडा).",
  voice_live_title: "थेट व्हॉइस नोंदणी",
  voice_senior_title: "वरिष्ठ व्हॉइस सेवा",
  voice_ready: "आवाज तयार",
  voice_transcribing_short: "लिहिले जात आहे...",
  voice_transcribing: "बोललेला मजकूर लिहिला जात आहे...",
  voice_recording: "रेकॉर्डिंग सुरू",
  voice_auto_speak_on: "ऑटो-स्पीक चालू",
  voice_auto_speak_off: "ऑटो-स्पीक बंद",
  voice_text_chat: "मजकूर चॅट",
  voice_tap_speak: "बोलण्यासाठी दाबा",
  voice_stop_transcribe: "थांबवा आणि लिहा",
  voice_suggest_btn: "औषधे / शब्द सुचवा",
  voice_placeholder:
    "तुम्ही बोललेला मजकूर येथे दिसेल. पाठवण्यापूर्वी तुम्ही तो स्क्रोल करून तपासू आणि दुरुस्त करू शकता...",
  voice_empty_title: "नमस्कार. निश्चिंतपणे बोला — आम्ही एक-एक करून सोपे प्रश्न विचारू.",
  voice_empty_desc:
    "तुमच्या निवडलेल्या भाषेत बोलण्यासाठी माइक दाबा. पाठवण्यापूर्वी शब्द किंवा औषधाचे नाव दुरुस्त करा.",
  voice_suggestions_label: "AI सूचना (जोडण्यासाठी किंवा सुधारण्यासाठी टॅप करा)",
  voice_confirm_send: "तपासून पाठवा",
  voice_clear: "साफ करा",
  replay_audio: "पुन्हा ऐका",
  stop_audio: "थांबवा",
  after_visit_questions: "भेटीनंतरचे प्रश्न",
  after_visit_subtitle: "उत्तरे फक्त {name} यांनी लिहिलेल्या सूचनांनुसारच दिली जातात.",
  ask_sandbox: "विचारा",
  doctors_care_plan: "डॉक्टरांचा उपचार आराखडा",
  recommended_meds_preview: "सुचवलेली औषधे व उपचार झलक",
  load_ai_preview: "AI उपचार झलक पहा",
  refresh_preview: "पुन्हा लोड करा",
  find_doctor_count: "डॉक्टर शोधा ({count})",
  find_doctor_placeholder: "डॉक्टर, तज्ज्ञता, भाषा किंवा लक्षणे शोधा...",
  match_button: "जुळवा",
  reset_filters: "फिल्टर काढा",
  patient_settings: "रुग्ण सेटिंग्ज",
  save_settings: "सेटिंग्ज जतन करा",
  close: "बंद करा",
  appointments_title: "भेटी ({count})",
  book_appointment: "भेट बुक करा",
  open_intake: "नोंदणी उघडा",
  drive_files: "रिपोर्ट्स आणि फाइल्स",
  drive_allergies: "अॅलर्जी",
  drive_access: "डॉक्टर परवानगी",
  drive_history: "नोंद इतिहास",
  analyze_drive: "सर्व रिपोर्ट तपासा",
  warning_before_start: "सुरू करण्यापूर्वी",
  warning_quick_note: "महत्त्वाची सूचना, {name}",
  warning_acknowledge: "समजले — मला या मार्गदर्शक सूचना मान्य आहेत.",
  warning_continue: "पुढे जा",
  choose_language: "भाषा",
  any_language_placeholder: "कोणतीही भाषा टाइप करा (उदा. Konkani, Tamil)...",
  apply_language: "लागू करा",
};

const PATIENT_UI_HI: Record<PatientUIKey, string> = {
  patient_sign_in: "मरीज़ लॉगिन",
  patient_sign_in_sub: "अपने ईमेल या फ़ोन नंबर से साइन इन करें या नया खाता बनाएँ।",
  back_to_home: "होम पर वापस जाएँ",
  sign_in: "साइन इन",
  create_account: "खाता बनाएँ",
  logout: "लॉगआउट",
  senior_voice: "वरिष्ठ वॉइस मोड",
  exit_senior_voice: "वॉइस मोड बंद करें",
  tab_find_doctor: "डॉक्टर खोजें",
  tab_chat: "चैट",
  tab_drive: "ड्राइव",
  tab_appointments: "अपॉइंटमेंट",
  tab_visits_short: "विज़िट",
  mode_pre_visit: "विज़िट से पहले",
  mode_after_visit: "विज़िट के बाद",
  pick_doctor_title: "पहले डॉक्टर चुनें",
  pick_doctor_desc: "आप जिस डॉक्टर से मिलना चाहते हैं उसे चुनें — हम अपने आप तय नहीं करते।",
  your_doctors: "आपके डॉक्टर ({count})",
  share_records: "रिकॉर्ड साझा करें",
  add_doctor: "डॉक्टर जोड़ें",
  chat_before_visit: "{name} से मिलने से पहले चैट करें",
  chat_placeholder: "लक्षण, अवधि, दवाएँ लिखें या PDF रिपोर्ट जोड़ें...",
  voice_button: "आवाज़",
  send_button: "भेजें",
  chat_empty_title: "नमस्कार। हम एक-एक करके आसान सवाल पूछेंगे।",
  chat_empty_desc: "शुरू करने के लिए अपनी मुख्य तकलीफ़ या लक्षण बताएँ (या नीचे PDF रिपोर्ट जोड़ें)।",
  voice_live_title: "लाइव वॉइस इंटेक",
  voice_senior_title: "वरिष्ठ वॉइस सेवा",
  voice_ready: "आवाज़ तैयार",
  voice_transcribing_short: "लिखा जा रहा है...",
  voice_transcribing: "बोली गई बात लिखी जा रही है...",
  voice_recording: "रिकॉर्डिंग चालू",
  voice_auto_speak_on: "ऑटो-स्पीक चालू",
  voice_auto_speak_off: "ऑटो-स्पीक बंद",
  voice_text_chat: "टेक्स्ट चैट",
  voice_tap_speak: "बोलने के लिए दबाएँ",
  voice_stop_transcribe: "रोकें और लिखें",
  voice_suggest_btn: "दवा / शब्द सुझाव",
  voice_placeholder:
    "आपकी बोली हुई बात यहाँ दिखेगी। भेजने से पहले आप स्क्रोल करके पढ़ और सुधार सकते हैं...",
  voice_empty_title: "नमस्कार। आराम से बोलें — हम एक-एक करके आसान सवाल पूछेंगे।",
  voice_empty_desc:
    "अपनी चुनी हुई भाषा में बोलने के लिए माइक दबाएँ। भेजने से पहले दवा का नाम या शब्द सुधार लें।",
  voice_suggestions_label: "AI सुझाव (जोड़ने या सुधारने के लिए टैप करें)",
  voice_confirm_send: "जाँचकर भेजें",
  voice_clear: "साफ़ करें",
  replay_audio: "फिर सुनें",
  stop_audio: "रोकें",
  after_visit_questions: "विज़िट के बाद के सवाल",
  after_visit_subtitle: "जवाब केवल {name} द्वारा लिखे निर्देशों के भीतर ही रहते हैं।",
  ask_sandbox: "पूछें",
  doctors_care_plan: "डॉक्टर की देखभाल योजना",
  recommended_meds_preview: "सुझाई गई दवाएँ और उपचार झलक",
  load_ai_preview: "AI उपचार झलक देखें",
  refresh_preview: "रीफ्रेश करें",
  find_doctor_count: "डॉक्टर खोजें ({count})",
  find_doctor_placeholder: "डॉक्टर, विशेषज्ञता, भाषा या लक्षण खोजें...",
  match_button: "खोजें",
  reset_filters: "फ़िल्टर हटाएँ",
  patient_settings: "मरीज़ सेटिंग्स",
  save_settings: "सेटिंग्स सहेजें",
  close: "बंद करें",
  appointments_title: "अपॉइंटमेंट ({count})",
  book_appointment: "अपॉइंटमेंट बुक करें",
  open_intake: "इंटेक खोलें",
  drive_files: "रिपोर्ट और फ़ाइलें",
  drive_allergies: "एलर्जी",
  drive_access: "डॉक्टर अनुमति",
  drive_history: "इंटेक लॉग",
  analyze_drive: "सभी रिपोर्ट जाँचें",
  warning_before_start: "शुरू करने से पहले",
  warning_quick_note: "ज़रूरी सूचना, {name}",
  warning_acknowledge: "समझ गया — मुझे ये दिशानिर्देश स्वीकार हैं।",
  warning_continue: "आगे बढ़ें",
  choose_language: "भाषा",
  any_language_placeholder: "कोई भी भाषा लिखें (जैसे Konkani, Tamil)...",
  apply_language: "लागू करें",
};

export function resolveLanguageLabel(lang: string): string {
  const clean = (lang || "").trim();
  if (!clean) return "English";
  const low = clean.toLowerCase();
  const match = PATIENT_LANGUAGE_PRESETS.find(
    (p) =>
      p.code.toLowerCase() === low ||
      p.label.toLowerCase() === low ||
      p.nativeLabel.toLowerCase() === low
  );
  return match ? match.nativeLabel : clean;
}

export function getStoredPatientLanguage(): string {
  if (typeof window === "undefined") return "en-IN";
  return window.localStorage.getItem(LANG_STORAGE_KEY) || "en-IN";
}

function formatTemplate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{${k}}`, String(v));
  }
  return out;
}

interface PatientLanguageContextValue {
  lang: string;
  langLabel: string;
  setLang: (nextLang: string) => void;
  t: (key: PatientUIKey, vars?: Record<string, string | number>) => string;
  translatingUi: boolean;
  hasProvider: boolean;
}

const defaultTranslate = (key: PatientUIKey, vars?: Record<string, string | number>) =>
  formatTemplate(PATIENT_UI_EN[key], vars);

const PatientLanguageContext = createContext<PatientLanguageContextValue>({
  lang: "en-IN",
  langLabel: "English",
  setLang: () => {},
  t: defaultTranslate,
  translatingUi: false,
  hasProvider: false,
});

export function PatientLanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<string>("en-IN");
  const [dynamicPacks, setDynamicPacks] = useState<Record<string, Record<string, string>>>({});
  const [translatingUi, setTranslatingUi] = useState(false);

  useEffect(() => {
    const saved = getStoredPatientLanguage();
    if (saved) setLangState(saved);
  }, []);

  const setLang = useCallback((nextLang: string) => {
    const clean = nextLang.trim() || "en-IN";
    setLangState(clean);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LANG_STORAGE_KEY, clean);
    }
  }, []);

  useEffect(() => {
    const low = lang.trim().toLowerCase();
    if (
      !low ||
      low === "en-in" ||
      low === "en" ||
      low === "english" ||
      low === "mr-in" ||
      low === "marathi" ||
      low === "मराठी" ||
      low === "hi-in" ||
      low === "hindi" ||
      low === "हिंदी"
    ) {
      setTranslatingUi(false);
      return;
    }
    if (dynamicPacks[low]) return;

    if (typeof window !== "undefined") {
      try {
        const cached = window.localStorage.getItem(`${UI_PACK_CACHE_PREFIX}${low}`);
        if (cached) {
          const parsed = JSON.parse(cached) as Record<string, string>;
          if (parsed && typeof parsed === "object") {
            setDynamicPacks((prev) => ({ ...prev, [low]: parsed }));
            return;
          }
        }
      } catch {
      }
    }

    let active = true;
    setTranslatingUi(true);
    api
      .translateUiStrings({
        target_language: lang,
        strings: PATIENT_UI_EN,
      })
      .then((res) => {
        if (!active || !res.translations) return;
        setDynamicPacks((prev) => ({ ...prev, [low]: res.translations }));
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(
              `${UI_PACK_CACHE_PREFIX}${low}`,
              JSON.stringify(res.translations)
            );
          } catch {
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setTranslatingUi(false);
      });
    return () => {
      active = false;
    };
  }, [lang, dynamicPacks]);

  const t = useCallback(
    (key: PatientUIKey, vars?: Record<string, string | number>) => {
      const low = lang.trim().toLowerCase();
      let dict: Record<string, string> = PATIENT_UI_EN;
      if (low === "mr-in" || low === "marathi" || low === "मराठी") {
        dict = PATIENT_UI_MR;
      } else if (low === "hi-in" || low === "hindi" || low === "हिंदी") {
        dict = PATIENT_UI_HI;
      } else if (low !== "en-in" && low !== "en" && low !== "english" && dynamicPacks[low]) {
        dict = dynamicPacks[low];
      }
      const raw = dict[key] || PATIENT_UI_EN[key];
      return formatTemplate(raw, vars);
    },
    [lang, dynamicPacks]
  );

  const value = useMemo(
    () => ({
      lang,
      langLabel: resolveLanguageLabel(lang),
      setLang,
      t,
      translatingUi,
      hasProvider: true,
    }),
    [lang, setLang, t, translatingUi]
  );

  return <PatientLanguageContext.Provider value={value}>{children}</PatientLanguageContext.Provider>;
}

export function usePatientLanguage(): PatientLanguageContextValue {
  return useContext(PatientLanguageContext);
}
