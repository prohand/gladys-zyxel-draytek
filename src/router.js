// -----------------------------------------------------------------------------
// Router reading over SNMP (standard MIB-II, common to DrayTek and Zyxel).
//
// One call to readRouter() returns a snapshot of the router: identity,
// uptime, interfaces with their byte counters, the WAN interface and the
// clients of the ARP table (the LAN devices the router currently talks to).
// It holds no state: rates and presence are computed by src/monitor.js.
// -----------------------------------------------------------------------------

export const OIDS = {
  SYS_DESCR: '1.3.6.1.2.1.1.1.0',
  SYS_OBJECT_ID: '1.3.6.1.2.1.1.2.0',
  SYS_UPTIME: '1.3.6.1.2.1.1.3.0',
  SYS_NAME: '1.3.6.1.2.1.1.5.0',
  IF_DESCR: '1.3.6.1.2.1.2.2.1.2',
  IF_TYPE: '1.3.6.1.2.1.2.2.1.3',
  IF_PHYS_ADDRESS: '1.3.6.1.2.1.2.2.1.6',
  IF_OPER_STATUS: '1.3.6.1.2.1.2.2.1.8',
  IF_IN_OCTETS: '1.3.6.1.2.1.2.2.1.10',
  IF_OUT_OCTETS: '1.3.6.1.2.1.2.2.1.16',
  IF_NAME: '1.3.6.1.2.1.31.1.1.1.1',
  IF_HC_IN_OCTETS: '1.3.6.1.2.1.31.1.1.1.6',
  IF_HC_OUT_OCTETS: '1.3.6.1.2.1.31.1.1.1.10',
  ARP_PHYS_ADDRESS: '1.3.6.1.2.1.4.22.1.2',
  ARP_TYPE: '1.3.6.1.2.1.4.22.1.4',
};

// Private enterprise numbers (IANA) found in sysObjectID.
const ENTERPRISES = [
  { prefix: '1.3.6.1.4.1.7367', brand: 'DrayTek' },
  { prefix: '1.3.6.1.4.1.890', brand: 'Zyxel' },
];

const IF_TYPE_LOOPBACK = 24;
const IF_OPER_UP = 1;
const ARP_TYPE_INVALID = 2;

// Interface names a WAN usually carries on both brands (WAN1, ppp0, vdsl...).
const WAN_NAME_PATTERN = /wan|ppp|dsl|lte|cellular|wwan|internet|[45]g\b/i;

/** `aa:bb:cc:dd:ee:ff`, or null for anything that is not a unicast MAC. */
export function formatMac(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length !== 6) {
    return null;
  }
  if (buffer.every((byte) => byte === 0) || (buffer[0] & 0x01) === 1) {
    // 00:00:00:00:00:00, broadcast and multicast are no device.
    return null;
  }
  return [...buffer].map((byte) => byte.toString(16).padStart(2, '0')).join(':');
}

/** A printable SNMP string (OCTET STRING values arrive as buffers). */
function text(value) {
  if (Buffer.isBuffer(value)) {
    // Drop the trailing NULs some firmwares pad their strings with.
    return value.toString('utf8').replace(/\0+$/, '').trim();
  }
  return value === null || value === undefined ? '' : String(value).trim();
}

export function detectBrand(sysObjectId, sysDescr) {
  const known = ENTERPRISES.find(
    ({ prefix }) => sysObjectId === prefix || String(sysObjectId ?? '').startsWith(`${prefix}.`),
  );
  if (known) {
    return known.brand;
  }
  if (/draytek|vigor/i.test(sysDescr)) {
    return 'DrayTek';
  }
  if (/zyxel/i.test(sysDescr)) {
    return 'Zyxel';
  }
  return 'Router';
}

// Walk one table column into a Map index -> value (index = OID suffix).
async function column(client, base) {
  const rows = await client.walk(base);
  return new Map(rows.map((row) => [row.oid.slice(base.length + 1), row]));
}

/**
 * Pick the WAN interface: the one the user named in the config (ifIndex, ifName
 * or ifDescr), else the first one whose name looks like a WAN, link up first.
 */
