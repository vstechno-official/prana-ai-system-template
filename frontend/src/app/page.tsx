import Link from "next/link";
import {
  ArrowRight,
  Building2,
  FileText,
  Languages,
  Lock,
  PhoneCall,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from "lucide-react";

const PORTALS = [
  {
    id: "patient",
    title: "Patient",
    subtitle: "Prepare for your visit & follow care plans",
    href: "/patient",
    accent: "border-t-[#0F5C52]",
    badge: "bg-[#0F5C52] text-white",
    button: "bg-[#0F5C52] hover:bg-[#0B473F] text-white",
    icon: UserRound,
    features: [
      "Filter doctors by specialty, language, skills, experience, and reviews",
      "Book a slot and answer one intake question at a time",
      "Upload lab PDFs — parsed locally in your browser",
      "Ask after-visit questions answered only from locked doctor notes",
    ],
    cta: "Open Patient Portal",
  },
  {
    id: "doctor",
    title: "Doctor",
    subtitle: "Review briefs, lab Mini-Drive & lock instructions",
    href: "/doctor",
    accent: "border-t-[#1E3A5F]",
    badge: "bg-[#1E3A5F] text-white",
    button: "bg-[#1E3A5F] hover:bg-[#162C49] text-white",
    icon: Stethoscope,
    features: [
      "View live patient queue with priority emergency & escalation flags",
      "Generate structured visit briefs from intake chat and lab text",
      "Review patient allergies and uploaded reports in Health Mini-Drive",
      "Lock after-visit instructions, medications, and red-flag triggers",
    ],
    cta: "Open Doctor Portal",
  },
  {
    id: "hospital",
    title: "Hospital",
    subtitle: "Manage clinic operations, fees & custom pages",
    href: "/hospital",
    accent: "border-t-[#8C1515]",
    badge: "bg-[#8C1515] text-white",
    button: "bg-[#8C1515] hover:bg-[#6E0F0F] text-white",
    icon: Building2,
    features: [
      "Oversee clinic queues, doctor schedules, and patient flow",
      "Configure appointment fees and doctor revenue splits",
      "Publish a custom hospital page with live booking and reviews",
      "Store and organize hospital accreditations and certificates",
    ],
    cta: "Open Hospital Portal",
  },
] as const;

const SAFEGUARDS = [
  {
    icon: ShieldCheck,
    title: "No Automated Diagnosis",
    description:
      "Prana does not diagnose conditions or invent prescriptions. Clinical decisions stay strictly with the doctor.",
  },
  {
    icon: Lock,
    title: "Locked After-Visit Notes",
    description:
      "Post-visit Q&A answers only from the instructions your doctor explicitly locked—flagging anything outside them.",
  },
  {
    icon: FileText,
    title: "Browser-First Lab PDFs",
    description:
      "Lab reports are read directly in your browser so sensitive text stays on your device until you send your intake.",
  },
  {
    icon: Languages,
    title: "English, Hindi & Marathi",
    description:
      "Patients can communicate in the language they are most comfortable with for clearer intake.",
  },
] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#F4F3EF] text-[#1C1B19]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-[#D6D3CB] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <Link
            href="/"
            className="inline-flex items-center gap-3 text-[#1C1B19] no-underline"
          >
            <img
              src="/prana-mark.svg"
              alt="Prana AI mark"
              width={32}
              height={32}
            />
            <span className="flex flex-col leading-none">
              <span className="text-[11px] uppercase tracking-[0.14em] text-[#52504B]">
                Clinic Intake Template
              </span>
              <span className="font-title text-xl tracking-wide text-[#1C1B19]">
                PRANA AI
              </span>
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="flex flex-wrap items-center gap-5 text-sm font-semibold text-[#52504B]"
          >
            <Link
              href="/patient"
              className="transition-colors hover:text-[#0F5C52]"
            >
              Patient
            </Link>
            <Link
              href="/doctor"
              className="transition-colors hover:text-[#1E3A5F]"
            >
              Doctor
            </Link>
            <Link
              href="/hospital"
              className="transition-colors hover:text-[#8C1515]"
            >
              Hospital
            </Link>
            <Link
              href="/about"
              className="transition-colors hover:text-[#1C1B19]"
            >
              About
            </Link>
            <span className="inline-flex items-center gap-1.5 border border-[#8C1515]/40 bg-[#F9EFEF] px-3 py-1 text-xs font-semibold text-[#8C1515]">
              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
              Emergency: Call 112
            </span>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main id="main-content" className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-5 pt-12 pb-10 sm:pt-16 sm:pb-12">
          <div className="max-w-3xl space-y-5">
            <div className="inline-flex items-center gap-2 border border-[#D6D3CB] bg-white px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#52504B]">
              <span>Clinic Intake &amp; Follow-Up System</span>
            </div>

            <h1 className="font-title text-4xl leading-[1.12] text-[#1C1B19] sm:text-5xl">
              Connecting{" "}
              <span className="text-[#0F5C52]">Patients</span>,{" "}
              <span className="text-[#1E3A5F]">Doctors</span>, and{" "}
              <span className="text-[#8C1515]">Hospitals</span>.
            </h1>

            <p className="text-lg leading-relaxed text-[#52504B] sm:text-xl">
              Patients prepare for visits with structured intake and browser-parsed
              lab reports. Doctors review concise visit briefs and lock after-visit
              instructions. Hospitals manage queues, rosters, fees, and public pages.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/patient"
                className="inline-flex items-center gap-2 bg-[#0F5C52] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B473F]"
              >
                Enter as Patient
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/doctor"
                className="inline-flex items-center gap-2 bg-[#1E3A5F] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#162C49]"
              >
                Enter as Doctor
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/hospital"
                className="inline-flex items-center gap-2 border border-[#8C1515] bg-white px-5 py-2.5 text-sm font-semibold text-[#8C1515] transition-colors hover:bg-[#F9EFEF]"
              >
                Hospital Admin
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>

        {/* Three Role Portals */}
        <section
          aria-labelledby="portals-heading"
          className="mx-auto max-w-6xl px-5 py-6"
        >
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2
                id="portals-heading"
                className="font-title text-2xl text-[#1C1B19] sm:text-3xl"
              >
                Choose Your Portal
              </h2>
              <p className="text-sm text-[#52504B]">
                Select a role below to open the dedicated workspace.
              </p>
            </div>
            <Link
              href="/gateway"
              className="text-sm font-semibold text-[#52504B] underline underline-offset-4 hover:text-[#1C1B19]"
            >
              View triangle gateway →
            </Link>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {PORTALS.map((portal) => {
              const Icon = portal.icon;
              return (
                <article
                  key={portal.id}
                  className={`flex flex-col justify-between border border-[#D6D3CB] border-t-4 bg-white p-6 ${portal.accent}`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <span
                        className={`inline-flex h-10 w-10 items-center justify-center ${portal.badge}`}
                      >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#6E6B64]">
                        Portal
                      </span>
                    </div>

                    <div>
                      <h3 className="font-title text-2xl text-[#1C1B19]">
                        {portal.title}
                      </h3>
                      <p className="mt-1 text-sm font-medium text-[#52504B]">
                        {portal.subtitle}
                      </p>
                    </div>

                    <ul className="space-y-2.5 border-t border-[#E9E7E0] pt-4 text-sm text-[#1C1B19]">
                      {portal.features.map((feature) => (
                        <li key={feature} className="flex items-start gap-2">
                          <span
                            className="mt-2 h-1.5 w-1.5 shrink-0 bg-[#6E6B64]"
                            aria-hidden="true"
                          />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 pt-2">
                    <Link
                      href={portal.href}
                      className={`inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold transition-colors ${portal.button}`}
                    >
                      {portal.cta}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Clinical Guardrails & Design Principles */}
        <section
          aria-labelledby="safeguards-heading"
          className="mx-auto max-w-6xl px-5 py-12"
        >
          <div className="border border-[#D6D3CB] bg-white p-6 sm:p-8">
            <h2
              id="safeguards-heading"
              className="font-title text-2xl text-[#1C1B19]"
            >
              Clinical Guardrails
            </h2>
            <p className="mt-1 text-sm text-[#52504B]">
              Supports pre-visit preparation and post-visit follow-up without replacing medical judgment.
            </p>

            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {SAFEGUARDS.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="space-y-2">
                    <div className="inline-flex h-9 w-9 items-center justify-center border border-[#D6D3CB] bg-[#F4F3EF] text-[#1C1B19]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <h3 className="font-title text-base text-[#1C1B19]">
                      {item.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-[#52504B]">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#D6D3CB] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 text-sm text-[#52504B]">
          <div>
            <span className="font-semibold text-[#1C1B19]">Prana AI</span> ·
            Open-source clinic intake template
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/about" className="hover:underline">
              About
            </Link>
            <Link href="/gateway" className="hover:underline">
              Gateway
            </Link>
            <a
              href="https://github.com/vstechno-official/prana-ai-system-template"
              target="_blank"
              rel="noreferrer"
              className="hover:underline"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
