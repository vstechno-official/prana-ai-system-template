"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Building2, Eye, EyeOff, Loader2 } from "lucide-react";
import { api } from "@/lib/api";

const DESK_KEY = "prana_desk";

export default function HospitalLoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "create">("signin");
  const [checkingSession, setCheckingSession] = useState(true);

  const [loginName, setLoginName] = useState("");
  const [pin, setPin] = useState("");
  const [showDeskPin, setShowDeskPin] = useState(false);

  const [hospName, setHospName] = useState("");
  const [hospCity, setHospCity] = useState("");
  const [newHospPin, setNewHospPin] = useState("");
  const [showNewHospPin, setShowNewHospPin] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const raw = window.sessionStorage.getItem(DESK_KEY);
    if (!raw) {
      setCheckingSession(false);
      return;
    }
    try {
      const saved = JSON.parse(raw) as { slug?: string; pin?: string };
      if (saved.slug && saved.pin) {
        router.replace(`/hospital/${encodeURIComponent(saved.slug)}`);
        return;
      }
    } catch {
      window.sessionStorage.removeItem(DESK_KEY);
    }
    setCheckingSession(false);
  }, [router]);

  async function handleSignIn(event: React.FormEvent) {
    event.preventDefault();
    const needle = loginName.trim().toLowerCase();
    if (!needle || !pin.trim()) return;

    setBusy(true);
    setError(null);
    try {
      const profiles = await api.getProfiles();
      const match = profiles.hospitals.find(
        (h) => h.name.toLowerCase() === needle || (h.slug || "").toLowerCase() === needle
      );
      if (!match?.slug) {
        setError("No hospital found with that name or slug.");
        return;
      }
      await api.openHospitalDesk(match.slug, pin);
      window.sessionStorage.setItem(DESK_KEY, JSON.stringify({ slug: match.slug, pin }));
      router.push(`/hospital/${encodeURIComponent(match.slug)}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not sign in to hospital admin desk.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateHospital(event: React.FormEvent) {
    event.preventDefault();
    if (!hospName.trim() || !hospCity.trim()) return;
    const trimmedPin = newHospPin.trim();
    if (trimmedPin && trimmedPin.length < 4) {
      setError("Desk password must be at least 4 characters.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const created = await api.registerHospital({
        name: hospName.trim(),
        city: hospCity.trim(),
        departments: ["General Medicine"],
        pin: trimmedPin || undefined,
      });
      const effectivePin = trimmedPin || "prana123";
      if (!created.slug) {
        setError("Hospital was created without a route slug.");
        return;
      }
      await api.openHospitalDesk(created.slug, effectivePin);
      window.sessionStorage.setItem(
        DESK_KEY,
        JSON.stringify({ slug: created.slug, pin: effectivePin })
      );
      router.push(`/hospital/${encodeURIComponent(created.slug)}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not create hospital.");
    } finally {
      setBusy(false);
    }
  }

  if (checkingSession) {
    return (
      <main className="hosp-auth-shell">
        <div className="hosp-auth-loading">
          <Loader2 className="h-5 w-5 animate-spin text-[#1e3a5f]" />
          <span>Checking hospital session...</span>
        </div>
        <style jsx>{`
          .hosp-auth-shell {
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            background: #f4f3ef;
            color: #1c1b19;
            font-family: "Jura", sans-serif;
          }
          .hosp-auth-loading {
            display: flex;
            align-items: center;
            gap: 0.65rem;
            border: 1px solid #d6d3cb;
            background: #ffffff;
            padding: 1rem 1.5rem;
            font-weight: 600;
          }
        `}</style>
      </main>
    );
  }

  return (
    <main className="hosp-auth-shell">
      <div className="hosp-auth-container">
        <div className="hosp-auth-nav">
          <Link href="/gateway" className="hosp-nav-link">
            <ArrowLeft className="h-4 w-4" />
            Back to Home
          </Link>
          <Link href="/about" className="hosp-nav-about">
            About
          </Link>
        </div>

        <div className="hosp-auth-header">
          <Building2 className="mx-auto h-9 w-9 text-[#1e3a5f]" />
          <h1>Hospital Admin</h1>
          <p>Sign in with your hospital name and desk password, or register a new hospital.</p>
        </div>

        <div className="hosp-auth-card">
          <div className="hosp-tabs">
            <button
              type="button"
              className={mode === "signin" ? "active" : ""}
              onClick={() => {
                setMode("signin");
                setError(null);
              }}
            >
              Sign in
            </button>
            <button
              type="button"
              className={mode === "create" ? "active" : ""}
              onClick={() => {
                setMode("create");
                setError(null);
              }}
            >
              Create hospital
            </button>
          </div>

          {mode === "signin" ? (
            <form onSubmit={handleSignIn} className="hosp-form">
              <div className="field">
                <label htmlFor="hospital-login-name">Hospital name or slug</label>
                <input
                  id="hospital-login-name"
                  value={loginName}
                  onChange={(e) => setLoginName(e.target.value)}
                  placeholder="Enter hospital name"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="hospital-login-pin">Desk password</label>
                <div className="pin-box">
                  <input
                    id="hospital-login-pin"
                    type={showDeskPin ? "text" : "password"}
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Enter desk password"
                    required
                  />
                  <button
                    type="button"
                    className="pin-toggle"
                    onClick={() => setShowDeskPin((v) => !v)}
                    aria-label={showDeskPin ? "Hide desk password" : "Show desk password"}
                  >
                    {showDeskPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error ? (
                <div role="alert" className="hosp-error">
                  {error}
                </div>
              ) : null}

              <button type="submit" disabled={busy} className="hosp-submit">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Open Admin Desk
              </button>
            </form>
          ) : (
            <form onSubmit={handleCreateHospital} className="hosp-form">
              <div className="field">
                <label htmlFor="new-hospital-name">Hospital name</label>
                <input
                  id="new-hospital-name"
                  value={hospName}
                  onChange={(e) => setHospName(e.target.value)}
                  placeholder="e.g. City Care Hospital"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="new-hospital-city">City</label>
                <input
                  id="new-hospital-city"
                  value={hospCity}
                  onChange={(e) => setHospCity(e.target.value)}
                  placeholder="e.g. Pune"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="new-hospital-pin">Desk password (optional, min 4 chars)</label>
                <div className="pin-box">
                  <input
                    id="new-hospital-pin"
                    type={showNewHospPin ? "text" : "password"}
                    value={newHospPin}
                    onChange={(e) => setNewHospPin(e.target.value)}
                    placeholder="Defaults to prana123 if blank"
                    minLength={4}
                  />
                  <button
                    type="button"
                    className="pin-toggle"
                    onClick={() => setShowNewHospPin((v) => !v)}
                    aria-label={showNewHospPin ? "Hide new hospital password" : "Show new hospital password"}
                  >
                    {showNewHospPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error ? (
                <div role="alert" className="hosp-error">
                  {error}
                </div>
              ) : null}

              <button type="submit" disabled={busy} className="hosp-submit">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Create &amp; Open Admin Desk
              </button>
            </form>
          )}
        </div>
      </div>

      <style jsx>{`
        .hosp-auth-shell {
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 1.5rem 1rem;
          background: #f4f3ef;
          color: #1c1b19;
          font-family: "Jura", sans-serif;
        }
        .hosp-auth-container {
          width: 100%;
          max-width: 30rem;
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }
        .hosp-auth-nav {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .hosp-auth-nav :global(.hosp-nav-link) {
          display: inline-flex;
          align-items: center;
          gap: 0.45rem;
          border: 1px solid #cbd5e1;
          background: #ffffff;
          padding: 0.5rem 0.85rem;
          font-size: 0.8rem;
          font-weight: 700;
          color: #1c1b19;
          text-decoration: none;
        }
        .hosp-auth-nav :global(.hosp-nav-link:hover) {
          border-color: #1e3a5f;
          color: #1e3a5f;
        }
        .hosp-auth-nav :global(.hosp-nav-about) {
          font-size: 0.8rem;
          font-weight: 700;
          color: #1e3a5f;
          text-decoration: none;
        }
        .hosp-auth-nav :global(.hosp-nav-about:hover) {
          text-decoration: underline;
        }
        .hosp-auth-header {
          text-align: center;
        }
        .hosp-auth-header h1 {
          margin-top: 0.5rem;
          font-family: "Sledge", "Jura", sans-serif;
          font-size: 1.85rem;
          font-weight: 700;
          color: #111827;
        }
        .hosp-auth-header p {
          margin-top: 0.25rem;
          font-size: 0.9rem;
          color: #4b5563;
        }
        .hosp-auth-card {
          border: 1px solid #d6d3cb;
          background: #ffffff;
          padding: 1.5rem;
        }
        .hosp-tabs {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          border: 1px solid #d6d3cb;
          background: #f4f3ef;
          padding: 0.25rem;
        }
        .hosp-tabs button {
          padding: 0.5rem;
          border: 0;
          background: transparent;
          font-family: inherit;
          font-size: 0.78rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: #52504b;
          cursor: pointer;
        }
        .hosp-tabs button.active {
          background: #1e3a5f;
          color: #ffffff;
        }
        .hosp-form {
          margin-top: 1.15rem;
          display: flex;
          flex-direction: column;
          gap: 0.9rem;
        }
        .field {
          display: flex;
          flex-direction: column;
          gap: 0.3rem;
        }
        .field label {
          font-size: 0.75rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: #52504b;
        }
        .field input {
          width: 100%;
          border: 1px solid #d6d3cb;
          background: #faf9f6;
          padding: 0.6rem 0.75rem;
          font-family: inherit;
          font-size: 0.95rem;
          color: #1c1b19;
        }
        .field input:focus {
          outline: none;
          border-color: #1e3a5f;
        }
        .pin-box {
          display: flex;
          align-items: center;
          border: 1px solid #d6d3cb;
          background: #faf9f6;
        }
        .pin-box:focus-within {
          border-color: #1e3a5f;
        }
        .pin-box input {
          border: 0;
          flex: 1;
          background: transparent;
        }
        .pin-toggle {
          border: 0;
          background: transparent;
          padding: 0.55rem 0.7rem;
          color: #52504b;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
        }
        .hosp-error {
          border: 1px solid #e0b4b4;
          background: #f9efef;
          padding: 0.55rem 0.75rem;
          font-size: 0.82rem;
          font-weight: 600;
          color: #6e0f0f;
        }
        .hosp-submit {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.5rem;
          width: 100%;
          border: 0;
          background: #1e3a5f;
          color: #ffffff;
          padding: 0.75rem 1rem;
          font-family: inherit;
          font-size: 0.85rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          cursor: pointer;
        }
        .hosp-submit:hover:not(:disabled) {
          background: #162c48;
        }
        .hosp-submit:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }
      `}</style>
    </main>
  );
}
