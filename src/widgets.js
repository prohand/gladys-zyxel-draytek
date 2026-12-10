// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`), registered by index.js with
// `gladys.onWidgetGet` / `gladys.onWidgetAction`.
//
// `router_status` shows the essentials of the router: live tiles (connected
// devices, WAN rates) bound to the router features, the list of the devices
// connected right now, and the router / Internet status with a refresh
// button. The content is declarative: the core renders it.
// -----------------------------------------------------------------------------

import {
  createLogger,
  WIDGET_BUTTON_STYLES,
  WIDGET_CARD_LIST_DISPLAYS,
  WIDGET_COLORS,
  WIDGET_TEXT_VARIANTS,
} from '@gladysassistant/integration-sdk';
import { MESSAGES } from './monitor.js';
import { ROUTER_FEATURES, clientIds, routerIds } from './devices/index.js';

const logger = createLogger({ name: 'widgets' });

// Widget key, as declared in the manifest `widgets` field.
export const ROUTER_STATUS_WIDGET = 'router_status';

// Keys of the `button` actions the content declares.
export const WIDGET_ACTIONS = { REFRESH: 'refresh' };

// The card-list holds 8 rows at most.
const MAX_LISTED_CLIENTS = 8;

const T = {
  DEVICES: { en: 'Devices', fr: 'Appareils', de: 'Geräte', es: 'Dispositivos' },
  DOWNLOAD: { en: 'Download', fr: 'Descendant', de: 'Download', es: 'Descarga' },
  UPLOAD: { en: 'Upload', fr: 'Montant', de: 'Upload', es: 'Subida' },
  ROUTER: { en: 'Router', fr: 'Routeur', de: 'Router', es: 'Router' },
  INTERNET: {
    en: 'Internet (WAN)',
    fr: 'Internet (WAN)',
    de: 'Internet (WAN)',
    es: 'Internet (WAN)',
  },
  UPTIME: { en: 'Uptime', fr: 'Allumé depuis', de: 'Laufzeit', es: 'Tiempo activo' },
  MODEL: { en: 'Model', fr: 'Modèle', de: 'Modell', es: 'Modelo' },
  ONLINE: { en: 'Online', fr: 'En ligne', de: 'Online', es: 'En línea' },
  OFFLINE: { en: 'Offline', fr: 'Hors ligne', de: 'Offline', es: 'Sin conexión' },
  UP: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
  DOWN: { en: 'Down', fr: 'Coupé', de: 'Getrennt', es: 'Caído' },
  UNKNOWN: { en: 'Unknown', fr: 'Inconnu', de: 'Unbekannt', es: 'Desconocido' },
  REFRESH: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
  REFRESHED: {
    en: 'Router read again.',
    fr: 'Routeur relu.',
    de: 'Router neu gelesen.',
    es: 'Router leído de nuevo.',
  },
};

/** "3 d 4 h" in the four languages (status values are short texts). */
export function formatUptime(seconds) {
  if (seconds === null || seconds === undefined) {
    return T.UNKNOWN;
  }
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const units = { en: ['d', 'h'], fr: ['j', 'h'], de: ['T', 'Std'], es: ['d', 'h'] };
  return Object.fromEntries(
    Object.entries(units).map(([lang, [d, h]]) => [
      lang,
      days > 0 ? `${days} ${d} ${hours} ${h}` : `${hours} ${h} ${minutes} min`,
    ]),
  );
}

function routerStatusItem(monitor) {
  if (monitor.online === true) {
    return { value: T.ONLINE, color: WIDGET_COLORS.SUCCESS };
  }
  if (monitor.online === false) {
    return { value: T.OFFLINE, color: WIDGET_COLORS.DANGER };
  }
  return { value: T.UNKNOWN, color: WIDGET_COLORS.NEUTRAL };
}

function wanStatusItem(monitor) {
  if (monitor.online !== true || monitor.wanUp === null) {
    return { value: T.UNKNOWN, color: WIDGET_COLORS.NEUTRAL };
  }
  return monitor.wanUp
    ? { value: T.UP, color: WIDGET_COLORS.SUCCESS }
    : { value: T.DOWN, color: WIDGET_COLORS.DANGER };
}