export function pickWan(interfaces, wanSetting = '') {
  const wanted = String(wanSetting ?? '')
    .trim()
    .toLowerCase();
  if (wanted) {
    return (
      interfaces.find((itf) => String(itf.index) === wanted) ??
      interfaces.find((itf) => [itf.name, itf.descr].some((n) => n.toLowerCase() === wanted)) ??
      interfaces.find((itf) =>
        [itf.name, itf.descr].some((n) => n.toLowerCase().includes(wanted)),
      ) ??
      null
    );
  }
  const candidates = interfaces.filter(
    (itf) => itf.type !== IF_TYPE_LOOPBACK && WAN_NAME_PATTERN.test(`${itf.name} ${itf.descr}`),
  );
  return candidates.find((itf) => itf.up) ?? candidates[0] ?? null;
}

/**
 * Read a snapshot of the router.
 * @param {import('./snmp.js').SnmpClient} client
 * @param {{ wan_interface?: string }} config
 */
export async function readRouter(client, config = {}) {
  // The system group first: an unreachable router or a wrong community fails
  // here, before the longer table walks.
  const system = await client.get([
    OIDS.SYS_DESCR,
    OIDS.SYS_OBJECT_ID,
    OIDS.SYS_UPTIME,
    OIDS.SYS_NAME,
  ]);
  const description = text(system[OIDS.SYS_DESCR]);

  // One walk after the other: small routers answer SNMP on a slow path and
  // drop the requests that arrive in a burst.
  const columns = [];
  for (const base of [
    OIDS.IF_DESCR,
    OIDS.IF_TYPE,
    OIDS.IF_PHYS_ADDRESS,
    OIDS.IF_OPER_STATUS,
    OIDS.IF_IN_OCTETS,
    OIDS.IF_OUT_OCTETS,
    OIDS.IF_NAME,
    OIDS.IF_HC_IN_OCTETS,
    OIDS.IF_HC_OUT_OCTETS,
    OIDS.ARP_PHYS_ADDRESS,
    OIDS.ARP_TYPE,
  ]) {
    columns.push(await column(client, base));
  }
  const [descr, type, phys, oper, inOctets, outOctets, names, hcIn, hcOut, arpPhys, arpType] =
    columns;

  const interfaces = [...descr.keys()]
    .map((index) => {
      // The 64-bit counters (ifXTable, SNMP v2c) do not wrap every few
      // minutes on a fiber link like the 32-bit ones do.
      const has64 = hcIn.has(index) && hcOut.has(index);
      return {
        index: Number(index),
        name: text(names.get(index)?.value) || text(descr.get(index)?.value),
        descr: text(descr.get(index)?.value),
        type: type.get(index)?.value ?? null,
        mac: formatMac(phys.get(index)?.value),
        up: oper.get(index)?.value === IF_OPER_UP,
        inOctets: (has64 ? hcIn : inOctets).get(index)?.value ?? null,
        outOctets: (has64 ? hcOut : outOctets).get(index)?.value ?? null,
        counterBits: has64 ? 64 : 32,
      };
    })
    .sort((a, b) => a.index - b.index);

  const wan = pickWan(interfaces, config.wan_interface);
  const ownMacs = new Set(interfaces.map((itf) => itf.mac).filter(Boolean));

  const clients = new Map();
  for (const [index, row] of arpPhys) {
    const mac = formatMac(row.value);
    const [ifIndex, ...ipParts] = index.split('.').map(Number);
    if (
      !mac ||
      ownMacs.has(mac) ||
      ipParts.length !== 4 ||
      arpType.get(index)?.value === ARP_TYPE_INVALID ||
      // The ISP gateway seen on the WAN side is no device of the home.
      (wan && ifIndex === wan.index) ||
      clients.has(mac)
    ) {
      continue;
    }
    clients.set(mac, { mac, ip: ipParts.join('.'), ifIndex });
  }

  return {
    brand: detectBrand(system[OIDS.SYS_OBJECT_ID], description),
    name: text(system[OIDS.SYS_NAME]),
    description,
    // The router's own identity: the MAC of its first interface that has one.
    // Stable across reboots, IP changes and renames (see the external ids).
    mac: interfaces.find((itf) => itf.mac)?.mac ?? null,
    uptimeSeconds:
      system[OIDS.SYS_UPTIME] === null ? null : Math.floor(system[OIDS.SYS_UPTIME] / 100),
    interfaces,
    wan,
    clients: [...clients.values()].sort((a, b) => compareIps(a.ip, b.ip)),
  };
}

export function compareIps(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 4; i += 1) {
    if (left[i] !== right[i]) {
      return left[i] - right[i];
    }
  }
  return 0;
}
