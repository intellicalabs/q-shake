import type { Metadata } from 'next';
import { serviceId, SUITE } from '../../lib/ens-profile.mjs';
import { TopBar } from '../top-bar';

const sellerName = 'seller.qhandshake.eth';

export const metadata: Metadata = {
  title: 'Q-Handshake Seller',
  description: 'The Q-Handshake seller agent offers fixed-price synthetic research.',
};

export default function SellerPage() {
  return (
    <>
      <TopBar active="seller" status="ENS Sepolia" />
      <main className="page narrow">
        <section>
          <div className="label section-label">Research seller</div>
          <h1 className="seller-name">{sellerName}</h1>
          <p className="seller-lede">Fixed-price synthetic market research, delivered over an authenticated, encrypted session.</p>
        </section>
        <section className="section">
          <dl className="kv seller-kv">
            <div><dt>ENS name</dt><dd>{sellerName}</dd></div>
            <div><dt>Service ID</dt><dd>{serviceId}</dd></div>
            <div><dt>Cryptographic suite</dt><dd className="hash">{SUITE.split('+').join(' · ')}</dd></div>
            <div><dt>Settlement</dt><dd>Hedera Testnet</dd></div>
          </dl>
        </section>
        <section className="section" aria-label="How a purchase works">
          <div className="label section-label">How a purchase works</div>
          <ol className="steps" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            <li>01 Verify signed quote</li><li className="arrow" aria-hidden="true">→</li>
            <li>02 Pay on Hedera</li><li className="arrow" aria-hidden="true">→</li>
            <li>03 Decrypt report</li>
          </ol>
          <p className="note">The buyer verifies the signed quote and the settlement receipt before it decrypts the research. Purchases run in the local demo. Report data is synthetic.</p>
        </section>
      </main>
      <footer className="footer"><p>ML-KEM-768 · ML-DSA-65 · HKDF-SHA-256 · AES-256-GCM</p></footer>
    </>
  );
}
