import { redirect } from 'next/navigation';
import { publicConfig } from '../lib/demo-server';
import Dashboard from './dashboard';

export const dynamic = 'force-dynamic';

export default function Page() {
  if (!process.env.QH_ANVIL_RPC && process.env.QH_HEDERA_LOCAL !== '1') redirect('/seller');
  return <Dashboard {...publicConfig()} />;
}
