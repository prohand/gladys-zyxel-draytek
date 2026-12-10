# Zyxel / DrayTek

Monitor Zyxel and DrayTek routers from Gladys, over SNMP on the local network: router status, Internet (WAN) link and rates, uptime, and the presence of every device connected to the network.

_Surveillez vos routeurs Zyxel et DrayTek depuis Gladys, en SNMP sur le réseau local._

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: in development. Follow the progress in the [issues](https://github.com/prohand/gladys-zyxel-draytek/issues).

## How it works

The integration reads the standard MIB-II of the router over SNMP v2c (or v1), on the LAN only — no cloud, no router password:

- `src/snmp.js`: a minimal SNMP client (GET, GETNEXT, GETBULK) over UDP, without dependency;
- `src/router.js`: one snapshot of the router (system group, interfaces, WAN, ARP table);
- `src/monitor.js`: reads the router at the configured interval and publishes the states, the scene events (one per transition) and the transport badge;
- `src/devices/`: the router device and one presence device per network client, keyed by MAC address;
- `src/scenes.js`, `src/widgets.js`, `src/actions.js`: scene actions, dashboard widget, Configuration screen button;
- `src/app.js`: the SDK wiring, tested end to end with the SDK's fake Gladys and a simulated SNMP agent (`test/helpers/`).

## Install

From Gladys: **Integrations** → external integrations store → **Zyxel / DrayTek** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-zyxel-draytek · Open in a codespace: https://codespaces.new/prohand/gladys-zyxel-draytek

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-zyxel-draytek:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
