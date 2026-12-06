import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { IBM_Plex_Sans_Condensed, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '600', '700'], variable: '--font-mono' });
const display = IBM_Plex_Sans_Condensed({ subsets: ['latin'], weight: ['500', '600'], variable: '--font-display' });

export const metadata: Metadata = {
  title: 'Q-Handshake',
  description: 'Private research. Public settlement. Guarded DeFi execution.',
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" className={`${mono.variable} ${display.variable}`}><body>{children}</body></html>;
}
