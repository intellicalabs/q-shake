export const modes = ['normal', 'intercept', 'impersonate', 'tamper'] as const;
export type Mode = typeof modes[number];
export const stages = ['resolving', 'authenticating', 'secured', 'quote_verified', 'paying', 'pending', 'paid', 'delivered', 'rejected', 'failed'] as const;
export type Stage = typeof stages[number];
export type DemoEvent = { id: number; stage: Stage; message: string; elapsedMs: number };
export type Payment = {
  commitment: string;
  chainId: string;
  settlementContract: string;
  payer: string;
  payee: string;
  amountAtomic: string;
  txHash?: string;
  gasUsed?: string;
  blockNumber?: string;
};
export type Observation = { ciphertext: string; rejected: boolean };
export type Snapshot = {
  id: string;
  mode: Mode;
  state: Stage;
  events: DemoEvent[];
  report?: string;
  observation?: Observation;
  payment?: Payment;
  error?: string;
  identitySource: 'local' | 'ens';
  hasAgreement: boolean;
};