function clientList(monitor) {
  const names = new Map(
    (monitor.gladys.devices ?? []).map((device) => [device.external_id, device.name]),
  );
  const clients = monitor.presentClients();
  if (monitor.online !== true || clients.length === 0) {
    return null;
  }
  return {
    type: 'card-list',
    display: WIDGET_CARD_LIST_DISPLAYS.LIST,
    items: clients.slice(0, MAX_LISTED_CLIENTS).map((client) => ({
      // The name the user gave the device in Gladys, else its MAC.
      title: (
        names.get(clientIds(monitor.gladys, client.mac).device) ?? client.mac.toUpperCase()
      ).slice(0, 60),
      subtitle: client.ip,
    })),
  };
}

const refreshButton = {
  type: 'button',
  label: T.REFRESH,
  icon: 'refresh-cw',
  style: WIDGET_BUTTON_STYLES.SECONDARY,
  action: { key: WIDGET_ACTIONS.REFRESH },
};

export const WIDGETS = {
  [ROUTER_STATUS_WIDGET]: {
    async get(monitor) {
      logger.debug(`onWidgetGet <- ${ROUTER_STATUS_WIDGET}`);
      if (!monitor.configured) {
        return {
          ttl_seconds: 300,
          components: [
            { type: 'text', variant: WIDGET_TEXT_VARIANTS.BODY, text: MESSAGES.NOT_CONFIGURED },
          ],
        };
      }
      const snapshot = monitor.snapshot;
      const components = [];
      if (snapshot?.mac) {
        // Live tiles: they follow the published states, no nudge needed.
        const ids = routerIds(monitor.gladys, snapshot.mac);
        components.push(
          {
            type: 'value',
            label: T.DEVICES,
            icon: 'smartphone',
            device_feature: ids.feature(ROUTER_FEATURES.CLIENTS),
          },
          {
            type: 'value',
            label: T.DOWNLOAD,
            icon: 'download',
            device_feature: ids.feature(ROUTER_FEATURES.DOWNLOAD),
          },
          {
            type: 'value',
            label: T.UPLOAD,
            icon: 'upload',
            device_feature: ids.feature(ROUTER_FEATURES.UPLOAD),
          },
        );
      }
      const list = clientList(monitor);
      if (list) {
        components.push(list);
      }
      const items = [
        { label: T.ROUTER, icon: 'server', ...routerStatusItem(monitor) },
        { label: T.INTERNET, icon: 'globe', ...wanStatusItem(monitor) },
      ];
      if (snapshot) {
        items.push(
          {
            label: T.UPTIME,
            icon: 'clock',
            value: monitor.online === true ? formatUptime(snapshot.uptimeSeconds) : T.UNKNOWN,
            color: WIDGET_COLORS.NEUTRAL,
          },
          {
            label: T.MODEL,
            icon: 'info',
            value: `${snapshot.brand} ${snapshot.name}`.trim().slice(0, 40),
            color: WIDGET_COLORS.NEUTRAL,
          },
        );
      }
      components.push({ type: 'status', items }, refreshButton);
      return {
        // The monitor nudges the widget when what it computes changes (see
        // index.js): the TTL is a safety net.
        ttl_seconds: 300,
        components,
      };
    },

    // `params` are the ones declared in the content, never user input.
    async action(monitor, { actionKey }) {
      logger.info(`onWidgetAction <- ${ROUTER_STATUS_WIDGET}.${actionKey}`);
      if (actionKey !== WIDGET_ACTIONS.REFRESH) {
        // Throwing acks the action as failed: the message reaches the user.
        throw new Error(`Unknown widget action: ${actionKey}`);
      }
      try {
        await monitor.poll();
      } catch {
        // A toast, not a failure: the widget shows the router offline.
        return MESSAGES.UNREACHABLE;
      }
      return T.REFRESHED;
    },
  },
};

/**
 * Freshness nudge: ask the core to re-pull every widget now (rate-limited
 * core-side to 1 per 10 s per widget, dropped while disconnected).
 */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
