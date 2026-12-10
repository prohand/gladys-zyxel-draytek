import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { clientIds, routerIds } from '../src/devices/index.js';
import { OFFLINE_AFTER_FAILURES } from '../src/monitor.js';
import { ROUTER_MAC } from './helpers/fakeRouter.js';
import { LAPTOP, PHONE, setupMonitor } from './helpers/setup.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);

// Outputs must be the declared keys, with the declared scalar types.
function assertDeclaredOutputs(key, outputs) {
  const declared = manifest.scene_actions.find((entry) => entry.key === key).outputs;
  assert.deepEqual(Object.keys(outputs).sort(), declared.map((output) => output.key).sort());
  for (const { key: name, type } of declared) {
    assert.equal(typeof outputs[name], type, `${key}.${name} must be a ${type}`);
  }
}

test('refresh_router reads the router and returns its status', async () => {
  const { agent, monitor } = await setupMonitor({ mib: { clients: [PHONE, LAPTOP] } });
  const outputs = await SCENE_ACTIONS.refresh_router(monitor, {});
  assert.ok(agent.requests.length > 0, 'the router was read');
  assertDeclaredOutputs('refresh_router', outputs);
  assert.equal(outputs.online, true);
  assert.equal(outputs.wan_up, true);
  assert.equal(outputs.connected_devices, 2);
});

test('refresh_router reports an unreachable router through its outputs, without failing', async () => {
  const { agent, monitor } = await setupMonitor();
  await monitor.poll();
  agent.offline = true;
  for (let i = 0; i < OFFLINE_AFTER_FAILURES; i += 1) {
    await monitor.poll().catch(() => {});
  }
  const outputs = await SCENE_ACTIONS.refresh_router(monitor, {});
  assertDeclaredOutputs('refresh_router', outputs);
  assert.deepEqual(outputs, {
    online: false,
    wan_up: false,
    connected_devices: 0,
    download_kbps: 0,
    upload_kbps: 0,
  });
});

test('check_device tells whether the chosen device is connected', async () => {
  const { gladys, monitor } = await setupMonitor({ mib: { clients: [PHONE] } });
  const present = await SCENE_ACTIONS.check_device(monitor, {
    device: clientIds(gladys, PHONE.mac).device,
  });
  assertDeclaredOutputs('check_device', present);
  assert.deepEqual(present, { connected: true, ip: PHONE.ip });

  const absent = await SCENE_ACTIONS.check_device(monitor, {
    device: clientIds(gladys, LAPTOP.mac).device,
  });
  assert.deepEqual(absent, { connected: false, ip: '' });
});

test('check_device refuses the router itself', async () => {
  const { gladys, monitor } = await setupMonitor();
  await assert.rejects(
    SCENE_ACTIONS.check_device(monitor, { device: routerIds(gladys, ROUTER_MAC).device }),
    /not the router/,
  );
});
