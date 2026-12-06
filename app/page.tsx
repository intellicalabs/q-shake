import { redirect } from 'next/navigation';
import { publicConfig } from '../lib/demo-server';
import Dashboard from './dashboard';

export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.QH_HEDERA_LOCAL !== '1' && process.env.QH_HOSTED !== '1') redirect('/seller');
  const { view } = await searchParams;
  return <Dashboard {...publicConfig()} initialView={view === 'result' ? 'result' : 'run'} />;
}
