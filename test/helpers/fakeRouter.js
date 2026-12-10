// A simulated SNMP agent: answers the requests of src/snmp.js in memory, so
// the tests never touch the network. Not a test file by itself.

import { SnmpError, TAGS, compareOids, decodeMessage, encodeMessage } from '../../src/snmp.js';
import { OIDS } from '../../src/router.js';

export const ROUTER_MAC = '00:1d:aa:11:22:33';
export const WAN_MAC = '00:1d:aa:11:22:34';

const mac = (text) => Buffer.from(text.split(':').map((byte) => parseInt(byte, 16)));
const str = (value) => ({ type: TAGS.OCTET_STRING, value: Buffer.from(value) });
const int = (value) => ({ type: TAGS.INTEGER, value });

/**
 * The MIB of a DrayTek-like router: LAN (1), WAN1 (2), loopback (3).
 */
export function routerMib({
  sysObjectId = '1.3.6.1.4.1.7367.1.2.3',
  sysDescr = 'DrayTek Vigor2865 Series',
  sysName = 'Vigor2865',
  uptimeSeconds = 3600,
  wanUp = true,
  wanIn = 1_000_000,
  wanOut = 500_000,
  counters64 = true,
  clients = [],
} = {}) {
  const mib = new Map([
    [OIDS.SYS_DESCR, str(sysDescr)],
    [OIDS.SYS_OBJECT_ID, { type: TAGS.OID, value: sysObjectId }],
    [OIDS.SYS_UPTIME, { type: TAGS.TIMETICKS, value: uptimeSeconds * 100 }],
    [OIDS.SYS_NAME, str(sysName)],
  ]);
  const interfaces = [
    { index: 1, name: 'LAN', type: 6, mac: ROUTER_MAC, up: true, in: 42, out: 43 },
    { index: 2, name: 'WAN1', type: 6, mac: WAN_MAC, up: wanUp, in: wanIn, out: wanOut },
    { index: 3, name: 'lo', type: 24, mac: null, up: true, in: 0, out: 0 },
  ];
  for (const itf of interfaces) {
    mib.set(`${OIDS.IF_DESCR}.${itf.index}`, str(itf.name));
    mib.set(`${OIDS.IF_TYPE}.${itf.index}`, int(itf.type));
    mib.set(`${OIDS.IF_PHYS_ADDRESS}.${itf.index}`, {
      type: TAGS.OCTET_STRING,
      value: itf.mac ? mac(itf.mac) : Buffer.alloc(0),
    });
    mib.set(`${OIDS.IF_OPER_STATUS}.${itf.index}`, int(itf.up ? 1 : 2));
    mib.set(`${OIDS.IF_IN_OCTETS}.${itf.index}`, {
      type: TAGS.COUNTER32,
      value: itf.in % 2 ** 32,
    });
    mib.set(`${OIDS.IF_OUT_OCTETS}.${itf.index}`, {
      type: TAGS.COUNTER32,
      value: itf.out % 2 ** 32,
    });
    if (counters64) {
      mib.set(`${OIDS.IF_NAME}.${itf.index}`, str(itf.name));
      mib.set(`${OIDS.IF_HC_IN_OCTETS}.${itf.index}`, { type: TAGS.COUNTER64, value: itf.in });
      mib.set(`${OIDS.IF_HC_OUT_OCTETS}.${itf.index}`, { type: TAGS.COUNTER64, value: itf.out });
    }
  }
  for (const client of clients) {
    const index = `${client.ifIndex ?? 1}.${client.ip}`;
    mib.set(`${OIDS.ARP_PHYS_ADDRESS}.${index}`, {
      type: TAGS.OCTET_STRING,
      value: mac(client.mac),
    });
    mib.set(`${OIDS.ARP_TYPE}.${index}`, int(client.invalid ? 2 : 3));
  }
  return mib;
}

/**
 * An SNMP agent over a MIB: `send` is the transport src/snmp.js expects.
 * Set `offline` to make it drop every request (a timeout, like UDP).
 */
export function createFakeAgent(mib, { community = 'public' } = {}) {
  const agent = {
    mib,
    community,
    offline: false,
    requests: [],
    async send(request) {
      const message = decodeMessage(request);
      agent.requests.push(message);
      if (agent.offline || message.community !== agent.community) {
        // An agent ignores a wrong community: the manager only sees silence.
        throw new SnmpError('No SNMP answer', 'TIMEOUT');
      }
      return encodeMessage({
        version: message.version,
        community: message.community,
        pdu: { ...answer(agent.mib, message), type: TAGS.RESPONSE },
      });
    },
  };
  return agent;
}

function next(mib, oid) {
  const sorted = [...mib.keys()].sort(compareOids);
  return sorted.find((candidate) => compareOids(candidate, oid) > 0);
}

function answer(mib, { version, pdu }) {
  const base = { requestId: pdu.requestId, errorStatus: 0, errorIndex: 0 };
  if (pdu.type === TAGS.GET_REQUEST) {
    const varbinds = pdu.varbinds.map(({ oid }) => ({
      oid,
      ...(mib.get(oid) ?? { type: TAGS.NO_SUCH_OBJECT, value: null }),
    }));
    if (version === 0 && pdu.varbinds.some(({ oid }) => !mib.has(oid))) {
      return { ...base, errorStatus: 2, errorIndex: 1, varbinds: pdu.varbinds };
    }
    return { ...base, varbinds };
  }
  if (pdu.type === TAGS.GET_NEXT_REQUEST) {
    const found = next(mib, pdu.varbinds[0].oid);
    if (!found) {
      return { ...base, errorStatus: 2, errorIndex: 1, varbinds: pdu.varbinds };
    }
    return { ...base, varbinds: [{ oid: found, ...mib.get(found) }] };
  }
  if (pdu.type === TAGS.GET_BULK_REQUEST) {
    const varbinds = [];
    let cursor = pdu.varbinds[0].oid;
    for (let i = 0; i < pdu.errorIndex; i += 1) {
      const found = next(mib, cursor);
      if (!found) {
        varbinds.push({ oid: cursor, type: TAGS.END_OF_MIB_VIEW, value: null });
        break;
      }
      varbinds.push({ oid: found, ...mib.get(found) });
      cursor = found;
    }
    return { ...base, varbinds };
  }
  return { ...base, errorStatus: 5, varbinds: [] };
}
