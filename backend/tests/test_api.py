from pathlib import Path
import sys

from fastapi.testclient import TestClient
import httpx
import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings  # noqa: E402
from app.db.sqlite_repo import SQLiteRepository  # noqa: E402
from app.services import openrouter as openrouter_module  # noqa: E402
import app.db as db_module  # noqa: E402
from app.routers import appointments as appointments_router  # noqa: E402
from app.routers import chat as chat_router  # noqa: E402
from app.routers import clinical as clinical_router  # noqa: E402
from app.routers import auth as auth_router  # noqa: E402
from app.routers import drive as drive_router  # noqa: E402
from app.routers import health as health_router  # noqa: E402
from app.routers import hospitals as hospitals_router  # noqa: E402
from app.routers import ledger as ledger_router  # noqa: E402
from app.routers import resonance as resonance_router  # noqa: E402
from app.routers import reviews as reviews_router  # noqa: E402
from app.routers import emergency as emergency_router  # noqa: E402
import main as main_module  # noqa: E402
from main import app  # noqa: E402


@pytest.fixture()
def client(tmp_path):
    test_db = tmp_path / "test_prana.db"
    test_repo = SQLiteRepository(str(test_db))

    for mod in (
        main_module,
        db_module,
        appointments_router,
        chat_router,
        clinical_router,
        auth_router,
        drive_router,
        health_router,
        hospitals_router,
        ledger_router,
        resonance_router,
        reviews_router,
        emergency_router,
    ):
        setattr(mod, "repo", test_repo)

    with TestClient(app) as tc:
        yield tc


def test_health_hospitals_and_auth(client, monkeypatch):
    async def fake_booking_greeting(messages, temperature=0.25, max_tokens=1200):
        return f"Confirmed. Checklist based on: {messages[0]['content']}"

    monkeypatch.setattr(openrouter_module.openrouter_client, "chat_completion", fake_booking_greeting)

    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["provider"] == "gemini"
    assert body["model"] == "gemini-flash-lite-latest"
    assert body["gemini_configured"] is True

    hospitals = client.get("/api/hospitals")
    assert hospitals.status_code == 200
    hosp_list = hospitals.json()
    assert len(hosp_list) == 5

    bad_login = client.post(
        "/api/auth/login",
        json={"email": "aarav.mehta@patient.prana.health", "password": "wrong", "role": "Patient"},
    )
    assert bad_login.status_code == 401

    ok_login = client.post(
        "/api/auth/login",
        json={"email": "aarav.mehta@patient.prana.health", "password": "prana123", "role": "Patient"},
    )
    assert ok_login.status_code == 200
    assert ok_login.json()["user"]["full_name"] == "Aarav Mehta"

    phone_login = client.post(
        "/api/auth/login",
        json={"identifier": "9819077201", "password": "prana123", "role": "Patient"},
    )
    assert phone_login.status_code == 200
    assert phone_login.json()["user"]["full_name"] == "Aarav Mehta"

    hosp_reg = client.post(
        "/api/hospitals/register",
        json={
            "name": "Apex Heart & Neuro Center",
            "city": "Pune",
            "departments": ["Cardiology", "Neurology"],
        },
    )
    assert hosp_reg.status_code == 200
    assert hosp_reg.json()["name"] == "Apex Heart & Neuro Center"

    new_doc_resp = client.post(
        "/api/users/register",
        json={
            "role": "Doctor",
            "full_name": "Dr. Kavita Iyer",
            "email": "kavita.iyer@prana.health",
            "password": "securepass",
            "hospital_id": hosp_reg.json()["id"],
            "specialization": "Pulmonology",
            "languages": ["English", "Tamil"],
            "system_preferences": "Highlight SpO2 and spirometry FEV1 first.",
        },
    )
    assert new_doc_resp.status_code == 200
    new_doc = new_doc_resp.json()["doctor"]
    assert new_doc["hospital_id"] == hosp_reg.json()["id"]
    assert new_doc["system_preferences"] == "Highlight SpO2 and spirometry FEV1 first."

    missing_age_pat = client.post(
        "/api/users/register",
        json={
            "role": "Patient",
            "full_name": "Missing Age Patient",
            "email": "missing.age@example.com",
            "password": "patpass",
        },
    )
    assert missing_age_pat.status_code == 422

    new_pat_resp = client.post(
        "/api/users/register",
        json={
            "role": "Patient",
            "full_name": "Rohan Verma",
            "email": "rohan.verma@example.com",
            "password": "patpass",
            "age": 34,
        },
    )
    assert new_pat_resp.status_code == 200
    new_pat_id = new_pat_resp.json()["user"]["id"]

    appt_resp = client.post(
        "/api/appointments/book",
        json={
            "patient_id": new_pat_id,
            "doctor_id": new_doc["id"],
            "scheduled_for": "Tomorrow 11:00 AM",
            "reason": "Persistent dry cough",
        },
    )
    assert appt_resp.status_code == 200

    queue_after_book = client.get(f"/api/doctors/{new_doc['id']}/queue")
    assert queue_after_book.status_code == 200
    assert any(q["patient_id"] == new_pat_id for q in queue_after_book.json())

    booked_ledger = client.get(f"/api/ledger/{new_pat_id}?doctor_id={new_doc['id']}")
    assert booked_ledger.status_code == 200
    auto_replies = [
        e for e in booked_ledger.json()["entries"]
        if e["content"].get("entry_type") == "intake_reply" and e["content"].get("auto_initiated")
    ]
    assert len(auto_replies) == 1
    assert "DOCTOR_SPECIFIC_INFO_REQUESTED" in auto_replies[0]["content"]["message"]

    added_resp = client.post(
        f"/api/doctors/{new_doc['id']}/patients",
        json={
            "full_name": "Maya Nair",
            "email": "maya.nair@example.com",
            "password": "mayapass",
            "reason": "Spirometry review",
        },
    )
    assert added_resp.status_code == 200
    maya_id = added_resp.json()["patient_id"]
    queue_after_add = client.get(f"/api/doctors/{new_doc['id']}/queue")
    assert any(q["patient_id"] == maya_id for q in queue_after_add.json())


@pytest.mark.anyio
async def test_openrouter_fallback_on_404(monkeypatch):
    seen_models = []

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            model = json["model"]
            seen_models.append(model)
            if model == "liquid/lfm-3-1.7b:free":
                return httpx.Response(404, text="ZDR violation", request=httpx.Request("POST", url))
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": "Fallback succeeded"}}]},
                request=httpx.Request("POST", url),
            )

    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "openrouter_api_key", "sk-test-key")
    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)

    result = await openrouter_module.openrouter_client.chat_completion(
        [{"role": "user", "content": "hello"}]
    )
    assert result == "Fallback succeeded"
    assert seen_models == [
        "liquid/lfm-3-1.7b:free",
        "nvidia/nemotron-3-ultra-550b-a55b:free",
    ]


