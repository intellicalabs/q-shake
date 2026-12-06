import { randomUUID } from 'node:crypto';
import {
  closeSync, constants, fchmodSync, fstatSync, fsyncSync, linkSync,
  mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, formatEther, http, isAddress, keccak256, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { hederaTestnet } from 'viem/chains';

const dataDir = fileURLToPath(new URL('../local-data/', import.meta.url));
const artifactPath = new URL('../out/Settlement.sol/Settlement.json', import.meta.url);
const deploymentPath = join(dataDir, 'hedera-deployment.json');
const journalPath = join(dataDir, 'hedera-deployment.pending.json');
const rpcUrl = 'https://testnet.hashio.io/api';
const mirrorAccounts = 'https://testnet.mirrornode.hedera.com/api/v1/accounts/';
const faucetUrl = 'https://portal.hedera.com/faucet';
const chainId = 296;
const feeCap = parseEther('5');
const bytes32 = /^0x[\da-f]{64}$/i;
const bytecode = /^0x(?:[\da-f]{2})+$/i;

class OperatorError extends Error {}

function requireCondition(ok, message) {
  if (!ok) throw new OperatorError(message);
}

function writeNewFile(path, text) {
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  const fd = openSync(temporaryPath, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    try {
      linkSync(temporaryPath, path);
      const directory = openSync(dataDir, 'r');
      try {
        fsyncSync(directory);
      } finally {
        closeSync(directory);
      }
      return true;
    } catch (error) {
      if (error.code === 'EEXIST') return false;
      throw error;
    }
  } finally {
    unlinkSync(temporaryPath);
  }
}

function loadAccount(role, provision) {
  const path = join(dataDir, `hedera-${role}.key`);
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    requireCondition(provision, 'Create the Hedera testnet keys with the keys command first.');
    writeNewFile(path, `${generatePrivateKey()}\n`);
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  }
  let key;
  try {
    const info = fstatSync(fd);
    requireCondition(info.isFile() && info.nlink === 1 && info.size <= 128, `Invalid Hedera ${role} key file.`);
    if ((info.mode & 0o777) !== 0o600) fchmodSync(fd, 0o600);
    key = readFileSync(fd, 'utf8').trim();
  } finally {
    closeSync(fd);
  }
  requireCondition(bytes32.test(key), `Invalid Hedera ${role} key file.`);
  try {
    return privateKeyToAccount(key);
  } catch {
    throw new OperatorError(`Invalid Hedera ${role} key file.`);
  }
}

function readRecord(path) {
  try {
    const record = JSON.parse(readFileSync(path, 'utf8'));
    requireCondition(bytes32.test(record?.txHash) && bytes32.test(record.runtimeCodeHash),
      'Invalid Hedera deployment record.');
    return record;
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    if (error instanceof OperatorError) throw error;
    throw new OperatorError('Could not read the Hedera deployment record.');
  }
}

