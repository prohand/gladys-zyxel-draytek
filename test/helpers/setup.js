// Shared fixtures: a fake Gladys, a simulated router and a monitor wired to
// both, with a hand-driven clock. Not a test file by itself.

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { SnmpClient } from '../../src/snmp.js';
import { RouterMonitor } from '../../src/monitor.js';
import { normalizeConfig } from '../../src/config.js';
import { clientIds, routerIds } from '../../src/devices/index.js';
import { ROUTER_MAC, createFakeAgent, routerMib } from './fakeRouter.js';

export const PHONE = { mac: 'aa:bb:cc:00:00:01', ip: '192.168.1.3' };
export const LAPTOP = { mac: 'aa:bb:cc:00:00:02', ip: '192.168.1.20' };

/** A client factory that talks to the simulated agent instead of UDP. */
export function agentClientFactory(agent) {
  return (config) =>
    new SnmpClient({
      community: config.community,
      version: config.snmp_version,
      retries: 0,
      send: agent.send,
    });
}

/** A created Gladys device, as GET /device returns it. */
export function createdDevice(externalId, name = externalId) {
  return { external_id: externalId, name, features: [] };
}

export async function setupMonitor({
  mib = {},
  config = {},
  created = [],
  onChange = () => {},
} = {}) {
  const clock = { now: Date.UTC(2026, 11, 10, 12, 0, 0) };
  const gladys = createFakeGladys();
  gladys.fake.devices = created.map((build) =>
    typeof build === 'function' ? build(gladys) : build,
  );
  await gladys.connect();
  const agent = createFakeAgent(routerMib(mib));
  const monitor = new RouterMonitor(gladys, {
    createClient: agentClientFactory(agent),
    now: () => clock.now,
    onChange,
  });
  monitor.configure(normalizeConfig({ host: '192.168.1.1', ...config }));

  // Advance the clock and change what the router reports.
  let current = { ...mib };
  const step = async (seconds, mibChanges) => {
    clock.now += seconds * 1000;
    if (mibChanges) {
      current = { ...current, ...mibChanges };
      agent.mib = routerMib(current);
    }
    return monitor.poll();
  };
  return { gladys, agent, monitor, clock, step };
}

export const routerDevice = (gladys) => createdDevice(routerIds(gladys, ROUTER_MAC).device, 'Box');
export const clientDevice = (client, name) => (gladys) =>
  createdDevice(clientIds(gladys, client.mac).device, name);