@pytest.mark.anyio
async def test_gemini_chat_completion(monkeypatch):
    captured = {}

    class FakeGeminiClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {"text": "internal thought", "thought": True},
                                    {"text": "Gemini clinical reply"},
                                ]
                            }
                        }
                    ]
                },
                request=httpx.Request("POST", url),
            )

    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-gemini-key")
    monkeypatch.setattr(settings, "gemini_model", "gemini-flash-lite-latest")
    monkeypatch.setattr(httpx, "AsyncClient", FakeGeminiClient)

    result = await openrouter_module.openrouter_client.chat_completion(
        [
            {"role": "system", "content": "You are Prana."},
            {"role": "user", "content": "Hello"},
            {"role": "assistant", "content": "Hi"},
            {"role": "user", "content": "Fever for 2 days"},
        ]
    )
    assert result == "Gemini clinical reply"
    assert "models/gemini-flash-lite-latest:generateContent" in captured["url"]
    assert captured["headers"]["x-goog-api-key"] == "AQ.test-gemini-key"
    assert captured["json"]["system_instruction"]["parts"][0]["text"] == "You are Prana."
    assert [c["role"] for c in captured["json"]["contents"]] == ["user", "model", "user"]


def test_immutability_triggers_block_update_and_delete(client):
    resp = client.post("/api/ledger/test-immutability")
    assert resp.status_code == 200
    proof = resp.json()
    assert proof["update_blocked"] is True
    assert proof["delete_blocked"] is True
    assert "IMMUTABLE_LEDGER_VIOLATION" in proof["update_error"]
    assert "IMMUTABLE_LEDGER_VIOLATION" in proof["delete_error"]


def test_intake_synthesize_postcare_and_beacon(client, monkeypatch):
    captured_calls = []

    async def fake_completion(messages, temperature=0.25, max_tokens=1200):
        captured_calls.append(
            {
                "messages": messages,
                "model": openrouter_module.openrouter_client.model,
                "url": openrouter_module.openrouter_client.url,
            }
        )
        sys_msg = messages[0]["content"]
        if "Extract symptoms. Do not diagnose." in sys_msg:
            return "I have logged your HbA1c of 8.4% and fatigue. How long have you noticed nighttime foot tingling?"
        if "Synthesize a clinical brief." in sys_msg:
            return (
                "<section><h3>HbA1c History</h3><p>HbA1c rose from 7.6% to 8.4%.</p>"
                "<script>alert('xss')</script></section>"
            )
        if "bounded after-visit assistant" in sys_msg:
            user_q = messages[-1]["content"].lower()
            if "ibuprofen" in user_q:
                return "[OUT_OF_BOUNDS] Ibuprofen is not addressed in your doctor's locked post-care protocol. Your doctor has been notified."
            return "Take Atorvastatin 40mg once nightly at bedtime as instructed."
        return "[]"

    monkeypatch.setattr(openrouter_module.openrouter_client, "chat_completion", fake_completion)

    patient_id = "22222222-2222-4222-8222-222222222201"
    doctor_id = "11111111-1111-4111-8111-111111111102"

    intake_resp = client.post(
        "/api/chat/intake",
        json={
            "patient_id": patient_id,
            "doctor_id": doctor_id,
            "message": "Fatigue and tingling feet, plus mild chest pain this morning.",
            "report_text": "HbA1c 8.4%, Fasting glucose 168 mg/dL",
            "report_filename": "lab.pdf",
            "input_mode": "text",
        },
    )
    assert intake_resp.status_code == 200
    intake_data = intake_resp.json()
    assert intake_data["red_flag_detected"] is True
    assert "You are Prana. Extract symptoms. Do not diagnose." in captured_calls[0]["messages"][0]["content"]
    assert "STRICT ONE-BY-ONE PACING" in captured_calls[0]["messages"][0]["content"]
    assert "NEVER ask the patient for their name, age, gender, weight, or height" in captured_calls[0]["messages"][0]["content"]
    assert "primary symptom -> onset/duration" in captured_calls[0]["messages"][0]["content"]
    assert "DOCTOR_SPECIFIC_INFO_REQUESTED" in captured_calls[0]["messages"][0]["content"]
    assert "Always place HbA1c history at the top" in captured_calls[0]["messages"][0]["content"]
    assert captured_calls[0]["model"] == "liquid/lfm-3-1.7b:free"
    assert captured_calls[0]["url"] == "https://openrouter.ai/api/v1/chat/completions"

    pref_rule = "Always place HbA1c history at the top, ignore dietary bloating."
    pref_resp = client.put(
        f"/api/doctors/{doctor_id}/preferences",
        json={"system_preferences": pref_rule},
    )
    assert pref_resp.status_code == 200
    assert pref_resp.json()["system_preferences"] == pref_rule

    synth_resp = client.post(
        "/api/clinical/synthesize",
        json={"patient_id": patient_id, "doctor_id": doctor_id},
    )
    assert synth_resp.status_code == 200
    synth_data = synth_resp.json()
    assert "<script>" not in synth_data["html_brief"]
    assert "<h3>HbA1c History</h3>" in synth_data["html_brief"]
    assert f"Synthesize a clinical brief. OBEY THESE PREFERENCES: [{pref_rule}]. Format as HTML." in captured_calls[1]["messages"][0]["content"]

    pub_resp = client.post(
        "/api/clinical/post-care-instructions",
        json={
            "patient_id": patient_id,
            "doctor_id": doctor_id,
            "instructions": "Take Atorvastatin 40mg once nightly at bedtime.",
            "medications": ["Atorvastatin 40mg at bedtime"],
            "red_flags": ["Severe muscle pain"],
            "follow_up": "2 weeks",
        },
    )
    assert pub_resp.status_code == 200

    in_bounds = client.post(
        "/api/chat/post-care",
        json={"patient_id": patient_id, "doctor_id": doctor_id, "question": "When should I take Atorvastatin?"},
    )
    assert in_bounds.status_code == 200
    assert in_bounds.json()["out_of_bounds"] is False
    assert in_bounds.json()["doctor_pinged"] is False

    oob = client.post(
        "/api/chat/post-care",
        json={"patient_id": patient_id, "doctor_id": doctor_id, "question": "Can I take Ibuprofen for knee pain?"},
    )
    assert oob.status_code == 200
    assert oob.json()["out_of_bounds"] is True
    assert oob.json()["doctor_pinged"] is True

    beacon = client.post(
        "/api/emergency/beacon",
        json={
            "patient_id": patient_id,
            "doctor_id": doctor_id,
            "protocol": "FAST",
            "fast_findings": {"faceDroop": True},
        },
    )
    assert beacon.status_code == 200
    assert beacon.json()["status"] == "DISPATCHED"

    queue_resp = client.get(f"/api/doctors/{doctor_id}/queue")
    assert queue_resp.status_code == 200
    queue_item = queue_resp.json()[0]
    assert queue_item["has_escalation"] is True
    assert queue_item["has_emergency"] is True
    assert queue_item["urgency_level"] == "critical"

    ledger_resp = client.get(f"/api/ledger/{patient_id}")
    assert ledger_resp.status_code == 200
    assert ledger_resp.json()["chain_valid"] is True


