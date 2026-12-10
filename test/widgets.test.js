import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  ROUTER_STATUS_WIDGET,
  WIDGETS,
  WIDGET_ACTIONS,
  formatUptime,
  refreshWidgets,
} from '../src/widgets.js';
import { RouterMonitor, OFFLINE_AFTER_FAILURES } from '../src/monitor.js';
import { buildDiscoveredDevices } from '../src/devices/index.js';
import { normalizeConfig } from '../src/config.js';
import { LAPTOP, PHONE, clientDevice, setupMonitor } from './helpers/setup.js';

const widget = WIDGETS[ROUTER_STATUS_WIDGET];
const request = { settings: {}, language: 'en', units: 'metric' };

test('the content of an online router is rendered exactly as sent', async () => {
  const { monitor } = await setupMonitor({ mib: { clients: [PHONE, LAPTOP] } });
  await monitor.poll();
  const content = await widget.get(monitor, request);
  // [] = nothing the core would drop, truncate or trim to the content budget.
  assert.deepEqual(validateWidgetContent(content), []);
  const list = content.components.find((component) => component.type === 'card-list');
  assert.equal(list.items.length, 2);
});

test('the client list shows the names given in Gladys', async () => {
  const { monitor } = await setupMonitor({
    mib: { clients: [PHONE, LAPTOP] },
    created: [clientDevice(PHONE, "Alice's phone")],
  });
  await monitor.poll();
  const content = await widget.get(monitor, request);
  const list = content.components.find((component) => component.type === 'card-list');
  assert.deepEqual(
    list.items.map((item) => item.title),
    ["Alice's phone", LAPTOP.mac.toUpperCase()],
  );
});

test('the live tiles reference features of the router device', async () => {
  const { gladys, monitor } = await setupMonitor();
  const snapshot = await monitor.poll();
  const featureIds = new Set(
    buildDiscoveredDevices(gladys, snapshot, monitor.config).flatMap((device) =>
      device.features.map((feature) => feature.external_id),
    ),
  );
  const tiles = (await widget.get(monitor, request)).components.filter((c) => c.device_feature);
  assert.equal(tiles.length, 3);
  for (const tile of tiles) {
    assert.ok(featureIds.has(tile.device_feature), `unknown feature ${tile.device_feature}`);
  }
});

test('an offline router and an unconfigured integration are valid contents too', async () => {
  const { agent, monitor } = await setupMonitor({ mib: { clients: [PHONE] } });
  await monitor.poll();
  agent.offline = true;
  for (let i = 0; i < OFFLINE_AFTER_FAILURES; i += 1) {
    await monitor.poll().catch(() => {});
  }
  const offline = await widget.get(monitor, request);
  assert.deepEqual(validateWidgetContent(offline), []);
  const status = offline.components.find((component) => component.type === 'status');
  assert.equal(status.items[0].color, 'danger');
  assert.ok(!offline.components.some((component) => component.type === 'card-list'));

  const unconfigured = new RouterMonitor(createFakeGladys());
  unconfigured.configure(normalizeConfig());
  assert.deepEqual(validateWidgetContent(await widget.get(unconfigured, request)), []);
});

test('the refresh button reads the router and answers a short toast', async () => {
  const { agent, monitor } = await setupMonitor();
  const content = await widget.get(monitor, request);
  const buttons = content.components.filter((c) => c.type === 'button' && c.action);
  assert.deepEqual(
    buttons.map((button) => button.action.key),
    [WIDGET_ACTIONS.REFRESH],
  );
  const toast = await widget.action(monitor, { actionKey: WIDGET_ACTIONS.REFRESH, params: {} });
  assert.ok(agent.requests.length > 0, 'the router was read');
  for (const lang of ['en', 'fr', 'de', 'es']) {
    assert.ok(toast[lang] && toast[lang].length <= 200, `toast.${lang}`);
  }
  agent.offline = true;
  const failed = await widget.action(monitor, { actionKey: WIDGET_ACTIONS.REFRESH, params: {} });
  assert.ok(failed.en.length <= 200);
});

test('an unknown widget action fails, so the user sees the error', async () => {
  const { monitor } = await setupMonitor();
  await assert.rejects(
    widget.action(monitor, { actionKey: 'unknown', params: {} }),
    /Unknown widget action/,
  );
});

test('formatUptime speaks the four languages', () => {
  assert.deepEqual(formatUptime(3 * 86400 + 4 * 3600 + 120), {
    en: '3 d 4 h',
    fr: '3 j 4 h',
    de: '3 T 4 Std',
    es: '3 d 4 h',
  });
  assert.equal(formatUptime(3720).en, '1 h 2 min');
});

test('refreshWidgets nudges every widget', () => {
  const gladys = createFakeGladys();
  refreshWidgets(gladys);
  assert.deepEqual(gladys.fake.widgetRefreshes, Object.keys(WIDGETS));
});
