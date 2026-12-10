// -----------------------------------------------------------------------------
// SDK wiring: registers every handler on a GladysIntegration instance. Kept
// apart from index.js so the tests drive it with the SDK's fake Gladys.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { RouterMonitor, MESSAGES } from './monitor.js';
import { buildDiscoveredDevices } from './devices/index.js';
import { ACTIONS } from './actions.js';
import { SCENE_ACTIONS } from './scenes.js';
import { WIDGETS, refreshWidgets } from './widgets.js';

const logger = createLogger({ name: 'app' });

/**
 * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
 * @param {{ createClient?: Function, now?: () => number }} [options] for the tests
 * @returns {RouterMonitor}
 */
export function createApp(gladys, options = {}) {
  const monitor = new RouterMonitor(gladys, { ...options, onChange: refreshWidgets });
  monitor.configure(normalizeConfig());

  // Read the router (or reuse the last read) and publish the discovery list.
  async function publishDevices() {
    try {
      await monitor.poll();
    } catch (err) {
      logger.warn(`Discovery: router read failed (${err.message})`);
    }
    await gladys.publishDiscoveredDevices(
      buildDiscoveredDevices(gladys, monitor.snapshot, monitor.config),
    );
  }

  // (Re)start with a configuration: the first read publishes the devices.
  async function applyConfig(rawConfig) {
    monitor.configure(normalizeConfig(rawConfig));
    monitor.stop();
    if (!monitor.configured) {
      await gladys.setConnectionStatus(false, MESSAGES.NOT_CONFIGURED);
      refreshWidgets(gladys);
      return;
    }
    await publishDevices();
    monitor.start();
    refreshWidgets(gladys);
  }

  gladys.onScanRequest(async () => {
    logger.info('onScanRequest -> reading the router');
    await publishDevices();
  });

  gladys.onConfigUpdated(async (config) => {
    logger.info('onConfigUpdated -> new configuration received');
    await applyConfig(config);
  });

  // A device just created: give it its current value now (the SDK forgot
  // the values published before it existed).
  gladys.onDeviceCreated(async () => {
    await monitor.publishStates();
  });

  for (const [key, handler] of Object.entries(ACTIONS)) {
    gladys.onAction(key, (fields) => handler(monitor, fields));
  }
  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => handler(monitor, fields));
  }
  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(key, (request) => widget.get(monitor, request));
    gladys.onWidgetAction(key, (actionKey, params, { settings }) =>
      widget.action(monitor, { actionKey, params, settings }),
    );
  }

  gladys.on('connected', async () => {
    try {
      await applyConfig(await gladys.getConfig());
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
    }
  });

  // Events and states cannot reach Gladys while disconnected: pause.
  gladys.on('disconnected', () => monitor.stop());

  return monitor;
}