def test_profile_appointment_status_multilingual_and_doctor_sharing(client, monkeypatch):
    captured = []

    async def fake_llm(messages, temperature=0.25, max_tokens=1200):
        captured.append(messages)
        sys_msg = messages[0]["content"]
        if "Synthesize a clinical brief." in sys_msg:
            return "<section><h3>Shared Context</h3><p>Integrated shared record.</p></section>"
        if "मराठी" in sys_msg:
            return "नमस्कार. तुमचा त्रास कधीपासून सुरू झाला आहे?"
        if "हिंदी" in sys_msg:
            return "नमस्कार। आपको यह दर्द कब से है?"
        return "Could you share when this started?"

    monkeypatch.setattr(openrouter_module.openrouter_client, "chat_completion", fake_llm)

    patient_id = "22222222-2222-4222-8222-222222222201"
    source_doc = "11111111-1111-4111-8111-111111111102"
    target_doc = "11111111-1111-4111-8111-111111111101"

    prof_resp = client.put(
        f"/api/users/{patient_id}/profile",
        json={
            "age": 64,
            "gender": "Male",
            "weight_value": 72.5,
            "weight_unit": "kg",
            "height_value": 173,
            "height_unit": "cm",
            "location": "Pune",
            "preferred_hospital_id": "44444444-4444-4444-8444-444444444402",
        },
    )
    assert prof_resp.status_code == 200
    prof = prof_resp.json()
    assert prof["age"] == 64
    assert prof["is_senior"] is True
    assert prof["weight_value"] == 72.5
    assert prof["weight_unit"] == "kg"
    assert prof["height_value"] == 173
    assert prof["height_unit"] == "cm"
    assert prof["location"] == "Pune"
    assert prof["preferred_hospital_id"] == "44444444-4444-4444-8444-444444444402"

    hi_resp = client.post(
        "/api/chat/intake",
        json={
            "patient_id": patient_id,
            "doctor_id": source_doc,
            "message": "मुझे आज सुबह से सीने में दर्द और सांस लेने में तकलीफ हो रही है",
            "input_mode": "voice",
            "language": "hi-IN",
        },
    )
    assert hi_resp.status_code == 200
    assert hi_resp.json()["red_flag_detected"] is True
    assert "Devanagari" in captured[0][0]["content"]
    assert "Age: 64 years" in captured[0][0]["content"]

    mr_resp = client.post(
        "/api/chat/intake",
        json={
            "patient_id": patient_id,
            "doctor_id": source_doc,
            "message": "मला सकाळपासून डोकेदुखी होत आहे",
            "input_mode": "voice",
            "language": "mr-IN",
        },
    )
    assert mr_resp.status_code == 200
    assert "मराठी" in captured[1][0]["content"]

    appt_resp = client.post(
        "/api/appointments/book",
        json={
            "patient_id": patient_id,
            "doctor_id": source_doc,
            "scheduled_for": "2026-12-10 10:30 AM",
            "reason": "Follow-up review",
        },
    )
    assert appt_resp.status_code == 200
    appt_id = appt_resp.json()["id"]

    status_resp = client.patch(
        f"/api/appointments/{appt_id}/status",
        json={"status": "completed"},
    )
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "completed"

    appt_resp2 = client.post(
        "/api/appointments/book",
        json={
            "patient_id": patient_id,
            "doctor_id": source_doc,
            "scheduled_for": "2026-12-12 10:30 AM",
            "reason": "Auto-complete check",
        },
    )
    assert appt_resp2.status_code == 200
    appt2_id = appt_resp2.json()["id"]
    assert appt_resp2.json()["status"] == "scheduled"

    pub_auto = client.post(
        "/api/clinical/post-care-instructions",
        json={
            "patient_id": patient_id,
            "doctor_id": source_doc,
            "instructions": "Continue Metformin 500mg after meals.",
        },
    )
    assert pub_auto.status_code == 200
    appts_after_pub = client.get(f"/api/appointments?patient_id={patient_id}&doctor_id={source_doc}").json()
    matched_appt2 = next(a for a in appts_after_pub if a["id"] == appt2_id)
    assert matched_appt2["status"] == "completed"

    share_resp = client.post(
        "/api/clinical/share-records",
        json={
            "patient_id": patient_id,
            "source_doctor_id": source_doc,
            "target_doctor_id": target_doc,
            "note": "Neurology consultation requested for tingling.",
        },
    )
    assert share_resp.status_code == 200
    assert share_resp.json()["status"] == "SHARED"
    assert share_resp.json()["entry"]["content"]["entry_type"] == "shared_doctor_record"

    target_synth = client.post(
        "/api/clinical/synthesize",
        json={"patient_id": patient_id, "doctor_id": target_doc},
    )
    assert target_synth.status_code == 200
    assert "SHARED RECORD FROM" in captured[-1][1]["content"]
    assert "Age: 64" in captured[-1][1]["content"]

    full_ledger = client.get(f"/api/ledger/{patient_id}")
    assert full_ledger.status_code == 200
    assert full_ledger.json()["chain_valid"] is True


