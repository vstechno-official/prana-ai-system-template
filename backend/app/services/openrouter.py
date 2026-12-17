import asyncio
import base64
import io
import json
import re
import wave
from typing import Any, Dict, List, Optional, Tuple
import httpx

from app.config import settings


class OpenRouterConfigError(Exception):
    pass


class OpenRouterUpstreamError(Exception):
    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


_SUPPORTED_AUDIO_MIMES = {
    "audio/wav",
    "audio/mp3",
    "audio/aiff",
    "audio/aac",
    "audio/ogg",
    "audio/flac",
    "audio/mpeg",
    "audio/m4a",
    "audio/l16",
    "audio/opus",
    "audio/alaw",
    "audio/mulaw",
    "audio/webm",
}
_VALID_SUGGESTION_CATEGORIES = {"medicine", "dosage", "symptom", "term"}


def _normalize_audio_mime(mime_type: str) -> str:
    base = (mime_type or "").split(";", 1)[0].strip().lower()
    if base in ("audio/mp4", "audio/x-m4a"):
        return "audio/m4a"
    if base == "audio/x-wav":
        return "audio/wav"
    if base in _SUPPORTED_AUDIO_MIMES:
        return base
    return "audio/webm"


def _strip_data_url_prefix(b64: str) -> str:
    cleaned = (b64 or "").strip()
    if cleaned.startswith("data:") and "," in cleaned:
        return cleaned.split(",", 1)[1].strip()
    return cleaned


def _parse_json_dict(raw: str) -> Dict[str, Any]:
    text = (raw or "").strip()
    if not text:
        return {}
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, flags=re.DOTALL)
        if match:
            try:
                parsed = json.loads(match.group(0))
                return parsed if isinstance(parsed, dict) else {}
            except json.JSONDecodeError:
                return {}
        return {}


def _clean_suggestions(raw_list: Any) -> List[Dict[str, Any]]:
    if not isinstance(raw_list, list):
        return []
    cleaned: List[Dict[str, Any]] = []
    seen = set()
    for item in raw_list:
        if not isinstance(item, dict):
            continue
        term = str(item.get("term") or "").strip()
        if not term:
            continue
        key = term.lower()
        if key in seen:
            continue
        seen.add(key)
        raw_target = item.get("replace_target")
        replace_target = str(raw_target).strip() if isinstance(raw_target, str) and raw_target.strip() else None
        raw_cat = str(item.get("category") or "medicine").strip().lower()
        category = raw_cat if raw_cat in _VALID_SUGGESTION_CATEGORIES else "term"
        cleaned.append(
            {
                "term": term[:120],
                "replace_target": replace_target[:120] if replace_target else None,
                "category": category,
            }
        )
        if len(cleaned) >= 5:
            break
    return cleaned


def _pcm_to_wav_base64(pcm_bytes: bytes, sample_rate: int = 24000) -> str:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    return base64.b64encode(buf.getvalue()).decode("ascii")


