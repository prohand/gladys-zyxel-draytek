// -----------------------------------------------------------------------------
// Minimal SNMP v1 / v2c client (RFC 1157, RFC 3416), over UDP.
//
// DrayTek Vigor and Zyxel routers both expose the standard MIB-II over SNMP on
// the LAN: it is the one local interface the two brands share. The SDK is the
// only runtime dependency of the integration, so the BER codec lives here: it
// only implements what a read-only manager needs (GET, GETNEXT, GETBULK).
//
// The UDP exchange is injected (`send`), so the tests run the client against a
// simulated router without touching the network.
// -----------------------------------------------------------------------------

import dgram from 'node:dgram';
import { randomInt } from 'node:crypto';

export const SNMP_VERSIONS = { V1: 'v1', V2C: 'v2c' };
const VERSION_NUMBERS = { [SNMP_VERSIONS.V1]: 0, [SNMP_VERSIONS.V2C]: 1 };

export const TAGS = {
  INTEGER: 0x02,
  OCTET_STRING: 0x04,
  NULL: 0x05,
  OID: 0x06,
  SEQUENCE: 0x30,
  IP_ADDRESS: 0x40,
  COUNTER32: 0x41,
  GAUGE32: 0x42,
  TIMETICKS: 0x43,
  OPAQUE: 0x44,
  COUNTER64: 0x46,
  NO_SUCH_OBJECT: 0x80,
  NO_SUCH_INSTANCE: 0x81,
  END_OF_MIB_VIEW: 0x82,
  GET_REQUEST: 0xa0,
  GET_NEXT_REQUEST: 0xa1,
  RESPONSE: 0xa2,
  GET_BULK_REQUEST: 0xa5,
};

// Values that mean "nothing here" rather than data.
const EXCEPTION_TAGS = new Set([TAGS.NO_SUCH_OBJECT, TAGS.NO_SUCH_INSTANCE, TAGS.END_OF_MIB_VIEW]);

export class SnmpError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'SnmpError';
    this.code = code;
  }
}

// --- BER encoding ------------------------------------------------------------

function encodeLength(length) {
  if (length < 0x80) {
    return Buffer.from([length]);
  }
  const bytes = [];
  for (let rest = length; rest > 0; rest = Math.floor(rest / 256)) {
    bytes.unshift(rest & 0xff);
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

export function encodeTlv(tag, content) {
  return Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content]);
}

export function encodeInteger(value, tag = TAGS.INTEGER) {
  let big = BigInt(value);
  const bytes = [];
  // Two's complement, shortest form: stop once the sign bit of the leading
  // byte matches the sign of the value.
  for (;;) {
    const byte = Number(big & 0xffn);
    bytes.unshift(byte);
    big >>= 8n;
    if ((big === 0n && (byte & 0x80) === 0) || (big === -1n && (byte & 0x80) !== 0)) {
      break;
    }
  }
  return encodeTlv(tag, Buffer.from(bytes));
}

// Unsigned application types (Counter32, Gauge32, TimeTicks, Counter64).
function encodeUnsigned(value, tag) {
  let big = BigInt(value);
  const bytes = [];
  do {
    bytes.unshift(Number(big & 0xffn));
    big >>= 8n;
  } while (big > 0n);
  if (bytes[0] & 0x80) {
    bytes.unshift(0);
  }
  return encodeTlv(tag, Buffer.from(bytes));
}

export function encodeOid(oid) {
  const arcs = oid.split('.').map(Number);
  if (arcs.length < 2 || arcs.some((arc) => !Number.isInteger(arc) || arc < 0)) {
    throw new SnmpError(`Invalid OID: ${oid}`, 'INVALID_OID');
  }
  const bytes = [];
  for (const arc of [arcs[0] * 40 + arcs[1], ...arcs.slice(2)]) {
    const chunk = [arc & 0x7f];
    for (let rest = Math.floor(arc / 128); rest > 0; rest = Math.floor(rest / 128)) {
      chunk.unshift((rest & 0x7f) | 0x80);
    }
    bytes.push(...chunk);
  }
  return encodeTlv(TAGS.OID, Buffer.from(bytes));
}

/**
 * Encode one varbind value `{ type, value }` (the shape decodeMessage returns).
 */
export function encodeValue({ type, value }) {
  switch (type) {
    case TAGS.INTEGER:
      return encodeInteger(value);
    case TAGS.OCTET_STRING:
    case TAGS.OPAQUE:
      return encodeTlv(type, Buffer.isBuffer(value) ? value : Buffer.from(String(value)));
    case TAGS.OID:
      return encodeOid(value);
    case TAGS.IP_ADDRESS:
      return encodeTlv(type, Buffer.from(value.split('.').map(Number)));
    case TAGS.COUNTER32:
    case TAGS.GAUGE32:
    case TAGS.TIMETICKS:
    case TAGS.COUNTER64:
      return encodeUnsigned(value, type);
    default:
      // NULL and the v2c exceptions carry no content.
      return encodeTlv(type ?? TAGS.NULL, Buffer.alloc(0));
  }
}