def test_hospital_pin_certs_skills_and_password_flows(client):
    # 1. Create hospital with custom PIN, doctor_types, and skills
    hosp_resp = client.post(
        "/api/hospitals/register",
        json={
            "name": "Lotus Multispecialty Institute",
            "city": "Bengaluru",
            "departments": ["Cardiology", "Endocrinology"],
            "pin": "9876",
            "doctor_types": ["Interventional Cardiologist", "Endocrinologist"],
            "skills": ["Echocardiography", "CGM Titration"],
        },
    )
    assert hosp_resp.status_code == 200
    hosp = hosp_resp.json()
    hosp_id = hosp["id"]
    slug = hosp["slug"]
    assert hosp["doctor_types"] == ["Interventional Cardiologist", "Endocrinologist"]
    assert hosp["skills"] == ["Echocardiography", "CGM Titration"]

    # Wrong PIN fails on desk login
    bad_desk = client.post("/api/hospitals/desk", json={"slug": slug, "pin": "1111"})
    assert bad_desk.status_code == 401

    # Custom PIN succeeds
    ok_desk = client.post("/api/hospitals/desk", json={"slug": slug, "pin": "9876"})
    assert ok_desk.status_code == 200

    # Update doctor_types and skills on hospital page
    upd_hosp = client.put(
        f"/api/hospitals/{hosp_id}",
        json={
            "pin": "9876",
            "doctor_types": ["Interventional Cardiologist", "Metabolic Specialist"],
            "skills": ["Echocardiography", "Insulin Pump Therapy", "Stress Testing"],
        },
    )
    assert upd_hosp.status_code == 200
    assert "Metabolic Specialist" in upd_hosp.json()["doctor_types"]
    assert "Stress Testing" in upd_hosp.json()["skills"]

    # Add & delete hospital certificate
    add_cert = client.post(
        f"/api/hospitals/{hosp_id}/certificates",
        json={
            "pin": "9876",
            "title": "NABH Accreditation",
            "issuer": "NABH India",
            "issued_year": "2025",
            "filename": "nabh.pdf",
            "mime_type": "application/pdf",
            "data_url": "data:application/pdf;base64,JVBERi0xLjQ=",
        },
    )
    assert add_cert.status_code == 200
    certs = add_cert.json()["certificates"]
    assert len(certs) == 1
    cert_id = certs[0]["id"]
    assert certs[0]["title"] == "NABH Accreditation"

    del_cert = client.delete(f"/api/hospitals/{hosp_id}/certificates/{cert_id}?pin=9876")
    assert del_cert.status_code == 200
    assert del_cert.json()["certificates"] == []

    # Change hospital PIN
    bad_pin_change = client.put(
        f"/api/hospitals/{hosp_id}/password",
        json={"current_pin": "wrong", "new_pin": "4321"},
    )
    assert bad_pin_change.status_code == 401

    ok_pin_change = client.put(
        f"/api/hospitals/{hosp_id}/password",
        json={"current_pin": "9876", "new_pin": "4321"},
    )
    assert ok_pin_change.status_code == 200
    assert ok_pin_change.json()["ok"] is True

    # Old PIN rejected, new PIN accepted
    assert client.post("/api/hospitals/desk", json={"slug": slug, "pin": "9876"}).status_code == 401
    assert client.post("/api/hospitals/desk", json={"slug": slug, "pin": "4321"}).status_code == 200

    # Attach new doctor with doctor_types & skills via hospital desk
    attach_doc = client.post(
        f"/api/hospitals/{hosp_id}/doctors",
        json={
            "pin": "4321",
            "full_name": "Dr. Vikram Joshi",
            "email": "vikram.joshi@lotus.health",
            "specialization": "Cardiology",
            "doctor_types": ["Preventive Cardiologist"],
            "skills": ["Lipidology", "ECG Interpretation"],
        },
    )
    assert attach_doc.status_code == 200
    doc = attach_doc.json()
    assert doc["doctor_types"] == ["Preventive Cardiologist"]
    assert doc["skills"] == ["Lipidology", "ECG Interpretation"]

    # Doctor profile update & certificates
    prof_upd = client.put(
        f"/api/doctors/{doc['id']}/profile",
        json={
            "doctor_types": ["Preventive Cardiologist", "Heart Failure Specialist"],
            "skills": ["Lipidology", "ECG Interpretation", "Echocardiography"],
        },
    )
    assert prof_upd.status_code == 200
    assert "Heart Failure Specialist" in prof_upd.json()["doctor_types"]

    doc_cert = client.post(
        f"/api/doctors/{doc['id']}/certificates",
        json={
            "title": "FACC Fellowship",
            "issuer": "ACC",
            "issued_year": "2023",
            "filename": "facc.pdf",
            "data_url": "data:application/pdf;base64,JVBERi0=",
        },
    )
    assert doc_cert.status_code == 200
    assert len(doc_cert.json()["certificates"]) == 1
    doc_cert_id = doc_cert.json()["certificates"][0]["id"]

    doc_cert_del = client.delete(f"/api/doctors/{doc['id']}/certificates/{doc_cert_id}")
    assert doc_cert_del.status_code == 200
    assert doc_cert_del.json()["certificates"] == []


def test_user_change_and_reset_password_flows(client):
    reg = client.post(
        "/api/users/register",
        json={
            "role": "Patient",
            "full_name": "Neha Kapoor",
            "email": "neha.kapoor@example.com",
            "password": "initial123",
            "age": 29,
        },
    )
    assert reg.status_code == 200
    user_id = reg.json()["user"]["id"]

    # Wrong current password -> 401
    bad_cp = client.post(
        "/api/auth/change-password",
        json={
            "user_id": user_id,
            "current_password": "wrongpassword",
            "new_password": "updated456",
        },
    )
    assert bad_cp.status_code == 401

    # Correct current password -> 200
    ok_cp = client.post(
        "/api/auth/change-password",
        json={
            "user_id": user_id,
            "current_password": "initial123",
            "new_password": "updated456",
        },
    )
    assert ok_cp.status_code == 200
    assert ok_cp.json()["ok"] is True

    # Login with new password works, old password fails
    assert client.post(
        "/api/auth/login",
        json={"email": "neha.kapoor@example.com", "password": "initial123", "role": "Patient"},
    ).status_code == 401
    assert client.post(
        "/api/auth/login",
        json={"email": "neha.kapoor@example.com", "password": "updated456", "role": "Patient"},
    ).status_code == 200

    # Forgot password -> reset code -> reset password -> login
    forgot = client.post("/api/auth/forgot", json={"email": "neha.kapoor@example.com"})
    assert forgot.status_code == 200
    code = forgot.json()["demo_reset_code"]
    assert code and len(code) == 6

    bad_reset = client.post(
        "/api/auth/reset-password",
        json={
            "email": "neha.kapoor@example.com",
            "new_password": "final789",
            "reset_code": "000000",
        },
    )
    assert bad_reset.status_code == 400

    ok_reset = client.post(
        "/api/auth/reset-password",
        json={
            "email": "neha.kapoor@example.com",
            "new_password": "final789",
            "reset_code": code,
        },
    )
    assert ok_reset.status_code == 200
    assert ok_reset.json()["ok"] is True

    assert client.post(
        "/api/auth/login",
        json={"email": "neha.kapoor@example.com", "password": "final789", "role": "Patient"},
    ).status_code == 200