async function aliasStatus(address) {
  let response;
  try {
    response = await fetch(`${mirrorAccounts}${address.toLowerCase()}`, { signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new OperatorError('Could not reach the Hedera testnet mirror node.');
  }
  if (response.status === 404) return { status: 'unfunded' };
  requireCondition(response.ok, `Hedera testnet mirror node returned HTTP ${response.status}.`);
  const account = await response.json();
  requireCondition(typeof account.account === 'string' && /^\d+\.\d+\.\d+$/.test(account.account)
    && account.evm_address?.toLowerCase() === address.toLowerCase()
    && typeof account.deleted === 'boolean' && typeof account.receiver_sig_required === 'boolean',
  'Hedera testnet mirror node returned a mismatched account.');
  const status = account.deleted ? 'deleted' : account.receiver_sig_required ? 'receiver-signature-required' : 'active';
  return { status, accountId: account.account };
}

async function accountStatus(client, address) {
  const [alias, balance] = await Promise.all([aliasStatus(address), client.getBalance({ address })]);
  return { address, ...alias, balance };
}

function loadArtifact() {
  let artifact;
  try {
    artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
  } catch {
    throw new OperatorError('Build the Settlement.sol Foundry artifact with forge build.');
  }
  const initCode = artifact?.bytecode?.object;
  const runtimeCode = artifact?.deployedBytecode?.object;
  requireCondition(bytecode.test(initCode) && bytecode.test(runtimeCode), 'Invalid Settlement.sol Foundry artifact.');
  return { initCode, runtimeCodeHash: keccak256(runtimeCode) };
}

async function verifyDeployment(client, buyer, record) {
  let receipt;
  try {
    receipt = await client.waitForTransactionReceipt({
      hash: record.txHash, checkReplacement: false, pollingInterval: 2_000, timeout: 45_000,
    });
  } catch {
    throw new OperatorError(`Receipt unavailable for ${record.txHash}. Rerun deploy to check the same transaction.`);
  }
  requireCondition(receipt.transactionHash.toLowerCase() === record.txHash.toLowerCase()
    && receipt.status === 'success' && receipt.from.toLowerCase() === buyer.address.toLowerCase()
    && receipt.to === null && receipt.contractAddress && isAddress(receipt.contractAddress) && receipt.gasUsed > 0n,
  `Settlement deployment receipt failed verification for ${record.txHash}.`);
  const deployedCode = await client.getBytecode({ address: receipt.contractAddress });
  requireCondition(deployedCode && keccak256(deployedCode) === record.runtimeCodeHash,
    `Deployed runtime code does not match Settlement.sol for ${record.txHash}.`);
  return {
    address: receipt.contractAddress,
    runtimeCodeHash: record.runtimeCodeHash,
    txHash: record.txHash,
    gasUsed: receipt.gasUsed.toString(),
  };
}

async function deploy(client, buyer, seller) {
  const { initCode, runtimeCodeHash } = loadArtifact();
  const saved = readRecord(deploymentPath);
  let pending = saved ?? readRecord(journalPath);
  if (!pending) {
    const [payer, payee] = await Promise.all([
      accountStatus(client, buyer.address), aliasStatus(seller.address),
    ]);
    requireCondition(payer.status === 'active' && payer.balance > 0n,
      `Fund the buyer EVM address ${buyer.address} with testnet HBAR at ${faucetUrl}.`);
    requireCondition(payee.status === 'active',
      `The seller EVM address ${seller.address} must be an active account that accepts transfers. Use ${faucetUrl} to fund it.`);
    const [estimate, gasPrice, nonce] = await Promise.all([
      client.estimateGas({ account: buyer.address, data: initCode }),
      client.getGasPrice(),
      client.getTransactionCount({ address: buyer.address, blockTag: 'pending' }),
    ]);
    const gas = (estimate * 12n + 9n) / 10n;
    const maxFee = gas * gasPrice;
    requireCondition(maxFee > 0n && maxFee <= feeCap, `Deployment fee exceeds the ${formatEther(feeCap)} HBAR cap or is invalid.`);
    requireCondition(payer.balance >= maxFee,
      `Buyer ${buyer.address} needs a balance of at least ${formatEther(maxFee)} testnet HBAR to deploy.`);

    const serializedTransaction = await buyer.signTransaction({
      chainId, type: 'legacy', data: initCode, gas, gasPrice, nonce, value: 0n,
    });
    pending = { runtimeCodeHash, txHash: keccak256(serializedTransaction) };
    requireCondition(writeNewFile(journalPath, `${JSON.stringify(pending, null, 2)}\n`),
      'Another process recorded a deployment attempt. Rerun deploy to check its receipt.');
    console.log(`Reserved ${pending.txHash} for deployment with a ${formatEther(maxFee)} HBAR maximum gas fee.`);
    let submitted;
    try {
      submitted = await client.sendRawTransaction({ serializedTransaction });
    } catch {
      console.log(`Broadcast unconfirmed for ${pending.txHash}. Checking the original hash.`);
    }
    requireCondition(!submitted || submitted.toLowerCase() === pending.txHash,
      `Hashio returned an unexpected transaction hash. Check the reservation for ${pending.txHash}.`);
  }
  requireCondition(pending.runtimeCodeHash === runtimeCodeHash,
    'The deployment record and the current Settlement.sol artifact have different runtime hashes.');
  const verified = await verifyDeployment(client, buyer, pending);
  if (saved || !writeNewFile(deploymentPath, `${JSON.stringify(verified, null, 2)}\n`)) {
    const existing = readRecord(deploymentPath);
    requireCondition(Object.keys(verified).every((key) => existing?.[key] === verified[key]),
      'The saved Hedera deployment does not match the verified receipt.');
  }
  console.log(JSON.stringify(verified, null, 2));
}

async function main() {
  const [command, extra] = process.argv.slice(2);
  requireCondition(['keys', 'status', 'deploy'].includes(command) && extra === undefined,
    'Usage: node --env-file-if-exists=.env.local scripts/hedera-testnet.mjs keys|status|deploy');
  const provision = command === 'keys';
  if (provision) mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const buyer = loadAccount('buyer', provision);
  const seller = loadAccount('seller', provision);
  requireCondition(buyer.address !== seller.address, 'Hedera testnet buyer and seller must use separate keys.');
  if (provision) {
    console.log(JSON.stringify({ chainId, buyer: buyer.address, seller: seller.address, faucet: faucetUrl }, null, 2));
    return;
  }

  const client = createPublicClient({
    chain: hederaTestnet,
    transport: http(rpcUrl, { retryCount: 0, timeout: 12_000 }),
  });
  requireCondition(await client.getChainId() === chainId, 'Hashio returned the wrong chain ID for Hedera testnet.');
  if (command === 'deploy') return deploy(client, buyer, seller);

  const [buyerStatus, sellerStatus] = await Promise.all([
    accountStatus(client, buyer.address), accountStatus(client, seller.address),
  ]);
  const formatStatus = ({ balance, ...account }) => ({ ...account, balanceHbar: formatEther(balance) });
  const saved = readRecord(deploymentPath);
  const pending = saved ? undefined : readRecord(journalPath);
  console.log(JSON.stringify({
    chainId, buyer: formatStatus(buyerStatus), seller: formatStatus(sellerStatus), faucet: faucetUrl,
    deployment: saved, pendingTxHash: pending?.txHash,
  }, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(error instanceof OperatorError ? error.message : 'Hedera testnet command failed. Check local files and RPC connectivity.');
  process.exitCode = 1;
}