/**
 * Encode a complete SNMP message.
 * @param {{ version: number, community: string, pdu: { type, requestId, errorStatus, errorIndex, varbinds } }} message
 */
export function encodeMessage({ version, community, pdu }) {
  const varbinds = pdu.varbinds.map(({ oid, type, value }) =>
    encodeTlv(TAGS.SEQUENCE, Buffer.concat([encodeOid(oid), encodeValue({ type, value })])),
  );
  const pduContent = Buffer.concat([
    encodeInteger(pdu.requestId),
    encodeInteger(pdu.errorStatus ?? 0),
    encodeInteger(pdu.errorIndex ?? 0),
    encodeTlv(TAGS.SEQUENCE, Buffer.concat(varbinds)),
  ]);
  return encodeTlv(
    TAGS.SEQUENCE,
    Buffer.concat([
      encodeInteger(version),
      encodeTlv(TAGS.OCTET_STRING, Buffer.from(community, 'utf8')),
      encodeTlv(pdu.type, pduContent),
    ]),
  );
}

// --- BER decoding ------------------------------------------------------------

function readTlv(buffer, offset) {
  if (offset + 2 > buffer.length) {
    throw new SnmpError('Truncated SNMP message', 'MALFORMED');
  }
  const tag = buffer[offset];
  let length = buffer[offset + 1];
  let start = offset + 2;
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count === 0 || count > 4 || start + count > buffer.length) {
      throw new SnmpError('Invalid BER length', 'MALFORMED');
    }
    length = 0;
    for (let i = 0; i < count; i += 1) {
      length = length * 256 + buffer[start + i];
    }
    start += count;
  }
  const end = start + length;
  if (end > buffer.length) {
    throw new SnmpError('Truncated SNMP message', 'MALFORMED');
  }
  return { tag, content: buffer.subarray(start, end), end };
}

function readChildren(content) {
  const children = [];
  for (let offset = 0; offset < content.length;) {
    const tlv = readTlv(content, offset);
    children.push(tlv);
    offset = tlv.end;
  }
  return children;
}

function decodeSigned(content) {
  if (content.length === 0) {
    return 0;
  }
  let big = 0n;
  for (const byte of content) {
    big = (big << 8n) | BigInt(byte);
  }
  if (content[0] & 0x80) {
    big -= 1n << BigInt(content.length * 8);
  }
  return Number(big);
}

function decodeUnsigned(content) {
  let big = 0n;
  for (const byte of content) {
    big = (big << 8n) | BigInt(byte);
  }
  return big;
}

export function decodeOid(content) {
  const arcs = [];
  let arc = 0;
  for (const byte of content) {
    arc = arc * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) {
      arcs.push(arc);
      arc = 0;
    }
  }
  if (arcs.length === 0) {
    return '';
  }
  const [first, ...rest] = arcs;
  const head = first < 80 ? [Math.floor(first / 40), first % 40] : [2, first - 80];
  return [...head, ...rest].join('.');
}

function decodeValue({ tag, content }) {
  switch (tag) {
    case TAGS.INTEGER:
      return decodeSigned(content);
    case TAGS.OCTET_STRING:
    case TAGS.OPAQUE:
      return Buffer.from(content);
    case TAGS.OID:
      return decodeOid(content);
    case TAGS.IP_ADDRESS:
      return [...content].join('.');
    case TAGS.COUNTER32:
    case TAGS.GAUGE32:
    case TAGS.TIMETICKS:
      return Number(decodeUnsigned(content));
    case TAGS.COUNTER64:
      // Byte counters stay far below 2^53 for decades of traffic.
      return Number(decodeUnsigned(content));
    default:
      return null;
  }
}

/**
 * Decode a complete SNMP message (any PDU type).
 */
export function decodeMessage(buffer) {
  const message = readTlv(buffer, 0);
  if (message.tag !== TAGS.SEQUENCE) {
    throw new SnmpError('Not an SNMP message', 'MALFORMED');
  }
  const [version, community, pdu] = readChildren(message.content);
  if (!version || !community || !pdu) {
    throw new SnmpError('Incomplete SNMP message', 'MALFORMED');
  }
  const [requestId, errorStatus, errorIndex, varbindList] = readChildren(pdu.content);
  if (!varbindList) {
    throw new SnmpError('Incomplete SNMP PDU', 'MALFORMED');
  }
  const varbinds = readChildren(varbindList.content).map((varbind) => {
    const [oid, value] = readChildren(varbind.content);
    return { oid: decodeOid(oid.content), type: value.tag, value: decodeValue(value) };
  });
  return {
    version: decodeSigned(version.content),
    community: Buffer.from(community.content).toString('utf8'),
    pdu: {
      type: pdu.tag,
      requestId: decodeSigned(requestId.content),
      errorStatus: decodeSigned(errorStatus.content),
      errorIndex: decodeSigned(errorIndex.content),
      varbinds,
    },
  };
}

// --- OID helpers -------------------------------------------------------------

/** True when `oid` lies strictly under `base` in the MIB tree. */
export function isUnder(oid, base) {
  return oid.startsWith(`${base}.`);
}

