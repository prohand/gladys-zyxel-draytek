// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys from the `config_schema` of the manifest;
// the SDK fetches it (`gladys.getConfig()`) and notifies every change
// (`gladys.onConfigUpdated()`). This module provides the defaults and
// normalizes the received object, so the rest of the code never deals with
// `undefined` or with numbers typed as strings.
// -----------------------------------------------------------------------------

import { SNMP_VERSIONS } from './snmp.js';

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest (checked by test/manifest.test.js).
export const DEFAULT_CONFIG = {
  // Address of the router on the LAN. Empty until the user types it.
  host: '',
  port: 161,
  // The SNMP read community: "public" is the factory value on both brands.
  community: 'public',
  snmp_version: SNMP_VERSIONS.V2C,
  // ifIndex, ifName or ifDescr of the WAN interface; empty = automatic.
  wan_interface: '',
  // Seconds a device may stay out of the ARP table before it is considered
  // gone (a phone in Wi-Fi sleep, a lost answer...), like Home Assistant's
  // `consider_home`.
  consider_home: 180,
  // Seconds between two reads of the router.
  poll_frequency: 60,
};

export const POLL_FREQUENCY_MIN = 30;
export const POLL_FREQUENCY_MAX = 3600;
export const CONSIDER_HOME_MAX = 3600;

function numberOr(value, fallback, min, max) {
  const number = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, number));
}

function stringOr(value, fallback) {
  if (value === null || value === undefined) {
    return fallback;
  }
  const trimmed = String(value).trim();
  return trimmed === '' ? fallback : trimmed;
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    host: stringOr(raw.host, DEFAULT_CONFIG.host),
    port: Math.round(numberOr(raw.port, DEFAULT_CONFIG.port, 1, 65535)),
    community: stringOr(raw.community, DEFAULT_CONFIG.community),
    snmp_version: Object.values(SNMP_VERSIONS).includes(raw.snmp_version)
      ? raw.snmp_version
      : DEFAULT_CONFIG.snmp_version,
    wan_interface: stringOr(raw.wan_interface, DEFAULT_CONFIG.wan_interface),
    consider_home: numberOr(raw.consider_home, DEFAULT_CONFIG.consider_home, 0, CONSIDER_HOME_MAX),
    poll_frequency: numberOr(
      raw.poll_frequency,
      DEFAULT_CONFIG.poll_frequency,
      POLL_FREQUENCY_MIN,
      POLL_FREQUENCY_MAX,
    ),
  };
}
