import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { foundry } from 'viem/chains';
import { verifyExport } from './verify-agreement.mjs';

const origin = process.argv[2] || 'http://127.0.0.1:3000';
const rpc = readFileSync('local-data/anvil-rpc.txt', 'utf8');
const contract = readFileSync('local-data/anvil-contract.txt', 'utf8');
const client = createPublicClient({ chain: foundry, transport: http(rpc), cacheTime: 0 });
const event = parseAbiItem('event PaymentSettled(bytes32 indexed commitment, address indexed payer, address indexed payee, uint256 amount)');
const options = { headers: { Origin: origin, 'Content-Type': 'application/json' }, method: 'POST' };
const request = (path, init) => fetch(new URL(`/api/demo/${path}`, origin), { signal: AbortSignal.timeout(20_000), ...init });

assert.equal((await request('run', { ...options, headers: { ...options.headers, Origin: 'https://invalid.example' }, body: '{"mode":"normal"}' })).status, 403);
assert.equal((await request('run', { ...options, body: JSON.stringify({ mode: 'normal', amountAtomic: '1' }) })).status, 400);

for (const mode of ['normal', 'intercept', 'impersonate', 'tamper']) {
  const before = await client.getBlockNumber();
  const submitted = await request('run', { ...options, body: JSON.stringify({ mode }) });
  assert.equal(submitted.status, 202);
  const { runId } = await submitted.json();
  const query = `?runId=${runId}`;
  const stream = await request(`events${query}`);
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  const events = await stream.text();
  assert.match(events, /event: complete/);
  const resumed = await request(`events${query}`, { headers: { 'Last-Event-ID': '1' } });
  assert.doesNotMatch(await resumed.text(), /^id: 1$/m);
  const status = await (await request(`status${query}`)).json();
  const agreement = await request(`agreement${query}`);
  const after = await client.getBlockNumber();
  if (mode === 'impersonate' || mode === 'tamper') {
    assert.equal(status.state, 'rejected');
    assert.equal(status.error, mode === 'impersonate' ? 'SELLER_SIGNATURE_INVALID' : 'QUOTE_SIGNATURE_INVALID');
    assert.equal(agreement.status, 404);
    assert.equal(status.report, undefined);
    assert.equal(status.payment, undefined);
    assert.equal(after, before);
    console.info(`${mode}: ${status.error}, zero transactions`);
  } else {
    assert.equal(status.state, 'delivered', JSON.stringify(status));
    assert.match(status.report, /Synthetic research/);
    assert.equal(agreement.status, 200);
    const exported = await agreement.json();
    const commitment = verifyExport(exported, readFileSync('local-data/buyer/ml-dsa65.pin'), readFileSync('local-data/seller/ml-dsa65.pin'));
    const logs = await client.getLogs({ address: contract, event, fromBlock: before + 1n, toBlock: after });
    assert.equal(logs.length, 1);
    assert.equal(logs[0].transactionHash, status.payment.txHash);
    assert.equal(logs[0].args.commitment, commitment);
    assert.equal(logs[0].args.amount.toString(), exported.agreement.quote.amountAtomic);
    assert.equal(logs[0].args.payer.toLowerCase(), exported.agreement.quote.payer);
    assert.equal(logs[0].args.payee.toLowerCase(), exported.agreement.quote.payee);
    const receipt = await client.getTransactionReceipt({ hash: status.payment.txHash });
    assert.equal(receipt.status, 'success');
    assert.equal(receipt.gasUsed.toString(), status.payment.gasUsed);
    if (mode === 'intercept') {
      assert.equal(status.observation.rejected, true);
      assert.doesNotMatch(status.observation.ciphertext, /Synthetic research/);
    }
    console.info(`${mode}: ${status.payment.txHash}, commitment ${commitment}, gas ${receipt.gasUsed}`);
  }
  await delay(1_050);
}
