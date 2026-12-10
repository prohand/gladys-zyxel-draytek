// -----------------------------------------------------------------------------
// Device registry: the router and the network clients it sees.
//
// Every feature carries `name`, `min`, `max`, `read_only` and `has_feedback`
// (Gladys stores them NOT NULL): see router.js and client.js.
// -----------------------------------------------------------------------------

import { buildRouterDevice } from './router.js';
import { buildClientDevice } from './client.js';

export { buildRouterDevice, routerIds, routerName, ROUTER_FEATURES } from './router.js';
export {
  buildClientDevice,
  clientIds,
  macFromClientExternalId,
  CLIENT_FEATURES,
} from './client.js';

/**
 * Build the discovery payload: the router, then one device per client the
 * router currently sees. Empty while the router was never reached (no MAC,
 * hence no stable external id yet).
 * @param {object | null} snapshot result of readRouter()
 */
export function buildDiscoveredDevices(gladys, snapshot, config) {
  if (!snapshot?.mac) {
    return [];
  }
  return [
    buildRouterDevice(gladys, snapshot, config),
    ...snapshot.clients.map((client) => buildClientDevice(gladys, client)),
  ];
}
