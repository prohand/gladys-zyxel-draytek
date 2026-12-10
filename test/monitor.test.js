import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEVICE_TRANSPORTS } from '@gladysassistant/integration-sdk';
import { OFFLINE_AFTER_FAILURES, SCENE_TRIGGERS } from '../src/monitor.js';
import { CLIENT_FEATURES, ROUTER_FEATURES, clientIds, routerIds } from '../src/devices/index.js';
import { ROUTER_MAC } from './helpers/fakeRouter.js';
import { LAPTOP, PHONE, clientDevice, routerDevice, setupMonitor } from './helpers/setup.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);
const eventsOf = (gladys, key) => gladys.fake.sceneEvents.filter((event) => event.key === key);

test('the first read is a baseline: no event for the devices already connected', async () => {
  const { gladys, monitor } = await setupMonitor({ mib: { clients: [PHONE, LAPTOP] } });
  await monitor.poll();
  assert.deepEqual(gladys.fake.sceneEvents, []);
  assert.equal(monitor.presentClients().length, 2);
});

test('a device that joins fires client_connected once', async () => {
  const { gladys, monitor, step } = await setupMonitor({ mib: { clients: [PHONE] } });
  await monitor.poll();
  await step(60, { clients: [PHONE, LAPTOP] });
  await step(60);
  const events = eventsOf(gladys, SCENE_TRIGGERS.CLIENT_CONNECTED);
  assert.equal(events.length, 1, 'one event per transition, not per read');
  assert.deepEqual(events[0].data, {
    device: clientIds(gladys, LAPTOP.mac).device,
    mac: LAPTOP.mac,
    ip: LAPTOP.ip,
  });
});

test('a device is gone only after the consider_home delay', async () => {
  const { gladys, monitor, step } = await setupMonitor({
    mib: { clients: [PHONE, LAPTOP] },
    config: { consider_home: 180 },
  });
  await monitor.poll();
  await step(60, { clients: [PHONE] });
  await step(60);
  assert.equal(monitor.isPresent(LAPTOP.mac), true, 'still within the grace delay');
  assert.deepEqual(eventsOf(gladys, SCENE_TRIGGERS.CLIENT_DISCONNECTED), []);

  await step(61);
  assert.equal(monitor.isPresent(LAPTOP.mac), false);
  const [event] = eventsOf(gladys, SCENE_TRIGGERS.CLIENT_DISCONNECTED);
  assert.equal(event.data.mac, LAPTOP.mac);

  await step(60);
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.CLIENT_DISCONNECTED).length, 1);
});

test('a device back within the delay fires nothing', async () => {
  const { gladys, monitor, step } = await setupMonitor({ mib: { clients: [PHONE] } });
  await monitor.poll();
  await step(60, { clients: [] });
  await step(60, { clients: [PHONE] });
  assert.deepEqual(gladys.fake.sceneEvents, []);
});

test('the states of the created devices are published, the others are not', async () => {
  const { gladys, monitor, step } = await setupMonitor({
    mib: { clients: [PHONE, LAPTOP], wanIn: 0, wanOut: 0 },
    created: [routerDevice, clientDevice(PHONE, 'Phone')],
  });
  await monitor.poll();
  const router = routerIds(gladys, ROUTER_MAC);
  assert.equal(gladys.fake.lastState(router.feature(ROUTER_FEATURES.CLIENTS)), 2);
  assert.equal(gladys.fake.lastState(router.feature(ROUTER_FEATURES.UPTIME)), 1);
  const phone = clientIds(gladys, PHONE.mac).feature(CLIENT_FEATURES.PRESENCE);
  assert.equal(gladys.fake.lastState(phone), 1);
  const laptop = clientIds(gladys, LAPTOP.mac).feature(CLIENT_FEATURES.PRESENCE);
  assert.equal(gladys.fake.lastState(laptop), undefined, 'not created: nothing published');

  // 60 s later: 7.5 MB in, 1.5 MB out on the WAN.
  await step(60, { wanIn: 7_500_000, wanOut: 1_500_000 });
  assert.equal(gladys.fake.lastState(router.feature(ROUTER_FEATURES.DOWNLOAD)), 1000);
  assert.equal(gladys.fake.lastState(router.feature(ROUTER_FEATURES.UPLOAD)), 200);
});

test('a created client the router no longer knows reads 0', async () => {
  const { gladys, monitor } = await setupMonitor({
    mib: { clients: [] },
    created: [clientDevice(PHONE, 'Phone')],
  });
  await monitor.poll();
  const phone = clientIds(gladys, PHONE.mac).feature(CLIENT_FEATURES.PRESENCE);
  assert.equal(gladys.fake.lastState(phone), 0);
});

test('a wrapped 32-bit counter still gives the right rate', async () => {
  const { monitor, step } = await setupMonitor({
    mib: { counters64: false, wanIn: 2 ** 32 - 1000 },
  });
  await monitor.poll();
  await step(10, { wanIn: 2 ** 32 + 124_000 });
  assert.equal(monitor.rates.download, 100);
});