def test_doctor_onboarding_persona_and_resonance_matching(client, monkeypatch):
    # Force deterministic fallback path cleanly while testing interview & finalize
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "openrouter_api_key", "")

    doc_reg = client.post(
        "/api/users/register",
        json={
            "role": "Doctor",
            "full_name": "Dr. Meera Deshmukh",
            "email": "meera.deshmukh@prana.health",
            "password": "docpass",
            "specialization": "Pediatric Allergy & Immunology",
            "doctor_types": ["Pediatric Immunologist", "Allergy Specialist"],
            "skills": ["Sublingual Immunotherapy", "Patch Testing", "Pediatric Eczema"],
            "languages": ["English", "Tamil"],
        },
    )
    assert doc_reg.status_code == 200
    doc_id = doc_reg.json()["doctor"]["id"]

    transcript = []
    for step_idx in range(1, 6):
        iv = client.post(
            f"/api/doctors/{doc_id}/onboarding/interview",
            json={"messages": transcript},
        )
        assert iv.status_code == 200
        data = iv.json()
        assert data["step"] == step_idx
        assert data["total_steps"] == 5
        assert data["ready_to_finalize"] is False
        transcript.append({"role": "assistant", "content": data["reply"]})
        transcript.append(
            {
                "role": "user",
                "content": f"Step {step_idx} answer: Evidence-driven pediatric allergy & eczema care with Sublingual Immunotherapy and empathetic family explanations.",
            }
        )

    final_iv = client.post(
        f"/api/doctors/{doc_id}/onboarding/interview",
        json={"messages": transcript},
    )
    assert final_iv.status_code == 200
    assert final_iv.json()["ready_to_finalize"] is True

    fin = client.post(
        f"/api/doctors/{doc_id}/onboarding/finalize",
        json={
            "transcript": transcript,
            "doctor_types": ["Pediatric Immunologist", "Allergy Specialist"],
            "skills": ["Sublingual Immunotherapy", "Patch Testing", "Pediatric Eczema"],
            "languages": ["English", "Tamil"],
        },
    )
    assert fin.status_code == 200
    profile = fin.json()
    assert profile["onboarding_completed"] is True
    assert profile["persona"] is not None
    assert profile["persona"]["archetype"]

    # Resonance match uses doctor_types, skills, and persona
    match_resp = client.post(
        "/api/resonance/match",
        json={"query": "Need an Allergy Specialist with Sublingual Immunotherapy and Tamil language for pediatric eczema"},
    )
    assert match_resp.status_code == 200
    matches = match_resp.json()["matches"]
    top_match = matches[0]
    assert top_match["doctor"]["id"] == doc_id
    assert any(
        "Type:" in t or "Skill:" in t or "Persona:" in t or "Speaks Tamil" in t
        for t in top_match["matched_traits"]
    )


def test_patient_mini_drive_privacy_ai_analysis_and_treatment(client, monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "openrouter_api_key", "")

    pat_reg = client.post(
        "/api/users/register",
        json={
            "role": "Patient",
            "full_name": "Kabir Malhotra",
            "email": "kabir.malhotra@example.com",
            "password": "patpass",
            "age": 48,
            "gender": "Male",
        },
    )
    assert pat_reg.status_code == 200
    patient_id = pat_reg.json()["user"]["id"]
    doctor_id = "11111111-1111-4111-8111-111111111102"

    # Add allergies (Penicillin + Ibuprofen)
    al1 = client.post(
        f"/api/patients/{patient_id}/allergies",
        json={
            "allergen": "Penicillin",
            "allergy_type": "drug",
            "severity": "severe",
            "reaction": "Anaphylaxis and hives",
        },
    )
    assert al1.status_code == 200
    al_id = al1.json()["id"]

    al2 = client.post(
        f"/api/patients/{patient_id}/allergies",
        json={
            "allergen": "Ibuprofen",
            "allergy_type": "drug",
            "severity": "moderate",
            "reaction": "Bronchospasm",
        },
    )
    assert al2.status_code == 200

    # Upload lab report
    rep_resp = client.post(
        f"/api/patients/{patient_id}/reports",
        json={
            "title": "Metabolic & Infection Panel",
            "category": "lab_report",
            "filename": "metabolic_panel.txt",
            "mime_type": "text/plain",
            "file_size": 120,
            "extracted_text": "HbA1c: 8.6% | Fasting Glucose: 174 mg/dL | BP: 146/92 mmHg | Hemoglobin: 13.8 g/dL",
        },
    )
    assert rep_resp.status_code == 200
    report_id = rep_resp.json()["id"]

    # Patient themselves can access drive without doctor_id
    own_drive = client.get(f"/api/patients/{patient_id}/drive")
    assert own_drive.status_code == 200
    assert len(own_drive.json()["allergies"]) == 2
    assert len(own_drive.json()["reports"]) == 1

    # Unconnected doctor gets 403 Forbidden on drive and report analysis
    assert client.get(f"/api/patients/{patient_id}/drive?doctor_id={doctor_id}").status_code == 403
    assert (
        client.post(
            f"/api/reports/{report_id}/analyze",
            json={"patient_id": patient_id, "doctor_id": doctor_id},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/patients/{patient_id}/drive/analyze",
            json={"doctor_id": doctor_id},
        ).status_code
        == 403
    )

    # Doctor requests connection -> pending -> STILL 403!
    req_conn = client.post(
        f"/api/doctors/{doctor_id}/request-connection",
        json={"patient_id": patient_id},
    )
    assert req_conn.status_code == 200
    assert req_conn.json()["status"] == "pending"
    assert client.get(f"/api/patients/{patient_id}/drive?doctor_id={doctor_id}").status_code == 403

    # Patient accepts connection -> connected -> Doctor gets 200!
    accept_conn = client.post(
        f"/api/patients/{patient_id}/connections",
        json={"doctor_id": doctor_id, "status": "connected"},
    )
    assert accept_conn.status_code == 200
    assert accept_conn.json()["status"] == "connected"

    doc_drive = client.get(f"/api/patients/{patient_id}/drive?doctor_id={doctor_id}")
    assert doc_drive.status_code == 200
    assert len(doc_drive.json()["allergies"]) == 2
    assert len(doc_drive.json()["reports"]) == 1

    # AI Report Analysis (with connected doctor_id)
    rep_analyze = client.post(
        f"/api/reports/{report_id}/analyze",
        json={"patient_id": patient_id, "doctor_id": doctor_id},
    )
    assert rep_analyze.status_code == 200
    analyzed_rep = rep_analyze.json()
    assert analyzed_rep["ai_analysis"] is not None
    params = {f["parameter"] for f in analyzed_rep["ai_analysis"]["key_findings"]}
    assert {"HbA1c", "Fasting Glucose", "Blood Pressure", "Hemoglobin"}.issubset(params)
    assert len(analyzed_rep["ai_analysis"]["abnormal_flags"]) >= 2

    # Pooled Drive Analysis
    drive_analyze = client.post(
        f"/api/patients/{patient_id}/drive/analyze",
        json={"doctor_id": doctor_id},
    )
    assert drive_analyze.status_code == 200
    drive_summary = drive_analyze.json()
    assert drive_summary["report_count"] == 1
    assert any("Penicillin" in a for a in drive_summary["allergy_considerations"])

    # Treatment Recommendations cross-checking allergies
    rec_resp = client.post(
        "/api/clinical/recommend-treatment",
        json={
            "patient_id": patient_id,
            "doctor_id": doctor_id,
            "focus_notes": "Fever with sore throat and elevated HbA1c, needs pain/infection review",
        },
    )
    assert rec_resp.status_code == 200
    rec_data = rec_resp.json()
    assert any("Penicillin" in a for a in rec_data["patient_allergies_checked"])
    assert any("Ibuprofen" in a for a in rec_data["patient_allergies_checked"])
    assert len(rec_data["recommendations"]) >= 3
    assert any(r["allergy_safety"] == "contraindicated" for r in rec_data["recommendations"])

    # Verify synthesize_clinical_brief injects Mini-Drive allergies & uploaded reports
    captured_synth_prompts = []

    async def fake_synth_llm(messages, temperature=0.25, max_tokens=1200):
        captured_synth_prompts.append(messages)
        return "<section><h3>Clinical Brief</h3><p>Allergies and reports included.</p></section>"

    monkeypatch.setattr(settings, "gemini_api_key", "fake-key")
    monkeypatch.setattr(openrouter_module.openrouter_client, "chat_completion", fake_synth_llm)
    synth_resp = client.post(
        "/api/clinical/synthesize",
        json={"patient_id": patient_id, "doctor_id": doctor_id},
    )
    assert synth_resp.status_code == 200
    assert len(captured_synth_prompts) == 1
    synth_user_prompt = captured_synth_prompts[0][1]["content"]
    assert "Penicillin" in synth_user_prompt
    assert "Metabolic & Infection Panel" in synth_user_prompt

    # Delete allergy & report cleanup works
    assert client.delete(f"/api/patients/{patient_id}/allergies/{al_id}").status_code == 200
    assert client.delete(f"/api/patients/{patient_id}/reports/{report_id}").status_code == 200


