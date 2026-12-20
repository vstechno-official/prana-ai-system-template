import Link from "next/link";

const ROLES = [
  {
    name: "Patient",
    body: "Pick a doctor by language and specialty, book a slot, answer one intake question at a time, and upload a lab PDF that is parsed in the browser. After the visit, questions are answered only from the notes the doctor locked.",
  },
  {
    name: "Doctor",
    body: "See the queue, generate a visit brief from the intake chat plus report text, lock after-visit instructions, and review the append-only record log. Brief rules live in Settings.",
  },
  {
    name: "Hospital",
    body: "Manage doctors, appointments, fees, and certificates, and publish a custom hospital page with booking, reviews, and Prana widgets.",
  },
];

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-white text-[#111111]">
      <div className="mx-auto max-w-[660px] px-5 py-12">
        <nav className="mb-10 flex flex-wrap items-center justify-between gap-4 border-b border-[#e5e5e5] pb-4 text-sm text-[#555555]">
          <Link href="/gateway" className="text-[#111111] hover:underline">
            ← PRANA AI
          </Link>
          <div className="flex items-center gap-5">
            <Link href="/patient" className="hover:text-[#111111] hover:underline">
              Patient
            </Link>
            <Link href="/doctor" className="hover:text-[#111111] hover:underline">
              Doctor
            </Link>
            <Link href="/hospital" className="hover:text-[#111111] hover:underline">
              Hospital
            </Link>
          </div>
        </nav>

        <article className="space-y-6 text-[16px] leading-[1.7] text-[#222222]">
          <header className="space-y-2">
            <h1 className="text-3xl text-[#111111]">Prana AI</h1>
            <p className="text-sm text-[#666666]">
              An open-source clinic intake and follow-up template. Fork it, point it at
              your own clinic, and replace the sample data.
            </p>
          </header>

          <p>
            Prana is a three-role system: patient, doctor, and hospital. Each role has its
            own portal, and the three share one backend.
          </p>

          <ul className="list-disc space-y-2 pl-5">
            {ROLES.map((role) => (
              <li key={role.name}>
                <strong>{role.name}:</strong> {role.body}
              </li>
            ))}
          </ul>

          <p>
            The model does <strong>not</strong> diagnose or invent medicines. After-visit
            chat may only use the doctor&apos;s locked notes. Emergencies: call{" "}
            <strong>112</strong>. The in-app emergency screen only writes a priority note on
            the doctor&apos;s queue.
          </p>

          <h2 className="text-xl text-[#111111]">Make it yours</h2>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              Sample accounts and seed hospitals live in{" "}
              <code>backend/app/db/seed_data.py</code>.
            </li>
            <li>
              Branding strings and the mark are in{" "}
              <code>frontend/src/app/layout.tsx</code> and{" "}
              <code>frontend/public/prana-mark.svg</code>.
            </li>
            <li>
              Model keys go in <code>.env</code>; see <code>.env.example</code>.
            </li>
          </ul>
        </article>

        <footer className="mt-14 flex flex-wrap items-center gap-5 border-t border-[#e5e5e5] pt-5 text-sm text-[#666666]">
          <span>MIT licensed</span>
          <Link href="/gateway" className="hover:text-[#111111] hover:underline">
            Gateway
          </Link>
        </footer>
      </div>
    </div>
  );
}