test('the router goes offline after repeated failures, and comes back online', async () => {
  const { gladys, agent, monitor, step } = await setupMonitor({
    mib: { clients: [PHONE] },
    created: [routerDevice],
  });
  await monitor.poll();
  const routerId = routerIds(gladys, ROUTER_MAC).device;
  assert.equal(gladys.fake.transports.at(-1).transport, DEVICE_TRANSPORTS.LOCAL);
  assert.equal(gladys.fake.connectionStatus.connected, true);

  agent.offline = true;
  for (let i = 1; i < OFFLINE_AFTER_FAILURES; i += 1) {
    await assert.rejects(step(60));
    assert.equal(monitor.online, true, 'one lost answer is no outage');
  }
  await assert.rejects(step(60));
  assert.equal(monitor.online, false);
  const transport = gladys.fake.transports.at(-1);
  assert.equal(transport.device_external_id, routerId);
  assert.equal(transport.transport, DEVICE_TRANSPORTS.UNREACHABLE);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  await assert.rejects(step(60));

  agent.offline = false;
  await step(60);
  assert.deepEqual(
    eventsOf(gladys, SCENE_TRIGGERS.ROUTER_STATUS_CHANGED).map((event) => event.data.status),
    ['offline', 'online'],
  );
  assert.equal(gladys.fake.transports.at(-1).transport, DEVICE_TRANSPORTS.LOCAL);
});

test('a WAN link that drops and comes back fires wan_status_changed twice', async () => {
  const { gladys, monitor, step } = await setupMonitor();
  await monitor.poll();
  await step(60, { wanUp: false });
  await step(60);
  await step(60, { wanUp: true });
  assert.deepEqual(
    eventsOf(gladys, SCENE_TRIGGERS.WAN_STATUS_CHANGED).map((event) => event.data),
    [
      { status: 'down', interface: 'WAN1' },
      { status: 'up', interface: 'WAN1' },
    ],
  );
});

test('an uptime that goes back fires router_rebooted', async () => {
  const { gladys, monitor, step } = await setupMonitor({ mib: { uptimeSeconds: 90_000 } });
  await monitor.poll();
  await step(60, { uptimeSeconds: 90_060 });
  assert.deepEqual(eventsOf(gladys, SCENE_TRIGGERS.ROUTER_REBOOTED), []);
  await step(60, { uptimeSeconds: 40 });
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.ROUTER_REBOOTED).length, 1);
});

test('every event carries only keys its trigger declares, as primitives', async () => {
  const { gladys, agent, monitor, step } = await setupMonitor({
    mib: { clients: [PHONE], uptimeSeconds: 1000 },
  });
  await monitor.poll();
  await step(60, { clients: [PHONE, LAPTOP], wanUp: false, uptimeSeconds: 5 });
  await step(600, { clients: [LAPTOP] });
  agent.offline = true;
  for (let i = 0; i < OFFLINE_AFTER_FAILURES; i += 1) {
    await assert.rejects(step(60));
  }
  agent.offline = false;
  await step(60);

  const fired = new Set(gladys.fake.sceneEvents.map((event) => event.key));
  assert.deepEqual([...fired].sort(), Object.values(SCENE_TRIGGERS).sort(), 'all fired');
  for (const { key, data } of gladys.fake.sceneEvents) {
    const trigger = manifest.scene_triggers.find((entry) => entry.key === key);
    assert.ok(trigger, `${key} is declared`);
    const declared = [...keysOf(trigger.fields), ...keysOf(trigger.variables)];
    for (const [name, value] of Object.entries(data ?? {})) {
      assert.ok(declared.includes(name), `${key}: data.${name} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `${key}: data.${name}`);
    }
    for (const field of trigger.fields ?? []) {
      if (field.options && data?.[field.key] !== undefined) {
        assert.ok(
          field.options.some((option) => option.value === data[field.key]),
          `${key}: "${data[field.key]}" must be one of the ${field.key} options`,
        );
      }
    }
  }
});

test('a new connection setting starts from scratch', async () => {
  const { monitor } = await setupMonitor({ mib: { clients: [PHONE] } });
  await monitor.poll();
  monitor.configure({ ...monitor.config, consider_home: 10 });
  assert.equal(monitor.presentClients().length, 1, 'same router: state kept');
  monitor.configure({ ...monitor.config, host: '192.168.1.254' });
  assert.equal(monitor.snapshot, null);
  assert.equal(monitor.presentClients().length, 0);
});

test('the widget is nudged only when what it shows changed', async () => {
  let nudges = 0;
  const { step, monitor } = await setupMonitor({
    mib: { clients: [PHONE] },
    onChange: () => {
      nudges += 1;
    },
  });
  await monitor.poll();
  await step(60);
  assert.equal(nudges, 1);
  await step(60, { clients: [PHONE, LAPTOP] });
  assert.equal(nudges, 2);
});

test('concurrent reads share one SNMP exchange', async () => {
  const { agent, monitor } = await setupMonitor();
  await Promise.all([monitor.poll(), monitor.poll(), monitor.poll()]);
  const systemReads = agent.requests.filter((request) => request.pdu.type === 0xa0);
  assert.equal(systemReads.length, 1);
});

test('the timer reads the router at the configured interval', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { agent, monitor } = await setupMonitor({ config: { poll_frequency: 120 } });
  monitor.start();
  try {
    t.mock.timers.tick(119_000);
    assert.equal(agent.requests.length, 0);
    t.mock.timers.tick(1000);
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(agent.requests.length > 0);
  } finally {
    monitor.stop();
  }
});
