// -----------------------------------------------------------------------------
// Device type: NETWORK CLIENT
// A device of the home network seen in the router's ARP table (phone, laptop,
// TV...), tracked by its MAC address like Home Assistant's device tracker:
// one presence feature, 1 while it is connected, 0 once it has been gone for
// longer than the `consider_home` delay of the config.
// -----------------------------------------------------------------------------

import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk';
import { macPlatformId } from './router.js';

export const CLIENT_TYPE = 'client';

// Feature key: part of the external id, never renamed.
export const CLIENT_FEATURES = { PRESENCE: 'presence' };

export function clientIds(gladys, mac) {
  return gladys.externalIds(CLIENT_TYPE, macPlatformId(mac));
}

/**
 * Discovery payload of one network client.
 * @param {{ mac: string, ip: string }} client
 */
export function buildClientDevice(gladys, client) {
  const ids = clientIds(gladys, client.mac);
  return {
    // Gladys keeps the name the user gives on creation: the MAC is the one
    // label that tells two clients apart before that.
    name: `Network device ${client.mac.toUpperCase()}`,
    external_id: ids.device,
    should_poll: false,
    // Re-published on every scan: Gladys upserts the params of a created
    // device, so the IP follows the DHCP leases.
    params: [
      { name: 'MAC', value: client.mac },
      { name: 'IP_ADDRESS', value: client.ip },
    ],
    features: [
      {
        name: 'Connected',
        external_id: ids.feature(CLIENT_FEATURES.PRESENCE),
        category: DEVICE_FEATURE_CATEGORIES.PRESENCE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
        min: 0,
        max: 1,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
    ],
  };
}

/**
 * The MAC behind the external id of a client device, or null for any other
 * device (the router). Lets the monitor track the clients the user created
 * even before the router sees them again.
 */
export function macFromClientExternalId(gladys, externalId) {
  const prefix = gladys.externalId(`${CLIENT_TYPE}:`);
  if (typeof externalId !== 'string' || !externalId.startsWith(prefix)) {
    return null;
  }
  const hex = externalId.slice(prefix.length);
  if (!/^[0-9a-f]{12}$/.test(hex)) {
    return null;
  }
  return hex.match(/../g).join(':');
}
