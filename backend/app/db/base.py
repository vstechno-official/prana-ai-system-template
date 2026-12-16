from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional

from app.schemas import (
    AppointmentRecord,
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


class LedgerRepository(ABC):
    storage_mode: str

    @abstractmethod
    async def initialize(self) -> None:
        pass

    @abstractmethod
    async def list_hospitals(self) -> List[HospitalProfile]:
        pass

    @abstractmethod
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
        pass

    @abstractmethod
    async def get_hospital_by_slug(self, slug: str) -> Optional[HospitalProfile]:
        pass

    @abstractmethod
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
        pass

    @abstractmethod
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
        pass

    @abstractmethod
    async def delete_hospital_certificate(
        self, hospital_id: str, cert_id: str, pin: str
    ) -> Optional[HospitalProfile]:
        pass

    @abstractmethod
    async def change_hospital_password(
        self, hospital_id: str, current_pin: str, new_pin: str
    ) -> bool:
        pass

    @abstractmethod
    async def hospital_stats(self, hospital_id: str) -> Dict[str, int]:
        pass

    @abstractmethod
    async def hospital_board(self, hospital_id: str) -> Dict[str, Any]:
        pass

    @abstractmethod
    async def list_users(self, role: Optional[str] = None) -> List[UserProfile]:
        pass

    @abstractmethod
    async def get_user(self, user_id: str) -> Optional[UserProfile]:
        pass

    @abstractmethod
    async def get_user_by_email(self, email: str) -> Optional[UserProfile]:
        pass

    @abstractmethod
    async def authenticate_user(
        self, email: str, password: str, role: Optional[str] = None
    ) -> Optional[UserProfile]:
        pass

    @abstractmethod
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
        pass

    @abstractmethod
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
        pass

    @abstractmethod
    async def change_user_password(
        self, user_id: str, current_password: str, new_password: str
    ) -> bool:
        pass

    @abstractmethod
    async def record_password_reset(self, email: str) -> str:
        pass

    @abstractmethod
    async def reset_user_password(
        self, email: str, new_password: str, reset_code: Optional[str] = None
    ) -> bool:
        pass

    @abstractmethod
    async def list_doctors(self, hospital_id: Optional[str] = None) -> List[DoctorProfile]:
        pass

    @abstractmethod
    async def get_doctor(self, doctor_id: str) -> Optional[DoctorProfile]:
        pass

    @abstractmethod
    async def update_doctor_preferences(
        self, doctor_id: str, system_preferences: str
    ) -> Optional[DoctorProfile]:
        pass

    @abstractmethod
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
        pass

    @abstractmethod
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
        pass

    @abstractmethod
    async def delete_doctor_certificate(
        self, doctor_id: str, cert_id: str
    ) -> Optional[DoctorProfile]:
        pass

    @abstractmethod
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
        pass

    @abstractmethod
    async def set_doctor_hospital(
        self,
        doctor_id: str,
        hospital_id: Optional[str],
        clinic_name: Optional[str] = None,
        clinic_city: Optional[str] = None,
    ) -> Optional[DoctorProfile]:
        pass

    @abstractmethod
    async def set_post_care_enabled(self, doctor_id: str, enabled: bool) -> Optional[DoctorProfile]:
        pass

    @abstractmethod
    async def create_appointment(
        self,
        patient_id: str,
        doctor_id: str,
        hospital_id: Optional[str],
        scheduled_for: str,
        reason: str,
        created_by: str,
    ) -> AppointmentRecord:
        pass

    @abstractmethod
    async def list_appointments(
        self, patient_id: Optional[str] = None, doctor_id: Optional[str] = None
    ) -> List[AppointmentRecord]:
        pass

    @abstractmethod
    async def update_appointment_status(
        self, appointment_id: str, status: str
    ) -> Optional[AppointmentRecord]:
        pass

    @abstractmethod
    async def append_ledger_entry(
        self,
        patient_id: str,
        doctor_id: str,
        role: str,
        content: Dict[str, Any],
    ) -> LedgerEntry:
        pass

    @abstractmethod
    async def get_ledger_entries(
        self, patient_id: str, doctor_id: Optional[str] = None
    ) -> List[LedgerEntry]:
        pass

    @abstractmethod
    async def get_doctor_queue(self, doctor_id: str) -> List[PatientQueueItem]:
        pass

    @abstractmethod
    async def get_latest_post_care_protocol(
        self, patient_id: str, doctor_id: str
    ) -> Optional[LedgerEntry]:
        pass

    @abstractmethod
    async def list_patient_allergies(self, patient_id: str) -> List[PatientAllergyItem]:
        pass

    @abstractmethod
    async def add_patient_allergy(
        self,
        patient_id: str,
        allergen: str,
        allergy_type: str,
        severity: str,
        reaction: str = "",
    ) -> PatientAllergyItem:
        pass

    @abstractmethod
    async def delete_patient_allergy(self, patient_id: str, allergy_id: str) -> bool:
        pass

    @abstractmethod
    async def list_patient_reports(self, patient_id: str) -> List[PatientReportRecord]:
        pass

    @abstractmethod
    async def get_patient_report(self, report_id: str) -> Optional[PatientReportRecord]:
        pass

    @abstractmethod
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
        pass

    @abstractmethod
    async def save_report_analysis(
        self, report_id: str, analysis: ReportAnalysis
    ) -> Optional[PatientReportRecord]:
        pass

    @abstractmethod
    async def delete_patient_report(self, patient_id: str, report_id: str) -> bool:
        pass

    @abstractmethod
    async def list_patient_connections(self, patient_id: str) -> List[PatientDoctorConnection]:
        pass

    @abstractmethod
    async def list_doctor_connections(self, doctor_id: str) -> List[PatientDoctorConnection]:
        pass

    @abstractmethod
    async def upsert_patient_doctor_connection(
        self,
        patient_id: str,
        doctor_id: str,
        status: str,
        initiated_by: str,
    ) -> PatientDoctorConnection:
        pass

    @abstractmethod
    async def is_doctor_connected(self, patient_id: str, doctor_id: str) -> bool:
        pass

    @abstractmethod
    async def list_reviews(self, target_type: str, target_id: str) -> List[ReviewRecord]:
        pass

    @abstractmethod
    async def upsert_review(
        self,
        target_type: str,
        target_id: str,
        patient_id: str,
        rating: int,
        comment: str = "",
    ) -> ReviewRecord:
        pass

    @abstractmethod
    async def delete_review(self, review_id: str, patient_id: str) -> bool:
        pass

    @abstractmethod
    async def test_immutability_constraints(self) -> ImmutabilityProofResult:
        pass
