from typing import List

from fastapi import APIRouter, HTTPException

from app.db import repo
from app.schemas import (
    ChangePasswordRequest,
    HospitalProfile,
    LoginRequest,
    LoginResponse,
    ProfilesResponse,
    RegisterHospitalRequest,
    RegisterUserRequest,
    ResetPasswordRequest,
    UpdateUserProfileRequest,
    UserProfile,
)

router = APIRouter(prefix="/api", tags=["auth"])


@router.get("/hospitals", response_model=List[HospitalProfile])
async def list_hospitals():
    return await repo.list_hospitals()


@router.post("/hospitals/register", response_model=HospitalProfile)
async def register_hospital(payload: RegisterHospitalRequest):
    try:
        return await repo.create_hospital(
            name=payload.name,
            city=payload.city,
            departments=payload.departments,
            address=payload.address,
            registration_fee=payload.registration_fee,
            pin=payload.pin,
            doctor_types=payload.doctor_types,
            skills=payload.skills,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get("/users/profiles", response_model=ProfilesResponse)
async def get_profiles():
    patients = await repo.list_users(role="Patient")
    doctors = await repo.list_doctors()
    hospitals = await repo.list_hospitals()
    return ProfilesResponse(patients=patients, doctors=doctors, hospitals=hospitals)


@router.get("/users/patients", response_model=List[UserProfile])
async def list_patients():
    return await repo.list_users(role="Patient")


@router.post("/auth/login", response_model=LoginResponse)
async def login_user(payload: LoginRequest):
    identifier = (payload.identifier or payload.email or payload.phone or "").strip()
    if not identifier:
        raise HTTPException(status_code=400, detail="Provide an email address or phone number.")
    user = await repo.authenticate_user(identifier, payload.password, payload.role)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email/phone, password, or portal role.")
    doctor = await repo.get_doctor(user.id) if user.role == "Doctor" else None
    return LoginResponse(user=user, doctor=doctor)


@router.post("/users/register", response_model=LoginResponse)
async def register_user(payload: RegisterUserRequest):
    if payload.role == "Patient" and payload.age is None:
        raise HTTPException(status_code=422, detail="Age is required for patient registration.")
    resolved_spec = (payload.specialization or "").strip() or (
        "General Medicine" if payload.role == "Doctor" else None
    )
    resolved_senior = payload.is_senior or (
        payload.role == "Patient" and payload.age is not None and payload.age >= 60
    )
    try:
        user = await repo.create_user(
            role=payload.role,
            full_name=payload.full_name,
            email=payload.email,
            password=payload.password,
            phone=payload.phone,
            age=payload.age,
            gender=payload.gender,
            is_senior=resolved_senior,
            hospital_id=payload.hospital_id,
            specialization=resolved_spec,
            languages=payload.languages,
            communication_style=payload.communication_style,
            senior_friendly=payload.senior_friendly,
            bio=payload.bio,
            system_preferences=payload.system_preferences,
            doctor_types=payload.doctor_types,
            skills=payload.skills,
            preferred_hospital_id=payload.preferred_hospital_id
            or (payload.hospital_id if payload.role == "Patient" else None),
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    doctor = await repo.get_doctor(user.id) if user.role == "Doctor" else None
    return LoginResponse(user=user, doctor=doctor)


@router.put("/users/{user_id}/profile", response_model=UserProfile)
async def update_user_profile(user_id: str, payload: UpdateUserProfileRequest):
    resolved_senior = payload.is_senior
    if resolved_senior is None and payload.age is not None and payload.age >= 60:
        resolved_senior = True
    updated = await repo.update_user_profile(
        user_id=user_id,
        full_name=payload.full_name,
        phone=payload.phone,
        age=payload.age,
        gender=payload.gender,
        weight_value=payload.weight_value,
        weight_unit=payload.weight_unit,
        height_value=payload.height_value,
        height_unit=payload.height_unit,
        is_senior=resolved_senior,
        location=payload.location,
        preferred_hospital_id=payload.preferred_hospital_id,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="User profile not found.")
    return updated


@router.post("/auth/change-password")
async def change_password(payload: ChangePasswordRequest):
    try:
        ok = await repo.change_user_password(
            payload.user_id, payload.current_password, payload.new_password
        )
    except PermissionError as exc:
        raise HTTPException(
            status_code=401, detail="Invalid current password or user not found."
        ) from exc
    if not ok:
        raise HTTPException(
            status_code=401, detail="Invalid current password or user not found."
        )
    return {"ok": True, "message": "Password updated successfully."}


@router.post("/auth/reset-password")
async def reset_password(payload: ResetPasswordRequest):
    try:
        ok = await repo.reset_user_password(
            payload.email, payload.new_password, payload.reset_code
        )
    except PermissionError as exc:
        raise HTTPException(status_code=400, detail="Invalid email or reset code.") from exc
    if not ok:
        raise HTTPException(status_code=400, detail="Invalid email or reset code.")
    return {"ok": True, "message": "Password reset successfully."}
