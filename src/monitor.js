// -----------------------------------------------------------------------------
// Router monitor: reads the router at the interval of the config and turns
// the successive snapshots into what Gladys shows.
//
//   - states: connected devices, WAN rates, uptime, presence of each client;
//   - scene events, one per TRANSITION (never one per poll): client connected
//     or disconnected, router online or offline, WAN up or down, reboot;
//   - the transport badge of the router (`local` / `unreachable`) and the
//     connection status of the Configuration screen.
//
// The monitor runs its own timer instead of Gladys' onPoll: the transitions
// must be watched whether or not the user created the devices, and Gladys
// polls only created ones.
// -----------------------------------------------------------------------------

import { createLogger, DEVICE_TRANSPORTS } from '@gladysassistant/integration-sdk';
import { SnmpClient } from './snmp.js';
import { readRouter } from './router.js';
import {
  CLIENT_FEATURES,
  ROUTER_FEATURES,
  clientIds,
  macFromClientExternalId,
  routerIds,
} from './devices/index.js';

const logger = createLogger({ name: 'monitor' });

// Scene trigger keys, as declared in the manifest `scene_triggers` field.
// Keys are forever: scenes store them.
export const SCENE_TRIGGERS = {
  CLIENT_CONNECTED: 'client_connected',
  CLIENT_DISCONNECTED: 'client_disconnected',
  ROUTER_STATUS_CHANGED: 'router_status_changed',
  WAN_STATUS_CHANGED: 'wan_status_changed',
  ROUTER_REBOOTED: 'router_rebooted',
};
export const SCENE_TRIGGER_KEYS = Object.values(SCENE_TRIGGERS);

// One lost UDP answer is no outage: the router is offline after two failed
// reads in a row (each read already retries once).
export const OFFLINE_AFTER_FAILURES = 2;

// An unchanged value is re-sent this often, so it stays recently dated.
const STATE_HEARTBEAT_MS = 30 * 60 * 1000;

const COUNTER32_RANGE = 2 ** 32;

export const MESSAGES = {
  NOT_CONFIGURED: {
    en: 'Enter the address of the router in the configuration.',
    fr: "Saisissez l'adresse du routeur dans la configuration.",
    de: 'Geben Sie die Adresse des Routers in der Konfiguration ein.',
    es: 'Introduzca la dirección del router en la configuración.',
  },
  UNREACHABLE: {
    en: 'The router does not answer SNMP: check its address, the community and that SNMP is enabled on the LAN.',
    fr: 'Le routeur ne répond pas en SNMP : vérifiez son adresse, la communauté et que le SNMP est activé côté LAN.',
    de: 'Der Router antwortet nicht per SNMP: Adresse, Community und SNMP im LAN prüfen.',
    es: 'El router no responde por SNMP: compruebe su dirección, la comunidad y que SNMP esté activo en la LAN.',
  },
};

/** The SNMP settings that identify a router: a change starts from scratch. */
function connectionKey(config) {
  return [config.host, config.port, config.community, config.snmp_version].join('|');
}

export class RouterMonitor {
  /**
   * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
   * @param {object} [options]
   * @param {(config: object) => { get: Function, walk: Function }} [options.createClient]
   * @param {() => number} [options.now]
   * @param {(gladys: object) => void} [options.onChange] called when what the
   *   widget shows changed (router status, WAN, connected clients)
   */
  constructor(gladys, { createClient, now = () => Date.now(), onChange = () => {} } = {}) {
    this.gladys = gladys;
    this.createClient =
      createClient ??
      ((config) =>
        new SnmpClient({
          host: config.host,
          port: config.port,
          community: config.community,
          version: config.snmp_version,
        }));
    this.now = now;
    this.onChange = onChange;
    this.timer = null;
    this.running = null;
    this.config = null;
    this.reset();
  }

  reset() {
    this.client = null;
    // Last successful snapshot, and the read before it (for the rates).
    this.snapshot = null;
    this.previousRead = null;
    // true / false once known; null before the first verdict.
    this.online = null;
    this.failures = 0;
    this.lastError = null;
    this.rates = { download: null, upload: null };
    this.wanUp = null;
    // mac -> { ip, lastSeen }
    this.seen = new Map();
    // mac -> true/false, the presence last reported (the transitions).
    this.presence = new Map();
    // No event before a first picture of the network: a restart of the
    // integration is no "everybody just connected".
    this.baseline = false;
    this.lastSignature = null;
  }

