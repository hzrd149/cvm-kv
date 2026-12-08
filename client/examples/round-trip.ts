import { createInterface } from 'node:readline/promises';
import { PrivateKeySigner } from '@contextvm/sdk/signer';
import { decode, npubEncode } from 'nostr-tools/nip19';
import { generateSecretKey } from 'nostr-tools/pure';
import { bytesToHex } from 'nostr-tools/utils';
import { createKv } from '@hzrd149/cvm-kv';
import { connect } from '@hzrd149/cvm-kv/nostr';

const user = new PrivateKeySigner(bytesToHex(generateSecretKey()));
console.log(`Disposable user for ALLOW_PUBKEYS: ${npubEncode(await user.getPublicKey())}`);
const terminal = createInterface({ input: process.stdin, output: process.stdout });
let address: string;
try {
  address = (await terminal.question('Start the server, then paste its nprofile: ')).trim();
} finally {
  terminal.close();
}
const profile = decode(address);
if (profile.type !== 'nprofile' || !profile.data.relays?.length) {
  throw Error('Expected a server nprofile containing relay hints');
}

const session = new PrivateKeySigner(bytesToHex(generateSecretKey()));
const connection = await connect(profile.data.pubkey, profile.data.relays, session);
try {
  await connection.login(user);
  try {
    const kv = createKv(connection.call, 'connection-check');
    const key = crypto.randomUUID();
    await kv.setMany([{ key, value: 'hello', ttlMs: 60_000 }]);
    const [result] = await kv.getMany([key]);
    if (!result?.found || result.value !== 'hello') throw Error('Read-back did not match the write');
    console.log('Verified encrypted login, write, and read-back.');
  } finally {
    await connection.logout();
  }
} finally {
  await connection.close();
}
