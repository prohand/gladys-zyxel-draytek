// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`), registered by index.js with
// `gladys.onSceneAction(key, ...)`.
//
// The fields arrive RESOLVED (a `"source": "devices"` field is the chosen
// device external_id); each handler resolves the declared `outputs`, scalars
// only. A scene action is never a condition: an unreachable router is an
// output (`online: false`) the scene author can test, not a failure.
//
// Both actions read the router again before answering. That read can fire a
// client or router event, but only on a real transition, observed once: a
// scene bound to that event and running these actions cannot loop.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { macFromClientExternalId } from './devices/index.js';

const logger = createLogger({ name: 'scenes' });

async function freshRead(monitor) {
  try {
    await monitor.poll();
  } catch (err) {
    // The outputs say it: the monitor keeps the last known state.
    logger.warn(`Scene action: router read failed (${err.message})`);
  }
}

export const SCENE_ACTIONS = {
  async refresh_router(monitor) {
    await freshRead(monitor);
    const online = monitor.online === true;
    return {
      online,
      wan_up: online && monitor.wanUp === true,
      connected_devices: online ? monitor.presentClients().length : 0,
      download_kbps: online ? (monitor.rates.download ?? 0) : 0,
      upload_kbps: online ? (monitor.rates.upload ?? 0) : 0,
    };
  },

  async check_device(monitor, fields) {
    const mac = macFromClientExternalId(monitor.gladys, fields.device);
    if (!mac) {
      // The router itself, or a stale id: nothing that can be "connected".
      throw new Error('Choose a network device, not the router.');
    }
    await freshRead(monitor);
    const { connected, ip } = monitor.clientInfo(mac);
    return { connected, ip: ip ?? '' };
  },
};
