# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-12-10

### Added

- First version of the Zyxel / DrayTek integration, created from the Gladys JavaScript template.
- Local monitoring of Zyxel and DrayTek routers over SNMP v2c / v1 (built-in client, no new dependency).
- Router device: connected devices, WAN download and upload rates, uptime; `local` / `unreachable` transport badge.
- One presence device per network client, tracked by MAC address from the router's ARP table, with an absence delay.
- Scene triggers: device connected / left the network, router online / offline, Internet lost / restored, router restarted.
- Scene actions: read the router, check a device.
- "Router" dashboard widget: live counters and rates, connected devices, router and Internet status, refresh button.
- "Test the connection" button in the Configuration screen.
- Manifest, documentation and messages in English, French, German and Spanish.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).

### Removed

- The template examples (demo devices, Open-Meteo weather station, demo widget, triggers and actions).

[Unreleased]: https://github.com/prohand/gladys-zyxel-draytek/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-zyxel-draytek/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-zyxel-draytek/releases/tag/v1.1.0