_LANGUAGE_DESCRIPTIONS: Dict[str, str] = {
    "hi": "Hindi written in Devanagari script (हिंदी)",
    "hi-in": "Hindi written in Devanagari script (हिंदी)",
    "hindi": "Hindi written in Devanagari script (हिंदी)",
    "हिंदी": "Hindi written in Devanagari script (हिंदी)",
    "mr": "Marathi written in Devanagari script (मराठी)",
    "mr-in": "Marathi written in Devanagari script (मराठी)",
    "marathi": "Marathi written in Devanagari script (मराठी)",
    "मराठी": "Marathi written in Devanagari script (मराठी)",
    "gu": "Gujarati written in Gujarati script (ગુજરાતી)",
    "gu-in": "Gujarati written in Gujarati script (ગુજરાતી)",
    "gujarati": "Gujarati written in Gujarati script (ગુજરાતી)",
    "ta": "Tamil written in Tamil script (தமிழ்)",
    "ta-in": "Tamil written in Tamil script (தமிழ்)",
    "tamil": "Tamil written in Tamil script (தமிழ்)",
    "te": "Telugu written in Telugu script (తెలుగు)",
    "te-in": "Telugu written in Telugu script (తెలుగు)",
    "telugu": "Telugu written in Telugu script (తెలుగు)",
    "bn": "Bengali written in Bengali script (বাংলা)",
    "bn-in": "Bengali written in Bengali script (বাংলা)",
    "bengali": "Bengali written in Bengali script (বাংলা)",
    "kn": "Kannada written in Kannada script (ಕನ್ನಡ)",
    "kn-in": "Kannada written in Kannada script (ಕನ್ನಡ)",
    "kannada": "Kannada written in Kannada script (ಕನ್ನಡ)",
    "ml": "Malayalam written in Malayalam script (മലയാളം)",
    "ml-in": "Malayalam written in Malayalam script (മലയാളം)",
    "malayalam": "Malayalam written in Malayalam script (മലയാളം)",
    "pa": "Punjabi written in Gurmukhi script (ਪੰਜਾਬੀ)",
    "pa-in": "Punjabi written in Gurmukhi script (ਪੰਜਾਬੀ)",
    "punjabi": "Punjabi written in Gurmukhi script (ਪੰਜਾਬੀ)",
    "ur": "Urdu written in Urdu script (اردو)",
    "ur-in": "Urdu written in Urdu script (اردو)",
    "urdu": "Urdu written in Urdu script (اردو)",
    "or": "Odia written in Odia script (ଓଡ଼ିଆ)",
    "or-in": "Odia written in Odia script (ଓଡ଼ିଆ)",
    "odia": "Odia written in Odia script (ଓଡ଼ିଆ)",
    "kok": "Konkani written in Devanagari script (कोंकणी)",
    "kok-in": "Konkani written in Devanagari script (कोंकणी)",
    "konkani": "Konkani written in Devanagari script (कोंकणी)",
    "as": "Assamese written in Assamese script (অসমীয়া)",
    "as-in": "Assamese written in Assamese script (অসমীয়া)",
    "assamese": "Assamese written in Assamese script (অসমীয়া)",
    "es": "Spanish (Español)",
    "es-es": "Spanish (Español)",
    "spanish": "Spanish (Español)",
    "fr": "French (Français)",
    "fr-fr": "French (Français)",
    "french": "French (Français)",
    "ar": "Arabic (العربية)",
    "ar-sa": "Arabic (العربية)",
    "arabic": "Arabic (العربية)",
    "de": "German (Deutsch)",
    "de-de": "German (Deutsch)",
    "german": "German (Deutsch)",
    "ja": "Japanese (日本語)",
    "ja-jp": "Japanese (日本語)",
    "japanese": "Japanese (日本語)",
    "zh": "Chinese (中文)",
    "zh-cn": "Chinese (中文)",
    "chinese": "Chinese (中文)",
}


def describe_patient_language(language: str) -> Tuple[str, bool]:
    raw = (language or "").strip()
    low = raw.lower()
    if not raw or low in ("en", "en-in", "en-us", "en-gb", "english"):
        return ("English", True)
    if low in _LANGUAGE_DESCRIPTIONS:
        return (_LANGUAGE_DESCRIPTIONS[low], False)
    return (f"{raw} in its natural native script", False)


def build_language_rule(language: str, json_mode: bool = False) -> str:
    desc, is_english = describe_patient_language(language)
    if is_english:
        return "" if json_mode else "LANGUAGE REQUIREMENT: Reply in warm, clear, simple English."
    if json_mode:
        return (
            f"LANGUAGE REQUIREMENT: Write all human-readable summary, explanation, rationale, and guidance string values "
            f"in natural {desc}. Keep all JSON keys and strict schema enum values in exact English as specified."
        )
    return (
        f"LANGUAGE REQUIREMENT: Reply ONLY in natural, warm, simple {desc}. "
        "Do not reply in English (only medicine/lab names or required control tokens like [OUT_OF_BOUNDS] may remain in Latin script if needed)."
    )


def _language_label(language: str) -> str:
    desc, is_english = describe_patient_language(language)
    if is_english:
        return "English (en-IN)"
    return f"{desc}, keeping medicine/lab names in Latin script if spoken in English"


