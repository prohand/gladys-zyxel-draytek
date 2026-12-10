import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SnmpClient,
  SnmpError,
  TAGS,
  compareOids,
  decodeMessage,
  encodeMessage,
  encodeOid,
  decodeOid,
} from '../src/snmp.js';
import { OIDS } from '../src/router.js';
import { createFakeAgent, routerMib } from './helpers/fakeRouter.js';

test('a GET request is encoded byte for byte like the RFC examples', () => {
  const message = encodeMessage({
    version: 0,
    community: 'public',
    pdu: {
      type: TAGS.GET_REQUEST,
      requestId: 1,
      varbinds: [{ oid: '1.3.6.1.2.1.1.1.0', type: TAGS.NULL }],
    },
  });
  assert.equal(
    message.toString('hex'),
    '302602010004067075626c6963a01902010102010002010030' + '0e300c06082b060102010101000500',
  );
});

test('messages survive an encode / decode round trip', () => {
  const varbinds = [
    { oid: '1.3.6.1.2.1.1.3.0', type: TAGS.TIMETICKS, value: 4_294_967_295 },
    { oid: '1.3.6.1.2.1.31.1.1.1.6.2', type: TAGS.COUNTER64, value: 2 ** 40 + 5 },
    { oid: '1.3.6.1.2.1.2.2.1.8.2', type: TAGS.INTEGER, value: -129 },
    { oid: '1.3.6.1.2.1.4.20.1.1.192.168.1.1', type: TAGS.IP_ADDRESS, value: '192.168.1.1' },
    { oid: '1.3.6.1.2.1.1.2.0', type: TAGS.OID, value: '1.3.6.1.4.1.7367.200000' },
  ];
  const decoded = decodeMessage(
    encodeMessage({
      version: 1,
      community: 'secret',
      pdu: { type: TAGS.RESPONSE, requestId: 123456789, varbinds },
    }),
  );
  assert.equal(decoded.version, 1);
  assert.equal(decoded.community, 'secret');
  assert.equal(decoded.pdu.requestId, 123456789);
  assert.deepEqual(decoded.pdu.varbinds, varbinds);
});

test('OIDs with arcs above 127 are encoded on several bytes', () => {
  const oid = '1.3.6.1.4.1.890.1.15';
  const encoded = encodeOid(oid);
  assert.equal(decodeOid(encoded.subarray(2)), oid);
  assert.throws(() => encodeOid('not.an.oid'), SnmpError);
});

test('OIDs are compared arc by arc, not as text', () => {
  assert.ok(compareOids('1.3.6.1.2', '1.3.6.1.10') < 0);
  assert.ok(compareOids('1.3.6.1', '1.3.6.1.0') < 0);
  assert.equal(compareOids('1.3.6', '1.3.6'), 0);
});

test('a truncated datagram is refused, not half-read', () => {
  assert.throws(() => decodeMessage(Buffer.from([0x30, 0x10, 0x02])), /Truncated/);
});

for (const version of ['v1', 'v2c']) {
  test(`${version}: get resolves the values, null for an object the router lacks`, async () => {
    const agent = createFakeAgent(routerMib());
    const client = new SnmpClient({ community: 'public', version, send: agent.send });
    const values = await client.get([OIDS.SYS_UPTIME, '1.3.6.1.2.1.1.99.0']);
    assert.equal(values[OIDS.SYS_UPTIME], 360000);
    assert.equal(values['1.3.6.1.2.1.1.99.0'], null);
  });

  test(`${version}: walk returns a whole column, and only that column`, async () => {
    const agent = createFakeAgent(routerMib());
    const client = new SnmpClient({ community: 'public', version, send: agent.send });
    const rows = await client.walk(OIDS.IF_DESCR);
    assert.deepEqual(
      rows.map((row) => row.value.toString()),
      ['LAN', 'WAN1', 'lo'],
    );
    assert.equal(
      agent.requests.at(-1).pdu.type,
      version === 'v1' ? TAGS.GET_NEXT_REQUEST : TAGS.GET_BULK_REQUEST,
    );
  });
}

test('a walk at the end of the MIB stops cleanly', async () => {
  const agent = createFakeAgent(routerMib());
  const client = new SnmpClient({ community: 'public', send: agent.send });
  assert.deepEqual(await client.walk('1.3.6.1.9'), []);
});

test('a lost datagram is retried once, then reported as a timeout', async () => {
  const agent = createFakeAgent(routerMib());
  agent.offline = true;
  const client = new SnmpClient({ community: 'public', retries: 1, send: agent.send });
  await assert.rejects(client.get([OIDS.SYS_NAME]), { code: 'TIMEOUT' });
  assert.equal(agent.requests.length, 2);
});

test('a wrong community gets no answer', async () => {
  const agent = createFakeAgent(routerMib(), { community: 'private-one' });
  const client = new SnmpClient({ community: 'public', retries: 0, send: agent.send });
  await assert.rejects(client.get([OIDS.SYS_NAME]), { code: 'TIMEOUT' });
});

test('an answer to another request is refused', async () => {
  const agent = createFakeAgent(routerMib());
  const client = new SnmpClient({
    community: 'public',
    send: async (request) => {
      const response = decodeMessage(await agent.send(request));
      response.pdu.requestId += 1;
      return encodeMessage(response);
    },
  });
  await assert.rejects(client.get([OIDS.SYS_NAME]), /Unexpected SNMP response id/);
});
