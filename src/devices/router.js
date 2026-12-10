// -----------------------------------------------------------------------------
// Device type: ROUTER
// The router itself: number of connected devices, WAN download and upload
// rates, uptime. Its external id is built from the router's own MAC address
// (read over SNMP): it survives an IP change, a rename or a firmware update.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const ROUTER_TYPE = 'router';

// Feature keys: part of the external ids, never renamed.
export const ROUTER_FEATURES = {
  CLIENTS: 'clients',
  DOWNLOAD: 'download',
  UPLOAD: 'upload',
  UPTIME: 'uptime',
};

// 10 Gbit/s, in kbit/s: above any home WAN link.
const MAX_RATE_KBPS = 10_000_000;

/** The platform id of a MAC: its 12 hex digits. */
export function macPlatformId(mac) {
  return mac.replaceAll(':', '').toLowerCase();
}

export function routerIds(gladys, mac) {
  return gladys.externalIds(ROUTER_TYPE, macPlatformId(mac));
}

export function routerName(snapshot, config) {
  return `${snapshot.brand} ${snapshot.name || config.host}`.trim();
}

/**
 * Discovery payload of the router.
 * @param {object} snapshot result of readRouter()
 */
export function buildRouterDevice(gladys, snapshot, config) {
  const ids = routerIds(gladys, snapshot.mac);
  return {
    name: routerName(snapshot, config),
    external_id: ids.device,
    // States are pushed by the monitor (src/monitor.js), at the interval of
    // the config: Gladys has nothing to poll.
    should_poll: false,
    params: [
      { name: 'IP_ADDRESS', value: config.host },
      { name: 'MAC', value: snapshot.mac },
    ],
    features: [
      {
        name: 'Connected devices',
        external_id: ids.feature(ROUTER_FEATURES.CLIENTS),
        category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        min: 0,
        max: 1000,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'WAN download',
        external_id: ids.feature(ROUTER_FEATURES.DOWNLOAD),
        category: DEVICE_FEATURE_CATEGORIES.DATARATE,
        type: DEVICE_FEATURE_TYPES.DATARATE.RATE,
        unit: DEVICE_FEATURE_UNITS.KILOBITS_PER_SECOND,
        min: 0,
        max: MAX_RATE_KBPS,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'WAN upload',
        external_id: ids.feature(ROUTER_FEATURES.UPLOAD),
        category: DEVICE_FEATURE_CATEGORIES.DATARATE,
        type: DEVICE_FEATURE_TYPES.DATARATE.RATE,
        unit: DEVICE_FEATURE_UNITS.KILOBITS_PER_SECOND,
        min: 0,
        max: MAX_RATE_KBPS,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
      {
        name: 'Uptime',
        external_id: ids.feature(ROUTER_FEATURES.UPTIME),
        category: DEVICE_FEATURE_CATEGORIES.DURATION,
        type: DEVICE_FEATURE_TYPES.DURATION.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.HOURS,
        min: 0,
        // sysUpTime wraps after 497 days.
        max: 12000,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
    ],
  };
}
