import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SnmpClient } from '../src/snmp.js';
import { detectBrand, formatMac, pickWan, readRouter } from '../src/router.js';
import { ROUTER_MAC, createFakeAgent, routerMib } from './helpers/fakeRouter.js';

const read = (mibOptions, config = {}, version = 'v2c') => {
  const agent = createFakeAgent(routerMib(mibOptions));
  return readRouter(new SnmpClient({ community: 'public', version, send: agent.send }), config);
};

test('the router identity comes from the system group and its first MAC', async () => {
  const snapshot = await read();
  assert.equal(snapshot.brand, 'DrayTek');
  assert.equal(snapshot.name, 'Vigor2865');
  assert.equal(snapshot.mac, ROUTER_MAC);
  assert.equal(snapshot.uptimeSeconds, 3600);
});

test('Zyxel and DrayTek are told apart by their enterprise number, else the description', () => {
  assert.equal(detectBrand('1.3.6.1.4.1.890.1.15', ''), 'Zyxel');
  assert.equal(detectBrand('1.3.6.1.4.1.7367', ''), 'DrayTek');
  // 1.3.6.1.4.1.8900 is another vendor, not Zyxel.
  assert.equal(detectBrand('1.3.6.1.4.1.8900.1', 'Some box'), 'Router');
  assert.equal(detectBrand(null, 'ZyXEL VMG8825-T50'), 'Zyxel');
  assert.equal(detectBrand(null, 'Vigor 2927'), 'DrayTek');
});

test('the WAN interface is found by name, and its 64-bit counters are preferred', async () => {
  const snapshot = await read({ wanIn: 2 ** 33 });
  assert.equal(snapshot.wan.name, 'WAN1');
  assert.equal(snapshot.wan.counterBits, 64);
  assert.equal(snapshot.wan.inOctets, 2 ** 33);
});

test('without the 64-bit counters, the 32-bit ones are used', async () => {
  const snapshot = await read({ counters64: false, wanIn: 1234 });
  assert.equal(snapshot.wan.counterBits, 32);
  assert.equal(snapshot.wan.inOctets, 1234);
});

test('the WAN interface set in the config wins over the automatic choice', () => {
  const interfaces = [
    { index: 1, name: 'LAN', descr: 'LAN', type: 6, up: true },
    { index: 4, name: 'WAN1', descr: 'WAN1', type: 6, up: false },
    { index: 7, name: 'ppp0', descr: 'PPPoE link', type: 23, up: true },
    { index: 9, name: 'lo', descr: 'loopback wan', type: 24, up: true },
  ];
  assert.equal(pickWan(interfaces, '').index, 7, 'automatic: a WAN-like link that is up');
  assert.equal(pickWan(interfaces, '4').index, 4, 'by ifIndex');
  assert.equal(pickWan(interfaces, 'wan1').index, 4, 'by name, case-insensitive');
  assert.equal(pickWan(interfaces, 'pppoe').index, 7, 'by part of the description');
  assert.equal(pickWan(interfaces, 'eth9'), null, 'unknown name: no WAN');
});

test('the clients are the ARP entries of the LAN, without the router nor the WAN side', async () => {
  const snapshot = await read({
    clients: [
      { mac: 'aa:bb:cc:00:00:02', ip: '192.168.1.20' },
      { mac: 'aa:bb:cc:00:00:01', ip: '192.168.1.3' },
      { mac: ROUTER_MAC, ip: '192.168.1.1' },
      { mac: '11:22:33:44:55:66', ip: '81.0.0.1', ifIndex: 2 },
      { mac: 'aa:bb:cc:00:00:09', ip: '192.168.1.9', invalid: true },
      { mac: 'ff:ff:ff:ff:ff:ff', ip: '192.168.1.255' },
      { mac: 'aa:bb:cc:00:00:01', ip: '192.168.1.4' },
    ],
  });
  assert.deepEqual(
    snapshot.clients.map(({ mac, ip }) => `${mac}@${ip}`),
    ['aa:bb:cc:00:00:01@192.168.1.3', 'aa:bb:cc:00:00:02@192.168.1.20'],
  );
});

test('formatMac keeps unicast MACs only', () => {
  assert.equal(formatMac(Buffer.from([0, 0x1d, 0xaa, 1, 2, 3])), '00:1d:aa:01:02:03');
  assert.equal(formatMac(Buffer.alloc(6)), null);
  assert.equal(formatMac(Buffer.from([1, 0, 0x5e, 0, 0, 1])), null, 'multicast');
  assert.equal(formatMac(Buffer.from([1, 2, 3])), null);
  assert.equal(formatMac(null), null);
});
