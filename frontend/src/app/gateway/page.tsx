import Link from "next/link";
import "./home.css";

export default function GatewayPage() {
  return (
    <div className="home">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="home-bar">
        <div className="home-brand-wrap">
          <span className="home-kicker">open-source clinic template</span>
          <Link href="/gateway" className="home-brand">
            <img src="/prana-mark.svg" alt="" width={28} height={28} />
            PRANA AI
          </Link>
          <span className="home-kicker">patient · doctor · hospital</span>
        </div>
        <Link href="/about">About</Link>
      </header>

      <main id="main-content" className="home-stage">
        <div className="tri">
          <svg viewBox="0 0 100 86" aria-hidden="true">
            <polygon
              points="50,4 4,82 96,82"
              fill="none"
              stroke="#cfc8bc"
              strokeWidth="0.6"
            />
          </svg>
          <Link href="/hospital" className="node hospital">
            Hospital
          </Link>
          <Link href="/doctor" className="node doctor">
            Doctor
          </Link>
          <Link href="/patient" className="node patient">
            Patient
          </Link>
        </div>
      </main>

      <footer className="home-foot">
        <span>Prana AI · MIT licensed</span>
        <a href="/about">About</a>
      </footer>
    </div>
  );
}