import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../src/app.js';
import { CLIENT_FEATURES, clientIds } from '../src/devices/index.js';
import { createFakeAgent, routerMib } from './helpers/fakeRouter.js';
import { PHONE, agentClientFactory, createdDevice } from './helpers/setup.js';

async function start({ config = { host: '192.168.1.1' }, clients = [PHONE] } = {}) {
  const gladys = createFakeGladys({ config });
  const agent = createFakeAgent(routerMib({ clients }));
  const monitor = createApp(gladys, { createClient: agentClientFactory(agent) });
  await gladys.connect();
  return { gladys, agent, monitor };
}

test('on connection the router is read and its devices are published', async (t) => {
  const { gladys, monitor } = await start();
  t.after(() => monitor.stop());
  assert.equal(gladys.fake.discoveredDevices.length, 2);
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.ok(gladys.fake.widgetRefreshes.length > 0, 'the widget is re-synced');
});

test('without a router address, the Configuration screen says what to do', async (t) => {
  const { gladys, agent, monitor } = await start({ config: {} });
  t.after(() => monitor.stop());
  assert.equal(agent.requests.length, 0);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.fr, /adresse du routeur/);
});

test('a scan re-reads the router and re-publishes the devices', async (t) => {
  const { gladys, agent, monitor } = await start({ clients: [] });
  t.after(() => monitor.stop());
  assert.equal(gladys.fake.discoveredDevices.length, 1, 'the router alone');
  agent.mib = routerMib({ clients: [PHONE] });
  await gladys.fake.scanRequest();
  assert.equal(gladys.fake.discoveredDevices.length, 2);
});

test('a configuration update reconnects to the new router', async (t) => {
  const { gladys, monitor } = await start({ config: {} });
  t.after(() => monitor.stop());
  await gladys.fake.configUpdated({ host: '10.0.0.1', community: 'public' });
  assert.equal(monitor.config.host, '10.0.0.1');
  assert.equal(gladys.fake.discoveredDevices.length, 2);
});

test('a device just created gets its state right away', async (t) => {
  const { gladys, monitor } = await start();
  t.after(() => monitor.stop());
  const phoneId = clientIds(gladys, PHONE.mac);
  await gladys.fake.deviceCreated(createdDevice(phoneId.device, 'Phone'));
  assert.equal(gladys.fake.lastState(phoneId.feature(CLIENT_FEATURES.PRESENCE)), 1);
});

test('the test_connection action names the router and its clients', async (t) => {
  const { gladys, agent, monitor } = await start();
  t.after(() => monitor.stop());
  const ack = await gladys.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  const message = ack.data.message;
  assert.match(message.en, /DrayTek Vigor2865: 1 device\(s\).*WAN WAN1: up/);
  for (const lang of ['fr', 'de', 'es']) {
    assert.ok(message[lang], `message in ${lang}`);
  }

  agent.offline = true;
  const failed = await gladys.fake.action('test_connection', {});
  assert.equal(failed.success, false);
  assert.match(failed.error, /does not answer SNMP/);
});

test('scene actions and the widget are reachable through Gladys', async (t) => {
  const { gladys, monitor } = await start();
  t.after(() => monitor.stop());
  const scene = await gladys.fake.sceneAction('check_device', {
    device: clientIds(gladys, PHONE.mac).device,
  });
  assert.equal(scene.success, true);
  assert.deepEqual(scene.data.outputs, { connected: true, ip: PHONE.ip });

  const content = await gladys.fake.widgetGet('router_status', {
    settings: {},
    language: 'fr',
    units: 'metric',
  });
  assert.equal(content.success, true);
  assert.deepEqual(validateWidgetContent(content.data.content), []);

  const tap = await gladys.fake.widgetAction('router_status', 'refresh', {}, { settings: {} });
  assert.equal(tap.success, true);
});
