-- Additive schema expansion for hospital profiles, doctor personas & skills,
-- password resets, patient allergies, pooled medical reports, and connection gating.

-- 1. Hospitals extensions
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT '';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS logo_url TEXT NOT NULL DEFAULT '';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS registration_fee TEXT NOT NULL DEFAULT '';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS consultation_fee TEXT NOT NULL DEFAULT '';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS hospital_share_pct DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS payment_options TEXT[] NOT NULL DEFAULT '{Offline Desk}';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS upi_id TEXT NOT NULL DEFAULT '';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS custom_html TEXT NOT NULL DEFAULT '';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS use_custom_html BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS notices JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS edit_password_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS doctor_types TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS skills TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS certificates JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_hospitals_slug
    ON hospitals (slug);

-- 2. Doctors extensions (types, skills, certificates, AI onboarding persona)
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS post_care_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS doctor_types TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS skills TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS certificates JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS persona_json JSONB;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS practice_start_year INTEGER;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS hospital_associations JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 3. Password resets
CREATE TABLE IF NOT EXISTS password_resets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL,
    reset_code TEXT NOT NULL DEFAULT '',
    used BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS reset_code TEXT NOT NULL DEFAULT '';
ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS used BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_password_resets_email
    ON password_resets (LOWER(email), created_at DESC);

-- 4. Patient allergies
CREATE TABLE IF NOT EXISTS patient_allergies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    allergen TEXT NOT NULL,
    allergy_type TEXT NOT NULL DEFAULT 'drug' CHECK (allergy_type IN ('drug', 'food', 'environmental', 'other')),
    severity TEXT NOT NULL DEFAULT 'moderate' CHECK (severity IN ('mild', 'moderate', 'severe')),
    reaction TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_allergies_patient
    ON patient_allergies (patient_id, created_at DESC);

-- 5. Patient pooled reports (Mini-Drive)
CREATE TABLE IF NOT EXISTS patient_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('lab_report', 'imaging', 'prescription', 'discharge_summary', 'other')),
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'text/plain',
    file_size INTEGER NOT NULL DEFAULT 0,
    extracted_text TEXT NOT NULL DEFAULT '',
    file_data_url TEXT NOT NULL DEFAULT '',
    ai_analysis_json JSONB,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_patient
    ON patient_reports (patient_id, uploaded_at DESC);

-- 6. Patient-Doctor connection gating
CREATE TABLE IF NOT EXISTS patient_doctor_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('pending', 'connected', 'revoked')),
    initiated_by TEXT NOT NULL DEFAULT 'patient' CHECK (initiated_by IN ('patient', 'doctor', 'appointment')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (patient_id, doctor_id)
);

CREATE INDEX IF NOT EXISTS idx_connections_patient
    ON patient_doctor_connections (patient_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_connections_doctor
    ON patient_doctor_connections (doctor_id, updated_at DESC);

-- Backfill connected status for any pre-existing appointments
INSERT INTO patient_doctor_connections (patient_id, doctor_id, status, initiated_by)
SELECT DISTINCT a.patient_id, a.doctor_id, 'connected', 'appointment'
FROM appointments a
ON CONFLICT (patient_id, doctor_id) DO NOTHING;

-- 7. Row Level Security for new tables
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_allergies ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_doctor_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS allergies_select_participant ON patient_allergies;
CREATE POLICY allergies_select_participant
    ON patient_allergies FOR SELECT
    TO authenticated
    USING (
        auth.uid() = patient_id
        OR EXISTS (
            SELECT 1 FROM patient_doctor_connections c
            WHERE c.patient_id = patient_allergies.patient_id
              AND c.doctor_id = auth.uid()
              AND c.status = 'connected'
        )
    );

DROP POLICY IF EXISTS allergies_manage_patient ON patient_allergies;
CREATE POLICY allergies_manage_patient
    ON patient_allergies FOR ALL
    TO authenticated
    USING (auth.uid() = patient_id)
    WITH CHECK (auth.uid() = patient_id);

DROP POLICY IF EXISTS reports_select_participant ON patient_reports;
CREATE POLICY reports_select_participant
    ON patient_reports FOR SELECT
    TO authenticated
    USING (
        auth.uid() = patient_id
        OR EXISTS (
            SELECT 1 FROM patient_doctor_connections c
            WHERE c.patient_id = patient_reports.patient_id
              AND c.doctor_id = auth.uid()
              AND c.status = 'connected'
        )
    );

DROP POLICY IF EXISTS reports_manage_patient ON patient_reports;
CREATE POLICY reports_manage_patient
    ON patient_reports FOR ALL
    TO authenticated
    USING (auth.uid() = patient_id)
    WITH CHECK (auth.uid() = patient_id);

DROP POLICY IF EXISTS connections_select_participant ON patient_doctor_connections;
CREATE POLICY connections_select_participant
    ON patient_doctor_connections FOR SELECT
    TO authenticated
    USING (auth.uid() = patient_id OR auth.uid() = doctor_id);

DROP POLICY IF EXISTS connections_insert_participant ON patient_doctor_connections;
CREATE POLICY connections_insert_participant
    ON patient_doctor_connections FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = patient_id OR auth.uid() = doctor_id);

DROP POLICY IF EXISTS connections_update_participant ON patient_doctor_connections;
CREATE POLICY connections_update_participant
    ON patient_doctor_connections FOR UPDATE
    TO authenticated
    USING (auth.uid() = patient_id OR auth.uid() = doctor_id)
    WITH CHECK (auth.uid() = patient_id OR auth.uid() = doctor_id);

-- 8. Patient reviews for doctors & hospitals
CREATE TABLE IF NOT EXISTS reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    target_type TEXT NOT NULL CHECK (target_type IN ('doctor', 'hospital')),
    target_id UUID NOT NULL,
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT NOT NULL DEFAULT '',
    verified_visit BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (target_type, target_id, patient_id)
);

CREATE INDEX IF NOT EXISTS idx_reviews_target
    ON reviews (target_type, target_id, created_at DESC);

ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reviews_select_public ON reviews;
CREATE POLICY reviews_select_public
    ON reviews FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS reviews_manage_patient ON reviews;
CREATE POLICY reviews_manage_patient
    ON reviews FOR ALL
    TO authenticated
    USING (auth.uid() = patient_id)
    WITH CHECK (auth.uid() = patient_id);