def test_patient_history_summary_ai_and_fallback(client, monkeypatch):
    patient_id = "22222222-2222-4222-8222-222222222201"

    captured = []

    async def fake_summary_llm(messages, temperature=0.25, max_tokens=1200):
        captured.append(messages)
        return "Summary: patient reported symptoms and received a care plan."

    monkeypatch.setattr(openrouter_module.openrouter_client, "chat_completion", fake_summary_llm)
    resp = client.post(f"/api/patients/{patient_id}/drive/history-summary", json={"language": "en-IN"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["entry_count"] > 0
    assert "Summary:" in body["summary"]
    assert len(captured) == 1
    assert "Patient" in captured[0][1]["content"]

    # LLM failure falls back to deterministic summary
    async def failing_llm(messages, temperature=0.25, max_tokens=1200):
        raise RuntimeError("down")

    monkeypatch.setattr(openrouter_module.openrouter_client, "chat_completion", failing_llm)
    fallback = client.post(f"/api/patients/{patient_id}/drive/history-summary", json={})
    assert fallback.status_code == 200
    assert "logged event(s)" in fallback.json()["summary"]

    assert client.post("/api/patients/does-not-exist/drive/history-summary", json={}).status_code == 404


def test_minimal_doctor_registration_experience_associations_and_reviews(client, monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "openrouter_api_key", "")

    hosp_id = "44444444-4444-4444-8444-444444444403"

    # 1. Minimal doctor registration (only name, email, phone, password, hospital_id)
    doc_reg = client.post(
        "/api/users/register",
        json={
            "role": "Doctor",
            "full_name": "Dr. Siddharth Menon",
            "email": "siddharth.menon@prana.health",
            "phone": "+91-98201-55510",
            "password": "docpass",
            "hospital_id": hosp_id,
        },
    )
    assert doc_reg.status_code == 200
    doc = doc_reg.json()["doctor"]
    assert doc["specialization"] == "General Medicine"
    assert doc["hospital_id"] == hosp_id
    assert doc["onboarding_completed"] is False
    assert doc["review_count"] == 0
    assert doc["average_rating"] is None
    doc_id = doc["id"]

    # 2. Finalize interview with specialization, doctor_types, skills, languages,
    #    practice_start_year (dynamic experience), and past+current hospital associations
    from datetime import datetime, timezone

    current_year = datetime.now(timezone.utc).year
    start_year = current_year - 8
    fin = client.post(
        f"/api/doctors/{doc_id}/onboarding/finalize",
        json={
            "transcript": [
                {"role": "assistant", "content": "Tell me about your practice."},
                {"role": "user", "content": "Cardiology and preventive metabolic care."},
            ],
            "specialization": "Cardiology",
            "doctor_types": ["Cardiologist", "Preventive Care Physician"],
            "skills": ["ECG & Echocardiography", "Hypertension Titration"],
            "languages": ["English", "Malayalam", "Hindi"],
            "practice_start_year": start_year,
            "hospital_associations": [
                {
                    "hospital_id": hosp_id,
                    "hospital_name": "Prana Metro Care Hospital",
                    "city": "Bengaluru",
                    "role": "Consultant Cardiologist",
                    "start_year": 2021,
                    "end_year": None,
                    "is_current": True,
                },
                {
                    "hospital_id": None,
                    "hospital_name": "Narayana Health City",
                    "city": "Bengaluru",
                    "role": "Clinical Fellow",
                    "start_year": start_year,
                    "end_year": 2020,
                    "is_current": False,
                },
            ],
            "system_preferences": "Lead with resting BP, ECG summary, and lipid profile.",
        },
    )
    assert fin.status_code == 200
    updated_doc = fin.json()
    assert updated_doc["specialization"] == "Cardiology"
    assert updated_doc["practice_start_year"] == start_year
    assert updated_doc["experience_years"] == 8
    assert len(updated_doc["hospital_associations"]) == 2
    assert updated_doc["hospital_associations"][0]["is_current"] is True
    assert updated_doc["hospital_associations"][1]["is_current"] is False
    assert updated_doc["system_preferences"] == "Lead with resting BP, ECG summary, and lipid profile."

    # 3. Real reviews for doctor & hospital (seeded reviews + new patient review + upsert + delete)
    seeded_doc_reviews = client.get(
        "/api/reviews?target_type=doctor&target_id=11111111-1111-4111-8111-111111111102"
    )
    assert seeded_doc_reviews.status_code == 200
    assert seeded_doc_reviews.json()["review_count"] == 1
    assert seeded_doc_reviews.json()["average_rating"] == 5.0

    # Patient books with Dr. Siddharth Menon so their review gets verified_visit=True
    pat_reg = client.post(
        "/api/users/register",
        json={
            "role": "Patient",
            "full_name": "Riya Kulkarni",
            "email": "riya.kulkarni@example.com",
            "password": "patpass",
            "age": 41,
        },
    )
    assert pat_reg.status_code == 200
    pat_id = pat_reg.json()["user"]["id"]

    appt = client.post(
        "/api/appointments/book",
        json={
            "patient_id": pat_id,
            "doctor_id": doc_id,
            "hospital_id": hosp_id,
            "scheduled_for": "2026-12-18 10:30 AM",
            "reason": "BP follow-up",
        },
    )
    assert appt.status_code == 200

    # Submit doctor review (5 stars)
    doc_rev = client.post(
        "/api/reviews",
        json={
            "target_type": "doctor",
            "target_id": doc_id,
            "patient_id": pat_id,
            "rating": 5,
            "comment": "Very clear ECG explanation and practical BP chart.",
        },
    )
    assert doc_rev.status_code == 200
    rev_id = doc_rev.json()["id"]
    assert doc_rev.json()["verified_visit"] is True
    assert doc_rev.json()["rating"] == 5

    # Upsert same patient's doctor review to 4 stars
    doc_rev_upd = client.post(
        "/api/reviews",
        json={
            "target_type": "doctor",
            "target_id": doc_id,
            "patient_id": pat_id,
            "rating": 4,
            "comment": "Updated comment after follow-up call.",
        },
    )
    assert doc_rev_upd.status_code == 200
    assert doc_rev_upd.json()["id"] == rev_id
    assert doc_rev_upd.json()["rating"] == 4

    # Doctor endpoint reflects real average_rating & review_count
    doc_fetched = client.get(f"/api/doctors/{doc_id}")
    assert doc_fetched.status_code == 200
    assert doc_fetched.json()["review_count"] == 1
    assert doc_fetched.json()["average_rating"] == 4.0

    # Hospital review & hospital list reflects real average_rating & review_count
    hosp_rev = client.post(
        "/api/reviews",
        json={
            "target_type": "hospital",
            "target_id": hosp_id,
            "patient_id": pat_id,
            "rating": 5,
            "comment": "Clean diagnostics desk and prompt check-in.",
        },
    )
    assert hosp_rev.status_code == 200
    assert hosp_rev.json()["verified_visit"] is True

    hospitals_list = client.get("/api/hospitals").json()
    target_hosp = next(h for h in hospitals_list if h["id"] == hosp_id)
    assert target_hosp["review_count"] == 1
    assert target_hosp["average_rating"] == 5.0

    # Delete doctor review -> count drops back to 0
    del_resp = client.delete(f"/api/reviews/{rev_id}?patient_id={pat_id}")
    assert del_resp.status_code == 200
    doc_after_del = client.get(f"/api/doctors/{doc_id}").json()
    assert doc_after_del["review_count"] == 0
    assert doc_after_del["average_rating"] is None


def test_gemini_voice_transcribe_suggest_and_tts(client, monkeypatch):
    import base64
    import json as py_json

    captured_requests = []

    class FakeVoiceClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            captured_requests.append({"url": url, "json": json})
            if "gemini-3.8-flash-lite-tts" in url:
                pcm_b64 = base64.b64encode(b"\x00\x00" * 16).decode("ascii")
                return httpx.Response(
                    200,
                    json={
                        "candidates": [
                            {
                                "content": {
                                    "parts": [
                                        {
                                            "inlineData": {
                                                "mimeType": "audio/L16;rate=24000",
                                                "data": pcm_b64,
                                            }
                                        }
                                    ]
                                }
                            }
                        ]
                    },
                    request=httpx.Request("POST", url),
                )

            parts = json["contents"][0]["parts"]
            if len(parts) == 2 and "inlineData" in parts[1]:
                payload_text = py_json.dumps(
                    {
                        "transcript": "I take met for min 500mg daily",
                        "suggestions": [
                            {
                                "term": "Metformin 500mg",
                                "replace_target": "met for min 500mg",
                                "category": "medicine",
                            },
                            {
                                "term": "Glimepiride 1mg",
                                "replace_target": None,
                                "category": "medicine",
                            },
                        ],
                    }
                )
            else:
                payload_text = py_json.dumps(
                    {
                        "suggestions": [
                            {
                                "term": "Dolo 650",
                                "replace_target": "dolo",
                                "category": "medicine",
                            }
                        ]
                    }
                )
            return httpx.Response(
                200,
                json={"candidates": [{"content": {"parts": [{"text": payload_text}]}}]},
                request=httpx.Request("POST", url),
            )

    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-voice-key")
    monkeypatch.setattr(settings, "gemini_voice_stt_model", "gemini-3.5-flash-lite")
    monkeypatch.setattr(settings, "gemini_voice_tts_model", "gemini-3.8-flash-lite-tts")
    monkeypatch.setattr(httpx, "AsyncClient", FakeVoiceClient)

    sample_b64 = base64.b64encode(b"RIFFtestaudio").decode("ascii")
    tr_resp = client.post(
        "/api/chat/voice-transcribe",
        json={
            "audio_base64": f"data:audio/webm;codecs=opus;base64,{sample_b64}",
            "mime_type": "audio/webm;codecs=opus",
            "language": "en-IN",
            "doctor_specialization": "Endocrinology & Diabetology",
            "context_prompt": "What medications are you taking?",
        },
    )
    assert tr_resp.status_code == 200
    tr_data = tr_resp.json()
    assert tr_data["transcript"] == "I take met for min 500mg daily"
    assert tr_data["model_used"] == "gemini-3.5-flash-lite"
    assert tr_data["suggestions"][0]["term"] == "Metformin 500mg"
    assert tr_data["suggestions"][0]["replace_target"] == "met for min 500mg"
    assert captured_requests[0]["json"]["generationConfig"]["thinkingConfig"]["thinkingLevel"] == "MINIMAL"
    assert captured_requests[0]["json"]["contents"][0]["parts"][1]["inlineData"]["mimeType"] == "audio/webm"

    sug_resp = client.post(
        "/api/chat/voice-suggest",
        json={
            "text": "Having fever and taking dolo",
            "language": "en-IN",
            "doctor_specialization": "General Medicine",
        },
    )
    assert sug_resp.status_code == 200
    assert sug_resp.json()["suggestions"][0]["term"] == "Dolo 650"

    tts_resp = client.post(
        "/api/chat/voice-tts",
        json={"text": "Could you share when the fever started?", "language": "en-IN"},
    )
    assert tts_resp.status_code == 200
    tts_data = tts_resp.json()
    assert tts_data["mime_type"] == "audio/wav"
    assert tts_data["model_used"] == "gemini-3.8-flash-lite-tts"
    wav_bytes = base64.b64decode(tts_data["audio_base64"])
    assert wav_bytes[:4] == b"RIFF"


def test_universal_any_language_ui_and_ai(client, monkeypatch):
    import json as py_json

    captured_prompts = []

    async def fake_completion(messages, temperature=0.25, max_tokens=1200):
        captured_prompts.append(messages[0]["content"])
        sys_msg = messages[0]["content"]
        if "Translate all JSON values below" in sys_msg:
            return py_json.dumps({"tab_chat": "ചാറ്റ്", "send_button": "അയയ്‌ക്കുക"})
        if "bounded after-visit assistant" in sys_msg:
            return "உங்கள் மருந்தை இரவு உணவுக்குப் பிறகு எடுத்துக்கொள்ளுங்கள்."
        if "Rank doctors strictly" in sys_msg:
            return py_json.dumps(
                [
                    {
                        "id": "11111111-1111-4111-8111-111111111101",
                        "score": 92,
                        "rationale": "நரம்பியல் நிபுணர்.",
                        "matched_traits": ["Neurology"],
                    }
                ]
            )
        return "உங்களுக்கு இந்த அறிகுறி எவ்வளவு நாட்களாக உள்ளது?"

    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "openrouter_api_key", "sk-test-universal")
    monkeypatch.setattr(openrouter_module.openrouter_client, "chat_completion", fake_completion)

    patient_id = "22222222-2222-4222-8222-222222222201"
    doctor_id = "11111111-1111-4111-8111-111111111102"

    # 1. Custom / preset non-Hindi/Marathi language on intake chat ("ta-IN" -> Tamil)
    intake_ta = client.post(
        "/api/chat/intake",
        json={
            "patient_id": patient_id,
            "doctor_id": doctor_id,
            "message": "Enakku thalaivali irukku",
            "input_mode": "voice",
            "language": "ta-IN",
        },
    )
    assert intake_ta.status_code == 200
    assert "Tamil" in captured_prompts[-1]

    # 2. Custom free-text language on post-care ("Konkani")
    post_kok = client.post(
        "/api/chat/post-care",
        json={
            "patient_id": patient_id,
            "doctor_id": doctor_id,
            "question": "Can I take medicine after dinner?",
            "instructions_override": "Take Metformin 500mg after dinner.",
            "language": "Konkani",
        },
    )
    assert post_kok.status_code == 200
    assert "Konkani" in captured_prompts[-1]

    # 3. Universal language on doctor resonance match ("ta-IN")
    match_ta = client.post(
        "/api/resonance/match",
        json={"query": "migraine specialist", "language": "ta-IN"},
    )
    assert match_ta.status_code == 200
    assert "Tamil" in captured_prompts[-1]

    # 4. Dynamic UI dictionary translation for arbitrary language ("Malayalam")
    ui_tr = client.post(
        "/api/chat/ui-translate",
        json={
            "target_language": "Malayalam",
            "strings": {"tab_chat": "Chat", "send_button": "Send", "logout": "Logout"},
        },
    )
    assert ui_tr.status_code == 200
    tr_map = ui_tr.json()["translations"]
    assert tr_map["tab_chat"] == "ചാറ്റ്"
    assert tr_map["send_button"] == "അയയ്‌ക്കുക"
    assert tr_map["logout"] == "Logout"


def test_security_encryption_hospital_stats_and_gemini_fallback(client, monkeypatch):
    # 1. Password reset MUST reject missing or blank reset_code
    no_code = client.post(
        "/api/auth/reset-password",
        json={"email": "arjun.mehta@example.com", "new_password": "hackedpassword"},
    )
    assert no_code.status_code == 400
    blank_code = client.post(
        "/api/auth/reset-password",
        json={"email": "arjun.mehta@example.com", "new_password": "hackedpassword", "reset_code": "   "},
    )
    assert blank_code.status_code == 400

    # 2. Doctor queue decrypts encrypted patient phone numbers (no enc:v1: ciphertext leak)
    doc_id = "11111111-1111-4111-8111-111111111101"
    queue_resp = client.get(f"/api/doctors/{doc_id}/queue")
    assert queue_resp.status_code == 200
    for item in queue_resp.json():
        if item.get("phone"):
            assert not item["phone"].startswith("enc:v1:")

    # 3. Walk-in patient linked via preferred_hospital_id appears on Hospital Desk,
    #    PUT /api/hospitals/{id} sanitizes custom_html, and hospital_stats stays consistent
    #    even when a doctor later leaves the hospital.
    hosp_id = "44444444-4444-4444-8444-444444444401"
    walkin_reg = client.post(
        "/api/users/register",
        json={
            "role": "Patient",
            "full_name": "Walkin Patient",
            "email": "walkin.desk@example.com",
            "phone": "+91-98111-22334",
            "password": "prana123",
            "age": 34,
            "preferred_hospital_id": hosp_id,
        },
    )
    assert walkin_reg.status_code == 200
    walkin_id = walkin_reg.json()["user"]["id"]
    assert walkin_reg.json()["user"]["preferred_hospital_id"] == hosp_id

    saved_hosp = client.put(
        f"/api/hospitals/{hosp_id}",
        json={
            "pin": "prana123",
            "custom_html": '<div onclick=alert(1)>Safe</div><script>evil()</script><a href="javascript:alert(1)">Link</a>',
            "use_custom_html": True,
        },
    )
    assert saved_hosp.status_code == 200
    hosp_slug = saved_hosp.json()["slug"]
    cleaned_html = saved_hosp.json()["custom_html"]
    assert "<script" not in cleaned_html.lower()
    assert "onclick" not in cleaned_html.lower()
    assert "javascript:" not in cleaned_html.lower()

    # Book an appointment at hosp_id with a doctor who then leaves hosp_id
    temp_doc_reg = client.post(
        "/api/users/register",
        json={
            "role": "Doctor",
            "full_name": "Dr. Visiting Consultant",
            "email": "visiting.doc@prana.health",
            "password": "prana123",
            "hospital_id": hosp_id,
        },
    )
    assert temp_doc_reg.status_code == 200
    temp_doc_id = temp_doc_reg.json()["doctor"]["id"]

    booked = client.post(
        "/api/appointments/book",
        json={
            "patient_id": walkin_id,
            "doctor_id": temp_doc_id,
            "hospital_id": hosp_id,
            "scheduled_for": "2026-12-22 11:00 AM",
            "reason": "Walk-in checkup",
        },
    )
    assert booked.status_code == 200

    leave = client.put(
        f"/api/doctors/{temp_doc_id}/affiliation",
        json={"hospital_id": None},
    )
    assert leave.status_code == 200

    desk = client.post(
        "/api/hospitals/desk",
        json={"slug": hosp_slug, "pin": "prana123"},
    )
    assert desk.status_code == 200
    desk_data = desk.json()
    assert any(p["id"] == walkin_id for p in desk_data["patients"])
    assert desk_data["stats"]["appointments"] == len(desk_data["appointments"])

    # 4. Gemini -> OpenRouter fallback when Gemini errors and OPENROUTER_API_KEY is present
    called_urls = []

    class FallbackFakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            called_urls.append(url)
            if "generativelanguage.googleapis.com" in url:
                return httpx.Response(
                    429,
                    text='{"error":{"message":"Quota exceeded"}}',
                    request=httpx.Request("POST", url),
                )
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": "How long have you had this symptom?"}}]},
                request=httpx.Request("POST", url),
            )

    monkeypatch.setattr(settings, "gemini_api_key", "AQ.expired-or-quota-hit")
    monkeypatch.setattr(settings, "openrouter_api_key", "sk-or-fallback-key")
    monkeypatch.setattr(httpx, "AsyncClient", FallbackFakeAsyncClient)

    intake_fallback = client.post(
        "/api/chat/intake",
        json={
            "patient_id": walkin_id,
            "doctor_id": doc_id,
            "message": "Mild headache since yesterday",
        },
    )
    assert intake_fallback.status_code == 200
    assert "How long have you had this symptom?" in intake_fallback.json()["reply"]
    assert any("generativelanguage.googleapis.com" in u for u in called_urls)
    assert any("openrouter.ai" in u for u in called_urls)
