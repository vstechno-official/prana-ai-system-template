from datetime import datetime, timezone
import json
import re
import secrets
from typing import Any, Dict, List, Optional
import uuid

import httpx

from app.db.base import LedgerRepository
from app.db.seed_data import DEMO_DEFAULT_PASSWORD, SEED_HOSPITALS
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
from app.services.encryption import decrypt_text, encrypt_text
from app.services.ledger_crypto import GENESIS_HASH, compute_entry_hash


class SupabaseRepository(LedgerRepository):
    storage_mode = "supabase"

    def __init__(self, supabase_url: str, supabase_key: str) -> None:
        self.base_url = supabase_url.rstrip("/") + "/rest/v1"
        self.headers = {
            "apikey": supabase_key,
            "Authorization": f"Bearer {supabase_key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }

    async def initialize(self) -> None:
        return None

    async def _request(
        self,
        method: str,
        path: str,
        params: Optional[Dict[str, str]] = None,
        json_body: Optional[Any] = None,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> httpx.Response:
        headers = {**self.headers, **(extra_headers or {})}
        async with httpx.AsyncClient(timeout=20.0) as client:
            return await client.request(
                method,
                f"{self.base_url}/{path}",
                headers=headers,
                params=params,
                json=json_body,
            )

    @staticmethod
    def _slugify(name: str) -> str:
        slug = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")
        return slug or "hospital"

    async def _unique_slug(self, name: str, own_id: str = "") -> str:
        base = self._slugify(name)
        reserved = {"patient", "doctor", "about", "hospital"}
        slug = base if base not in reserved else f"{base}-site"
        n = 2
        while True:
            resp = await self._request(
                "GET",
                "hospitals",
                params={"select": "id", "slug": f"eq.{slug}", "limit": "1"},
            )
            resp.raise_for_status()
            rows = resp.json()
            if not rows or rows[0]["id"] == own_id:
                return slug
            slug = f"{base}-{n}"
            n += 1

    @staticmethod
    def _parse_list(raw: Any) -> List[Any]:
        if isinstance(raw, list):
            return raw
        if isinstance(raw, str) and raw.strip():
            try:
                parsed = json.loads(raw)
                return parsed if isinstance(parsed, list) else []
            except json.JSONDecodeError:
                return []
        return []

    @classmethod
    def _parse_certificates(cls, raw: Any) -> List[CertificateItem]:
        items: List[CertificateItem] = []
        for entry in cls._parse_list(raw):
            if isinstance(entry, dict):
                try:
                    items.append(CertificateItem(**entry))
                except Exception:
                    continue
        return items

    @classmethod
    def _parse_associations(cls, raw: Any) -> List[HospitalAssociation]:
        items: List[HospitalAssociation] = []
        for entry in cls._parse_list(raw):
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
        return max(0, datetime.now(timezone.utc).year - int(practice_start_year))

    @classmethod
    def _row_to_hospital(cls, row: Dict[str, Any]) -> HospitalProfile:
        raw_payments = cls._parse_list(row.get("payment_options"))
        payment_options = [str(x) for x in raw_payments] if raw_payments else ["UPI", "Card", "Cash at Desk"]
        share_pct = float(row.get("hospital_share_pct") if row.get("hospital_share_pct") is not None else 20.0)
        return HospitalProfile(
            id=row["id"],
            name=row["name"],
            city=row["city"],
            departments=[str(x) for x in cls._parse_list(row.get("departments"))],
            doctor_types=[str(x) for x in cls._parse_list(row.get("doctor_types"))],
            skills=[str(x) for x in cls._parse_list(row.get("skills"))],
            certificates=cls._parse_certificates(row.get("certificates")),
            slug=row.get("slug") or "",
            address=row.get("address") or "",
            logo_url=row.get("logo_url") or "",
            registration_fee=row.get("registration_fee") or "",
            consultation_fee=row.get("consultation_fee") or "",
            hospital_share_pct=share_pct,
            payment_options=payment_options,
            upi_id=row.get("upi_id") or "",
            custom_html=row.get("custom_html") or "",
            use_custom_html=bool(row.get("use_custom_html", False)),
            notices=[str(x) for x in cls._parse_list(row.get("notices"))],
        )

    @staticmethod
    def _row_to_user(row: Dict[str, Any]) -> UserProfile:
        w_unit = row.get("weight_unit") if row.get("weight_unit") in ("kg", "lbs") else "kg"
        h_unit = row.get("height_unit") if row.get("height_unit") in ("cm", "ft") else "cm"
        return UserProfile(
            id=row["id"],
            role=row["role"],
            full_name=row["full_name"],
            phone=decrypt_text(row.get("phone")),
            email=row["email"],
            created_at=row["created_at"],
            age=row.get("age"),
            gender=row.get("gender"),
            weight_value=row.get("weight_value"),
            weight_unit=w_unit,  # type: ignore[arg-type]
            height_value=row.get("height_value"),
            height_unit=h_unit,  # type: ignore[arg-type]
            is_senior=bool(row.get("is_senior", False)),
            location=decrypt_text(row.get("location")),
            preferred_hospital_id=row.get("preferred_hospital_id"),
        )

    @classmethod
    def _row_to_doctor(cls, row: Dict[str, Any]) -> DoctorProfile:
        user = row.get("users") or {}
        hosp = row.get("hospitals") or {}
        persona: Optional[DoctorPersona] = None
        persona_raw = row.get("persona_json")
        if persona_raw:
            try:
                p_obj = json.loads(persona_raw) if isinstance(persona_raw, str) else persona_raw
                if isinstance(p_obj, dict):
                    persona = DoctorPersona(**p_obj)
            except Exception:
                persona = None
        start_year = row.get("practice_start_year")
        parsed_start = int(start_year) if start_year is not None else None
        return DoctorProfile(
            id=row["id"],
            full_name=user.get("full_name", ""),
            email=user.get("email", ""),
            phone=decrypt_text(user.get("phone")),
            hospital_id=row.get("hospital_id"),
            hospital_name=hosp.get("name", ""),
            hospital_city=hosp.get("city", ""),
            specialization=row["specialization"],
            doctor_types=[str(x) for x in cls._parse_list(row.get("doctor_types"))],
            skills=[str(x) for x in cls._parse_list(row.get("skills"))],
            certificates=cls._parse_certificates(row.get("certificates")),
            persona=persona,
            onboarding_completed=bool(row.get("onboarding_completed", False)),
            languages=[str(x) for x in cls._parse_list(row.get("languages"))],
            communication_style=row.get("communication_style", ""),
            senior_friendly=bool(row.get("senior_friendly", True)),
            bio=row.get("bio", ""),
            system_preferences=row.get("system_preferences", ""),
            post_care_enabled=bool(row.get("post_care_enabled", True)),
            practice_start_year=parsed_start,
            experience_years=cls._compute_experience_years(parsed_start),
            hospital_associations=cls._parse_associations(row.get("hospital_associations")),
        )

    async def _review_stats_map(self, target_type: str) -> Dict[str, tuple]:
        resp = await self._request(
            "GET",
            "reviews",
            params={"select": "target_id,rating", "target_type": f"eq.{target_type}"},
        )
        if resp.status_code >= 400:
            return {}
        buckets: Dict[str, List[int]] = {}
        for r in resp.json():
            tid = r.get("target_id")
            rating = r.get("rating")
            if tid and isinstance(rating, (int, float)):
                buckets.setdefault(str(tid), []).append(int(rating))
        return {
            tid: (round(sum(vals) / len(vals), 2), len(vals))
            for tid, vals in buckets.items()
            if vals
        }

    async def list_hospitals(self) -> List[HospitalProfile]:
        resp = await self._request("GET", "hospitals", params={"select": "*", "order": "name.asc"})
        resp.raise_for_status()
        stats = await self._review_stats_map("hospital")
        items: List[HospitalProfile] = []
        for row in resp.json():
            hosp = self._row_to_hospital(row)
            if hosp.id in stats:
                hosp.average_rating, hosp.review_count = stats[hosp.id]
            items.append(hosp)
        return items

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
        clean_name = name.strip()
        clean_city = city.strip()
        clean_depts = [d.strip() for d in departments if d.strip()] or ["General Medicine"]
        clean_types = [t.strip() for t in (doctor_types or []) if t.strip()]
        clean_skills = [s.strip() for s in (skills or []) if s.strip()]
        resolved_pin = (pin or "").strip() or DEMO_DEFAULT_PASSWORD
        resolved_addr = address.strip() or f"{clean_name}, {clean_city}"

        existing = await self._request(
            "GET", "hospitals", params={"select": "id", "name": f"ilike.{clean_name}", "limit": "1"}
        )
        existing.raise_for_status()
        if existing.json():
            raise ValueError("A hospital with this name is already registered.")
        hosp_id = str(uuid.uuid4())
        slug = await self._unique_slug(clean_name)
        resp = await self._request(
            "POST",
            "hospitals",
            json_body={
                "id": hosp_id,
                "name": clean_name,
                "city": clean_city,
                "departments": clean_depts,
                "doctor_types": clean_types,
                "skills": clean_skills,
                "certificates": [],
                "slug": slug,
                "address": resolved_addr,
                "registration_fee": registration_fee.strip(),
                "notices": [],
                "edit_password_hash": hash_password(resolved_pin),
            },
        )
        resp.raise_for_status()
        return self._row_to_hospital(resp.json()[0])

    async def get_hospital_by_slug(self, slug: str) -> Optional[HospitalProfile]:
        resp = await self._request(
            "GET",
            "hospitals",
            params={"select": "*", "slug": f"eq.{slug.strip().lower()}", "limit": "1"},
        )
        resp.raise_for_status()
        rows = resp.json()
        if not rows:
            return None
        hosp = self._row_to_hospital(rows[0])
        stats = await self._review_stats_map("hospital")
        if hosp.id in stats:
            hosp.average_rating, hosp.review_count = stats[hosp.id]
        return hosp

    async def _get_hospital_row(self, hospital_id: str) -> Optional[Dict[str, Any]]:
        resp = await self._request(
            "GET",
            "hospitals",
            params={"select": "*", "id": f"eq.{hospital_id}", "limit": "1"},
        )
        resp.raise_for_status()
        rows = resp.json()
        return rows[0] if rows else None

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
        current = await self._get_hospital_row(hospital_id)
        if not current:
            if not verify_password(pin, hash_password(DEMO_DEFAULT_PASSWORD)):
                raise PermissionError("Wrong hospital pin.")
            return None
        stored_hash = current.get("edit_password_hash") or ""
        if stored_hash:
            if not verify_password(pin, stored_hash):
                raise PermissionError("Wrong hospital pin.")
        elif pin != DEMO_DEFAULT_PASSWORD:
            raise PermissionError("Wrong hospital pin.")

        next_name = (name or current["name"]).strip()
        slug = current.get("slug") or await self._unique_slug(next_name, hospital_id)
        if name and name.strip() and name.strip() != current["name"]:
            slug = await self._unique_slug(next_name, hospital_id)

        patch: Dict[str, Any] = {
            "name": next_name,
            "city": (city if city is not None else current["city"]).strip(),
            "address": address if address is not None else (current.get("address") or ""),
            "logo_url": logo_url if logo_url is not None else (current.get("logo_url") or ""),
            "registration_fee": (
                registration_fee
                if registration_fee is not None
                else (current.get("registration_fee") or "")
            ),
            "notices": notices if notices is not None else self._parse_list(current.get("notices")),
            "departments": (
                departments
                if departments is not None
                else self._parse_list(current.get("departments"))
            ),
            "doctor_types": (
                [t.strip() for t in doctor_types if t.strip()]
                if doctor_types is not None
                else self._parse_list(current.get("doctor_types"))
            ),
            "skills": (
                [s.strip() for s in skills if s.strip()]
                if skills is not None
                else self._parse_list(current.get("skills"))
            ),
            "slug": slug,
        }
        if "consultation_fee" in current:
            patch["consultation_fee"] = (
                consultation_fee if consultation_fee is not None else (current.get("consultation_fee") or "")
            )
        if "hospital_share_pct" in current:
            patch["hospital_share_pct"] = (
                float(hospital_share_pct)
                if hospital_share_pct is not None
                else float(current.get("hospital_share_pct") or 20.0)
            )
        if "payment_options" in current:
            patch["payment_options"] = (
                [p.strip() for p in payment_options if p.strip()]
                if payment_options is not None
                else self._parse_list(current.get("payment_options"))
            )
        if "upi_id" in current:
            patch["upi_id"] = upi_id if upi_id is not None else (current.get("upi_id") or "")
        if "custom_html" in current:
            patch["custom_html"] = custom_html if custom_html is not None else (current.get("custom_html") or "")
        if "use_custom_html" in current:
            patch["use_custom_html"] = (
                use_custom_html if use_custom_html is not None else bool(current.get("use_custom_html", False))
            )
        resp = await self._request(
            "PATCH",
            "hospitals",
            params={"id": f"eq.{hospital_id}"},
            json_body=patch,
        )
        resp.raise_for_status()
        rows = resp.json()
        return self._row_to_hospital(rows[0]) if rows else self._row_to_hospital({**current, **patch})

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
        current = await self._get_hospital_row(hospital_id)
        if not current:
            return None
        stored_hash = current.get("edit_password_hash") or ""
        if stored_hash and not verify_password(pin, stored_hash):
            raise PermissionError("Wrong hospital pin.")
        if not stored_hash and pin != DEMO_DEFAULT_PASSWORD:
            raise PermissionError("Wrong hospital pin.")

        certs = [c.model_dump() for c in self._parse_certificates(current.get("certificates"))]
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
        resp = await self._request(
            "PATCH",
            "hospitals",
            params={"id": f"eq.{hospital_id}"},
            json_body={"certificates": certs},
        )
        resp.raise_for_status()
        rows = resp.json()
        return self._row_to_hospital(rows[0]) if rows else None

    async def delete_hospital_certificate(
        self, hospital_id: str, cert_id: str, pin: str
    ) -> Optional[HospitalProfile]:
        current = await self._get_hospital_row(hospital_id)
        if not current:
            return None
        stored_hash = current.get("edit_password_hash") or ""
        if stored_hash and not verify_password(pin, stored_hash):
            raise PermissionError("Wrong hospital pin.")
        if not stored_hash and pin != DEMO_DEFAULT_PASSWORD:
            raise PermissionError("Wrong hospital pin.")

        certs = [
            c.model_dump()
            for c in self._parse_certificates(current.get("certificates"))
            if c.id != cert_id
        ]
        resp = await self._request(
            "PATCH",
            "hospitals",
            params={"id": f"eq.{hospital_id}"},
            json_body={"certificates": certs},
        )
        resp.raise_for_status()
        rows = resp.json()
        return self._row_to_hospital(rows[0]) if rows else None

    async def change_hospital_password(
        self, hospital_id: str, current_pin: str, new_pin: str
    ) -> bool:
        current = await self._get_hospital_row(hospital_id)
        if not current:
            return False
        stored_hash = current.get("edit_password_hash") or ""
        if stored_hash:
            if not verify_password(current_pin, stored_hash):
                raise PermissionError("Current hospital PIN is incorrect.")
        elif current_pin != DEMO_DEFAULT_PASSWORD:
            raise PermissionError("Current hospital PIN is incorrect.")
        resp = await self._request(
            "PATCH",
            "hospitals",
            params={"id": f"eq.{hospital_id}"},
            json_body={"edit_password_hash": hash_password(new_pin)},
        )
        resp.raise_for_status()
        return True

    async def hospital_stats(self, hospital_id: str) -> Dict[str, int]:
        doctors = await self.list_doctors(hospital_id=hospital_id)
        doc_ids = {d.id for d in doctors}
        appts = await self.list_appointments()
        hosp_appts = [a for a in appts if a.hospital_id == hospital_id or a.doctor_id in doc_ids]
        interactions = 0
        if doc_ids:
            in_list = ",".join(doc_ids)
            resp = await self._request(
                "GET",
                "ledger_entries",
                params={"select": "entry_id", "doctor_id": f"in.({in_list})"},
            )
            resp.raise_for_status()
            interactions = len(resp.json())
        return {
            "appointments": len(hosp_appts),
            "interactions": interactions,
            "doctors": len(doctors),
        }

    async def hospital_board(self, hospital_id: str) -> Dict[str, Any]:
        doctors = await self.list_doctors(hospital_id=hospital_id)
        doc_ids = {d.id for d in doctors}
        all_appts = await self.list_appointments()
        appointments = [
            a for a in all_appts if a.hospital_id == hospital_id or a.doctor_id in doc_ids
        ]
        appt_patient_ids = {a.patient_id for a in appointments}
        all_patients = await self.list_users(role="Patient")
        patients = [
            p
            for p in all_patients
            if p.preferred_hospital_id == hospital_id or p.id in appt_patient_ids
        ]
        patients.sort(key=lambda u: u.full_name.lower())
        return {
            "appointments": appointments,
            "patients": patients,
        }

    async def list_users(self, role: Optional[str] = None) -> List[UserProfile]:
        params = {
            "select": "id,role,full_name,phone,email,created_at,age,gender,weight_value,weight_unit,height_value,height_unit,is_senior,location,preferred_hospital_id",
            "order": "created_at.asc",
        }
        if role:
            params["role"] = f"eq.{role}"
        resp = await self._request("GET", "users", params=params)
        resp.raise_for_status()
        return [self._row_to_user(row) for row in resp.json()]

    async def get_user(self, user_id: str) -> Optional[UserProfile]:
        resp = await self._request(
            "GET",
            "users",
            params={
                "select": "id,role,full_name,phone,email,created_at,age,gender,weight_value,weight_unit,height_value,height_unit,is_senior,location,preferred_hospital_id",
                "id": f"eq.{user_id}",
                "limit": "1",
            },
        )
        resp.raise_for_status()
        rows = resp.json()
        return self._row_to_user(rows[0]) if rows else None

    async def get_user_by_email(self, email: str) -> Optional[UserProfile]:
        resp = await self._request(
            "GET",
            "users",
            params={
                "select": "id,role,full_name,phone,email,created_at,age,gender,weight_value,weight_unit,height_value,height_unit,is_senior,location,preferred_hospital_id",
                "email": f"ilike.{email.strip()}",
                "limit": "1",
            },
        )
        resp.raise_for_status()
        rows = resp.json()
        return self._row_to_user(rows[0]) if rows else None

    async def authenticate_user(
        self, identifier: str, password: str, role: Optional[str] = None
    ) -> Optional[UserProfile]:
        ident = (identifier or "").strip()
        if not ident:
            return None
        row = None
        if "@" in ident:
            params: Dict[str, str] = {"select": "*", "email": f"ilike.{ident}", "limit": "1"}
            if role:
                params["role"] = f"eq.{role}"
            resp = await self._request("GET", "users", params=params)
            resp.raise_for_status()
            rows = resp.json()
            row = rows[0] if rows else None
        else:
            params = {"select": "*"}
            if role:
                params["role"] = f"eq.{role}"
            resp = await self._request("GET", "users", params=params)
            resp.raise_for_status()
            ident_digits = re.sub(r"\D", "", ident)
            for cand in resp.json():
                cand_phone = (decrypt_text(cand.get("phone")) or "").strip()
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
        if not verify_password(password, row.get("password_hash", "")):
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
        clean_email = email.strip().lower()
        existing = await self.get_user_by_email(clean_email)
        if existing:
            raise ValueError("An account with this email already exists.")

        user_id = str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        resolved_senior = bool(is_senior or (age is not None and age >= 60))
        resolved_pref_hosp = (
            preferred_hospital_id.strip()
            if preferred_hospital_id and preferred_hospital_id.strip()
            else None
        )
        payload = {
            "id": user_id,
            "role": role,
            "full_name": full_name,
            "phone": encrypt_text(phone),
            "email": clean_email,
            "password_hash": hash_password(password),
            "created_at": created_at,
            "age": age,
            "gender": gender,
            "is_senior": resolved_senior,
            "preferred_hospital_id": resolved_pref_hosp,
        }
        resp = await self._request("POST", "users", json_body=payload)
        resp.raise_for_status()
        created = self._row_to_user(resp.json()[0])
        if role == "Doctor":
            chosen_hospital = hospital_id or SEED_HOSPITALS[0]["id"]
            resolved_spec = (specialization or "").strip() or "General Medicine"
            initial_assocs: List[Dict[str, Any]] = []
            if chosen_hospital:
                h_row = await self._get_hospital_row(chosen_hospital)
                if h_row:
                    initial_assocs.append(
                        HospitalAssociation(
                            hospital_id=h_row["id"],
                            hospital_name=h_row.get("name", ""),
                            city=h_row.get("city", ""),
                            role="Consultant",
                            start_year=datetime.now(timezone.utc).year,
                            end_year=None,
                            is_current=True,
                        ).model_dump()
                    )
            doc_payload = {
                "id": user_id,
                "hospital_id": chosen_hospital,
                "specialization": resolved_spec,
                "doctor_types": [t.strip() for t in (doctor_types or []) if t.strip()],
                "skills": [s.strip() for s in (skills or []) if s.strip()],
                "certificates": [],
                "persona_json": None,
                "onboarding_completed": False,
                "languages": languages or ["English"],
                "communication_style": communication_style or "",
                "senior_friendly": senior_friendly,
                "bio": bio or f"{resolved_spec} consultant at Prana network.",
                "system_preferences": system_preferences or "Provide a concise, high-density structured clinical brief.",
                "practice_start_year": None,
                "hospital_associations": initial_assocs,
            }
            d_resp = await self._request("POST", "doctors", json_body=doc_payload)
            d_resp.raise_for_status()
        return created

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
        existing = await self.get_user(user_id)
        if not existing:
            return None
        next_age = age if age is not None else existing.age
        next_senior = (
            is_senior
            if is_senior is not None
            else (True if next_age is not None and next_age >= 60 else existing.is_senior)
        )
        patch = {
            "full_name": full_name.strip() if full_name and full_name.strip() else existing.full_name,
            "phone": encrypt_text(phone.strip() if phone is not None else existing.phone),
            "age": next_age,
            "gender": gender.strip() if gender is not None else existing.gender,
            "weight_value": weight_value if weight_value is not None else existing.weight_value,
            "weight_unit": weight_unit if weight_unit in ("kg", "lbs") else existing.weight_unit,
            "height_value": height_value if height_value is not None else existing.height_value,
            "height_unit": height_unit if height_unit in ("cm", "ft") else existing.height_unit,
            "is_senior": next_senior,
            "location": encrypt_text(location.strip() if location is not None else existing.location),
            "preferred_hospital_id": (
                (preferred_hospital_id.strip() or None)
                if preferred_hospital_id is not None
                else existing.preferred_hospital_id
            ),
        }
        resp = await self._request("PATCH", "users", params={"id": f"eq.{user_id}"}, json_body=patch)
        resp.raise_for_status()
        rows = resp.json()
        return self._row_to_user(rows[0]) if rows else await self.get_user(user_id)

    async def change_user_password(
        self, user_id: str, current_password: str, new_password: str
    ) -> bool:
        resp = await self._request(
            "GET",
            "users",
            params={"select": "id,password_hash", "id": f"eq.{user_id}", "limit": "1"},
        )
        resp.raise_for_status()
        rows = resp.json()
        if not rows:
            return False
        if not verify_password(current_password, rows[0].get("password_hash") or ""):
            raise PermissionError("Current password is incorrect.")
        upd = await self._request(
            "PATCH",
            "users",
            params={"id": f"eq.{user_id}"},
            json_body={"password_hash": hash_password(new_password)},
        )
        upd.raise_for_status()
        return True

    async def record_password_reset(self, email: str) -> str:
        code = f"{secrets.randbelow(1000000):06d}"
        resp = await self._request(
            "POST",
            "password_resets",
            json_body={
                "id": str(uuid.uuid4()),
                "email": email.strip().lower(),
                "reset_code": code,
                "used": False,
                "created_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        resp.raise_for_status()
        return code

    async def reset_user_password(
        self, email: str, new_password: str, reset_code: Optional[str] = None
    ) -> bool:
        clean_email = email.strip().lower()
        user = await self.get_user_by_email(clean_email)
        if not user:
            return False
        if not reset_code or not reset_code.strip():
            raise PermissionError("Invalid or expired reset code.")
        r_resp = await self._request(
            "GET",
            "password_resets",
            params={
                "select": "id,reset_code",
                "email": f"ilike.{clean_email}",
                "used": "eq.false",
                "order": "created_at.desc",
                "limit": "1",
            },
        )
        r_resp.raise_for_status()
        r_rows = r_resp.json()
        if not r_rows or r_rows[0].get("reset_code") != reset_code.strip():
            raise PermissionError("Invalid or expired reset code.")
        mark = await self._request(
            "PATCH",
            "password_resets",
            params={"id": f"eq.{r_rows[0]['id']}"},
            json_body={"used": True},
        )
        mark.raise_for_status()
        upd = await self._request(
            "PATCH",
            "users",
            params={"id": f"eq.{user.id}"},
            json_body={"password_hash": hash_password(new_password)},
        )
        upd.raise_for_status()
        return True

    async def list_doctors(self, hospital_id: Optional[str] = None) -> List[DoctorProfile]:
        params = {
            "select": "id,hospital_id,specialization,doctor_types,skills,certificates,persona_json,onboarding_completed,languages,communication_style,senior_friendly,bio,system_preferences,post_care_enabled,practice_start_year,hospital_associations,users!inner(full_name,email,phone,created_at),hospitals(name,city)",
        }
        if hospital_id:
            params["hospital_id"] = f"eq.{hospital_id}"
        resp = await self._request("GET", "doctors", params=params)
        resp.raise_for_status()
        stats = await self._review_stats_map("doctor")
        docs: List[DoctorProfile] = []
        for row in resp.json():
            doc = self._row_to_doctor(row)
            if doc.id in stats:
                doc.average_rating, doc.review_count = stats[doc.id]
            docs.append(doc)
        return docs

    async def get_doctor(self, doctor_id: str) -> Optional[DoctorProfile]:
        resp = await self._request(
            "GET",
            "doctors",
            params={
                "select": "id,hospital_id,specialization,doctor_types,skills,certificates,persona_json,onboarding_completed,languages,communication_style,senior_friendly,bio,system_preferences,post_care_enabled,practice_start_year,hospital_associations,users!inner(full_name,email,phone),hospitals(name,city)",
                "id": f"eq.{doctor_id}",
                "limit": "1",
            },
        )
        resp.raise_for_status()
        rows = resp.json()
        if not rows:
            return None
        doc = self._row_to_doctor(rows[0])
        stats = await self._review_stats_map("doctor")
        if doc.id in stats:
            doc.average_rating, doc.review_count = stats[doc.id]
        return doc

    async def update_doctor_preferences(
        self, doctor_id: str, system_preferences: str
    ) -> Optional[DoctorProfile]:
        resp = await self._request(
            "PATCH",
            "doctors",
            params={"id": f"eq.{doctor_id}"},
            json_body={"system_preferences": system_preferences},
        )
        resp.raise_for_status()
        return await self.get_doctor(doctor_id)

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
        existing = await self.get_doctor(doctor_id)
        if not existing:
            return None
        user_patch: Dict[str, Any] = {}
        if full_name is not None and full_name.strip():
            user_patch["full_name"] = full_name.strip()
        if phone is not None:
            user_patch["phone"] = encrypt_text(phone.strip() or None)
        if user_patch:
            u_resp = await self._request(
                "PATCH", "users", params={"id": f"eq.{doctor_id}"}, json_body=user_patch
            )
            u_resp.raise_for_status()

        doc_patch: Dict[str, Any] = {}
        if specialization is not None and specialization.strip():
            doc_patch["specialization"] = specialization.strip()
        if languages is not None:
            doc_patch["languages"] = [l.strip() for l in languages if l.strip()]
        if communication_style is not None:
            doc_patch["communication_style"] = communication_style
        if senior_friendly is not None:
            doc_patch["senior_friendly"] = senior_friendly
        if bio is not None:
            doc_patch["bio"] = bio
        if system_preferences is not None:
            doc_patch["system_preferences"] = system_preferences
        if doctor_types is not None:
            doc_patch["doctor_types"] = [t.strip() for t in doctor_types if t.strip()]
        if skills is not None:
            doc_patch["skills"] = [s.strip() for s in skills if s.strip()]
        if post_care_enabled is not None:
            doc_patch["post_care_enabled"] = post_care_enabled
        if practice_start_year is not None:
            doc_patch["practice_start_year"] = practice_start_year
        if hospital_associations is not None:
            doc_patch["hospital_associations"] = [a.model_dump() for a in hospital_associations]

        if doc_patch:
            d_resp = await self._request(
                "PATCH", "doctors", params={"id": f"eq.{doctor_id}"}, json_body=doc_patch
            )
            d_resp.raise_for_status()
        return await self.get_doctor(doctor_id)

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
        existing = await self.get_doctor(doctor_id)
        if not existing:
            return None
        certs = [c.model_dump() for c in existing.certificates]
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
        resp = await self._request(
            "PATCH",
            "doctors",
            params={"id": f"eq.{doctor_id}"},
            json_body={"certificates": certs},
        )
        resp.raise_for_status()
        return await self.get_doctor(doctor_id)

    async def delete_doctor_certificate(
        self, doctor_id: str, cert_id: str
    ) -> Optional[DoctorProfile]:
        existing = await self.get_doctor(doctor_id)
        if not existing:
            return None
        certs = [c.model_dump() for c in existing.certificates if c.id != cert_id]
        resp = await self._request(
            "PATCH",
            "doctors",
            params={"id": f"eq.{doctor_id}"},
            json_body={"certificates": certs},
        )
        resp.raise_for_status()
        return await self.get_doctor(doctor_id)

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
        existing = await self.get_doctor(doctor_id)
        if not existing:
            return None
        patch: Dict[str, Any] = {
            "persona_json": persona.model_dump(),
            "onboarding_completed": onboarding_completed,
        }
        if specialization is not None and specialization.strip():
            patch["specialization"] = specialization.strip()
        if doctor_types is not None:
            patch["doctor_types"] = [t.strip() for t in doctor_types if t.strip()]
        if skills is not None:
            patch["skills"] = [s.strip() for s in skills if s.strip()]
        if languages is not None:
            patch["languages"] = [l.strip() for l in languages if l.strip()]
        if practice_start_year is not None:
            patch["practice_start_year"] = practice_start_year
        if hospital_associations is not None:
            patch["hospital_associations"] = [a.model_dump() for a in hospital_associations]
        if system_preferences is not None and system_preferences.strip():
            patch["system_preferences"] = system_preferences.strip()
        resp = await self._request(
            "PATCH",
            "doctors",
            params={"id": f"eq.{doctor_id}"},
            json_body=patch,
        )
        resp.raise_for_status()
        return await self.get_doctor(doctor_id)

    async def set_doctor_hospital(
        self,
        doctor_id: str,
        hospital_id: Optional[str],
        clinic_name: Optional[str] = None,
        clinic_city: Optional[str] = None,
    ) -> Optional[DoctorProfile]:
        existing = await self.get_doctor(doctor_id)
        if not existing:
            return None
        resolved = hospital_id
        if clinic_name and clinic_name.strip():
            created = await self.create_hospital(
                clinic_name.strip(),
                (clinic_city or "Clinic").strip() or "Clinic",
                ["General Medicine"],
            )
            resolved = created.id
        if resolved:
            h = await self._get_hospital_row(resolved)
            if not h:
                raise ValueError("Hospital not found.")
        resp = await self._request(
            "PATCH",
            "doctors",
            params={"id": f"eq.{doctor_id}"},
            json_body={"hospital_id": resolved},
        )
        resp.raise_for_status()
        return await self.get_doctor(doctor_id)

    async def set_post_care_enabled(self, doctor_id: str, enabled: bool) -> Optional[DoctorProfile]:
        existing = await self.get_doctor(doctor_id)
        if not existing:
            return None
        resp = await self._request(
            "PATCH",
            "doctors",
            params={"id": f"eq.{doctor_id}"},
            json_body={"post_care_enabled": enabled},
        )
        resp.raise_for_status()
        return await self.get_doctor(doctor_id)

    async def _ensure_connection_on_appointment(
        self, patient_id: str, doctor_id: str, created_by: str
    ) -> None:
        resp = await self._request(
            "GET",
            "patient_doctor_connections",
            params={
                "select": "id,status",
                "patient_id": f"eq.{patient_id}",
                "doctor_id": f"eq.{doctor_id}",
                "limit": "1",
            },
        )
        resp.raise_for_status()
        rows = resp.json()
        now = datetime.now(timezone.utc).isoformat()
        if not rows:
            ins = await self._request(
                "POST",
                "patient_doctor_connections",
                json_body={
                    "id": str(uuid.uuid4()),
                    "patient_id": patient_id,
                    "doctor_id": doctor_id,
                    "status": "connected",
                    "initiated_by": "appointment",
                    "created_at": now,
                    "updated_at": now,
                },
            )
            ins.raise_for_status()
        elif rows[0]["status"] == "pending" or (
            rows[0]["status"] == "revoked" and created_by == "patient"
        ):
            upd = await self._request(
                "PATCH",
                "patient_doctor_connections",
                params={"id": f"eq.{rows[0]['id']}"},
                json_body={"status": "connected", "updated_at": now},
            )
            upd.raise_for_status()

    async def create_appointment(
        self,
        patient_id: str,
        doctor_id: str,
        hospital_id: Optional[str],
        scheduled_for: str,
        reason: str,
        created_by: str,
    ) -> AppointmentRecord:
        doc = await self.get_doctor(doctor_id)
        pat = await self.get_user(patient_id)
        resolved_hosp = hospital_id or (doc.hospital_id if doc else None)
        appt_id = str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        payload = {
            "id": appt_id,
            "patient_id": patient_id,
            "doctor_id": doctor_id,
            "hospital_id": resolved_hosp,
            "scheduled_for": scheduled_for,
            "reason": reason,
            "status": "scheduled",
            "created_by": created_by,
            "created_at": created_at,
        }
        resp = await self._request("POST", "appointments", json_body=payload)
        resp.raise_for_status()
        await self._ensure_connection_on_appointment(patient_id, doctor_id, created_by)
        return AppointmentRecord(
            id=appt_id,
            patient_id=patient_id,
            doctor_id=doctor_id,
            hospital_id=resolved_hosp,
            hospital_name=doc.hospital_name if doc else "",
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
        params = {
            "select": "*,hospitals(name)",
            "order": "created_at.desc",
        }
        if patient_id:
            params["patient_id"] = f"eq.{patient_id}"
        if doctor_id:
            params["doctor_id"] = f"eq.{doctor_id}"
        resp = await self._request("GET", "appointments", params=params)
        resp.raise_for_status()
        users = {u.id: u.full_name for u in await self.list_users()}
        records: List[AppointmentRecord] = []
        for row in resp.json():
            hosp = row.get("hospitals") or {}
            records.append(
                AppointmentRecord(
                    id=row["id"],
                    patient_id=row["patient_id"],
                    doctor_id=row["doctor_id"],
                    hospital_id=row.get("hospital_id"),
                    hospital_name=hosp.get("name", ""),
                    doctor_name=users.get(row["doctor_id"], ""),
                    patient_name=users.get(row["patient_id"], ""),
                    scheduled_for=row["scheduled_for"],
                    reason=row.get("reason", ""),
                    status=row.get("status", "scheduled"),
                    created_by=row.get("created_by", "patient"),
                    created_at=row["created_at"],
                )
            )
        return records

    async def update_appointment_status(
        self, appointment_id: str, status: str
    ) -> Optional[AppointmentRecord]:
        resp = await self._request(
            "PATCH",
            "appointments",
            params={"id": f"eq.{appointment_id}"},
            json_body={"status": status},
        )
        resp.raise_for_status()
        rows = resp.json()
        if not rows:
            return None
        row = rows[0]
        users = {u.id: u.full_name for u in await self.list_users()}
        hospitals = {h.id: h.name for h in await self.list_hospitals()}
        return AppointmentRecord(
            id=row["id"],
            patient_id=row["patient_id"],
            doctor_id=row["doctor_id"],
            hospital_id=row.get("hospital_id"),
            hospital_name=hospitals.get(row.get("hospital_id") or "", ""),
            doctor_name=users.get(row["doctor_id"], ""),
            patient_name=users.get(row["patient_id"], ""),
            scheduled_for=row["scheduled_for"],
            reason=row.get("reason", ""),
            status=row.get("status", "scheduled"),
            created_by=row.get("created_by", "patient"),
            created_at=row["created_at"],
        )

    async def append_ledger_entry(
        self,
        patient_id: str,
        doctor_id: str,
        role: str,
        content: Dict[str, Any],
    ) -> LedgerEntry:
        last_resp = await self._request(
            "GET",
            "ledger_entries",
            params={
                "select": "entry_hash",
                "patient_id": f"eq.{patient_id}",
                "order": "timestamp.desc,entry_id.desc",
                "limit": "1",
            },
        )
        last_resp.raise_for_status()
        last_rows = last_resp.json()
        prev_hash = last_rows[0]["entry_hash"] if last_rows else GENESIS_HASH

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
        payload = {
            "entry_id": entry_id,
            "patient_id": patient_id,
            "doctor_id": doctor_id,
            "role": role,
            "content": content,
            "entry_hash": entry_hash,
            "prev_hash": prev_hash,
            "timestamp": timestamp,
        }
        resp = await self._request("POST", "ledger_entries", json_body=payload)
        resp.raise_for_status()
        row = resp.json()[0]
        if isinstance(row.get("content"), str):
            row["content"] = json.loads(row["content"])
        return LedgerEntry(**row)

    async def get_ledger_entries(
        self, patient_id: str, doctor_id: Optional[str] = None
    ) -> List[LedgerEntry]:
        params = {
            "select": "*",
            "patient_id": f"eq.{patient_id}",
            "order": "timestamp.asc,entry_id.asc",
        }
        if doctor_id:
            params["doctor_id"] = f"eq.{doctor_id}"
        resp = await self._request("GET", "ledger_entries", params=params)
        resp.raise_for_status()
        entries: List[LedgerEntry] = []
        for row in resp.json():
            if isinstance(row.get("content"), str):
                row["content"] = json.loads(row["content"])
            entries.append(LedgerEntry(**row))
        return entries

    async def get_doctor_queue(self, doctor_id: str) -> List[PatientQueueItem]:
        resp = await self._request(
            "GET",
            "ledger_entries",
            params={
                "select": "*",
                "doctor_id": f"eq.{doctor_id}",
                "order": "timestamp.asc,entry_id.asc",
            },
        )
        resp.raise_for_status()
        rows = resp.json()
        by_patient: Dict[str, List[LedgerEntry]] = {}
        for row in rows:
            if isinstance(row.get("content"), str):
                row["content"] = json.loads(row["content"])
            entry = LedgerEntry(**row)
            by_patient.setdefault(entry.patient_id, []).append(entry)

        appts = await self.list_appointments(doctor_id=doctor_id)
        appts_by_patient: Dict[str, AppointmentRecord] = {}
        for a in appts:
            if a.patient_id not in appts_by_patient:
                appts_by_patient[a.patient_id] = a
            by_patient.setdefault(a.patient_id, [])

        users = {u.id: u for u in await self.list_users(role="Patient")}
        queue: List[PatientQueueItem] = []
        for pid, entries in by_patient.items():
            user = users.get(pid)
            if not user:
                continue
            appt = appts_by_patient.get(pid)
            has_post_care = any(e.content.get("entry_type") == "post_care_protocol" for e in entries)
            has_escalation = any(e.content.get("entry_type") == "doctor_escalation" for e in entries)
            has_emergency = any(
                e.content.get("entry_type") == "emergency_beacon" or e.content.get("red_flag")
                for e in entries
            )
            last = entries[-1] if entries else None
            last_preview = (
                str(
                    last.content.get("message")
                    or last.content.get("question")
                    or last.content.get("instructions")
                    or last.content.get("reason")
                    or last.content.get("entry_type", "")
                )[:120]
                if last
                else (appt.reason if appt else "")
            )
            urgency = "critical" if has_emergency else ("elevated" if has_escalation else "routine")
            queue.append(
                PatientQueueItem(
                    patient_id=pid,
                    full_name=user.full_name,
                    email=user.email,
                    phone=user.phone,
                    hospital_name=appt.hospital_name if appt else None,
                    appointment_time=appt.scheduled_for if appt else None,
                    appointment_status=appt.status if appt else None,
                    entry_count=len(entries),
                    last_timestamp=last.timestamp if last else (appt.created_at if appt else None),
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

    async def list_patient_allergies(self, patient_id: str) -> List[PatientAllergyItem]:
        resp = await self._request(
            "GET",
            "patient_allergies",
            params={
                "select": "*",
                "patient_id": f"eq.{patient_id}",
                "order": "created_at.desc",
            },
        )
        resp.raise_for_status()
        return [
            PatientAllergyItem(
                id=r["id"],
                patient_id=r["patient_id"],
                allergen=r["allergen"],
                allergy_type=r.get("allergy_type", "drug"),
                severity=r.get("severity", "moderate"),
                reaction=r.get("reaction") or "",
                created_at=r["created_at"],
            )
            for r in resp.json()
        ]

    async def add_patient_allergy(
        self,
        patient_id: str,
        allergen: str,
        allergy_type: str,
        severity: str,
        reaction: str = "",
    ) -> PatientAllergyItem:
        payload = {
            "id": str(uuid.uuid4()),
            "patient_id": patient_id,
            "allergen": allergen.strip(),
            "allergy_type": allergy_type,
            "severity": severity,
            "reaction": reaction.strip(),
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        resp = await self._request("POST", "patient_allergies", json_body=payload)
        resp.raise_for_status()
        r = resp.json()[0]
        return PatientAllergyItem(
            id=r["id"],
            patient_id=r["patient_id"],
            allergen=r["allergen"],
            allergy_type=r.get("allergy_type", allergy_type),
            severity=r.get("severity", severity),
            reaction=r.get("reaction") or "",
            created_at=r["created_at"],
        )

    async def delete_patient_allergy(self, patient_id: str, allergy_id: str) -> bool:
        resp = await self._request(
            "DELETE",
            "patient_allergies",
            params={"id": f"eq.{allergy_id}", "patient_id": f"eq.{patient_id}"},
        )
        resp.raise_for_status()
        return len(resp.json()) > 0

    @staticmethod
    def _row_to_report(row: Dict[str, Any]) -> PatientReportRecord:
        ai_analysis: Optional[ReportAnalysis] = None
        raw = row.get("ai_analysis_json")
        if raw:
            try:
                parsed = json.loads(raw) if isinstance(raw, str) else raw
                if isinstance(parsed, dict):
                    ai_analysis = ReportAnalysis(**parsed)
            except Exception:
                ai_analysis = None
        return PatientReportRecord(
            id=row["id"],
            patient_id=row["patient_id"],
            title=row["title"],
            category=row.get("category", "other"),
            filename=row["filename"],
            mime_type=row.get("mime_type", "text/plain"),
            file_size=int(row.get("file_size") or 0),
            extracted_text=decrypt_text(row.get("extracted_text") or ""),
            file_data_url=decrypt_text(row.get("file_data_url") or ""),
            ai_analysis=ai_analysis,
            uploaded_at=row["uploaded_at"],
        )

    async def list_patient_reports(self, patient_id: str) -> List[PatientReportRecord]:
        resp = await self._request(
            "GET",
            "patient_reports",
            params={
                "select": "*",
                "patient_id": f"eq.{patient_id}",
                "order": "uploaded_at.desc",
            },
        )
        resp.raise_for_status()
        return [self._row_to_report(r) for r in resp.json()]

    async def get_patient_report(self, report_id: str) -> Optional[PatientReportRecord]:
        resp = await self._request(
            "GET",
            "patient_reports",
            params={"select": "*", "id": f"eq.{report_id}", "limit": "1"},
        )
        resp.raise_for_status()
        rows = resp.json()
        return self._row_to_report(rows[0]) if rows else None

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
        payload = {
            "id": str(uuid.uuid4()),
            "patient_id": patient_id,
            "title": title.strip(),
            "category": category,
            "filename": filename.strip(),
            "mime_type": mime_type.strip() or "text/plain",
            "file_size": int(file_size),
            "extracted_text": encrypt_text(extracted_text),
            "file_data_url": encrypt_text(file_data_url),
            "ai_analysis_json": None,
            "uploaded_at": datetime.now(timezone.utc).isoformat(),
        }
        resp = await self._request("POST", "patient_reports", json_body=payload)
        resp.raise_for_status()
        return self._row_to_report(resp.json()[0])

    async def save_report_analysis(
        self, report_id: str, analysis: ReportAnalysis
    ) -> Optional[PatientReportRecord]:
        resp = await self._request(
            "PATCH",
            "patient_reports",
            params={"id": f"eq.{report_id}"},
            json_body={"ai_analysis_json": analysis.model_dump()},
        )
        resp.raise_for_status()
        rows = resp.json()
        return self._row_to_report(rows[0]) if rows else None

    async def delete_patient_report(self, patient_id: str, report_id: str) -> bool:
        resp = await self._request(
            "DELETE",
            "patient_reports",
            params={"id": f"eq.{report_id}", "patient_id": f"eq.{patient_id}"},
        )
        resp.raise_for_status()
        return len(resp.json()) > 0

    async def _enrich_connections(
        self, rows: List[Dict[str, Any]]
    ) -> List[PatientDoctorConnection]:
        if not rows:
            return []
        doctors_by_id = {d.id: d for d in await self.list_doctors()}
        result: List[PatientDoctorConnection] = []
        for r in rows:
            doc = doctors_by_id.get(r["doctor_id"])
            result.append(
                PatientDoctorConnection(
                    id=r["id"],
                    patient_id=r["patient_id"],
                    doctor_id=r["doctor_id"],
                    doctor_name=doc.full_name if doc else "",
                    doctor_specialization=doc.specialization if doc else "",
                    hospital_name=doc.hospital_name if doc else "",
                    status=r["status"],
                    initiated_by=r["initiated_by"],
                    created_at=r["created_at"],
                    updated_at=r["updated_at"],
                )
            )
        return result

    async def list_patient_connections(self, patient_id: str) -> List[PatientDoctorConnection]:
        resp = await self._request(
            "GET",
            "patient_doctor_connections",
            params={
                "select": "*",
                "patient_id": f"eq.{patient_id}",
                "order": "updated_at.desc",
            },
        )
        resp.raise_for_status()
        return await self._enrich_connections(resp.json())

    async def list_doctor_connections(self, doctor_id: str) -> List[PatientDoctorConnection]:
        resp = await self._request(
            "GET",
            "patient_doctor_connections",
            params={
                "select": "*",
                "doctor_id": f"eq.{doctor_id}",
                "order": "updated_at.desc",
            },
        )
        resp.raise_for_status()
        return await self._enrich_connections(resp.json())

    async def upsert_patient_doctor_connection(
        self,
        patient_id: str,
        doctor_id: str,
        status: str,
        initiated_by: str,
    ) -> PatientDoctorConnection:
        now = datetime.now(timezone.utc).isoformat()
        existing_resp = await self._request(
            "GET",
            "patient_doctor_connections",
            params={
                "select": "id",
                "patient_id": f"eq.{patient_id}",
                "doctor_id": f"eq.{doctor_id}",
                "limit": "1",
            },
        )
        existing_resp.raise_for_status()
        existing = existing_resp.json()
        if existing:
            resp = await self._request(
                "PATCH",
                "patient_doctor_connections",
                params={"id": f"eq.{existing[0]['id']}"},
                json_body={
                    "status": status,
                    "initiated_by": initiated_by,
                    "updated_at": now,
                },
            )
        else:
            resp = await self._request(
                "POST",
                "patient_doctor_connections",
                json_body={
                    "id": str(uuid.uuid4()),
                    "patient_id": patient_id,
                    "doctor_id": doctor_id,
                    "status": status,
                    "initiated_by": initiated_by,
                    "created_at": now,
                    "updated_at": now,
                },
            )
        resp.raise_for_status()
        enriched = await self._enrich_connections(resp.json())
        return enriched[0]

    async def is_doctor_connected(self, patient_id: str, doctor_id: str) -> bool:
        resp = await self._request(
            "GET",
            "patient_doctor_connections",
            params={
                "select": "status",
                "patient_id": f"eq.{patient_id}",
                "doctor_id": f"eq.{doctor_id}",
                "limit": "1",
            },
        )
        resp.raise_for_status()
        rows = resp.json()
        return bool(rows and rows[0].get("status") == "connected")

    async def list_reviews(self, target_type: str, target_id: str) -> List[ReviewRecord]:
        resp = await self._request(
            "GET",
            "reviews",
            params={
                "select": "*,users(full_name)",
                "target_type": f"eq.{target_type}",
                "target_id": f"eq.{target_id}",
                "order": "updated_at.desc",
            },
        )
        if resp.status_code >= 400:
            return []
        out: List[ReviewRecord] = []
        for r in resp.json():
            user = r.get("users") or {}
            out.append(
                ReviewRecord(
                    id=r["id"],
                    target_type=r["target_type"],
                    target_id=r["target_id"],
                    patient_id=r["patient_id"],
                    patient_name=user.get("full_name") or "Patient",
                    rating=int(r["rating"]),
                    comment=r.get("comment") or "",
                    verified_visit=bool(r.get("verified_visit", False)),
                    created_at=r["created_at"],
                    updated_at=r["updated_at"],
                )
            )
        return out

    async def upsert_review(
        self,
        target_type: str,
        target_id: str,
        patient_id: str,
        rating: int,
        comment: str = "",
    ) -> ReviewRecord:
        now = datetime.now(timezone.utc).isoformat()
        clean_comment = (comment or "").strip()
        appts = await self.list_appointments(patient_id=patient_id)
        if target_type == "doctor":
            entries = await self.get_ledger_entries(patient_id, target_id)
            verified = any(a.doctor_id == target_id for a in appts) or bool(entries)
        else:
            hosp_doc_ids = {d.id for d in await self.list_doctors(hospital_id=target_id)}
            verified = any(
                a.hospital_id == target_id or a.doctor_id in hosp_doc_ids for a in appts
            )
        existing_resp = await self._request(
            "GET",
            "reviews",
            params={
                "select": "id",
                "target_type": f"eq.{target_type}",
                "target_id": f"eq.{target_id}",
                "patient_id": f"eq.{patient_id}",
                "limit": "1",
            },
        )
        existing_resp.raise_for_status()
        existing = existing_resp.json()
        if existing:
            rev_id = existing[0]["id"]
            upd = await self._request(
                "PATCH",
                "reviews",
                params={"id": f"eq.{rev_id}"},
                json_body={
                    "rating": rating,
                    "comment": clean_comment,
                    "verified_visit": verified,
                    "updated_at": now,
                },
            )
            upd.raise_for_status()
        else:
            rev_id = str(uuid.uuid4())
            ins = await self._request(
                "POST",
                "reviews",
                json_body={
                    "id": rev_id,
                    "target_type": target_type,
                    "target_id": target_id,
                    "patient_id": patient_id,
                    "rating": rating,
                    "comment": clean_comment,
                    "verified_visit": verified,
                    "created_at": now,
                    "updated_at": now,
                },
            )
            ins.raise_for_status()
        reviews = await self.list_reviews(target_type, target_id)
        for rev in reviews:
            if rev.id == rev_id:
                return rev
        return ReviewRecord(
            id=rev_id,
            target_type=target_type,  # type: ignore[arg-type]
            target_id=target_id,
            patient_id=patient_id,
            patient_name="Patient",
            rating=rating,
            comment=clean_comment,
            verified_visit=False,
            created_at=now,
            updated_at=now,
        )

    async def delete_review(self, review_id: str, patient_id: str) -> bool:
        resp = await self._request(
            "DELETE",
            "reviews",
            params={"id": f"eq.{review_id}", "patient_id": f"eq.{patient_id}"},
        )
        return resp.status_code < 400

    async def test_immutability_constraints(self) -> ImmutabilityProofResult:
        probe = await self._request(
            "GET", "ledger_entries", params={"select": "entry_id", "limit": "1"}
        )
        probe.raise_for_status()
        rows = probe.json()
        target_id = rows[0]["entry_id"] if rows else "00000000-0000-0000-0000-000000000000"

        upd_resp = await self._request(
            "PATCH",
            "ledger_entries",
            params={"entry_id": f"eq.{target_id}"},
            json_body={"role": "System"},
        )
        del_resp = await self._request(
            "DELETE",
            "ledger_entries",
            params={"entry_id": f"eq.{target_id}"},
        )

        return ImmutabilityProofResult(
            storage_mode=self.storage_mode,
            update_blocked=upd_resp.status_code >= 400,
            delete_blocked=del_resp.status_code >= 400,
            update_error=f"HTTP {upd_resp.status_code}: {upd_resp.text[:250]}",
            delete_error=f"HTTP {del_resp.status_code}: {del_resp.text[:250]}",
            verified_at=datetime.now(timezone.utc).isoformat(),
        )
