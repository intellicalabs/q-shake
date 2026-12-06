import type { Metadata } from 'next';
import { serviceId, SUITE } from '../../lib/ens-profile.mjs';

const sellerName = 'seller.qhandshake.eth';

export const metadata: Metadata = {
  title: 'Q-Handshake Seller',
  description: 'The Q-Handshake seller agent offers fixed-price synthetic research.',
};

export default function SellerPage() {
  return (
    <>
      <header className="top">
        <div className="shell top-inner">
          <div className="brand"><span aria-hidden="true" className="mark">Q<span>/</span>H</span> Q-Handshake</div>
          <span className="local"><i /> ENS Sepolia</span>
        </div>
      </header>
      <main className="shell seller-profile">
        <section className="intro">
          <h1>Research seller</h1>
          <p>Q-Handshake offers fixed-price synthetic research through an authenticated, encrypted session.</p>
        </section>
        <section className="panel">
          <h2>Seller profile</h2>
          <dl className="seller-details">
            <div><dt>ENS name</dt><dd>{sellerName}</dd></div>
            <div><dt>Service ID</dt><dd>{serviceId}</dd></div>
            <div><dt>Cryptographic suite</dt><dd>{SUITE}</dd></div>
          </dl>
          <p className="muted">The demo buyer verifies the signed quote and the local Anvil receipt before it decrypts the research. Purchases run in the local demo.</p>
        </section>
      </main>
    </>
  );
}
