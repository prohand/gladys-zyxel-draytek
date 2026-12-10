import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, DEFAULT_CONFIG } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig keeps user values over the defaults, trimmed', () => {
  const config = normalizeConfig({
    host: ' 192.168.1.1 ',
    community: 'home',
    wan_interface: 'ppp0',
  });
  assert.equal(config.host, '192.168.1.1');
  assert.equal(config.community, 'home');
  assert.equal(config.wan_interface, 'ppp0');
});

test('an empty community falls back to "public"', () => {
  assert.equal(normalizeConfig({ community: '' }).community, 'public');
  assert.equal(normalizeConfig({ community: null }).community, 'public');
});

test('normalizeConfig coerces numeric strings coming from a form', () => {
  const config = normalizeConfig({ port: '1161', consider_home: '300', poll_frequency: '120' });
  assert.equal(config.port, 1161);
  assert.equal(config.consider_home, 300);
  assert.equal(config.poll_frequency, 120);
});

test('numbers out of range are clamped, garbage falls back to the default', () => {
  assert.equal(normalizeConfig({ poll_frequency: 5 }).poll_frequency, 30);
  assert.equal(normalizeConfig({ poll_frequency: 'often' }).poll_frequency, 60);
  assert.equal(normalizeConfig({ consider_home: -1 }).consider_home, 0);
  assert.equal(normalizeConfig({ port: 70000 }).port, 65535);
});

test('an unknown SNMP version falls back to v2c', () => {
  assert.equal(normalizeConfig({ snmp_version: 'v1' }).snmp_version, 'v1');
  assert.equal(normalizeConfig({ snmp_version: 'v3' }).snmp_version, 'v2c');
});
