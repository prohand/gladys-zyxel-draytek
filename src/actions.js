// -----------------------------------------------------------------------------
// Manifest actions: buttons of the Configuration screen, registered by
// index.js with `gladys.onAction(key, ...)`. The resolved message is shown
// under the button; throwing shows the error instead.
// -----------------------------------------------------------------------------

import { MESSAGES } from './monitor.js';
import { routerName } from './devices/index.js';

export const ACTIONS = {
  async test_connection(monitor) {
    if (!monitor.configured) {
      return MESSAGES.NOT_CONFIGURED;
    }
    let snapshot;
    try {
      snapshot = await monitor.poll();
    } catch (err) {
      // The SNMP detail (timeout, agent error) helps more than a generic text.
      throw new Error(`${MESSAGES.UNREACHABLE.en} (${err.message})`, { cause: err });
    }
    const name = routerName(snapshot, monitor.config);
    const count = snapshot.clients.length;
    const wan = snapshot.wan;
    const wanText = {
      en: wan ? `WAN ${wan.name}: ${wan.up ? 'up' : 'down'}` : 'WAN interface not found',
      fr: wan ? `WAN ${wan.name} : ${wan.up ? 'active' : 'coupée'}` : 'Interface WAN introuvable',
      de: wan
        ? `WAN ${wan.name}: ${wan.up ? 'aktiv' : 'getrennt'}`
        : 'WAN-Schnittstelle nicht gefunden',
      es: wan ? `WAN ${wan.name}: ${wan.up ? 'activa' : 'caída'}` : 'Interfaz WAN no encontrada',
    };
    return {
      en: `Connected to ${name}: ${count} device(s) on the network. ${wanText.en}.`,
      fr: `Connecté à ${name} : ${count} appareil(s) sur le réseau. ${wanText.fr}.`,
      de: `Verbunden mit ${name}: ${count} Gerät(e) im Netzwerk. ${wanText.de}.`,
      es: `Conectado a ${name}: ${count} dispositivo(s) en la red. ${wanText.es}.`,
    };
  },
};
