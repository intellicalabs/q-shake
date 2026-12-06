import Link from 'next/link';
import type { ReactNode } from 'react';

export type View = 'run' | 'result' | 'seller';

/** Shared header. `tabs` lets the dashboard swap RUN/RESULT in place so run state survives. */
export function TopBar({ active, status, tabs }: { active: View; status: string; tabs?: ReactNode }) {
  return (
    <header className="top-bar">
      <Link href="/" className="brand"><span aria-hidden="true" className="mark">Q<span>/</span>H</span> Q-Handshake</Link>
      <nav className="nav-tabs" aria-label="Sections">
        {tabs ?? <>
          <Link className={active === 'run' ? 'nav-tab active' : 'nav-tab'} href="/">Run</Link>
          <Link className={active === 'result' ? 'nav-tab active' : 'nav-tab'} href="/?view=result">Result</Link>
        </>}
        <Link className={active === 'seller' ? 'nav-tab active' : 'nav-tab'} aria-current={active === 'seller' ? 'page' : undefined} href="/seller">Seller</Link>
      </nav>
      <span className="network-status">{status}</span>
    </header>
  );
}
