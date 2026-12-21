# Prana AI

![Experimental](https://img.shields.io/badge/status-experimental-red) ![For Research Purpose Only](https://img.shields.io/badge/use-for%20research%20purpose%20only-green)

> **Why does this exist?** The doctor's room gives you 120 seconds — two minutes of pain, fear and concern, while the doctor is blank about you and preoccupied with their own pressure. Why spend that limited time repeating problems instead of using it on finding solutions collaboratively? Prana moves the repeating to before the visit.

An open-source clinic intake and follow-up **template**. Three portals — patient, doctor, hospital — on one FastAPI + Next.js backend. Fork it, swap the sample data, and run your own clinic.

Prana is the name of the framework/system. The sample clinic, doctors, and patients are demo data you are meant to replace. (And no, the name is not a coincidence — it is a pun for when Hanuman ji acquired the sanjeevani herb and brought Lakshman ji's life back. Thank Srirama, you noticed it.)

An equilateral-triangle based system where AI is the center and hospital, doctor and patient get equal attention. The AI is not a fourth member sitting above them — it is a medium of communication.

## About

ngl i built this bc waiting rooms suck. u sit there for like 2 hrs, doctor talks to u for 2 mins, and half the stuff u wanted to say just vanishes from ur brain. so prana is basically "do the yapping before the visit" — ai asks u stuff one question at a time, u dump ur lab reports, doctor gets a clean brief instead of a confused stare.

it's not a doctor replacement fr. ai doesn't diagnose, doesn't give meds, doesn't pretend to be smart. it's just a messenger between patient, doctor and hospital so nobody has to repeat themselves. doctor still sees 100% of the chat and decides everything.

built with fastapi + next.js + whatever llm key u throw at it. sqlite by default, supabase if u want. fork it, swap the seed data, make it urs. it's a template not a product lol.

also the name prana is a hanuman ji reference, if u didn't catch that ur not invited to the group chat.

<p align="center">
  <img src="frontend/public/docs/prana-history-summary.png" alt="AI history summary in the patient Intake Log" width="880">
</p>
<p align="center"><sub><a href="frontend/public/docs/prana-history-summary.png">AI history summary preview</a> — patient Intake Log with one-click summary of all past conversations</sub></p>
## What you get

| Portal | What it does |
| --- | --- |
| **Patient** | Pick a doctor by language/specialty, book a slot, answer one intake question at a time, upload a lab PDF (parsed in the browser), chat in English, Hindi, or Marathi, and get an AI summary of all past conversations in their Intake Log |
| **Doctor** | Queue, visit brief generated from chat + report text, locked after-visit instructions, append-only record log, appointments |
| **Hospital** | Doctors, appointments, fees, certificates, and a custom public page with booking, reviews, and Prana widgets |

The model does **not** diagnose or invent medicines. After-visit chat may only use the doctor's locked notes. Emergencies: call **112**. The in-app emergency screen only writes a priority note on the doctor's queue.

## Common questions

| Question | Answer |
| --- | --- |
| Is it safe? | Yes |
| Does the AI diagnose me? | **NO, NOT AT ALL.** AI is just a medium of communication |
| Can the doctor see my original chat with the AI? | Yes — 100% full conversation access |
| Does the AI recommend medicines to me (as a patient)? | No! You will be informed by the doctor himself/herself |
| Does the AI recommend medicines to me (as a doctor)? | Yes — it also suggests tests/medicines/lifestyle changes. **By default it is not shown to the user**; you approve it to send it as the final protocol |
| What if the AI misses out on things? | It won't. And even if it does, the doctor has 100% full conversation access |
| What if the AI adds new info and presents it wrongly? | We use a rule-based approach and enforced prompting |
| How many languages can I speak in? | English, Hindi and Marathi today; more are experimental |
| How can a hospital create its own website? | After logging in you can use the WYSIWYG editor, the AI code-and-design editor, or paste your own HTML |

## What uses AI

| Step | What happens |
| --- | --- |
| Doctor match | Live model ranks doctors; if the model is down, a keyword score is used so the app still opens |
| Intake chat | Live model, one question per turn, follows that doctor's brief rules |
| Clinical brief | Live model turns chat + PDF text into HTML for the doctor |
| After-visit Q&A | Live model, answers only from locked instructions |
| History summary | Live model summarizes all of the patient's conversations across doctors into one plain-language history entry (deterministic fallback if the model is down) |

Gemini is used when `GEMINI_API_KEY` is set. Otherwise OpenRouter (`OPENROUTER_API_KEY`).

## Make it yours

| What | Where |
| --- | --- |
| Sample hospitals, doctors, patients | `backend/app/db/seed_data.py` and `supabase/seed.sql` |
| Demo password (`prana123`) | `backend/app/db/seed_data.py` (`DEMO_DEFAULT_PASSWORD`) |
| App name, description, fonts | `frontend/src/app/layout.tsx` |
| Logo | `frontend/public/prana-mark.svg` |
| Landing copy | `frontend/src/app/page.tsx` |
| About page | `frontend/src/app/about/page.tsx` |
| Sample lab PDFs | `frontend/public/docs/` |
| Model + keys | `.env` (see `.env.example`) |

## Security & encryption at rest

The backend encrypts everything a hospital admin could see in the database:

| Data | How it is protected |
| --- | --- |
| Mini-Drive files (`file_data_url`) | AES-256-GCM encrypted before storage, decrypted only when served through the API |
| Extracted report text (`extracted_text`) | Same at-rest encryption |
| Patient phone numbers & location | Same at-rest encryption (also covers doctor phones) |

- Cipher: **AES-256-GCM** (`cryptography` package). Encrypted values carry an `enc:v1:` prefix, so legacy/seed plaintext still reads fine and is re-encrypted on its next write.
- Key: set `DATA_ENCRYPTION_KEY` in `.env` (base64 32-byte key, hex, or any long passphrase). If unset, the API generates a random key once and stores it in `backend/.encryption_key` — **keep that file safe**; losing it makes encrypted data unreadable.
- The append-only ledger hash chain is computed over stored content, so ledger entries are deliberately *not* field-encrypted (encrypting them would break hash verification). This is a documented trade-off, not an oversight.
- Passwords remain salted PBKDF2 hashes (`app/services/auth_crypto.py`), and the ledger keeps its append-only hash chain (`app/services/ledger_crypto.py`).

## Run locally

Copy `.env.example` to `.env` (or `backend/.env` and `frontend/.env.local`):

```env
GEMINI_API_KEY=
OPENROUTER_API_KEY=
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_ANON_KEY=
DATA_ENCRYPTION_KEY=
NEXT_PUBLIC_API_URL=
BACKEND_INTERNAL_URL=http://127.0.0.1:8000
```

If `SUPABASE_URL` is empty, the API uses a local SQLite file (`backend/prana_ledger.db`) that blocks UPDATE and DELETE on ledger rows.

Backend:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Frontend:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`. Sample logins use password `prana123`.

## Routes

| Route | Page |
| --- | --- |
| `/` | Landing page |
| `/gateway` | Triangle gateway (patient / doctor / hospital) |
| `/patient` | Patient portal |
| `/doctor` | Doctor console |
| `/doctor/[id]` | Public doctor profile |
| `/hospital` | Hospital admin sign-in |
| `/hospital/[slug]` | Hospital admin workspace |
| `/[slug]` | Public hospital page |
| `/about` | About this template |

## Optional Supabase

In the SQL editor, run `supabase/migrations/001_immutable_ledger.sql`, `supabase/migrations/002_features_expansion.sql`, then `supabase/seed.sql`. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Encrypted fields (phones, location, report files/text) work the same in Postgres — the API encrypts before writing and decrypts after reading.

## Checks

```powershell
backend\.venv\Scripts\pytest.exe backend\tests\test_api.py -v
cd frontend && npx tsc --noEmit && npm run build
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `ChunkLoadError: Loading chunk app/... failed (timeout)` in dev | The `.next-dev` cache is stale after code edits while `next dev` was running. Stop the dev server, run `npm run clean` inside `frontend/`, then `npm run dev` again and hard-refresh the browser (Ctrl+Shift+R). |
| 503 on chat or brief | Gemini/OpenRouter key missing or rate-limited |
| Voice silent | Chrome; allow microphone |
| Empty doctor queue | You registered a new doctor; use the sample doctors |

## License

MIT — see [LICENSE](LICENSE).
