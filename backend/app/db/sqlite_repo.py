import asyncio
from datetime import datetime, timezone
import json
import re
import secrets
import sqlite3
from typing import Any, Dict, List, Optional
import uuid

from app.db.base import LedgerRepository
from app.db.seed_data import (
    DEMO_DEFAULT_PASSWORD,
    SEED_APPOINTMENTS,
    SEED_DOCTORS,
    SEED_HOSPITALS,
    SEED_LEDGER_EVENTS,
    SEED_REVIEWS,
    SEED_USERS,
)
from app.schemas import (
    AppointmentRecord,
    CertificateItem,
    DoctorPersona,
    DoctorProfile,
    HospitalAssociation,
    HospitalProfile,
    ImmutabilityProofResult,
    LedgerEntry,
    PatientAllergyItem,
    PatientDoctorConnection,
    PatientQueueItem,
    PatientReportRecord,
    ReportAnalysis,
    ReviewRecord,
    UserProfile,
)
from app.services.auth_crypto import hash_password, verify_password
from app.services.encryption import decrypt_text, encrypt_text, is_encrypted
from app.services.ledger_crypto import GENESIS_HASH, compute_entry_hash


class SQLiteRepository(LedgerRepository):
    storage_mode = "local_immutable_sqlite"

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        self._write_lock = asyncio.Lock()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    async def initialize(self) -> None:
        async with self._write_lock:
            await asyncio.to_thread(self._init_sync)

    def _init_sync(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS hospitals (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    city TEXT NOT NULL,
                    departments TEXT NOT NULL DEFAULT '[]'
                );

                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    role TEXT NOT NULL CHECK (role IN ('Patient', 'Doctor')),
                    full_name TEXT NOT NULL,
                    phone TEXT,
                    email TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    age INTEGER,
                    gender TEXT,
                    weight_value REAL,
                    weight_unit TEXT NOT NULL DEFAULT 'kg',
                    height_value REAL,
                    height_unit TEXT NOT NULL DEFAULT 'cm',
                    is_senior INTEGER NOT NULL DEFAULT 0,
                    location TEXT,
                    preferred_hospital_id TEXT REFERENCES hospitals(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS doctors (
                    id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
                    hospital_id TEXT REFERENCES hospitals(id) ON DELETE SET NULL,
                    specialization TEXT NOT NULL,
                    languages TEXT NOT NULL DEFAULT '[]',
                    communication_style TEXT NOT NULL DEFAULT '',
                    senior_friendly INTEGER NOT NULL DEFAULT 1,
                    bio TEXT NOT NULL DEFAULT '',
                    system_preferences TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS appointments (
                    id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    doctor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    hospital_id TEXT REFERENCES hospitals(id) ON DELETE SET NULL,
                    scheduled_for TEXT NOT NULL,
                    reason TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'scheduled',
                    created_by TEXT NOT NULL DEFAULT 'patient',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS ledger_entries (
                    entry_id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    doctor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    role TEXT NOT NULL CHECK (role IN ('System', 'User', 'Assistant')),
                    content TEXT NOT NULL,
                    entry_hash TEXT NOT NULL,
                    prev_hash TEXT NOT NULL,
                    timestamp TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_ledger_patient_ts
                    ON ledger_entries (patient_id, timestamp, entry_id);

                CREATE INDEX IF NOT EXISTS idx_ledger_doctor_ts
                    ON ledger_entries (doctor_id, timestamp);

                CREATE INDEX IF NOT EXISTS idx_appointments_doctor
                    ON appointments (doctor_id, created_at DESC);

                CREATE TRIGGER IF NOT EXISTS trg_ledger_block_update
                BEFORE UPDATE ON ledger_entries
                BEGIN
                    SELECT RAISE(ABORT, 'IMMUTABLE_LEDGER_VIOLATION: UPDATE is prohibited on ledger_entries');
                END;

                CREATE TRIGGER IF NOT EXISTS trg_ledger_block_delete
                BEFORE DELETE ON ledger_entries
                BEGIN
                    SELECT RAISE(ABORT, 'IMMUTABLE_LEDGER_VIOLATION: DELETE is prohibited on ledger_entries');
                END;
                """
            )

            user_cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
            if "password_hash" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''")
            if "age" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN age INTEGER")
            if "gender" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN gender TEXT")
            if "weight_value" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN weight_value REAL")
            if "weight_unit" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN weight_unit TEXT NOT NULL DEFAULT 'kg'")
            if "height_value" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN height_value REAL")
            if "height_unit" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN height_unit TEXT NOT NULL DEFAULT 'cm'")
            if "is_senior" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN is_senior INTEGER NOT NULL DEFAULT 0")
            if "location" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN location TEXT")
            if "preferred_hospital_id" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN preferred_hospital_id TEXT")

            doc_cols = {r["name"] for r in conn.execute("PRAGMA table_info(doctors)").fetchall()}
            if "hospital_id" not in doc_cols:
                conn.execute("ALTER TABLE doctors ADD COLUMN hospital_id TEXT")
            if "post_care_enabled" not in doc_cols:
                conn.execute("ALTER TABLE doctors ADD COLUMN post_care_enabled INTEGER NOT NULL DEFAULT 1")
            if "doctor_types" not in doc_cols:
                conn.execute("ALTER TABLE doctors ADD COLUMN doctor_types TEXT NOT NULL DEFAULT '[]'")
            if "skills" not in doc_cols:
                conn.execute("ALTER TABLE doctors ADD COLUMN skills TEXT NOT NULL DEFAULT '[]'")
            if "certificates" not in doc_cols:
                conn.execute("ALTER TABLE doctors ADD COLUMN certificates TEXT NOT NULL DEFAULT '[]'")
            if "persona_json" not in doc_cols:
                conn.execute("ALTER TABLE doctors ADD COLUMN persona_json TEXT")
            if "onboarding_completed" not in doc_cols:
                conn.execute("ALTER TABLE doctors ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 0")
            if "practice_start_year" not in doc_cols:
                conn.execute("ALTER TABLE doctors ADD COLUMN practice_start_year INTEGER")
            if "hospital_associations" not in doc_cols:
                conn.execute("ALTER TABLE doctors ADD COLUMN hospital_associations TEXT NOT NULL DEFAULT '[]'")

            hosp_cols = {r["name"] for r in conn.execute("PRAGMA table_info(hospitals)").fetchall()}
            for col, ddl in (
                ("slug", "ALTER TABLE hospitals ADD COLUMN slug TEXT NOT NULL DEFAULT ''"),
                ("address", "ALTER TABLE hospitals ADD COLUMN address TEXT NOT NULL DEFAULT ''"),
                ("logo_url", "ALTER TABLE hospitals ADD COLUMN logo_url TEXT NOT NULL DEFAULT ''"),
                ("registration_fee", "ALTER TABLE hospitals ADD COLUMN registration_fee TEXT NOT NULL DEFAULT ''"),
                ("notices", "ALTER TABLE hospitals ADD COLUMN notices TEXT NOT NULL DEFAULT '[]'"),
                ("edit_password_hash", "ALTER TABLE hospitals ADD COLUMN edit_password_hash TEXT NOT NULL DEFAULT ''"),
                ("doctor_types", "ALTER TABLE hospitals ADD COLUMN doctor_types TEXT NOT NULL DEFAULT '[]'"),
                ("skills", "ALTER TABLE hospitals ADD COLUMN skills TEXT NOT NULL DEFAULT '[]'"),
                ("certificates", "ALTER TABLE hospitals ADD COLUMN certificates TEXT NOT NULL DEFAULT '[]'"),
                ("consultation_fee", "ALTER TABLE hospitals ADD COLUMN consultation_fee TEXT NOT NULL DEFAULT ''"),
                ("hospital_share_pct", "ALTER TABLE hospitals ADD COLUMN hospital_share_pct REAL NOT NULL DEFAULT 20.0"),
                ("payment_options", "ALTER TABLE hospitals ADD COLUMN payment_options TEXT NOT NULL DEFAULT '[\"UPI\",\"Card\",\"Cash at Desk\"]'"),
                ("upi_id", "ALTER TABLE hospitals ADD COLUMN upi_id TEXT NOT NULL DEFAULT ''"),
                ("custom_html", "ALTER TABLE hospitals ADD COLUMN custom_html TEXT NOT NULL DEFAULT ''"),
                ("use_custom_html", "ALTER TABLE hospitals ADD COLUMN use_custom_html INTEGER NOT NULL DEFAULT 0"),
            ):
                if col not in hosp_cols:
                    conn.execute(ddl)

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS password_resets (
                    id TEXT PRIMARY KEY,
                    email TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            reset_cols = {r["name"] for r in conn.execute("PRAGMA table_info(password_resets)").fetchall()}
            if "reset_code" not in reset_cols:
                conn.execute("ALTER TABLE password_resets ADD COLUMN reset_code TEXT NOT NULL DEFAULT ''")
            if "used" not in reset_cols:
                conn.execute("ALTER TABLE password_resets ADD COLUMN used INTEGER NOT NULL DEFAULT 0")

            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS patient_allergies (
                    id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    allergen TEXT NOT NULL,
                    allergy_type TEXT NOT NULL DEFAULT 'drug',
                    severity TEXT NOT NULL DEFAULT 'moderate',
                    reaction TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_allergies_patient
                    ON patient_allergies (patient_id, created_at DESC);

                CREATE TABLE IF NOT EXISTS patient_reports (
                    id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    title TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'other',
                    filename TEXT NOT NULL,
                    mime_type TEXT NOT NULL DEFAULT 'text/plain',
                    file_size INTEGER NOT NULL DEFAULT 0,
                    extracted_text TEXT NOT NULL DEFAULT '',
                    file_data_url TEXT NOT NULL DEFAULT '',
                    ai_analysis_json TEXT,
                    uploaded_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_reports_patient
                    ON patient_reports (patient_id, uploaded_at DESC);

                CREATE TABLE IF NOT EXISTS patient_doctor_connections (
                    id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    doctor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    status TEXT NOT NULL DEFAULT 'connected',
                    initiated_by TEXT NOT NULL DEFAULT 'patient',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE(patient_id, doctor_id)
                );

                CREATE INDEX IF NOT EXISTS idx_connections_patient
                    ON patient_doctor_connections (patient_id, updated_at DESC);

                CREATE INDEX IF NOT EXISTS idx_connections_doctor
                    ON patient_doctor_connections (doctor_id, updated_at DESC);

                CREATE TABLE IF NOT EXISTS reviews (
                    id TEXT PRIMARY KEY,
                    target_type TEXT NOT NULL CHECK (target_type IN ('doctor', 'hospital')),
                    target_id TEXT NOT NULL,
                    patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
                    comment TEXT NOT NULL DEFAULT '',
                    verified_visit INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE(target_type, target_id, patient_id)
                );

                CREATE INDEX IF NOT EXISTS idx_reviews_target
                    ON reviews (target_type, target_id, updated_at DESC);
                """
            )

            self._seed_hospitals_sync(conn)
            self._backfill_hospital_pages_sync(conn)
            self._remove_named_accounts_sync(conn)

            count_row = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()
            if count_row["cnt"] == 0:
                self._seed_sync(conn)
            else:
                self._backfill_existing_sync(conn)
            conn.commit()

    def _seed_hospitals_sync(self, conn: sqlite3.Connection) -> None:
        for h in SEED_HOSPITALS:
            conn.execute(
                "INSERT OR IGNORE INTO hospitals (id, name, city, departments, doctor_types, skills) VALUES (?, ?, ?, ?, ?, ?)",
                (
                    h["id"],
                    h["name"],
                    h["city"],
                    json.dumps(h["departments"]),
                    json.dumps(h.get("doctor_types", [])),
                    json.dumps(h.get("skills", [])),
                ),
            )

    def _slugify(self, name: str) -> str:
        slug = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")
        return slug or "hospital"

    def _unique_slug(self, conn: sqlite3.Connection, name: str, own_id: str = "") -> str:
        base = self._slugify(name)
        reserved = {"patient", "doctor", "about", "hospital"}
        slug = base if base not in reserved else f"{base}-site"
        n = 2
        while True:
            row = conn.execute("SELECT id FROM hospitals WHERE slug = ?", (slug,)).fetchone()
            if not row or row["id"] == own_id:
                return slug
            slug = f"{base}-{n}"
            n += 1

    @staticmethod
    def _parse_json_list(raw: Any) -> List[Any]:
        if isinstance(raw, list):
            return raw
        if not raw or not isinstance(raw, str):
            return []
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, list) else []
        except json.JSONDecodeError:
            return []

    @classmethod
    def _parse_certificates(cls, raw: Any) -> List[CertificateItem]:
        items: List[CertificateItem] = []
        for entry in cls._parse_json_list(raw):
            if isinstance(entry, dict):
                try:
                    items.append(CertificateItem(**entry))
                except Exception:
                    continue
        return items

    @classmethod
    def _parse_associations(cls, raw: Any) -> List[HospitalAssociation]:
        items: List[HospitalAssociation] = []
        for entry in cls._parse_json_list(raw):
            if isinstance(entry, dict):
                try:
                    items.append(HospitalAssociation(**entry))
                except Exception:
                    continue
        return items

    @staticmethod
    def _compute_experience_years(practice_start_year: Optional[int]) -> Optional[int]:
        if practice_start_year is None:
            return None
        current_year = datetime.now(timezone.utc).year
        return max(0, current_year - int(practice_start_year))

    @staticmethod
    def _review_stats_map_sync(conn: sqlite3.Connection, target_type: str) -> Dict[str, tuple[Optional[float], int]]:
        rows = conn.execute(
            """
            SELECT target_id, AVG(rating) AS avg_rating, COUNT(*) AS cnt
            FROM reviews
            WHERE target_type = ?
            GROUP BY target_id
            """,
            (target_type,),
        ).fetchall()
        out: Dict[str, tuple[Optional[float], int]] = {}
        for r in rows:
            cnt = int(r["cnt"] or 0)
            avg = round(float(r["avg_rating"]), 1) if cnt > 0 and r["avg_rating"] is not None else None
            out[r["target_id"]] = (avg, cnt)
        return out

    @staticmethod
    def _review_stats_one_sync(
        conn: sqlite3.Connection, target_type: str, target_id: str
    ) -> tuple[Optional[float], int]:
        row = conn.execute(
            """
            SELECT AVG(rating) AS avg_rating, COUNT(*) AS cnt
            FROM reviews
            WHERE target_type = ? AND target_id = ?
            """,
            (target_type, target_id),
        ).fetchone()
        if not row:
            return (None, 0)
        cnt = int(row["cnt"] or 0)
        avg = round(float(row["avg_rating"]), 1) if cnt > 0 and row["avg_rating"] is not None else None
        return (avg, cnt)

    def _row_to_hospital(
        self,
        row: sqlite3.Row,
        rating_stats: Optional[tuple[Optional[float], int]] = None,
    ) -> HospitalProfile:
        keys = row.keys()
        notices = self._parse_json_list(row["notices"] if "notices" in keys else "[]")
        departments = self._parse_json_list(row["departments"] if "departments" in keys else "[]")
        doctor_types = self._parse_json_list(row["doctor_types"] if "doctor_types" in keys else "[]")
        skills = self._parse_json_list(row["skills"] if "skills" in keys else "[]")
        certificates = self._parse_certificates(row["certificates"] if "certificates" in keys else "[]")
        raw_payments = self._parse_json_list(
            row["payment_options"] if "payment_options" in keys else '["UPI", "Card", "Cash at Desk"]'
        )
        payment_options = [str(x) for x in raw_payments] if raw_payments else ["UPI", "Card", "Cash at Desk"]
        share_pct = float(row["hospital_share_pct"]) if "hospital_share_pct" in keys and row["hospital_share_pct"] is not None else 20.0
        avg_rating, review_cnt = rating_stats if rating_stats is not None else (None, 0)
        return HospitalProfile(
            id=row["id"],
            name=row["name"],
            city=row["city"],
            departments=[str(x) for x in departments],
            doctor_types=[str(x) for x in doctor_types],
            skills=[str(x) for x in skills],
            certificates=certificates,
            slug=row["slug"] if "slug" in keys else "",
            address=row["address"] if "address" in keys else "",
            logo_url=row["logo_url"] if "logo_url" in keys else "",
            registration_fee=row["registration_fee"] if "registration_fee" in keys else "",
            consultation_fee=row["consultation_fee"] if "consultation_fee" in keys else "",
            hospital_share_pct=share_pct,
            payment_options=payment_options,
            upi_id=row["upi_id"] if "upi_id" in keys else "",
            custom_html=row["custom_html"] if "custom_html" in keys else "",
            use_custom_html=bool(row["use_custom_html"]) if "use_custom_html" in keys else False,
            notices=[str(x) for x in notices],
            average_rating=avg_rating,
            review_count=review_cnt,
        )

    def _backfill_hospital_pages_sync(self, conn: sqlite3.Connection) -> None:
        pin_hash = hash_password(DEMO_DEFAULT_PASSWORD)
        seed_hosp_map = {h["id"]: h for h in SEED_HOSPITALS}
        rows = conn.execute("SELECT id, name, slug, edit_password_hash, doctor_types, skills FROM hospitals").fetchall()
        for row in rows:
            slug = row["slug"] or self._unique_slug(conn, row["name"], row["id"])
            pin = row["edit_password_hash"] or pin_hash
            address = ""
            city_row = conn.execute("SELECT city FROM hospitals WHERE id = ?", (row["id"],)).fetchone()
            if city_row and city_row["city"]:
                address = f"{row['name']}, {city_row['city']}"
            seed_h = seed_hosp_map.get(row["id"])
            dt_val = row["doctor_types"]
            sk_val = row["skills"]
            if seed_h and (not dt_val or dt_val == "[]"):
                dt_val = json.dumps(seed_h.get("doctor_types", []))
            if seed_h and (not sk_val or sk_val == "[]"):
                sk_val = json.dumps(seed_h.get("skills", []))
            conn.execute(
                """
                UPDATE hospitals
                SET slug = ?,
                    edit_password_hash = ?,
                    address = CASE WHEN address = '' THEN ? ELSE address END,
                    doctor_types = ?,
                    skills = ?
                WHERE id = ?
                """,
                (slug, pin, address, dt_val or "[]", sk_val or "[]", row["id"]),
            )

    def _remove_named_accounts_sync(self, conn: sqlite3.Connection) -> None:
        wanted = {"surya kale", "ab x", "rajeev shinde"}
        rows = conn.execute("SELECT id, full_name FROM users").fetchall()
        ids = [r["id"] for r in rows if (r["full_name"] or "").strip().lower() in wanted]
        if not ids:
            return
        conn.execute("DROP TRIGGER IF EXISTS trg_ledger_block_delete")
        for uid in ids:
            conn.execute(
                "DELETE FROM ledger_entries WHERE patient_id = ? OR doctor_id = ?",
                (uid, uid),
            )
            conn.execute(
                "DELETE FROM appointments WHERE patient_id = ? OR doctor_id = ?",
                (uid, uid),
            )
            conn.execute(
                "DELETE FROM patient_allergies WHERE patient_id = ?",
                (uid,),
            )
            conn.execute(
                "DELETE FROM patient_reports WHERE patient_id = ?",
                (uid,),
            )
            conn.execute(
                "DELETE FROM patient_doctor_connections WHERE patient_id = ? OR doctor_id = ?",
                (uid, uid),
            )
            conn.execute(
                "DELETE FROM reviews WHERE patient_id = ? OR target_id = ?",
                (uid, uid),
            )
            conn.execute("DELETE FROM doctors WHERE id = ?", (uid,))
            conn.execute("DELETE FROM users WHERE id = ?", (uid,))
        conn.execute(
            """
            CREATE TRIGGER IF NOT EXISTS trg_ledger_block_delete
            BEFORE DELETE ON ledger_entries
            BEGIN
                SELECT RAISE(ABORT, 'IMMUTABLE_LEDGER_VIOLATION: DELETE is prohibited on ledger_entries');
            END
            """
        )

    def _ensure_connection_sync(
        self,
        conn: sqlite3.Connection,
        patient_id: str,
        doctor_id: str,
        status: str,
        initiated_by: str,
        allow_reconnect_from_revoked: bool = False,
    ) -> None:
        now = datetime.now(timezone.utc).isoformat()
        existing = conn.execute(
            "SELECT id, status FROM patient_doctor_connections WHERE patient_id = ? AND doctor_id = ?",
            (patient_id, doctor_id),
        ).fetchone()
        if not existing:
            conn.execute(
                """
                INSERT INTO patient_doctor_connections (id, patient_id, doctor_id, status, initiated_by, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (str(uuid.uuid4()), patient_id, doctor_id, status, initiated_by, now, now),
            )
        elif existing["status"] == "pending" and status == "connected":
            conn.execute(
                "UPDATE patient_doctor_connections SET status = ?, updated_at = ? WHERE id = ?",
                (status, now, existing["id"]),
            )
        elif existing["status"] == "revoked" and allow_reconnect_from_revoked and status == "connected":
            conn.execute(
                "UPDATE patient_doctor_connections SET status = ?, updated_at = ? WHERE id = ?",
                (status, now, existing["id"]),
            )

    def _backfill_existing_sync(self, conn: sqlite3.Connection) -> None:
        rows = conn.execute("SELECT id, password_hash, phone, location FROM users").fetchall()
        for r in rows:
            if not r["password_hash"]:
                conn.execute(
                    "UPDATE users SET password_hash = ? WHERE id = ?",
                    (hash_password(DEMO_DEFAULT_PASSWORD), r["id"]),
                )
            if r["phone"] and not is_encrypted(r["phone"]):
                conn.execute(
                    "UPDATE users SET phone = ? WHERE id = ?",
                    (encrypt_text(r["phone"]), r["id"]),
                )
            if r["location"] and not is_encrypted(r["location"]):
                conn.execute(
                    "UPDATE users SET location = ? WHERE id = ?",
                    (encrypt_text(r["location"]), r["id"]),
                )
        rep_rows = conn.execute(
            "SELECT id, extracted_text, file_data_url FROM patient_reports"
        ).fetchall()
        for rep in rep_rows:
            next_text = (
                encrypt_text(rep["extracted_text"])
                if rep["extracted_text"] and not is_encrypted(rep["extracted_text"])
                else rep["extracted_text"]
            )
            next_url = (
                encrypt_text(rep["file_data_url"])
                if rep["file_data_url"] and not is_encrypted(rep["file_data_url"])
                else rep["file_data_url"]
            )
            if next_text != rep["extracted_text"] or next_url != rep["file_data_url"]:
                conn.execute(
                    "UPDATE patient_reports SET extracted_text = ?, file_data_url = ? WHERE id = ?",
                    (next_text, next_url, rep["id"]),
                )
        conn.execute(
            "UPDATE doctors SET specialization = 'Gastroenterology' WHERE specialization = 'Gastroentology'"
        )
        for d in SEED_DOCTORS:
            conn.execute(
                "UPDATE doctors SET hospital_id = ? WHERE id = ? AND (hospital_id IS NULL OR hospital_id = '')",
                (d["hospital_id"], d["id"]),
            )
            doc_row = conn.execute(
                "SELECT doctor_types, skills, persona_json, onboarding_completed, practice_start_year, hospital_associations FROM doctors WHERE id = ?",
                (d["id"],),
            ).fetchone()
            if doc_row:
                next_dt = doc_row["doctor_types"] if doc_row["doctor_types"] and doc_row["doctor_types"] != "[]" else json.dumps(d.get("doctor_types", []))
                next_sk = doc_row["skills"] if doc_row["skills"] and doc_row["skills"] != "[]" else json.dumps(d.get("skills", []))
                next_persona = doc_row["persona_json"] if doc_row["persona_json"] else (json.dumps(d["persona"]) if d.get("persona") else None)
                next_onboarded = doc_row["onboarding_completed"] or (1 if d.get("onboarding_completed") else 0)
                next_start_year = doc_row["practice_start_year"] if doc_row["practice_start_year"] is not None else d.get("practice_start_year")
                next_assocs = (
                    doc_row["hospital_associations"]
                    if doc_row["hospital_associations"] and doc_row["hospital_associations"] != "[]"
                    else json.dumps(d.get("hospital_associations", []))
                )
                conn.execute(
                    """
                    UPDATE doctors
                    SET doctor_types = ?, skills = ?, persona_json = ?, onboarding_completed = ?,
                        practice_start_year = ?, hospital_associations = ?
                    WHERE id = ?
                    """,
                    (next_dt, next_sk, next_persona, next_onboarded, next_start_year, next_assocs, d["id"]),
                )
        for a in SEED_APPOINTMENTS:
            conn.execute(
                """
                INSERT OR IGNORE INTO appointments (id, patient_id, doctor_id, hospital_id, scheduled_for, reason, status, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    a["id"],
                    a["patient_id"],
                    a["doctor_id"],
                    a["hospital_id"],
                    a["scheduled_for"],
                    a["reason"],
                    a["status"],
                    a["created_by"],
                    a["created_at"],
                ),
            )
            self._ensure_connection_sync(conn, a["patient_id"], a["doctor_id"], "connected", "appointment")
        for rev in SEED_REVIEWS:
            conn.execute(
                """
                INSERT OR IGNORE INTO reviews (id, target_type, target_id, patient_id, rating, comment, verified_visit, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rev["id"],
                    rev["target_type"],
                    rev["target_id"],
                    rev["patient_id"],
                    rev["rating"],
                    rev["comment"],
                    1 if rev.get("verified_visit") else 0,
                    rev["created_at"],
                    rev["updated_at"],
                ),
            )

    def _seed_sync(self, conn: sqlite3.Connection) -> None:
        default_hash = hash_password(DEMO_DEFAULT_PASSWORD)
        for u in SEED_USERS:
            conn.execute(
                "INSERT INTO users (id, role, full_name, phone, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (u["id"], u["role"], u["full_name"], encrypt_text(u["phone"]), u["email"], default_hash, u["created_at"]),
            )
        for d in SEED_DOCTORS:
            conn.execute(
                """
                INSERT INTO doctors (
                    id, hospital_id, specialization, doctor_types, skills, certificates,
                    persona_json, onboarding_completed, languages, communication_style,
                    senior_friendly, bio, system_preferences, practice_start_year, hospital_associations
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    d["id"],
                    d["hospital_id"],
                    d["specialization"],
                    json.dumps(d.get("doctor_types", [])),
                    json.dumps(d.get("skills", [])),
                    json.dumps([]),
                    json.dumps(d["persona"]) if d.get("persona") else None,
                    1 if d.get("onboarding_completed") else 0,
                    json.dumps(d["languages"]),
                    d["communication_style"],
                    1 if d["senior_friendly"] else 0,
                    d["bio"],
                    d["system_preferences"],
                    d.get("practice_start_year"),
                    json.dumps(d.get("hospital_associations", [])),
                ),
            )
        for a in SEED_APPOINTMENTS:
            conn.execute(
                """
                INSERT INTO appointments (id, patient_id, doctor_id, hospital_id, scheduled_for, reason, status, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    a["id"],
                    a["patient_id"],
                    a["doctor_id"],
                    a["hospital_id"],
                    a["scheduled_for"],
                    a["reason"],
                    a["status"],
                    a["created_by"],
                    a["created_at"],
                ),
            )
            self._ensure_connection_sync(conn, a["patient_id"], a["doctor_id"], "connected", "appointment")
        prev_by_patient: Dict[str, str] = {}
        for ev in SEED_LEDGER_EVENTS:
            pid = ev["patient_id"]
            prev_hash = prev_by_patient.get(pid, GENESIS_HASH)
            entry_hash = compute_entry_hash(
                prev_hash=prev_hash,
                patient_id=pid,
                doctor_id=ev["doctor_id"],
                role=ev["role"],
                content=ev["content"],
                timestamp=ev["timestamp"],
            )
            conn.execute(
                """
                INSERT INTO ledger_entries (entry_id, patient_id, doctor_id, role, content, entry_hash, prev_hash, timestamp)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ev["entry_id"],
                    pid,
                    ev["doctor_id"],
                    ev["role"],
                    json.dumps(ev["content"], ensure_ascii=False),
                    entry_hash,
                    prev_hash,
                    ev["timestamp"],
                ),
            )
            prev_by_patient[pid] = entry_hash
        for rev in SEED_REVIEWS:
            conn.execute(
                """
                INSERT OR IGNORE INTO reviews (id, target_type, target_id, patient_id, rating, comment, verified_visit, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rev["id"],
                    rev["target_type"],
                    rev["target_id"],
                    rev["patient_id"],
                    rev["rating"],
                    rev["comment"],
                    1 if rev.get("verified_visit") else 0,
                    rev["created_at"],
                    rev["updated_at"],
                ),
            )

    @staticmethod
    def _row_to_user(row: sqlite3.Row) -> UserProfile:
        keys = row.keys()
        w_unit = (row["weight_unit"] if "weight_unit" in keys and row["weight_unit"] in ("kg", "lbs") else "kg")
        h_unit = (row["height_unit"] if "height_unit" in keys and row["height_unit"] in ("cm", "ft") else "cm")
        return UserProfile(
            id=row["id"],
            role=row["role"],
            full_name=row["full_name"],
            phone=decrypt_text(row["phone"]),
            email=row["email"],
            created_at=row["created_at"],
            age=row["age"] if "age" in keys else None,
            gender=row["gender"] if "gender" in keys else None,
            weight_value=row["weight_value"] if "weight_value" in keys else None,
            weight_unit=w_unit,  # type: ignore[arg-type]
            height_value=row["height_value"] if "height_value" in keys else None,
            height_unit=h_unit,  # type: ignore[arg-type]
            is_senior=bool(row["is_senior"]) if "is_senior" in keys else False,
            location=decrypt_text(row["location"]) if "location" in keys else None,
            preferred_hospital_id=row["preferred_hospital_id"] if "preferred_hospital_id" in keys else None,
        )

    async def list_hospitals(self) -> List[HospitalProfile]:
        return await asyncio.to_thread(self._list_hospitals_sync)

    def _list_hospitals_sync(self) -> List[HospitalProfile]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM hospitals ORDER BY name ASC").fetchall()
            stats = self._review_stats_map_sync(conn, "hospital")
            return [self._row_to_hospital(r, stats.get(r["id"])) for r in rows]

    async def create_hospital(
        self,
        name: str,
        city: str,
        departments: List[str],
        address: str = "",
        registration_fee: str = "",
        pin: Optional[str] = None,
        doctor_types: Optional[List[str]] = None,
        skills: Optional[List[str]] = None,
    ) -> HospitalProfile:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._create_hospital_sync,
                name,
                city,
                departments,
                address,
                registration_fee,
                pin,
                doctor_types or [],
                skills or [],
            )

    def _create_hospital_sync(
        self,
        name: str,
        city: str,
        departments: List[str],
        address: str = "",
        registration_fee: str = "",
        pin: Optional[str] = None,
        doctor_types: Optional[List[str]] = None,
        skills: Optional[List[str]] = None,
    ) -> HospitalProfile:
        clean_name = name.strip()
        clean_city = city.strip()
        clean_depts = [d.strip() for d in departments if d.strip()] or ["General Medicine"]
        clean_types = [t.strip() for t in (doctor_types or []) if t.strip()]
        clean_skills = [s.strip() for s in (skills or []) if s.strip()]
        resolved_pin = (pin or "").strip() or DEMO_DEFAULT_PASSWORD
        resolved_addr = address.strip() or f"{clean_name}, {clean_city}"
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM hospitals WHERE LOWER(name) = LOWER(?)", (clean_name,)
            ).fetchone()
            if existing:
                raise ValueError("A hospital with this name is already registered.")
            hosp_id = str(uuid.uuid4())
            slug = self._unique_slug(conn, clean_name)
            conn.execute(
                """
                INSERT INTO hospitals
                    (id, name, city, departments, doctor_types, skills, certificates, slug, address, registration_fee, edit_password_hash)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    hosp_id,
                    clean_name,
                    clean_city,
                    json.dumps(clean_depts),
                    json.dumps(clean_types),
                    json.dumps(clean_skills),
                    json.dumps([]),
                    slug,
                    resolved_addr,
                    registration_fee.strip(),
                    hash_password(resolved_pin),
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM hospitals WHERE id = ?", (hosp_id,)).fetchone()
            return self._row_to_hospital(row)

    async def list_users(self, role: Optional[str] = None) -> List[UserProfile]:
        return await asyncio.to_thread(self._list_users_sync, role)

    def _list_users_sync(self, role: Optional[str]) -> List[UserProfile]:
        with self._connect() as conn:
            if role:
                rows = conn.execute(
                    "SELECT * FROM users WHERE role = ? ORDER BY created_at ASC", (role,)
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM users ORDER BY created_at ASC").fetchall()
            return [self._row_to_user(r) for r in rows]

    async def get_user(self, user_id: str) -> Optional[UserProfile]:
        return await asyncio.to_thread(self._get_user_sync, user_id)

    def _get_user_sync(self, user_id: str) -> Optional[UserProfile]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            return self._row_to_user(row) if row else None

    async def get_user_by_email(self, email: str) -> Optional[UserProfile]:
        return await asyncio.to_thread(self._get_user_by_email_sync, email)

    def _get_user_by_email_sync(self, email: str) -> Optional[UserProfile]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM users WHERE LOWER(email) = LOWER(?)", (email.strip(),)
            ).fetchone()
            return self._row_to_user(row) if row else None

    async def authenticate_user(
        self, email: str, password: str, role: Optional[str] = None
    ) -> Optional[UserProfile]:
        return await asyncio.to_thread(self._authenticate_user_sync, email, password, role)

    def _authenticate_user_sync(
        self, identifier: str, password: str, role: Optional[str]
    ) -> Optional[UserProfile]:
        ident = (identifier or "").strip()
        if not ident:
            return None
        with self._connect() as conn:
            row = None
            if "@" in ident:
                if role:
                    row = conn.execute(
                        "SELECT * FROM users WHERE LOWER(email) = LOWER(?) AND role = ?",
                        (ident, role),
                    ).fetchone()
                else:
                    row = conn.execute(
                        "SELECT * FROM users WHERE LOWER(email) = LOWER(?)", (ident,)
                    ).fetchone()
            else:
                ident_digits = re.sub(r"\D", "", ident)
                query = "SELECT * FROM users WHERE phone IS NOT NULL AND phone != ''"
                params: tuple[Any, ...] = ()
                if role:
                    query += " AND role = ?"
                    params = (role,)
                candidates = conn.execute(query, params).fetchall()
                for cand in candidates:
                    cand_phone = (decrypt_text(cand["phone"]) or "").strip()
                    cand_digits = re.sub(r"\D", "", cand_phone)
                    if cand_phone == ident or (
                        ident_digits
                        and cand_digits
                        and (
                            cand_digits == ident_digits
                            or (len(ident_digits) >= 10 and cand_digits.endswith(ident_digits[-10:]))
                            or (len(cand_digits) >= 10 and ident_digits.endswith(cand_digits[-10:]))
                        )
                    ):
                        row = cand
                        break
            if not row:
                return None
            if not verify_password(password, row["password_hash"]):
                return None
            return self._row_to_user(row)

    async def create_user(
        self,
        role: str,
        full_name: str,
        email: str,
        password: str,
        phone: Optional[str] = None,
        age: Optional[int] = None,
        gender: Optional[str] = None,
        is_senior: bool = False,
        hospital_id: Optional[str] = None,
        specialization: Optional[str] = None,
        languages: Optional[List[str]] = None,
        communication_style: Optional[str] = None,
        senior_friendly: bool = True,
        bio: Optional[str] = None,
        system_preferences: Optional[str] = None,
        doctor_types: Optional[List[str]] = None,
        skills: Optional[List[str]] = None,
        preferred_hospital_id: Optional[str] = None,
    ) -> UserProfile:
        resolved_senior = bool(is_senior or (age is not None and age >= 60))
        async with self._write_lock:
            return await asyncio.to_thread(
                self._create_user_sync,
                role,
                full_name,
                email.strip().lower(),
                password,
                phone,
                age,
                gender,
                resolved_senior,
                hospital_id,
                specialization,
                languages or ["English"],
                communication_style or "Patient-centered, clear medical communication",
                senior_friendly,
                bio or "",
                system_preferences or "Provide a concise, high-density structured clinical brief.",
                [t.strip() for t in (doctor_types or []) if t.strip()],
                [s.strip() for s in (skills or []) if s.strip()],
                preferred_hospital_id,
            )

    def _create_user_sync(
        self,
        role: str,
        full_name: str,
        email: str,
        password: str,
        phone: Optional[str],
        age: Optional[int],
        gender: Optional[str],
        is_senior: bool,
        hospital_id: Optional[str],
        specialization: Optional[str],
        languages: List[str],
        communication_style: str,
        senior_friendly: bool,
        bio: str,
        system_preferences: str,
        doctor_types: Optional[List[str]] = None,
        skills: Optional[List[str]] = None,
        preferred_hospital_id: Optional[str] = None,
    ) -> UserProfile:
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM users WHERE LOWER(email) = LOWER(?)", (email,)
            ).fetchone()
            if existing:
                raise ValueError("An account with this email already exists.")
            user_id = str(uuid.uuid4())
            created_at = datetime.now(timezone.utc).isoformat()
            pw_hash = hash_password(password)
            resolved_pref_hosp = (
                preferred_hospital_id.strip()
                if preferred_hospital_id and preferred_hospital_id.strip()
                else None
            )
            conn.execute(
                """
                INSERT INTO users (id, role, full_name, phone, email, password_hash, created_at, age, gender, is_senior, preferred_hospital_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, role, full_name, encrypt_text(phone), email, pw_hash, created_at, age, gender, 1 if is_senior else 0, resolved_pref_hosp),
            )
            if role == "Doctor":
                chosen_hospital = hospital_id or SEED_HOSPITALS[0]["id"]
                resolved_spec = (specialization or "").strip() or "General Medicine"
                initial_assocs: List[Dict[str, Any]] = []
                if chosen_hospital:
                    h_row = conn.execute(
                        "SELECT id, name, city FROM hospitals WHERE id = ?",
                        (chosen_hospital,),
                    ).fetchone()
                    if h_row:
                        initial_assocs.append(
                            HospitalAssociation(
                                hospital_id=h_row["id"],
                                hospital_name=h_row["name"],
                                city=h_row["city"] or "",
                                role="Consultant",
                                start_year=datetime.now(timezone.utc).year,
                                end_year=None,
                                is_current=True,
                            ).model_dump()
                        )
                conn.execute(
                    """
                    INSERT INTO doctors (
                        id, hospital_id, specialization, doctor_types, skills, certificates,
                        persona_json, onboarding_completed, languages, communication_style,
                        senior_friendly, bio, system_preferences, practice_start_year, hospital_associations
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        user_id,
                        chosen_hospital,
                        resolved_spec,
                        json.dumps(doctor_types or []),
                        json.dumps(skills or []),
                        json.dumps([]),
                        None,
                        0,
                        json.dumps(languages),
                        communication_style,
                        1 if senior_friendly else 0,
                        bio or f"{resolved_spec} consultant at Prana network.",
                        system_preferences,
                        None,
                        json.dumps(initial_assocs),
                    ),
                )
            conn.commit()
            return UserProfile(
                id=user_id,
                role=role,  # type: ignore[arg-type]
                full_name=full_name,
                phone=phone,
                email=email,
                created_at=created_at,
                age=age,
                gender=gender,
                is_senior=is_senior,
                preferred_hospital_id=resolved_pref_hosp,
            )

    async def update_user_profile(
        self,
        user_id: str,
        full_name: Optional[str] = None,
        phone: Optional[str] = None,
        age: Optional[int] = None,
        gender: Optional[str] = None,
        weight_value: Optional[float] = None,
        weight_unit: str = "kg",
        height_value: Optional[float] = None,
        height_unit: str = "cm",
        is_senior: Optional[bool] = None,
        location: Optional[str] = None,
        preferred_hospital_id: Optional[str] = None,
    ) -> Optional[UserProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._update_user_profile_sync,
                user_id,
                full_name,
                phone,
                age,
                gender,
                weight_value,
                weight_unit,
                height_value,
                height_unit,
                is_senior,
                location,
                preferred_hospital_id,
            )

    def _update_user_profile_sync(
        self,
        user_id: str,
        full_name: Optional[str],
        phone: Optional[str],
        age: Optional[int],
        gender: Optional[str],
        weight_value: Optional[float],
        weight_unit: str,
        height_value: Optional[float],
        height_unit: str,
        is_senior: Optional[bool],
        location: Optional[str],
        preferred_hospital_id: Optional[str],
    ) -> Optional[UserProfile]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                return None
            existing = self._row_to_user(row)
            next_name = full_name.strip() if full_name and full_name.strip() else existing.full_name
            next_phone = phone.strip() if phone is not None else existing.phone
            next_age = age if age is not None else existing.age
            next_gender = gender.strip() if gender is not None else existing.gender
            next_w_val = weight_value if weight_value is not None else existing.weight_value
            next_w_unit = weight_unit if weight_unit in ("kg", "lbs") else existing.weight_unit
            next_h_val = height_value if height_value is not None else existing.height_value
            next_h_unit = height_unit if height_unit in ("cm", "ft") else existing.height_unit
            next_location = location.strip() if location is not None else existing.location
            next_pref_hosp = (
                (preferred_hospital_id.strip() or None)
                if preferred_hospital_id is not None
                else existing.preferred_hospital_id
            )
            if is_senior is not None:
                next_senior = is_senior
            elif next_age is not None and next_age >= 60:
                next_senior = True
            else:
                next_senior = existing.is_senior
            conn.execute(
                """
                UPDATE users
                SET full_name = ?, phone = ?, age = ?, gender = ?,
                    weight_value = ?, weight_unit = ?, height_value = ?, height_unit = ?,
                    is_senior = ?, location = ?, preferred_hospital_id = ?
                WHERE id = ?
                """,
                (
                    next_name,
                    encrypt_text(next_phone),
                    next_age,
                    next_gender,
                    next_w_val,
                    next_w_unit,
                    next_h_val,
                    next_h_unit,
                    1 if next_senior else 0,
                    encrypt_text(next_location),
                    next_pref_hosp,
                    user_id,
                ),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            return self._row_to_user(updated) if updated else None

    async def list_doctors(self, hospital_id: Optional[str] = None) -> List[DoctorProfile]:
        return await asyncio.to_thread(self._list_doctors_sync, hospital_id)

    def _list_doctors_sync(self, hospital_id: Optional[str]) -> List[DoctorProfile]:
        with self._connect() as conn:
            query = """
                SELECT u.id, u.full_name, u.email, u.phone,
                       d.hospital_id, COALESCE(h.name, '') AS hospital_name, COALESCE(h.city, '') AS hospital_city,
                       d.specialization, d.doctor_types, d.skills, d.certificates,
                       d.persona_json, COALESCE(d.onboarding_completed, 0) AS onboarding_completed,
                       d.languages, d.communication_style,
                       d.senior_friendly, d.bio, d.system_preferences,
                       COALESCE(d.post_care_enabled, 1) AS post_care_enabled,
                       d.practice_start_year, d.hospital_associations
                FROM doctors d
                JOIN users u ON u.id = d.id
                LEFT JOIN hospitals h ON h.id = d.hospital_id
            """
            params: tuple[Any, ...] = ()
            if hospital_id:
                query += " WHERE d.hospital_id = ?"
                params = (hospital_id,)
            query += " ORDER BY u.created_at ASC"
            rows = conn.execute(query, params).fetchall()
            stats = self._review_stats_map_sync(conn, "doctor")
            return [self._row_to_doctor(r, stats.get(r["id"])) for r in rows]

    async def get_doctor(self, doctor_id: str) -> Optional[DoctorProfile]:
        return await asyncio.to_thread(self._get_doctor_sync, doctor_id)

    def _get_doctor_sync(self, doctor_id: str) -> Optional[DoctorProfile]:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT u.id, u.full_name, u.email, u.phone,
                       d.hospital_id, COALESCE(h.name, '') AS hospital_name, COALESCE(h.city, '') AS hospital_city,
                       d.specialization, d.doctor_types, d.skills, d.certificates,
                       d.persona_json, COALESCE(d.onboarding_completed, 0) AS onboarding_completed,
                       d.languages, d.communication_style,
                       d.senior_friendly, d.bio, d.system_preferences,
                       COALESCE(d.post_care_enabled, 1) AS post_care_enabled,
                       d.practice_start_year, d.hospital_associations
                FROM doctors d
                JOIN users u ON u.id = d.id
                LEFT JOIN hospitals h ON h.id = d.hospital_id
                WHERE d.id = ?
                """,
                (doctor_id,),
            ).fetchone()
            if not row:
                return None
            stats = self._review_stats_one_sync(conn, "doctor", doctor_id)
            return self._row_to_doctor(row, stats)

    def _row_to_doctor(
        self,
        row: sqlite3.Row,
        rating_stats: Optional[tuple[Optional[float], int]] = None,
    ) -> DoctorProfile:
        keys = row.keys()
        langs = self._parse_json_list(row["languages"] if "languages" in keys else "[]")
        doc_types = self._parse_json_list(row["doctor_types"] if "doctor_types" in keys else "[]")
        skills = self._parse_json_list(row["skills"] if "skills" in keys else "[]")
        certs = self._parse_certificates(row["certificates"] if "certificates" in keys else "[]")
        assocs = self._parse_associations(row["hospital_associations"] if "hospital_associations" in keys else "[]")
        raw_start_year = row["practice_start_year"] if "practice_start_year" in keys else None
        start_year = int(raw_start_year) if raw_start_year is not None else None
        exp_years = self._compute_experience_years(start_year)
        persona: Optional[DoctorPersona] = None
        persona_raw = row["persona_json"] if "persona_json" in keys else None
        if persona_raw:
            try:
                p_obj = json.loads(persona_raw) if isinstance(persona_raw, str) else persona_raw
                if isinstance(p_obj, dict):
                    persona = DoctorPersona(**p_obj)
            except Exception:
                persona = None
        avg_rating, review_cnt = rating_stats if rating_stats is not None else (None, 0)
        return DoctorProfile(
            id=row["id"],
            full_name=row["full_name"],
            email=row["email"],
            phone=decrypt_text(row["phone"]),
            hospital_id=row["hospital_id"],
            hospital_name=row["hospital_name"],
            hospital_city=row["hospital_city"],
            specialization=row["specialization"],
            doctor_types=[str(x) for x in doc_types],
            skills=[str(x) for x in skills],
            certificates=certs,
            persona=persona,
            onboarding_completed=bool(row["onboarding_completed"]) if "onboarding_completed" in keys else False,
            languages=[str(x) for x in langs],
            communication_style=row["communication_style"],
            senior_friendly=bool(row["senior_friendly"]),
            bio=row["bio"],
            system_preferences=row["system_preferences"],
            post_care_enabled=bool(row["post_care_enabled"]) if "post_care_enabled" in keys else True,
            practice_start_year=start_year,
            experience_years=exp_years,
            hospital_associations=assocs,
            average_rating=avg_rating,
            review_count=review_cnt,
        )

    async def update_doctor_preferences(
        self, doctor_id: str, system_preferences: str
    ) -> Optional[DoctorProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._update_doctor_preferences_sync, doctor_id, system_preferences
            )

    def _update_doctor_preferences_sync(
        self, doctor_id: str, system_preferences: str
    ) -> Optional[DoctorProfile]:
        with self._connect() as conn:
            conn.execute(
                "UPDATE doctors SET system_preferences = ? WHERE id = ?",
                (system_preferences, doctor_id),
            )
            conn.commit()
        return self._get_doctor_sync(doctor_id)

    async def create_appointment(
        self,
        patient_id: str,
        doctor_id: str,
        hospital_id: Optional[str],
        scheduled_for: str,
        reason: str,
        created_by: str,
    ) -> AppointmentRecord:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._create_appointment_sync,
                patient_id,
                doctor_id,
                hospital_id,
                scheduled_for,
                reason,
                created_by,
            )

    def _create_appointment_sync(
        self,
        patient_id: str,
        doctor_id: str,
        hospital_id: Optional[str],
        scheduled_for: str,
        reason: str,
        created_by: str,
    ) -> AppointmentRecord:
        with self._connect() as conn:
            doc = self._get_doctor_sync(doctor_id)
            pat = self._get_user_sync(patient_id)
            resolved_hospital_id = hospital_id or (doc.hospital_id if doc else None)
            hosp_name = doc.hospital_name if doc else ""
            if resolved_hospital_id:
                hrow = conn.execute(
                    "SELECT name FROM hospitals WHERE id = ?", (resolved_hospital_id,)
                ).fetchone()
                if hrow:
                    hosp_name = hrow["name"]

            appt_id = str(uuid.uuid4())
            created_at = datetime.now(timezone.utc).isoformat()
            conn.execute(
                """
                INSERT INTO appointments (id, patient_id, doctor_id, hospital_id, scheduled_for, reason, status, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)
                """,
                (
                    appt_id,
                    patient_id,
                    doctor_id,
                    resolved_hospital_id,
                    scheduled_for,
                    reason,
                    created_by,
                    created_at,
                ),
            )
            self._ensure_connection_sync(
                conn,
                patient_id,
                doctor_id,
                "connected",
                "appointment",
                allow_reconnect_from_revoked=(created_by == "patient"),
            )
            conn.commit()
            return AppointmentRecord(
                id=appt_id,
                patient_id=patient_id,
                doctor_id=doctor_id,
                hospital_id=resolved_hospital_id,
                hospital_name=hosp_name,
                doctor_name=doc.full_name if doc else "",
                patient_name=pat.full_name if pat else "",
                scheduled_for=scheduled_for,
                reason=reason,
                status="scheduled",
                created_by=created_by,  # type: ignore[arg-type]
                created_at=created_at,
            )

    async def list_appointments(
        self, patient_id: Optional[str] = None, doctor_id: Optional[str] = None
    ) -> List[AppointmentRecord]:
        return await asyncio.to_thread(self._list_appointments_sync, patient_id, doctor_id)

    def _list_appointments_sync(
        self, patient_id: Optional[str], doctor_id: Optional[str]
    ) -> List[AppointmentRecord]:
        with self._connect() as conn:
            query = """
                SELECT a.*,
                       COALESCE(h.name, '') AS hospital_name,
                       COALESCE(du.full_name, '') AS doctor_name,
                       COALESCE(pu.full_name, '') AS patient_name
                FROM appointments a
                LEFT JOIN hospitals h ON h.id = a.hospital_id
                LEFT JOIN users du ON du.id = a.doctor_id
                LEFT JOIN users pu ON pu.id = a.patient_id
                WHERE 1=1
            """
            params: List[Any] = []
            if patient_id:
                query += " AND a.patient_id = ?"
                params.append(patient_id)
            if doctor_id:
                query += " AND a.doctor_id = ?"
                params.append(doctor_id)
            query += " ORDER BY a.created_at DESC"
            rows = conn.execute(query, tuple(params)).fetchall()
            return [
                AppointmentRecord(
                    id=r["id"],
                    patient_id=r["patient_id"],
                    doctor_id=r["doctor_id"],
                    hospital_id=r["hospital_id"],
                    hospital_name=r["hospital_name"],
                    doctor_name=r["doctor_name"],
                    patient_name=r["patient_name"],
                    scheduled_for=r["scheduled_for"],
                    reason=r["reason"],
                    status=r["status"],
                    created_by=r["created_by"],
                    created_at=r["created_at"],
                )
                for r in rows
            ]

    async def update_appointment_status(
        self, appointment_id: str, status: str
    ) -> Optional[AppointmentRecord]:
        async with self._write_lock:
            return await asyncio.to_thread(self._update_appointment_status_sync, appointment_id, status)

    def _update_appointment_status_sync(
        self, appointment_id: str, status: str
    ) -> Optional[AppointmentRecord]:
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM appointments WHERE id = ?", (appointment_id,)
            ).fetchone()
            if not existing:
                return None
            conn.execute(
                "UPDATE appointments SET status = ? WHERE id = ?",
                (status, appointment_id),
            )
            conn.commit()
            row = conn.execute(
                """
                SELECT a.*,
                       COALESCE(h.name, '') AS hospital_name,
                       COALESCE(du.full_name, '') AS doctor_name,
                       COALESCE(pu.full_name, '') AS patient_name
                FROM appointments a
                LEFT JOIN hospitals h ON h.id = a.hospital_id
                LEFT JOIN users du ON du.id = a.doctor_id
                LEFT JOIN users pu ON pu.id = a.patient_id
                WHERE a.id = ?
                """,
                (appointment_id,),
            ).fetchone()
            if not row:
                return None
            return AppointmentRecord(
                id=row["id"],
                patient_id=row["patient_id"],
                doctor_id=row["doctor_id"],
                hospital_id=row["hospital_id"],
                hospital_name=row["hospital_name"],
                doctor_name=row["doctor_name"],
                patient_name=row["patient_name"],
                scheduled_for=row["scheduled_for"],
                reason=row["reason"],
                status=row["status"],
                created_by=row["created_by"],
                created_at=row["created_at"],
            )

    async def append_ledger_entry(
        self,
        patient_id: str,
        doctor_id: str,
        role: str,
        content: Dict[str, Any],
    ) -> LedgerEntry:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._append_ledger_entry_sync, patient_id, doctor_id, role, content
            )

    def _append_ledger_entry_sync(
        self,
        patient_id: str,
        doctor_id: str,
        role: str,
        content: Dict[str, Any],
    ) -> LedgerEntry:
        with self._connect() as conn:
            last_row = conn.execute(
                """
                SELECT entry_hash FROM ledger_entries
                WHERE patient_id = ?
                ORDER BY timestamp DESC, rowid DESC
                LIMIT 1
                """,
                (patient_id,),
            ).fetchone()
            prev_hash = last_row["entry_hash"] if last_row else GENESIS_HASH
            entry_id = str(uuid.uuid4())
            timestamp = datetime.now(timezone.utc).isoformat()
            entry_hash = compute_entry_hash(
                prev_hash=prev_hash,
                patient_id=patient_id,
                doctor_id=doctor_id,
                role=role,
                content=content,
                timestamp=timestamp,
            )
            conn.execute(
                """
                INSERT INTO ledger_entries (entry_id, patient_id, doctor_id, role, content, entry_hash, prev_hash, timestamp)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    entry_id,
                    patient_id,
                    doctor_id,
                    role,
                    json.dumps(content, ensure_ascii=False),
                    entry_hash,
                    prev_hash,
                    timestamp,
                ),
            )
            conn.commit()
            return LedgerEntry(
                entry_id=entry_id,
                patient_id=patient_id,
                doctor_id=doctor_id,
                role=role,  # type: ignore[arg-type]
                content=content,
                entry_hash=entry_hash,
                prev_hash=prev_hash,
                timestamp=timestamp,
            )

    async def get_ledger_entries(
        self, patient_id: str, doctor_id: Optional[str] = None
    ) -> List[LedgerEntry]:
        return await asyncio.to_thread(self._get_ledger_entries_sync, patient_id, doctor_id)

    def _get_ledger_entries_sync(
        self, patient_id: str, doctor_id: Optional[str]
    ) -> List[LedgerEntry]:
        with self._connect() as conn:
            if doctor_id:
                rows = conn.execute(
                    """
                    SELECT * FROM ledger_entries
                    WHERE patient_id = ? AND doctor_id = ?
                    ORDER BY timestamp ASC, rowid ASC
                    """,
                    (patient_id, doctor_id),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT * FROM ledger_entries
                    WHERE patient_id = ?
                    ORDER BY timestamp ASC, rowid ASC
                    """,
                    (patient_id,),
                ).fetchall()
            return [self._row_to_entry(r) for r in rows]

    def _row_to_entry(self, row: sqlite3.Row) -> LedgerEntry:
        return LedgerEntry(
            entry_id=row["entry_id"],
            patient_id=row["patient_id"],
            doctor_id=row["doctor_id"],
            role=row["role"],
            content=json.loads(row["content"]),
            entry_hash=row["entry_hash"],
            prev_hash=row["prev_hash"],
            timestamp=row["timestamp"],
        )

    async def get_doctor_queue(self, doctor_id: str) -> List[PatientQueueItem]:
        return await asyncio.to_thread(self._get_doctor_queue_sync, doctor_id)

    def _get_doctor_queue_sync(self, doctor_id: str) -> List[PatientQueueItem]:
        with self._connect() as conn:
            patient_rows = conn.execute(
                """
                SELECT DISTINCT u.id, u.full_name, u.email, u.phone
                FROM users u
                WHERE u.role = 'Patient' AND (
                    EXISTS (SELECT 1 FROM ledger_entries l WHERE l.patient_id = u.id AND l.doctor_id = ?)
                    OR EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id = u.id AND a.doctor_id = ?)
                )
                """,
                (doctor_id, doctor_id),
            ).fetchall()

            appts_by_patient: Dict[str, AppointmentRecord] = {}
            for appt in self._list_appointments_sync(patient_id=None, doctor_id=doctor_id):
                if appt.patient_id not in appts_by_patient:
                    appts_by_patient[appt.patient_id] = appt

            queue: List[PatientQueueItem] = []
            for pr in patient_rows:
                pid = pr["id"]
                entries = self._get_ledger_entries_sync(pid, doctor_id)
                appt = appts_by_patient.get(pid)
                if not entries and not appt:
                    continue

                has_post_care = False
                has_escalation = False
                has_emergency = False
                last_preview = appt.reason if appt else ""
                for ev in entries:
                    etype = ev.content.get("entry_type", "")
                    if etype == "post_care_protocol":
                        has_post_care = True
                    if etype == "doctor_escalation":
                        has_escalation = True
                    if etype == "emergency_beacon" or ev.content.get("red_flag"):
                        has_emergency = True
                    msg = (
                        ev.content.get("message")
                        or ev.content.get("question")
                        or ev.content.get("instructions")
                        or ev.content.get("reason")
                        or etype
                    )
                    if msg:
                        last_preview = str(msg)[:120]

                urgency = "routine"
                if has_emergency:
                    urgency = "critical"
                elif has_escalation:
                    urgency = "elevated"

                queue.append(
                    PatientQueueItem(
                        patient_id=pid,
                        full_name=pr["full_name"],
                        email=pr["email"],
                        phone=decrypt_text(pr["phone"]),
                        hospital_name=appt.hospital_name if appt else None,
                        appointment_time=appt.scheduled_for if appt else None,
                        appointment_status=appt.status if appt else None,
                        entry_count=len(entries),
                        last_timestamp=entries[-1].timestamp if entries else (appt.created_at if appt else None),
                        last_preview=last_preview,
                        has_post_care_protocol=has_post_care,
                        has_escalation=has_escalation,
                        has_emergency=has_emergency,
                        urgency_level=urgency,  # type: ignore[arg-type]
                    )
                )

            priority_rank = {"critical": 0, "elevated": 1, "routine": 2}
            queue.sort(key=lambda item: item.last_timestamp or "", reverse=True)
            queue.sort(key=lambda item: priority_rank[item.urgency_level])
            return queue

    async def get_latest_post_care_protocol(
        self, patient_id: str, doctor_id: str
    ) -> Optional[LedgerEntry]:
        entries = await self.get_ledger_entries(patient_id, doctor_id)
        for ev in reversed(entries):
            if ev.content.get("entry_type") == "post_care_protocol":
                return ev
        return None

    async def test_immutability_constraints(self) -> ImmutabilityProofResult:
        async with self._write_lock:
            return await asyncio.to_thread(self._test_immutability_sync)

    def _test_immutability_sync(self) -> ImmutabilityProofResult:
        with self._connect() as conn:
            row = conn.execute("SELECT entry_id FROM ledger_entries LIMIT 1").fetchone()
            target_id = row["entry_id"] if row else "non-existent"
            update_blocked = False
            delete_blocked = False
            update_error = ""
            delete_error = ""

            if row:
                try:
                    conn.execute(
                        "UPDATE ledger_entries SET role = 'System' WHERE entry_id = ?",
                        (target_id,),
                    )
                    conn.commit()
                except sqlite3.DatabaseError as exc:
                    update_blocked = True
                    update_error = str(exc)

                try:
                    conn.execute(
                        "DELETE FROM ledger_entries WHERE entry_id = ?",
                        (target_id,),
                    )
                    conn.commit()
                except sqlite3.DatabaseError as exc:
                    delete_blocked = True
                    delete_error = str(exc)

            return ImmutabilityProofResult(
                storage_mode=self.storage_mode,
                update_blocked=update_blocked,
                delete_blocked=delete_blocked,
                update_error=update_error,
                delete_error=delete_error,
                verified_at=datetime.now(timezone.utc).isoformat(),
            )

    async def get_hospital_by_slug(self, slug: str) -> Optional[HospitalProfile]:
        return await asyncio.to_thread(self._get_hospital_by_slug_sync, slug)

    def _get_hospital_by_slug_sync(self, slug: str) -> Optional[HospitalProfile]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM hospitals WHERE slug = ?", (slug.strip().lower(),)
            ).fetchone()
            if not row:
                return None
            stats = self._review_stats_one_sync(conn, "hospital", row["id"])
            return self._row_to_hospital(row, stats)

    def _pin_ok(self, conn: sqlite3.Connection, hospital_id: str, pin: str) -> bool:
        row = conn.execute(
            "SELECT edit_password_hash FROM hospitals WHERE id = ?", (hospital_id,)
        ).fetchone()
        if not row:
            return False
        return verify_password(pin, row["edit_password_hash"] or "")

    async def update_hospital_page(
        self,
        hospital_id: str,
        pin: str,
        name: Optional[str] = None,
        city: Optional[str] = None,
        address: Optional[str] = None,
        logo_url: Optional[str] = None,
        registration_fee: Optional[str] = None,
        consultation_fee: Optional[str] = None,
        hospital_share_pct: Optional[float] = None,
        payment_options: Optional[List[str]] = None,
        upi_id: Optional[str] = None,
        custom_html: Optional[str] = None,
        use_custom_html: Optional[bool] = None,
        notices: Optional[List[str]] = None,
        departments: Optional[List[str]] = None,
        doctor_types: Optional[List[str]] = None,
        skills: Optional[List[str]] = None,
    ) -> Optional[HospitalProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._update_hospital_page_sync,
                hospital_id,
                pin,
                name,
                city,
                address,
                logo_url,
                registration_fee,
                consultation_fee,
                hospital_share_pct,
                payment_options,
                upi_id,
                custom_html,
                use_custom_html,
                notices,
                departments,
                doctor_types,
                skills,
            )

    def _update_hospital_page_sync(
        self,
        hospital_id: str,
        pin: str,
        name: Optional[str],
        city: Optional[str],
        address: Optional[str],
        logo_url: Optional[str],
        registration_fee: Optional[str],
        consultation_fee: Optional[str],
        hospital_share_pct: Optional[float],
        payment_options: Optional[List[str]],
        upi_id: Optional[str],
        custom_html: Optional[str],
        use_custom_html: Optional[bool],
        notices: Optional[List[str]],
        departments: Optional[List[str]],
        doctor_types: Optional[List[str]] = None,
        skills: Optional[List[str]] = None,
    ) -> Optional[HospitalProfile]:
        with self._connect() as conn:
            if not self._pin_ok(conn, hospital_id, pin):
                raise PermissionError("Wrong hospital pin.")
            current = conn.execute("SELECT * FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
            if not current:
                return None
            next_name = (name or current["name"]).strip()
            slug = current["slug"] or self._unique_slug(conn, next_name, hospital_id)
            if name and name.strip() and name.strip() != current["name"]:
                slug = self._unique_slug(conn, next_name, hospital_id)
            next_types = (
                [t.strip() for t in doctor_types if t.strip()]
                if doctor_types is not None
                else self._parse_json_list(current["doctor_types"])
            )
            next_skills = (
                [s.strip() for s in skills if s.strip()]
                if skills is not None
                else self._parse_json_list(current["skills"])
            )
            next_payments = (
                [p.strip() for p in payment_options if p.strip()]
                if payment_options is not None
                else self._parse_json_list(current["payment_options"])
            )
            next_share = (
                float(hospital_share_pct)
                if hospital_share_pct is not None
                else float(current["hospital_share_pct"] if current["hospital_share_pct"] is not None else 20.0)
            )
            next_use_custom = (
                1 if use_custom_html else 0
                if use_custom_html is not None
                else int(current["use_custom_html"] or 0)
            )
            conn.execute(
                """
                UPDATE hospitals
                SET name = ?, city = ?, address = ?, logo_url = ?, registration_fee = ?,
                    consultation_fee = ?, hospital_share_pct = ?, payment_options = ?,
                    upi_id = ?, custom_html = ?, use_custom_html = ?,
                    notices = ?, departments = ?, doctor_types = ?, skills = ?, slug = ?
                WHERE id = ?
                """,
                (
                    next_name,
                    (city if city is not None else current["city"]).strip(),
                    address if address is not None else current["address"],
                    logo_url if logo_url is not None else current["logo_url"],
                    registration_fee if registration_fee is not None else current["registration_fee"],
                    consultation_fee if consultation_fee is not None else current["consultation_fee"],
                    next_share,
                    json.dumps(next_payments),
                    upi_id if upi_id is not None else current["upi_id"],
                    custom_html if custom_html is not None else current["custom_html"],
                    next_use_custom,
                    json.dumps(notices if notices is not None else json.loads(current["notices"] or "[]")),
                    json.dumps(departments if departments is not None else json.loads(current["departments"] or "[]")),
                    json.dumps(next_types),
                    json.dumps(next_skills),
                    slug,
                    hospital_id,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
            stats = self._review_stats_one_sync(conn, "hospital", hospital_id)
            return self._row_to_hospital(row, stats)

    async def add_hospital_certificate(
        self,
        hospital_id: str,
        pin: str,
        title: str,
        issuer: str,
        issued_year: Optional[str],
        filename: str,
        mime_type: str,
        data_url: str,
    ) -> Optional[HospitalProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._add_hospital_certificate_sync,
                hospital_id,
                pin,
                title,
                issuer,
                issued_year,
                filename,
                mime_type,
                data_url,
            )

    def _add_hospital_certificate_sync(
        self,
        hospital_id: str,
        pin: str,
        title: str,
        issuer: str,
        issued_year: Optional[str],
        filename: str,
        mime_type: str,
        data_url: str,
    ) -> Optional[HospitalProfile]:
        with self._connect() as conn:
            current = conn.execute("SELECT * FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
            if not current:
                return None
            if not self._pin_ok(conn, hospital_id, pin):
                raise PermissionError("Wrong hospital pin.")
            certs = [c.model_dump() for c in self._parse_certificates(current["certificates"])]
            certs.append(
                CertificateItem(
                    id=str(uuid.uuid4()),
                    title=title.strip(),
                    issuer=issuer.strip(),
                    issued_year=issued_year.strip() if issued_year else None,
                    filename=filename.strip(),
                    mime_type=mime_type.strip() or "application/pdf",
                    data_url=data_url,
                    uploaded_at=datetime.now(timezone.utc).isoformat(),
                ).model_dump()
            )
            conn.execute(
                "UPDATE hospitals SET certificates = ? WHERE id = ?",
                (json.dumps(certs), hospital_id),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
            stats = self._review_stats_one_sync(conn, "hospital", hospital_id)
            return self._row_to_hospital(row, stats)

    async def delete_hospital_certificate(
        self, hospital_id: str, cert_id: str, pin: str
    ) -> Optional[HospitalProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._delete_hospital_certificate_sync, hospital_id, cert_id, pin
            )

    def _delete_hospital_certificate_sync(
        self, hospital_id: str, cert_id: str, pin: str
    ) -> Optional[HospitalProfile]:
        with self._connect() as conn:
            current = conn.execute("SELECT * FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
            if not current:
                return None
            if not self._pin_ok(conn, hospital_id, pin):
                raise PermissionError("Wrong hospital pin.")
            certs = [
                c.model_dump()
                for c in self._parse_certificates(current["certificates"])
                if c.id != cert_id
            ]
            conn.execute(
                "UPDATE hospitals SET certificates = ? WHERE id = ?",
                (json.dumps(certs), hospital_id),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM hospitals WHERE id = ?", (hospital_id,)).fetchone()
            stats = self._review_stats_one_sync(conn, "hospital", hospital_id)
            return self._row_to_hospital(row, stats)

    async def change_hospital_password(
        self, hospital_id: str, current_pin: str, new_pin: str
    ) -> bool:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._change_hospital_password_sync, hospital_id, current_pin, new_pin
            )

    def _change_hospital_password_sync(
        self, hospital_id: str, current_pin: str, new_pin: str
    ) -> bool:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, edit_password_hash FROM hospitals WHERE id = ?", (hospital_id,)
            ).fetchone()
            if not row:
                return False
            if not verify_password(current_pin, row["edit_password_hash"] or ""):
                raise PermissionError("Current hospital PIN is incorrect.")
            conn.execute(
                "UPDATE hospitals SET edit_password_hash = ? WHERE id = ?",
                (hash_password(new_pin), hospital_id),
            )
            conn.commit()
            return True

    async def hospital_stats(self, hospital_id: str) -> Dict[str, int]:
        return await asyncio.to_thread(self._hospital_stats_sync, hospital_id)

    def _hospital_stats_sync(self, hospital_id: str) -> Dict[str, int]:
        with self._connect() as conn:
            doctors = conn.execute(
                "SELECT COUNT(*) AS n FROM doctors WHERE hospital_id = ?", (hospital_id,)
            ).fetchone()["n"]
            appointments = conn.execute(
                """
                SELECT COUNT(*) AS n FROM appointments a
                LEFT JOIN doctors d ON d.id = a.doctor_id
                WHERE d.hospital_id = ? OR a.hospital_id = ?
                """,
                (hospital_id, hospital_id),
            ).fetchone()["n"]
            interactions = conn.execute(
                """
                SELECT COUNT(*) AS n FROM ledger_entries e
                JOIN doctors d ON d.id = e.doctor_id
                WHERE d.hospital_id = ?
                """,
                (hospital_id,),
            ).fetchone()["n"]
            return {
                "appointments": appointments,
                "interactions": interactions,
                "doctors": doctors,
            }

    async def hospital_board(self, hospital_id: str) -> Dict[str, Any]:
        return await asyncio.to_thread(self._hospital_board_sync, hospital_id)

    def _hospital_board_sync(self, hospital_id: str) -> Dict[str, Any]:
        with self._connect() as conn:
            appt_rows = conn.execute(
                """
                SELECT a.*,
                       COALESCE(h.name, '') AS hospital_name,
                       COALESCE(du.full_name, '') AS doctor_name,
                       COALESCE(pu.full_name, '') AS patient_name
                FROM appointments a
                LEFT JOIN hospitals h ON h.id = a.hospital_id
                LEFT JOIN users du ON du.id = a.doctor_id
                LEFT JOIN users pu ON pu.id = a.patient_id
                LEFT JOIN doctors d ON d.id = a.doctor_id
                WHERE d.hospital_id = ? OR a.hospital_id = ?
                ORDER BY a.created_at DESC
                """,
                (hospital_id, hospital_id),
            ).fetchall()
            patient_rows = conn.execute(
                """
                SELECT DISTINCT u.* FROM users u
                WHERE u.role = 'Patient' AND (
                    u.preferred_hospital_id = ?
                    OR u.id IN (
                        SELECT a.patient_id FROM appointments a
                        LEFT JOIN doctors d ON d.id = a.doctor_id
                        WHERE d.hospital_id = ? OR a.hospital_id = ?
                    )
                )
                ORDER BY u.full_name ASC
                """,
                (hospital_id, hospital_id, hospital_id),
            ).fetchall()
        appointments = [
            AppointmentRecord(
                id=r["id"],
                patient_id=r["patient_id"],
                doctor_id=r["doctor_id"],
                hospital_id=r["hospital_id"],
                hospital_name=r["hospital_name"],
                doctor_name=r["doctor_name"],
                patient_name=r["patient_name"],
                scheduled_for=r["scheduled_for"],
                reason=r["reason"],
                status=r["status"],
                created_by=r["created_by"],
                created_at=r["created_at"],
            )
            for r in appt_rows
        ]
        return {
            "appointments": appointments,
            "patients": [self._row_to_user(r) for r in patient_rows],
        }

    async def set_doctor_hospital(
        self,
        doctor_id: str,
        hospital_id: Optional[str],
        clinic_name: Optional[str] = None,
        clinic_city: Optional[str] = None,
    ) -> Optional[DoctorProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._set_doctor_hospital_sync, doctor_id, hospital_id, clinic_name, clinic_city
            )

    def _set_doctor_hospital_sync(
        self,
        doctor_id: str,
        hospital_id: Optional[str],
        clinic_name: Optional[str],
        clinic_city: Optional[str],
    ) -> Optional[DoctorProfile]:
        resolved = hospital_id
        if clinic_name and clinic_name.strip():
            created = self._create_hospital_sync(
                clinic_name.strip(),
                (clinic_city or "Clinic").strip() or "Clinic",
                ["General Medicine"],
            )
            resolved = created.id
        with self._connect() as conn:
            doc = conn.execute("SELECT id FROM doctors WHERE id = ?", (doctor_id,)).fetchone()
            if not doc:
                return None
            if resolved:
                exists = conn.execute("SELECT id FROM hospitals WHERE id = ?", (resolved,)).fetchone()
                if not exists:
                    raise ValueError("Hospital not found.")
            conn.execute(
                "UPDATE doctors SET hospital_id = ? WHERE id = ?",
                (resolved, doctor_id),
            )
            conn.commit()
        return self._get_doctor_sync(doctor_id)

    async def set_post_care_enabled(self, doctor_id: str, enabled: bool) -> Optional[DoctorProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(self._set_post_care_enabled_sync, doctor_id, enabled)

    def _set_post_care_enabled_sync(self, doctor_id: str, enabled: bool) -> Optional[DoctorProfile]:
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE doctors SET post_care_enabled = ? WHERE id = ?",
                (1 if enabled else 0, doctor_id),
            )
            conn.commit()
            if cur.rowcount == 0:
                return None
        return self._get_doctor_sync(doctor_id)

    async def record_password_reset(self, email: str) -> str:
        async with self._write_lock:
            return await asyncio.to_thread(self._record_password_reset_sync, email)

    def _record_password_reset_sync(self, email: str) -> str:
        code = f"{secrets.randbelow(1000000):06d}"
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO password_resets (id, email, created_at, reset_code, used) VALUES (?, ?, ?, ?, 0)",
                (str(uuid.uuid4()), email.strip().lower(), datetime.now(timezone.utc).isoformat(), code),
            )
            conn.commit()
        return code

    async def change_user_password(
        self, user_id: str, current_password: str, new_password: str
    ) -> bool:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._change_user_password_sync, user_id, current_password, new_password
            )

    def _change_user_password_sync(
        self, user_id: str, current_password: str, new_password: str
    ) -> bool:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, password_hash FROM users WHERE id = ?", (user_id,)
            ).fetchone()
            if not row:
                return False
            if not verify_password(current_password, row["password_hash"] or ""):
                raise PermissionError("Current password is incorrect.")
            conn.execute(
                "UPDATE users SET password_hash = ? WHERE id = ?",
                (hash_password(new_password), user_id),
            )
            conn.commit()
            return True

    async def reset_user_password(
        self, email: str, new_password: str, reset_code: Optional[str] = None
    ) -> bool:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._reset_user_password_sync, email, new_password, reset_code
            )

    def _reset_user_password_sync(
        self, email: str, new_password: str, reset_code: Optional[str] = None
    ) -> bool:
        clean_email = email.strip().lower()
        with self._connect() as conn:
            user = conn.execute(
                "SELECT id FROM users WHERE LOWER(email) = LOWER(?)", (clean_email,)
            ).fetchone()
            if not user:
                return False
            if not reset_code or not reset_code.strip():
                raise PermissionError("Invalid or expired reset code.")
            reset_row = conn.execute(
                """
                SELECT id, reset_code FROM password_resets
                WHERE LOWER(email) = LOWER(?) AND COALESCE(used, 0) = 0
                ORDER BY created_at DESC LIMIT 1
                """,
                (clean_email,),
            ).fetchone()
            if not reset_row or reset_row["reset_code"] != reset_code.strip():
                raise PermissionError("Invalid or expired reset code.")
            conn.execute(
                "UPDATE password_resets SET used = 1 WHERE id = ?",
                (reset_row["id"],),
            )
            conn.execute(
                "UPDATE users SET password_hash = ? WHERE id = ?",
                (hash_password(new_password), user["id"]),
            )
            conn.commit()
            return True

    async def update_doctor_profile(
        self,
        doctor_id: str,
        full_name: Optional[str] = None,
        phone: Optional[str] = None,
        specialization: Optional[str] = None,
        languages: Optional[List[str]] = None,
        communication_style: Optional[str] = None,
        senior_friendly: Optional[bool] = None,
        bio: Optional[str] = None,
        system_preferences: Optional[str] = None,
        doctor_types: Optional[List[str]] = None,
        skills: Optional[List[str]] = None,
        post_care_enabled: Optional[bool] = None,
        practice_start_year: Optional[int] = None,
        hospital_associations: Optional[List[HospitalAssociation]] = None,
    ) -> Optional[DoctorProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._update_doctor_profile_sync,
                doctor_id,
                full_name,
                phone,
                specialization,
                languages,
                communication_style,
                senior_friendly,
                bio,
                system_preferences,
                doctor_types,
                skills,
                post_care_enabled,
                practice_start_year,
                hospital_associations,
            )

    def _update_doctor_profile_sync(
        self,
        doctor_id: str,
        full_name: Optional[str],
        phone: Optional[str],
        specialization: Optional[str],
        languages: Optional[List[str]],
        communication_style: Optional[str],
        senior_friendly: Optional[bool],
        bio: Optional[str],
        system_preferences: Optional[str],
        doctor_types: Optional[List[str]],
        skills: Optional[List[str]],
        post_care_enabled: Optional[bool],
        practice_start_year: Optional[int] = None,
        hospital_associations: Optional[List[HospitalAssociation]] = None,
    ) -> Optional[DoctorProfile]:
        with self._connect() as conn:
            doc_row = conn.execute("SELECT * FROM doctors WHERE id = ?", (doctor_id,)).fetchone()
            user_row = conn.execute("SELECT * FROM users WHERE id = ?", (doctor_id,)).fetchone()
            if not doc_row or not user_row:
                return None

            if full_name is not None and full_name.strip():
                conn.execute(
                    "UPDATE users SET full_name = ? WHERE id = ?",
                    (full_name.strip(), doctor_id),
                )
            if phone is not None:
                conn.execute(
                    "UPDATE users SET phone = ? WHERE id = ?",
                    (encrypt_text(phone.strip() or None), doctor_id),
                )

            next_spec = (
                specialization.strip()
                if specialization is not None and specialization.strip()
                else doc_row["specialization"]
            )
            next_langs = (
                json.dumps([l.strip() for l in languages if l.strip()])
                if languages is not None
                else doc_row["languages"]
            )
            next_comm = (
                communication_style
                if communication_style is not None
                else doc_row["communication_style"]
            )
            next_senior = (
                (1 if senior_friendly else 0)
                if senior_friendly is not None
                else doc_row["senior_friendly"]
            )
            next_bio = bio if bio is not None else doc_row["bio"]
            next_prefs = (
                system_preferences
                if system_preferences is not None
                else doc_row["system_preferences"]
            )
            next_types = (
                json.dumps([t.strip() for t in doctor_types if t.strip()])
                if doctor_types is not None
                else doc_row["doctor_types"]
            )
            next_skills = (
                json.dumps([s.strip() for s in skills if s.strip()])
                if skills is not None
                else doc_row["skills"]
            )
            next_post_care = (
                (1 if post_care_enabled else 0)
                if post_care_enabled is not None
                else doc_row["post_care_enabled"]
            )
            next_start_year = (
                practice_start_year
                if practice_start_year is not None
                else doc_row["practice_start_year"]
            )
            next_assocs = (
                json.dumps([a.model_dump() for a in hospital_associations])
                if hospital_associations is not None
                else doc_row["hospital_associations"]
            )
            conn.execute(
                """
                UPDATE doctors
                SET specialization = ?, languages = ?, communication_style = ?, senior_friendly = ?,
                    bio = ?, system_preferences = ?, doctor_types = ?, skills = ?, post_care_enabled = ?,
                    practice_start_year = ?, hospital_associations = ?
                WHERE id = ?
                """,
                (
                    next_spec,
                    next_langs,
                    next_comm,
                    next_senior,
                    next_bio,
                    next_prefs,
                    next_types,
                    next_skills,
                    next_post_care,
                    next_start_year,
                    next_assocs,
                    doctor_id,
                ),
            )
            conn.commit()
        return self._get_doctor_sync(doctor_id)

    async def add_doctor_certificate(
        self,
        doctor_id: str,
        title: str,
        issuer: str,
        issued_year: Optional[str],
        filename: str,
        mime_type: str,
        data_url: str,
    ) -> Optional[DoctorProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._add_doctor_certificate_sync,
                doctor_id,
                title,
                issuer,
                issued_year,
                filename,
                mime_type,
                data_url,
            )

    def _add_doctor_certificate_sync(
        self,
        doctor_id: str,
        title: str,
        issuer: str,
        issued_year: Optional[str],
        filename: str,
        mime_type: str,
        data_url: str,
    ) -> Optional[DoctorProfile]:
        with self._connect() as conn:
            row = conn.execute("SELECT certificates FROM doctors WHERE id = ?", (doctor_id,)).fetchone()
            if not row:
                return None
            certs = [c.model_dump() for c in self._parse_certificates(row["certificates"])]
            certs.append(
                CertificateItem(
                    id=str(uuid.uuid4()),
                    title=title.strip(),
                    issuer=issuer.strip(),
                    issued_year=issued_year.strip() if issued_year else None,
                    filename=filename.strip(),
                    mime_type=mime_type.strip() or "application/pdf",
                    data_url=data_url,
                    uploaded_at=datetime.now(timezone.utc).isoformat(),
                ).model_dump()
            )
            conn.execute(
                "UPDATE doctors SET certificates = ? WHERE id = ?",
                (json.dumps(certs), doctor_id),
            )
            conn.commit()
        return self._get_doctor_sync(doctor_id)

    async def delete_doctor_certificate(
        self, doctor_id: str, cert_id: str
    ) -> Optional[DoctorProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._delete_doctor_certificate_sync, doctor_id, cert_id
            )

    def _delete_doctor_certificate_sync(
        self, doctor_id: str, cert_id: str
    ) -> Optional[DoctorProfile]:
        with self._connect() as conn:
            row = conn.execute("SELECT certificates FROM doctors WHERE id = ?", (doctor_id,)).fetchone()
            if not row:
                return None
            certs = [
                c.model_dump()
                for c in self._parse_certificates(row["certificates"])
                if c.id != cert_id
            ]
            conn.execute(
                "UPDATE doctors SET certificates = ? WHERE id = ?",
                (json.dumps(certs), doctor_id),
            )
            conn.commit()
        return self._get_doctor_sync(doctor_id)

    async def save_doctor_persona(
        self,
        doctor_id: str,
        persona: DoctorPersona,
        specialization: Optional[str] = None,
        doctor_types: Optional[List[str]] = None,
        skills: Optional[List[str]] = None,
        languages: Optional[List[str]] = None,
        practice_start_year: Optional[int] = None,
        hospital_associations: Optional[List[HospitalAssociation]] = None,
        system_preferences: Optional[str] = None,
        onboarding_completed: bool = True,
    ) -> Optional[DoctorProfile]:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._save_doctor_persona_sync,
                doctor_id,
                persona,
                specialization,
                doctor_types,
                skills,
                languages,
                practice_start_year,
                hospital_associations,
                system_preferences,
                onboarding_completed,
            )

    def _save_doctor_persona_sync(
        self,
        doctor_id: str,
        persona: DoctorPersona,
        specialization: Optional[str],
        doctor_types: Optional[List[str]],
        skills: Optional[List[str]],
        languages: Optional[List[str]],
        practice_start_year: Optional[int],
        hospital_associations: Optional[List[HospitalAssociation]],
        system_preferences: Optional[str],
        onboarding_completed: bool,
    ) -> Optional[DoctorProfile]:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT specialization, doctor_types, skills, languages,
                       practice_start_year, hospital_associations, system_preferences
                FROM doctors WHERE id = ?
                """,
                (doctor_id,),
            ).fetchone()
            if not row:
                return None
            next_spec = (
                specialization.strip()
                if specialization is not None and specialization.strip()
                else row["specialization"]
            )
            next_types = (
                json.dumps([t.strip() for t in doctor_types if t.strip()])
                if doctor_types is not None
                else row["doctor_types"]
            )
            next_skills = (
                json.dumps([s.strip() for s in skills if s.strip()])
                if skills is not None
                else row["skills"]
            )
            next_langs = (
                json.dumps([l.strip() for l in languages if l.strip()])
                if languages is not None
                else row["languages"]
            )
            next_start_year = (
                practice_start_year
                if practice_start_year is not None
                else row["practice_start_year"]
            )
            next_assocs = (
                json.dumps([a.model_dump() for a in hospital_associations])
                if hospital_associations is not None
                else row["hospital_associations"]
            )
            next_prefs = (
                system_preferences.strip()
                if system_preferences is not None and system_preferences.strip()
                else row["system_preferences"]
            )
            conn.execute(
                """
                UPDATE doctors
                SET persona_json = ?, onboarding_completed = ?, specialization = ?,
                    doctor_types = ?, skills = ?, languages = ?,
                    practice_start_year = ?, hospital_associations = ?, system_preferences = ?
                WHERE id = ?
                """,
                (
                    json.dumps(persona.model_dump(), ensure_ascii=False),
                    1 if onboarding_completed else 0,
                    next_spec,
                    next_types,
                    next_skills,
                    next_langs,
                    next_start_year,
                    next_assocs,
                    next_prefs,
                    doctor_id,
                ),
            )
            conn.commit()
        return self._get_doctor_sync(doctor_id)

    async def list_patient_allergies(self, patient_id: str) -> List[PatientAllergyItem]:
        return await asyncio.to_thread(self._list_patient_allergies_sync, patient_id)

    def _list_patient_allergies_sync(self, patient_id: str) -> List[PatientAllergyItem]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM patient_allergies WHERE patient_id = ? ORDER BY created_at DESC",
                (patient_id,),
            ).fetchall()
            return [
                PatientAllergyItem(
                    id=r["id"],
                    patient_id=r["patient_id"],
                    allergen=r["allergen"],
                    allergy_type=r["allergy_type"],
                    severity=r["severity"],
                    reaction=r["reaction"] or "",
                    created_at=r["created_at"],
                )
                for r in rows
            ]

    async def add_patient_allergy(
        self,
        patient_id: str,
        allergen: str,
        allergy_type: str,
        severity: str,
        reaction: str = "",
    ) -> PatientAllergyItem:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._add_patient_allergy_sync,
                patient_id,
                allergen,
                allergy_type,
                severity,
                reaction,
            )

    def _add_patient_allergy_sync(
        self,
        patient_id: str,
        allergen: str,
        allergy_type: str,
        severity: str,
        reaction: str,
    ) -> PatientAllergyItem:
        allergy_id = str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO patient_allergies (id, patient_id, allergen, allergy_type, severity, reaction, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    allergy_id,
                    patient_id,
                    allergen.strip(),
                    allergy_type,
                    severity,
                    reaction.strip(),
                    created_at,
                ),
            )
            conn.commit()
        return PatientAllergyItem(
            id=allergy_id,
            patient_id=patient_id,
            allergen=allergen.strip(),
            allergy_type=allergy_type,  # type: ignore[arg-type]
            severity=severity,  # type: ignore[arg-type]
            reaction=reaction.strip(),
            created_at=created_at,
        )

    async def delete_patient_allergy(self, patient_id: str, allergy_id: str) -> bool:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._delete_patient_allergy_sync, patient_id, allergy_id
            )

    def _delete_patient_allergy_sync(self, patient_id: str, allergy_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM patient_allergies WHERE id = ? AND patient_id = ?",
                (allergy_id, patient_id),
            )
            conn.commit()
            return cur.rowcount > 0

    @staticmethod
    def _row_to_report(row: sqlite3.Row) -> PatientReportRecord:
        ai_analysis: Optional[ReportAnalysis] = None
        if row["ai_analysis_json"]:
            try:
                parsed = json.loads(row["ai_analysis_json"])
                if isinstance(parsed, dict):
                    ai_analysis = ReportAnalysis(**parsed)
            except Exception:
                ai_analysis = None
        return PatientReportRecord(
            id=row["id"],
            patient_id=row["patient_id"],
            title=row["title"],
            category=row["category"],
            filename=row["filename"],
            mime_type=row["mime_type"],
            file_size=int(row["file_size"] or 0),
            extracted_text=decrypt_text(row["extracted_text"] or ""),
            file_data_url=decrypt_text(row["file_data_url"] or ""),
            ai_analysis=ai_analysis,
            uploaded_at=row["uploaded_at"],
        )

    async def list_patient_reports(self, patient_id: str) -> List[PatientReportRecord]:
        return await asyncio.to_thread(self._list_patient_reports_sync, patient_id)

    def _list_patient_reports_sync(self, patient_id: str) -> List[PatientReportRecord]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM patient_reports WHERE patient_id = ? ORDER BY uploaded_at DESC",
                (patient_id,),
            ).fetchall()
            return [self._row_to_report(r) for r in rows]

    async def get_patient_report(self, report_id: str) -> Optional[PatientReportRecord]:
        return await asyncio.to_thread(self._get_patient_report_sync, report_id)

    def _get_patient_report_sync(self, report_id: str) -> Optional[PatientReportRecord]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM patient_reports WHERE id = ?", (report_id,)
            ).fetchone()
            return self._row_to_report(row) if row else None

    async def add_patient_report(
        self,
        patient_id: str,
        title: str,
        category: str,
        filename: str,
        mime_type: str,
        file_size: int,
        extracted_text: str,
        file_data_url: str = "",
    ) -> PatientReportRecord:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._add_patient_report_sync,
                patient_id,
                title,
                category,
                filename,
                mime_type,
                file_size,
                extracted_text,
                file_data_url,
            )

    def _add_patient_report_sync(
        self,
        patient_id: str,
        title: str,
        category: str,
        filename: str,
        mime_type: str,
        file_size: int,
        extracted_text: str,
        file_data_url: str,
    ) -> PatientReportRecord:
        report_id = str(uuid.uuid4())
        uploaded_at = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO patient_reports (
                    id, patient_id, title, category, filename, mime_type,
                    file_size, extracted_text, file_data_url, ai_analysis_json, uploaded_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
                """,
                (
                    report_id,
                    patient_id,
                    title.strip(),
                    category,
                    filename.strip(),
                    mime_type.strip() or "text/plain",
                    int(file_size),
                    encrypt_text(extracted_text),
                    encrypt_text(file_data_url),
                    uploaded_at,
                ),
            )
            conn.commit()
            row = conn.execute(
                "SELECT * FROM patient_reports WHERE id = ?", (report_id,)
            ).fetchone()
            return self._row_to_report(row)

    async def save_report_analysis(
        self, report_id: str, analysis: ReportAnalysis
    ) -> Optional[PatientReportRecord]:
        async with self._write_lock:
            return await asyncio.to_thread(self._save_report_analysis_sync, report_id, analysis)

    def _save_report_analysis_sync(
        self, report_id: str, analysis: ReportAnalysis
    ) -> Optional[PatientReportRecord]:
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE patient_reports SET ai_analysis_json = ? WHERE id = ?",
                (json.dumps(analysis.model_dump(), ensure_ascii=False), report_id),
            )
            conn.commit()
            if cur.rowcount == 0:
                return None
            row = conn.execute(
                "SELECT * FROM patient_reports WHERE id = ?", (report_id,)
            ).fetchone()
            return self._row_to_report(row) if row else None

    async def delete_patient_report(self, patient_id: str, report_id: str) -> bool:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._delete_patient_report_sync, patient_id, report_id
            )

    def _delete_patient_report_sync(self, patient_id: str, report_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM patient_reports WHERE id = ? AND patient_id = ?",
                (report_id, patient_id),
            )
            conn.commit()
            return cur.rowcount > 0

    @staticmethod
    def _row_to_connection(row: sqlite3.Row) -> PatientDoctorConnection:
        return PatientDoctorConnection(
            id=row["id"],
            patient_id=row["patient_id"],
            doctor_id=row["doctor_id"],
            doctor_name=row["doctor_name"] or "",
            doctor_specialization=row["doctor_specialization"] or "",
            hospital_name=row["hospital_name"] or "",
            status=row["status"],
            initiated_by=row["initiated_by"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    async def list_patient_connections(self, patient_id: str) -> List[PatientDoctorConnection]:
        return await asyncio.to_thread(self._list_patient_connections_sync, patient_id)

    def _list_patient_connections_sync(self, patient_id: str) -> List[PatientDoctorConnection]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT c.*,
                       COALESCE(du.full_name, '') AS doctor_name,
                       COALESCE(d.specialization, '') AS doctor_specialization,
                       COALESCE(h.name, '') AS hospital_name
                FROM patient_doctor_connections c
                LEFT JOIN users du ON du.id = c.doctor_id
                LEFT JOIN doctors d ON d.id = c.doctor_id
                LEFT JOIN hospitals h ON h.id = d.hospital_id
                WHERE c.patient_id = ?
                ORDER BY c.updated_at DESC
                """,
                (patient_id,),
            ).fetchall()
            return [self._row_to_connection(r) for r in rows]

    async def list_doctor_connections(self, doctor_id: str) -> List[PatientDoctorConnection]:
        return await asyncio.to_thread(self._list_doctor_connections_sync, doctor_id)

    def _list_doctor_connections_sync(self, doctor_id: str) -> List[PatientDoctorConnection]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT c.*,
                       COALESCE(du.full_name, '') AS doctor_name,
                       COALESCE(d.specialization, '') AS doctor_specialization,
                       COALESCE(h.name, '') AS hospital_name
                FROM patient_doctor_connections c
                LEFT JOIN users du ON du.id = c.doctor_id
                LEFT JOIN doctors d ON d.id = c.doctor_id
                LEFT JOIN hospitals h ON h.id = d.hospital_id
                WHERE c.doctor_id = ?
                ORDER BY c.updated_at DESC
                """,
                (doctor_id,),
            ).fetchall()
            return [self._row_to_connection(r) for r in rows]

    async def upsert_patient_doctor_connection(
        self,
        patient_id: str,
        doctor_id: str,
        status: str,
        initiated_by: str,
    ) -> PatientDoctorConnection:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._upsert_patient_doctor_connection_sync,
                patient_id,
                doctor_id,
                status,
                initiated_by,
            )

    def _upsert_patient_doctor_connection_sync(
        self,
        patient_id: str,
        doctor_id: str,
        status: str,
        initiated_by: str,
    ) -> PatientDoctorConnection:
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM patient_doctor_connections WHERE patient_id = ? AND doctor_id = ?",
                (patient_id, doctor_id),
            ).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE patient_doctor_connections
                    SET status = ?, initiated_by = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (status, initiated_by, now, existing["id"]),
                )
                conn_id = existing["id"]
            else:
                conn_id = str(uuid.uuid4())
                conn.execute(
                    """
                    INSERT INTO patient_doctor_connections (id, patient_id, doctor_id, status, initiated_by, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (conn_id, patient_id, doctor_id, status, initiated_by, now, now),
                )
            conn.commit()
            row = conn.execute(
                """
                SELECT c.*,
                       COALESCE(du.full_name, '') AS doctor_name,
                       COALESCE(d.specialization, '') AS doctor_specialization,
                       COALESCE(h.name, '') AS hospital_name
                FROM patient_doctor_connections c
                LEFT JOIN users du ON du.id = c.doctor_id
                LEFT JOIN doctors d ON d.id = c.doctor_id
                LEFT JOIN hospitals h ON h.id = d.hospital_id
                WHERE c.id = ?
                """,
                (conn_id,),
            ).fetchone()
            return self._row_to_connection(row)

    async def is_doctor_connected(self, patient_id: str, doctor_id: str) -> bool:
        return await asyncio.to_thread(self._is_doctor_connected_sync, patient_id, doctor_id)

    def _is_doctor_connected_sync(self, patient_id: str, doctor_id: str) -> bool:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT status FROM patient_doctor_connections WHERE patient_id = ? AND doctor_id = ?",
                (patient_id, doctor_id),
            ).fetchone()
            return bool(row and row["status"] == "connected")

    @staticmethod
    def _row_to_review(row: sqlite3.Row) -> ReviewRecord:
        return ReviewRecord(
            id=row["id"],
            target_type=row["target_type"],
            target_id=row["target_id"],
            patient_id=row["patient_id"],
            patient_name=row["patient_name"] or "Patient",
            rating=int(row["rating"]),
            comment=row["comment"] or "",
            verified_visit=bool(row["verified_visit"]),
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    async def list_reviews(self, target_type: str, target_id: str) -> List[ReviewRecord]:
        return await asyncio.to_thread(self._list_reviews_sync, target_type, target_id)

    def _list_reviews_sync(self, target_type: str, target_id: str) -> List[ReviewRecord]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT r.*, COALESCE(u.full_name, 'Patient') AS patient_name
                FROM reviews r
                LEFT JOIN users u ON u.id = r.patient_id
                WHERE r.target_type = ? AND r.target_id = ?
                ORDER BY r.updated_at DESC
                """,
                (target_type, target_id),
            ).fetchall()
            return [self._row_to_review(r) for r in rows]

    async def upsert_review(
        self,
        target_type: str,
        target_id: str,
        patient_id: str,
        rating: int,
        comment: str = "",
    ) -> ReviewRecord:
        async with self._write_lock:
            return await asyncio.to_thread(
                self._upsert_review_sync, target_type, target_id, patient_id, rating, comment
            )

    def _upsert_review_sync(
        self,
        target_type: str,
        target_id: str,
        patient_id: str,
        rating: int,
        comment: str,
    ) -> ReviewRecord:
        now = datetime.now(timezone.utc).isoformat()
        clean_comment = (comment or "").strip()
        with self._connect() as conn:
            if target_type == "doctor":
                has_appt = conn.execute(
                    "SELECT 1 FROM appointments WHERE patient_id = ? AND doctor_id = ? LIMIT 1",
                    (patient_id, target_id),
                ).fetchone()
                has_ledger = conn.execute(
                    "SELECT 1 FROM ledger_entries WHERE patient_id = ? AND doctor_id = ? LIMIT 1",
                    (patient_id, target_id),
                ).fetchone()
                verified = bool(has_appt or has_ledger)
            else:
                has_hosp_appt = conn.execute(
                    """
                    SELECT 1 FROM appointments a
                    LEFT JOIN doctors d ON d.id = a.doctor_id
                    WHERE a.patient_id = ? AND (a.hospital_id = ? OR d.hospital_id = ?)
                    LIMIT 1
                    """,
                    (patient_id, target_id, target_id),
                ).fetchone()
                verified = bool(has_hosp_appt)

            existing = conn.execute(
                "SELECT id, created_at FROM reviews WHERE target_type = ? AND target_id = ? AND patient_id = ?",
                (target_type, target_id, patient_id),
            ).fetchone()
            if existing:
                review_id = existing["id"]
                conn.execute(
                    """
                    UPDATE reviews
                    SET rating = ?, comment = ?, verified_visit = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (rating, clean_comment, 1 if verified else 0, now, review_id),
                )
            else:
                review_id = str(uuid.uuid4())
                conn.execute(
                    """
                    INSERT INTO reviews (id, target_type, target_id, patient_id, rating, comment, verified_visit, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        review_id,
                        target_type,
                        target_id,
                        patient_id,
                        rating,
                        clean_comment,
                        1 if verified else 0,
                        now,
                        now,
                    ),
                )
            conn.commit()
            row = conn.execute(
                """
                SELECT r.*, COALESCE(u.full_name, 'Patient') AS patient_name
                FROM reviews r
                LEFT JOIN users u ON u.id = r.patient_id
                WHERE r.id = ?
                """,
                (review_id,),
            ).fetchone()
            return self._row_to_review(row)

    async def delete_review(self, review_id: str, patient_id: str) -> bool:
        async with self._write_lock:
            return await asyncio.to_thread(self._delete_review_sync, review_id, patient_id)

    def _delete_review_sync(self, review_id: str, patient_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM reviews WHERE id = ? AND patient_id = ?",
                (review_id, patient_id),
            )
            conn.commit()
            return cur.rowcount > 0
