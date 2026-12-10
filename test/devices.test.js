import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  buildDiscoveredDevices,
  clientIds,
  macFromClientExternalId,
  routerIds,
} from '../src/devices/index.js';
import { normalizeConfig } from '../src/config.js';
import { ROUTER_MAC } from './helpers/fakeRouter.js';
import { LAPTOP, PHONE, setupMonitor } from './helpers/setup.js';

const config = normalizeConfig({ host: '192.168.1.1' });

async function discovered() {
  const { gladys, monitor } = await setupMonitor({ mib: { clients: [PHONE, LAPTOP] } });
  const snapshot = await monitor.poll();
  return { gladys, devices: buildDiscoveredDevices(gladys, snapshot, config) };
}

test('discovery lists the router, then every connected client', async () => {
  const { gladys, devices } = await discovered();
  assert.deepEqual(
    devices.map((device) => device.external_id),
    [
      routerIds(gladys, ROUTER_MAC).device,
      clientIds(gladys, PHONE.mac).device,
      clientIds(gladys, LAPTOP.mac).device,
    ],
  );
  assert.equal(devices[0].name, 'DrayTek Vigor2865');
  assert.equal(devices[1].name, 'Network device AA:BB:CC:00:00:01');
  assert.deepEqual(devices[1].params, [
    { name: 'MAC', value: PHONE.mac },
    { name: 'IP_ADDRESS', value: PHONE.ip },
  ]);
});

test('nothing is discovered before the router was reached', () => {
  assert.deepEqual(buildDiscoveredDevices(createFakeGladys(), null, config), []);
});

test('Gladys accepts the discovery payload', async () => {
  // The SDK fake checks it like the host API: external_id prefix, known
  // category/type/unit, and the NOT NULL columns of every feature.
  const { gladys, devices } = await discovered();
  await gladys.publishDiscoveredDevices(devices);
  assert.equal(gladys.fake.discoveredDevices.length, 3);
});

test('every feature carries the columns Gladys needs to create it', async () => {
  const { devices } = await discovered();
  for (const device of devices) {
    assert.equal(device.should_poll, false, `${device.name}: the monitor pushes its states`);
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min`);
      assert.ok(Number.isFinite(feature.max), `${where}: max`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(feature.read_only, true, `${where}: a router is only read`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('external ids come from the MAC addresses, never from a label or an IP', async () => {
  const { gladys, devices } = await discovered();
  assert.equal(devices[0].external_id, `ext:test-integration:router:001daa112233`);
  assert.equal(devices[1].external_id, `ext:test-integration:client:aabbcc000001`);
  const ids = devices.flatMap((device) => [
    device.external_id,
    ...device.features.map((feature) => feature.external_id),
  ]);
  assert.equal(new Set(ids).size, ids.length, 'no two devices or features share an id');
  assert.equal(macFromClientExternalId(gladys, devices[1].external_id), PHONE.mac);
  assert.equal(macFromClientExternalId(gladys, devices[0].external_id), null, 'the router');
  assert.equal(macFromClientExternalId(gladys, 'ext:test-integration:client:zz'), null);
});
