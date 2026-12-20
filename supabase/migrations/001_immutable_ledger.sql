CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS hospitals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    departments TEXT[] NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role TEXT NOT NULL CHECK (role IN ('Patient', 'Doctor')),
    full_name TEXT NOT NULL,
    phone TEXT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    age INTEGER,
    gender TEXT,
    weight_value DOUBLE PRECISION,
    weight_unit TEXT NOT NULL DEFAULT 'kg',
    height_value DOUBLE PRECISION,
    height_unit TEXT NOT NULL DEFAULT 'cm',
    is_senior BOOLEAN NOT NULL DEFAULT FALSE,
    location TEXT,
    preferred_hospital_id UUID REFERENCES hospitals(id) ON DELETE SET NULL
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS age INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS weight_value DOUBLE PRECISION;
ALTER TABLE users ADD COLUMN IF NOT EXISTS weight_unit TEXT NOT NULL DEFAULT 'kg';
ALTER TABLE users ADD COLUMN IF NOT EXISTS height_value DOUBLE PRECISION;
ALTER TABLE users ADD COLUMN IF NOT EXISTS height_unit TEXT NOT NULL DEFAULT 'cm';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_senior BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_hospital_id UUID REFERENCES hospitals(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS doctors (
    id UUID PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
    hospital_id UUID REFERENCES hospitals(id) ON DELETE SET NULL,
    specialization TEXT NOT NULL,
    languages TEXT[] NOT NULL DEFAULT '{}',
    communication_style TEXT NOT NULL DEFAULT '',
    senior_friendly BOOLEAN NOT NULL DEFAULT TRUE,
    bio TEXT NOT NULL DEFAULT '',
    system_preferences TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    hospital_id UUID REFERENCES hospitals(id) ON DELETE SET NULL,
    scheduled_for TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'scheduled',
    created_by TEXT NOT NULL DEFAULT 'patient',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
    entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    role TEXT NOT NULL CHECK (role IN ('System', 'User', 'Assistant')),
    content JSONB NOT NULL,
    entry_hash TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_patient_doctor_ts
    ON ledger_entries (patient_id, doctor_id, timestamp ASC);

CREATE INDEX IF NOT EXISTS idx_ledger_doctor_ts
    ON ledger_entries (doctor_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_appointments_doctor
    ON appointments (doctor_id, created_at DESC);

ALTER TABLE hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hospitals_select_all ON hospitals;
CREATE POLICY hospitals_select_all
    ON hospitals FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS users_select_authenticated ON users;
CREATE POLICY users_select_authenticated
    ON users FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS users_insert_self ON users;
CREATE POLICY users_insert_self
    ON users FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS doctors_select_all ON doctors;
CREATE POLICY doctors_select_all
    ON doctors FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS doctors_update_self ON doctors;
CREATE POLICY doctors_update_self
    ON doctors FOR UPDATE
    TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS appointments_select_participant ON appointments;
CREATE POLICY appointments_select_participant
    ON appointments FOR SELECT
    TO authenticated
    USING (auth.uid() = patient_id OR auth.uid() = doctor_id);

DROP POLICY IF EXISTS appointments_insert_participant ON appointments;
CREATE POLICY appointments_insert_participant
    ON appointments FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = patient_id OR auth.uid() = doctor_id);

DROP POLICY IF EXISTS ledger_select_participant ON ledger_entries;
CREATE POLICY ledger_select_participant
    ON ledger_entries FOR SELECT
    TO authenticated
    USING (auth.uid() = patient_id OR auth.uid() = doctor_id);

DROP POLICY IF EXISTS ledger_insert_participant ON ledger_entries;
CREATE POLICY ledger_insert_participant
    ON ledger_entries FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = patient_id OR auth.uid() = doctor_id);

DROP POLICY IF EXISTS ledger_block_update ON ledger_entries;
CREATE POLICY ledger_block_update
    ON ledger_entries FOR UPDATE
    TO anon, authenticated
    USING (false);

DROP POLICY IF EXISTS ledger_block_delete ON ledger_entries;
CREATE POLICY ledger_block_delete
    ON ledger_entries FOR DELETE
    TO anon, authenticated
    USING (false);

REVOKE UPDATE, DELETE ON ledger_entries FROM anon, authenticated;

CREATE OR REPLACE FUNCTION prevent_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER_VIOLATION: UPDATE and DELETE are prohibited on ledger_entries';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_ledger_mutation ON ledger_entries;
CREATE TRIGGER trg_prevent_ledger_mutation
    BEFORE UPDATE OR DELETE ON ledger_entries
    FOR EACH ROW
    EXECUTE FUNCTION prevent_ledger_mutation();