class OpenRouterClient:
    def __init__(self) -> None:
        self.url = settings.openrouter_url
        self.model = settings.openrouter_model

    def _effective_models(self) -> List[str]:
        chain = [self.model]
        for fallback in settings.model_chain:
            if fallback not in chain:
                chain.append(fallback)
        return chain

    async def _gemini_chat_completion(
        self,
        messages: List[Dict[str, str]],
        temperature: float,
        max_tokens: int,
    ) -> str:
        api_key = settings.gemini_api_key.strip()
        model_name = settings.gemini_model.strip() or "gemini-flash-lite-latest"
        endpoint = f"{settings.gemini_base_url.rstrip('/')}/models/{model_name}:generateContent"

        system_parts: List[str] = []
        contents: List[Dict[str, Any]] = []
        for msg in messages:
            role = (msg.get("role") or "user").lower()
            text = str(msg.get("content") or "").strip()
            if not text:
                continue
            if role == "system":
                system_parts.append(text)
                continue
            gemini_role = "model" if role == "assistant" else "user"
            if contents and contents[-1]["role"] == gemini_role:
                contents[-1]["parts"].append({"text": text})
            else:
                contents.append({"role": gemini_role, "parts": [{"text": text}]})

        if not contents:
            contents = [{"role": "user", "parts": [{"text": "Continue."}]}]

        payload: Dict[str, Any] = {
            "contents": contents,
            "generationConfig": {
                "temperature": temperature,
                "maxOutputTokens": max_tokens,
            },
        }
        if system_parts:
            payload["system_instruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}

        headers = {
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        }

        last_err = ""
        last_status = 502
        for attempt in range(2):
            try:
                async with httpx.AsyncClient(timeout=45.0) as client:
                    response = await client.post(endpoint, headers=headers, json=payload)

                if response.status_code in (429, 500, 502, 503, 504) and attempt == 0:
                    await asyncio.sleep(0.8)
                    continue

                if response.status_code >= 400:
                    last_status = 502 if response.status_code >= 500 else response.status_code
                    raise OpenRouterUpstreamError(
                        f"Gemini API ({model_name}) returned HTTP {response.status_code}: {response.text[:350]}",
                        status_code=last_status,
                    )

                data = response.json()
                candidates = data.get("candidates") or []
                if not candidates:
                    raise OpenRouterUpstreamError(f"Gemini API ({model_name}) returned no candidates.")
                parts = (candidates[0].get("content") or {}).get("parts") or []
                text_chunks = [
                    str(part.get("text", ""))
                    for part in parts
                    if isinstance(part, dict) and not part.get("thought") and part.get("text")
                ]
                reply = "".join(text_chunks).strip()
                if not reply:
                    raise OpenRouterUpstreamError(f"Gemini API ({model_name}) returned empty text.")
                return reply
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                last_err = str(exc)
                if attempt == 0:
                    await asyncio.sleep(0.6)
                    continue
                raise OpenRouterUpstreamError(f"Gemini API network failure: {last_err}") from exc

        raise OpenRouterUpstreamError(f"Gemini API request failed: {last_err}", status_code=last_status)

    async def chat_completion(
        self,
        messages: List[Dict[str, str]],
        temperature: float = 0.25,
        max_tokens: int = 1200,
    ) -> str:
        if settings.use_gemini:
            try:
                return await self._gemini_chat_completion(messages, temperature, max_tokens)
            except OpenRouterUpstreamError:
                if not settings.openrouter_api_key.strip():
                    raise

        api_key = settings.openrouter_api_key.strip()
        if not api_key:
            raise OpenRouterConfigError(
                "Neither GEMINI_API_KEY nor OPENROUTER_API_KEY is configured in .env."
            )

        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": settings.app_url,
            "X-Title": "Prana AI",
        }

        models_to_try = self._effective_models()
        attempt_errors: List[str] = []
        last_status = 502

        for model_name in models_to_try:
            payload: Dict[str, Any] = {
                "model": model_name,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            }

            for attempt in range(2):
                try:
                    async with httpx.AsyncClient(timeout=45.0) as client:
                        response = await client.post(self.url, headers=headers, json=payload)

                    if response.status_code in (429, 502, 503, 504) and attempt == 0:
                        await asyncio.sleep(0.7)
                        continue

                    if response.status_code >= 400:
                        last_status = 502 if response.status_code >= 500 else response.status_code
                        attempt_errors.append(f"{model_name} (HTTP {response.status_code}): {response.text[:180]}")
                        break

                    data = response.json()
                    choices = data.get("choices") or []
                    if not choices:
                        attempt_errors.append(f"{model_name}: empty choices array")
                        break

                    message_obj = choices[0].get("message") or {}
                    content = message_obj.get("content")
                    if isinstance(content, list):
                        text_parts = [part.get("text", "") for part in content if isinstance(part, dict)]
                        content = "\n".join(text_parts)
                    if not isinstance(content, str) or not content.strip():
                        attempt_errors.append(f"{model_name}: empty completion text")
                        break

                    return content.strip()
                except (httpx.TimeoutException, httpx.NetworkError) as exc:
                    attempt_errors.append(f"{model_name}: {exc}")
                    if attempt == 0:
                        await asyncio.sleep(0.6)
                        continue
                    break

        summary = " | ".join(attempt_errors)
        raise OpenRouterUpstreamError(
            f"All configured OpenRouter models failed ({summary[:450]})",
            status_code=last_status,
        )

    async def _gemini_generate_raw(
        self,
        model_name: str,
        payload: Dict[str, Any],
        timeout: float = 35.0,
    ) -> Dict[str, Any]:
        api_key = settings.gemini_api_key.strip()
        endpoint = f"{settings.gemini_base_url.rstrip('/')}/models/{model_name}:generateContent"
        headers = {
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        }
        last_err = ""
        last_status = 502
        for attempt in range(2):
            try:
                async with httpx.AsyncClient(timeout=timeout) as client:
                    response = await client.post(endpoint, headers=headers, json=payload)

                if response.status_code in (429, 500, 502, 503, 504) and attempt == 0:
                    await asyncio.sleep(0.7)
                    continue

                if response.status_code >= 400:
                    last_status = 502 if response.status_code >= 500 else response.status_code
                    raise OpenRouterUpstreamError(
                        f"Gemini API ({model_name}) returned HTTP {response.status_code}: {response.text[:350]}",
                        status_code=last_status,
                    )
                return response.json()
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                last_err = str(exc)
                if attempt == 0:
                    await asyncio.sleep(0.5)
                    continue
                raise OpenRouterUpstreamError(f"Gemini API network failure: {last_err}") from exc

        raise OpenRouterUpstreamError(f"Gemini API request failed: {last_err}", status_code=last_status)

    def _extract_text_from_response(self, data: Dict[str, Any], model_name: str) -> str:
        candidates = data.get("candidates") or []
        if not candidates:
            raise OpenRouterUpstreamError(f"Gemini API ({model_name}) returned no candidates.")
        parts = (candidates[0].get("content") or {}).get("parts") or []
        text_chunks = [
            str(part.get("text", ""))
            for part in parts
            if isinstance(part, dict) and not part.get("thought") and part.get("text")
        ]
        return "".join(text_chunks).strip()

    async def transcribe_voice_with_suggestions(
        self,
        audio_base64: str,
        mime_type: str,
        language: str,
        doctor_specialization: Optional[str] = None,
        context_prompt: Optional[str] = None,
    ) -> Dict[str, Any]:
        if not settings.use_gemini:
            raise OpenRouterConfigError("GEMINI_API_KEY is required for Google voice transcription.")

        clean_b64 = _strip_data_url_prefix(audio_base64)
        norm_mime = _normalize_audio_mime(mime_type)
        lang_desc = _language_label(language)
        spec_note = f"Doctor specialty: {doctor_specialization}." if doctor_specialization else ""
        ctx_note = f"Recent clinical question: {context_prompt}" if context_prompt else ""

        prompt = (
            "You are a clinical speech-to-text transcriber for an Indian patient intake app.\n"
            f"Target language: {lang_desc}. {spec_note} {ctx_note}\n"
            "Transcribe the spoken audio accurately. If the audio is silent or unintelligible noise, return an empty string for transcript.\n"
            "Preserve medicine names, strengths (e.g. 500mg, 650mg), and symptom terms clearly.\n"
            "Return ONLY a JSON object with keys:\n"
            '- "transcript": string\n'
            '- "suggestions": array of up to 5 objects {"term": string, "replace_target": string|null, "category": "medicine"|"dosage"|"symptom"|"term"}.\n'
            "Use replace_target when fixing a misheard/phonetic medicine or clinical term in transcript (exact substring in transcript); "
            "use replace_target=null when suggesting likely Indian/generic medicine names, strengths, or symptom terms relevant to the specialty and draft."
        )

        primary = settings.gemini_voice_stt_model.strip() or "gemini-3.5-flash-lite"
        models_to_try = [m for i, m in enumerate([primary, "gemini-flash-lite-latest"]) if m and m not in [primary][:i]]
        last_exc: Optional[OpenRouterUpstreamError] = None

        for model_name in models_to_try:
            gen_config: Dict[str, Any] = {
                "temperature": 0.1,
                "maxOutputTokens": 450,
                "responseMimeType": "application/json",
                "thinkingConfig": {"thinkingLevel": "MINIMAL"},
            }
            payload: Dict[str, Any] = {
                "contents": [
                    {
                        "parts": [
                            {"text": prompt},
                            {"inlineData": {"mimeType": norm_mime, "data": clean_b64}},
                        ]
                    }
                ],
                "generationConfig": gen_config,
            }
            try:
                try:
                    data = await self._gemini_generate_raw(model_name, payload)
                except OpenRouterUpstreamError as exc:
                    if exc.status_code == 400 and "thinkingConfig" in payload["generationConfig"]:
                        fallback_payload = {
                            **payload,
                            "generationConfig": {
                                k: v for k, v in gen_config.items() if k != "thinkingConfig"
                            },
                        }
                        data = await self._gemini_generate_raw(model_name, fallback_payload)
                    else:
                        raise

                raw_text = self._extract_text_from_response(data, model_name)
                parsed = _parse_json_dict(raw_text)
                transcript = str(parsed.get("transcript") or "").strip()
                suggestions = _clean_suggestions(parsed.get("suggestions"))
                return {
                    "transcript": transcript,
                    "suggestions": suggestions,
                    "model_used": model_name,
                }
            except OpenRouterUpstreamError as exc:
                last_exc = exc
                continue

        raise last_exc or OpenRouterUpstreamError("Google voice transcription failed.")

    async def suggest_clinical_terms(
        self,
        text: str,
        language: str,
        doctor_specialization: Optional[str] = None,
        context_prompt: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        lang_desc = _language_label(language)
        spec_note = f"Doctor specialty: {doctor_specialization}." if doctor_specialization else ""
        ctx_note = f"Recent clinical question: {context_prompt}" if context_prompt else ""
        prompt = (
            "You assist an Indian patient drafting their clinical message.\n"
            f"Language: {lang_desc}. {spec_note} {ctx_note}\n"
            "Given the patient's draft text below, return ONLY a JSON object "
            '{"suggestions": [{"term": string, "replace_target": string|null, "category": "medicine"|"dosage"|"symptom"|"term"}]}.\n'
            "Provide up to 5 concise, practical suggestions:\n"
            "- If the draft contains misspelled/phonetic medicine names or clinical terms, set replace_target to the exact substring in the draft and term to the corrected medicine/dosage (e.g. Metformin 500mg, Dolo 650, Atorvastatin 10mg, Pantoprazole 40mg).\n"
            "- Otherwise set replace_target to null and suggest relevant medicine names, dosages, or symptom phrases matching what the patient is describing.\n"
            f"Draft text:\n{text.strip()}"
        )

        if settings.use_gemini:
            model_name = settings.gemini_voice_stt_model.strip() or "gemini-3.5-flash-lite"
            gen_config: Dict[str, Any] = {
                "temperature": 0.1,
                "maxOutputTokens": 350,
                "responseMimeType": "application/json",
                "thinkingConfig": {"thinkingLevel": "MINIMAL"},
            }
            payload: Dict[str, Any] = {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": gen_config,
            }
            try:
                data = await self._gemini_generate_raw(model_name, payload, timeout=20.0)
            except OpenRouterUpstreamError as exc:
                if exc.status_code == 400:
                    payload["generationConfig"] = {
                        k: v for k, v in gen_config.items() if k != "thinkingConfig"
                    }
                    data = await self._gemini_generate_raw(model_name, payload, timeout=20.0)
                else:
                    raise
            raw_text = self._extract_text_from_response(data, model_name)
            return _clean_suggestions(_parse_json_dict(raw_text).get("suggestions"))

        raw_text = await self.chat_completion(
            [{"role": "user", "content": prompt}],
            temperature=0.1,
            max_tokens=350,
        )
        return _clean_suggestions(_parse_json_dict(raw_text).get("suggestions"))

    async def synthesize_speech(self, text: str, language: str) -> Dict[str, str]:
        if not settings.use_gemini:
            raise OpenRouterConfigError("GEMINI_API_KEY is required for Google TTS.")

        primary = settings.gemini_voice_tts_model.strip() or "gemini-3.8-flash-lite-tts"
        models_to_try = [m for i, m in enumerate([primary, "gemini-2.5-flash-preview-tts"]) if m and m not in [primary][:i]]
        desc, is_english = describe_patient_language(language)
        prompt_text = (
            f"Read aloud warmly and clearly without adding extra words:\n{text.strip()}"
            if is_english
            else f"Read aloud warmly and naturally in {desc} without adding extra words:\n{text.strip()}"
        )
        last_exc: Optional[OpenRouterUpstreamError] = None

        for model_name in models_to_try:
            payload: Dict[str, Any] = {
                "contents": [{"parts": [{"text": prompt_text}]}],
                "generationConfig": {
                    "responseModalities": ["AUDIO"],
                    "speechConfig": {
                        "voiceConfig": {
                            "prebuiltVoiceConfig": {"voiceName": "Kore"},
                        }
                    },
                },
            }
            try:
                data = await self._gemini_generate_raw(model_name, payload, timeout=30.0)
                candidates = data.get("candidates") or []
                parts = (candidates[0].get("content") or {}).get("parts") or [] if candidates else []
                inline_data = None
                for part in parts:
                    if isinstance(part, dict) and isinstance(part.get("inlineData"), dict):
                        inline_data = part["inlineData"]
                        break
                if not inline_data or not inline_data.get("data"):
                    raise OpenRouterUpstreamError(f"Gemini TTS ({model_name}) returned no audio data.")

                audio_b64 = str(inline_data["data"])
                mime_raw = str(inline_data.get("mimeType") or "audio/wav")
                mime_lower = mime_raw.lower()
                if mime_lower.startswith("audio/l16") or mime_lower.startswith("audio/pcm"):
                    rate_match = re.search(r"rate=(\d+)", mime_lower)
                    sample_rate = int(rate_match.group(1)) if rate_match else 24000
                    audio_b64 = _pcm_to_wav_base64(base64.b64decode(audio_b64), sample_rate=sample_rate)
                    mime_raw = "audio/wav"

                return {
                    "audio_base64": audio_b64,
                    "mime_type": mime_raw.split(";", 1)[0].strip() or "audio/wav",
                    "model_used": model_name,
                }
            except OpenRouterUpstreamError as exc:
                last_exc = exc
                continue

        raise last_exc or OpenRouterUpstreamError("Google TTS synthesis failed.")

    async def translate_ui_strings(self, target_language: str, strings: Dict[str, str]) -> Dict[str, str]:
        desc, is_english = describe_patient_language(target_language)
        if is_english or not strings:
            return dict(strings)

        prompt = (
            f"Translate all JSON values below into concise, natural {desc} for a patient healthcare portal UI.\n"
            "Rules:\n"
            "- Return ONLY a JSON object with the EXACT same keys.\n"
            "- Keep {placeholder} tokens (like {name} or {count}), 'Prana', and numbers intact.\n"
            "- Keep labels short so buttons and tabs stay clean.\n"
            f"Input JSON:\n{json.dumps(strings, ensure_ascii=False)}"
        )
        raw_text = ""
        if settings.use_gemini:
            model_name = settings.gemini_voice_stt_model.strip() or "gemini-3.5-flash-lite"
            gen_config: Dict[str, Any] = {
                "temperature": 0.1,
                "maxOutputTokens": 3000,
                "responseMimeType": "application/json",
                "thinkingConfig": {"thinkingLevel": "MINIMAL"},
            }
            payload: Dict[str, Any] = {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": gen_config,
            }
            try:
                data = await self._gemini_generate_raw(model_name, payload, timeout=25.0)
            except OpenRouterUpstreamError as exc:
                if exc.status_code == 400:
                    payload["generationConfig"] = {
                        k: v for k, v in gen_config.items() if k != "thinkingConfig"
                    }
                    data = await self._gemini_generate_raw(model_name, payload, timeout=25.0)
                else:
                    raise
            raw_text = self._extract_text_from_response(data, model_name)
        else:
            raw_text = await self.chat_completion(
                [{"role": "user", "content": prompt}],
                temperature=0.1,
                max_tokens=3000,
            )

        parsed = _parse_json_dict(raw_text)
        merged: Dict[str, str] = {}
        for k, v in strings.items():
            cand = parsed.get(k)
            merged[k] = str(cand).strip() if isinstance(cand, str) and str(cand).strip() else v
        return merged


openrouter_client = OpenRouterClient()