  configure(config) {
    if (!this.config || connectionKey(this.config) !== connectionKey(config)) {
      this.reset();
    }
    this.config = config;
    this.client = config.host ? this.createClient(config) : null;
  }

  get configured() {
    return Boolean(this.config?.host);
  }

  /** Read the router every `poll_frequency` seconds (the first read is the caller's). */
  start() {
    this.stop();
    if (!this.configured) {
      return;
    }
    const tick = () =>
      this.poll().catch((err) => logger.debug(`Router read failed: ${err.message}`));
    this.timer = setInterval(tick, this.config.poll_frequency * 1000);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Read the router once and publish what changed. Concurrent calls (timer,
   * scene action, widget button) share the read in progress.
   * Resolves the snapshot; rejects when the router could not be read.
   */
  poll() {
    if (!this.running) {
      this.running = this.readAndPublish().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  async readAndPublish() {
    if (!this.configured) {
      await this.gladys.setConnectionStatus(false, MESSAGES.NOT_CONFIGURED);
      throw new Error(MESSAGES.NOT_CONFIGURED.en);
    }
    let snapshot;
    try {
      snapshot = await readRouter(this.client, this.config);
    } catch (err) {
      await this.handleFailure(err);
      throw err;
    }
    await this.handleSuccess(snapshot);
    return snapshot;
  }

  async handleFailure(err) {
    this.failures += 1;
    this.lastError = err;
    logger.warn(`Router read failed (${this.failures} in a row): ${err.message}`);
    if (this.failures < OFFLINE_AFTER_FAILURES || this.online === false) {
      return;
    }
    const wasOnline = this.online;
    this.online = false;
    this.rates = { download: null, upload: null };
    this.previousRead = null;
    if (wasOnline === true) {
      await this.fire(SCENE_TRIGGERS.ROUTER_STATUS_CHANGED, { status: 'offline' });
    }
    await this.publishTransport(DEVICE_TRANSPORTS.UNREACHABLE);
    await this.gladys.setConnectionStatus(false, MESSAGES.UNREACHABLE);
    this.notifyChange();
  }

  async handleSuccess(snapshot) {
    const now = this.now();
    const wasOnline = this.online;
    const previous = this.snapshot;
    this.failures = 0;
    this.lastError = null;
    this.online = true;
    this.snapshot = snapshot;

    this.updateRates(snapshot, now);
    const events = [];

    if (wasOnline === false) {
      events.push([SCENE_TRIGGERS.ROUTER_STATUS_CHANGED, { status: 'online' }]);
    }
    if (
      previous?.uptimeSeconds != null &&
      snapshot.uptimeSeconds != null &&
      snapshot.uptimeSeconds < previous.uptimeSeconds
    ) {
      events.push([SCENE_TRIGGERS.ROUTER_REBOOTED, { router: snapshot.name || this.config.host }]);
    }

    const wanUp = snapshot.wan ? snapshot.wan.up : null;
    if (this.wanUp !== null && wanUp !== null && wanUp !== this.wanUp) {
      events.push([
        SCENE_TRIGGERS.WAN_STATUS_CHANGED,
        { status: wanUp ? 'up' : 'down', interface: snapshot.wan.name },
      ]);
    }
    this.wanUp = wanUp;

    events.push(...this.updatePresence(snapshot, now));
    this.baseline = true;

    if (wasOnline !== true) {
      await this.publishTransport(DEVICE_TRANSPORTS.LOCAL);
      await this.gladys.setConnectionStatus(true);
    }
    await this.publishStates();
    for (const [key, data] of events) {
      await this.fire(key, data);
    }
    this.notifyChange();
  }

  updateRates(snapshot, now) {
    const wan = snapshot.wan;
    const previous = this.previousRead;
    this.previousRead = wan ? { index: wan.index, wan, at: now } : null;
    if (!wan || !previous || previous.index !== wan.index || now <= previous.at) {
      this.rates = { download: null, upload: null };
      return;
    }
    const seconds = (now - previous.at) / 1000;
    const rate = (current, before) => {
      if (current === null || before === null) {
        return null;
      }
      let delta = current - before;
      if (delta < 0) {
        // A 32-bit counter wrapped once; a 64-bit one only goes back on a
        // reboot, where the rate is unknown.
        if (wan.counterBits !== 32) {
          return null;
        }
        delta += COUNTER32_RANGE;
      }
      // octets -> kbit/s, one decimal.
      return Math.round(((delta * 8) / seconds / 1000) * 10) / 10;
    };
    this.rates = {
      download: rate(wan.inOctets, previous.wan.inOctets),
      upload: rate(wan.outOctets, previous.wan.outOctets),
    };
  }

  /** Update the presence of every known client, resolve the events to fire. */
  updatePresence(snapshot, now) {
    for (const client of snapshot.clients) {
      this.seen.set(client.mac, { ip: client.ip, lastSeen: now });
    }
    const graceMs = this.config.consider_home * 1000;
    const events = [];
    for (const [mac, { ip, lastSeen }] of this.seen) {
      const present = now - lastSeen <= graceMs;
      const before = this.presence.get(mac);
      this.presence.set(mac, present);
      if (!this.baseline || before === present || (before === undefined && !present)) {
        continue;
      }
      const data = { device: clientIds(this.gladys, mac).device, mac, ip };
      events.push([
        present ? SCENE_TRIGGERS.CLIENT_CONNECTED : SCENE_TRIGGERS.CLIENT_DISCONNECTED,
        data,
      ]);
    }
    return events;
  }

  isPresent(mac) {
    return this.presence.get(mac) === true;
  }

  /** The clients currently considered connected, sorted as the router lists them. */
  presentClients() {
    return [...this.seen.entries()]
      .filter(([mac]) => this.isPresent(mac))
      .map(([mac, { ip, lastSeen }]) => ({ mac, ip, lastSeen }));
  }

  clientInfo(mac) {
    const seen = this.seen.get(mac);
    return { connected: this.isPresent(mac), ip: seen?.ip ?? null };
  }

  createdExternalIds() {
    return new Set((this.gladys.devices ?? []).map((device) => device.external_id));
  }

  /**
   * Publish the states of the devices the user created (Gladys drops the
   * others), only the values that changed. Also called when a device is
   * created, so it gets its value without waiting for the next read.
   */
  async publishStates() {
    if (!this.snapshot?.mac || this.online !== true) {
      return;
    }
    const created = this.createdExternalIds();
    const states = [];
    const router = routerIds(this.gladys, this.snapshot.mac);
    if (created.has(router.device)) {
      states.push({
        device_feature_external_id: router.feature(ROUTER_FEATURES.CLIENTS),
        state: this.presentClients().length,
      });
      if (this.snapshot.uptimeSeconds !== null) {
        states.push({
          device_feature_external_id: router.feature(ROUTER_FEATURES.UPTIME),
          state: Math.round((this.snapshot.uptimeSeconds / 3600) * 10) / 10,
        });
      }
      for (const [key, value] of [
        [ROUTER_FEATURES.DOWNLOAD, this.rates.download],
        [ROUTER_FEATURES.UPLOAD, this.rates.upload],
      ]) {
        if (value !== null) {
          states.push({ device_feature_external_id: router.feature(key), state: value });
        }
      }
    }
    for (const externalId of created) {
      const mac = macFromClientExternalId(this.gladys, externalId);
      if (mac) {
        states.push({
          device_feature_external_id: clientIds(this.gladys, mac).feature(CLIENT_FEATURES.PRESENCE),
          state: this.isPresent(mac) ? 1 : 0,
        });
      }
    }
    if (states.length > 0) {
      await this.gladys.publishChangedStates(states, { heartbeat: STATE_HEARTBEAT_MS });
    }
  }

  async publishTransport(transport) {
    if (!this.snapshot?.mac) {
      return;
    }
    await this.gladys.publishTransports([
      { external_id: routerIds(this.gladys, this.snapshot.mac).device, transport },
    ]);
  }

  async fire(key, data) {
    try {
      // A resolved call means "accepted", never "a scene ran".
      await this.gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.error(`Scene event ${key} refused`, err);
    }
  }

  // Nudge the widget only when what it computes changed: the live tiles
  // follow the states by themselves.
  notifyChange() {
    const signature = JSON.stringify([
      this.online,
      this.wanUp,
      this.snapshot?.name,
      this.presentClients().map((client) => `${client.mac}@${client.ip}`),
    ]);
    if (signature !== this.lastSignature) {
      this.lastSignature = signature;
      this.onChange(this.gladys);
    }
  }
}