/** Compare two OIDs arc by arc (lexicographic order of the MIB tree). */
export function compareOids(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    if (left[i] !== right[i]) {
      return left[i] - right[i];
    }
  }
  return left.length - right.length;
}

// --- UDP transport -----------------------------------------------------------

/**
 * One UDP request/response exchange with the agent, resolved with the first
 * datagram received from it.
 */
export function udpSend({ host, port, timeoutMs }) {
  return (request) =>
    new Promise((resolve, reject) => {
      const socket = dgram.createSocket(host.includes(':') ? 'udp6' : 'udp4');
      const timer = setTimeout(() => {
        socket.close();
        reject(new SnmpError(`No SNMP answer from ${host}:${port}`, 'TIMEOUT'));
      }, timeoutMs);
      socket.on('error', (err) => {
        clearTimeout(timer);
        socket.close();
        reject(new SnmpError(err.message, 'NETWORK'));
      });
      socket.on('message', (response) => {
        clearTimeout(timer);
        socket.close();
        resolve(response);
      });
      socket.send(request, port, host);
    });
}

// --- Client ------------------------------------------------------------------

const MAX_WALK_ROWS = 5000;

export class SnmpClient {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number} [options.port]
   * @param {string} options.community
   * @param {'v1'|'v2c'} [options.version]
   * @param {number} [options.timeoutMs] per attempt
   * @param {number} [options.retries] extra attempts after a timeout
   * @param {(request: Buffer) => Promise<Buffer>} [options.send] injected transport
   */
  constructor({
    host,
    port = 161,
    community,
    version = SNMP_VERSIONS.V2C,
    timeoutMs = 3000,
    retries = 1,
    send,
  }) {
    this.version = version;
    this.community = community;
    this.retries = retries;
    this.send = send ?? udpSend({ host, port, timeoutMs });
  }

  async request(type, varbinds, { errorStatus = 0, errorIndex = 0 } = {}) {
    const requestId = randomInt(1, 0x7fffffff);
    const message = encodeMessage({
      version: VERSION_NUMBERS[this.version] ?? VERSION_NUMBERS[SNMP_VERSIONS.V2C],
      community: this.community,
      pdu: { type, requestId, errorStatus, errorIndex, varbinds },
    });
    let lastError;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        const response = decodeMessage(await this.send(message));
        if (response.pdu.requestId !== requestId) {
          throw new SnmpError('Unexpected SNMP response id', 'MALFORMED');
        }
        return response.pdu;
      } catch (err) {
        lastError = err;
        // Only a lost datagram is worth a retry: UDP gives no other signal.
        if (err.code !== 'TIMEOUT') {
          throw err;
        }
      }
    }
    throw lastError;
  }

  /**
   * GET scalar values: resolves `{ [oid]: value }`, an absent object is `null`.
   */
  async get(oids) {
    const pdu = await this.request(
      TAGS.GET_REQUEST,
      oids.map((oid) => ({ oid, type: TAGS.NULL })),
    );
    if (pdu.errorStatus === 2 && this.version === SNMP_VERSIONS.V1) {
      // v1 answers noSuchName for the whole request: retry one by one so an
      // object the router lacks does not hide the others.
      if (oids.length === 1) {
        return { [oids[0]]: null };
      }
      const values = await Promise.all(oids.map((oid) => this.get([oid])));
      return Object.assign({}, ...values);
    }
    if (pdu.errorStatus !== 0) {
      throw new SnmpError(`SNMP error status ${pdu.errorStatus}`, 'AGENT_ERROR');
    }
    return Object.fromEntries(
      oids.map((oid, i) => {
        const varbind = pdu.varbinds[i];
        return [oid, !varbind || EXCEPTION_TAGS.has(varbind.type) ? null : varbind.value];
      }),
    );
  }

  /**
   * Walk a subtree: resolves `[{ oid, type, value }]` in MIB order. GETBULK in
   * v2c, GETNEXT in v1.
   */
  async walk(base) {
    const rows = [];
    let cursor = base;
    while (rows.length < MAX_WALK_ROWS) {
      const pdu =
        this.version === SNMP_VERSIONS.V1
          ? await this.request(TAGS.GET_NEXT_REQUEST, [{ oid: cursor, type: TAGS.NULL }])
          : await this.request(TAGS.GET_BULK_REQUEST, [{ oid: cursor, type: TAGS.NULL }], {
              errorStatus: 0, // non-repeaters
              errorIndex: 25, // max-repetitions
            });
      if (pdu.errorStatus === 2) {
        // v1 end of the MIB view.
        return rows;
      }
      if (pdu.errorStatus !== 0) {
        throw new SnmpError(`SNMP error status ${pdu.errorStatus}`, 'AGENT_ERROR');
      }
      if (pdu.varbinds.length === 0) {
        return rows;
      }
      for (const varbind of pdu.varbinds) {
        if (
          EXCEPTION_TAGS.has(varbind.type) ||
          !isUnder(varbind.oid, base) ||
          compareOids(varbind.oid, cursor) <= 0 // a looping agent
        ) {
          return rows;
        }
        rows.push(varbind);
        cursor = varbind.oid;
      }
    }
    return rows;
  }
}
