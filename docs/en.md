# Zyxel / DrayTek

Monitor your Zyxel or DrayTek router from Gladys: router status, Internet (WAN) connection and rates, uptime, and the presence of every device connected to the network (phones, computers, TVs…), like Home Assistant's device tracker.

Everything goes through **SNMP, on the local network**: no cloud, no router password. The integration only reads the router, it never changes its configuration.

## Installation

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **Zyxel / DrayTek** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Enable SNMP on the router

- **DrayTek Vigor**: **System Maintenance > SNMP**, tick **Enable SNMP Agent**, note the **Get Community** (`public` by default) and, if the list exists, allow the address of the Gladys machine among the manager hosts.
- **Zyxel** (VMG, EX, NR, USG/ATP…): **Maintenance > Remote Management** (or **System > SNMP** depending on the model), enable the SNMP service for the **LAN** and note the read community.

Use SNMP **v2c** when the router offers it (64-bit rates), v1 otherwise.

## Configuration

In the **Configuration** tab of the integration:

| Field                | Purpose                                                                                |
| -------------------- | -------------------------------------------------------------------------------------- |
| Router address       | IP or host name of the router on the LAN, for example `192.168.1.1`.                   |
| SNMP community       | Read community. Empty: `public`.                                                       |
| SNMP version         | `v2c` (recommended) or `v1`.                                                           |
| SNMP port            | `161` unless set otherwise.                                                            |
| WAN interface        | Name or index of the Internet interface (`WAN1`, `ppp0`…). Empty: found automatically. |
| Absence delay (s)    | How long a device must be missing before it is marked disconnected (180 s by default). |
| Refresh interval (s) | How often the router is read (60 s by default, 30 s minimum).                          |

Click **Test the connection**: the message gives the router model, the number of devices seen and the WAN status.

## Devices

The **Discover** tab lists:

- **the router**: number of connected devices, WAN download and upload rates (kbit/s), uptime (hours). Its badge turns "unreachable" when it stops answering;
- **one device per network client**, identified by its MAC address, with a **Connected** feature (1 / 0). Add the ones you want to follow and rename them ("Alice's phone").

Presence comes from the router's ARP table: a device is connected while the router sees it, and disconnected once missing for longer than the absence delay. Phones in Wi-Fi sleep may vanish for a few minutes: raise the delay if needed. Phones using a random MAC address should use their fixed address on the home network.

## Scenes and dashboards

**Triggers** ("Zyxel / DrayTek" card in the scene editor):

- **Device connected to the network** / **Device left the network**: filter by device; variables `mac` and `ip`. One event per change, never one per read.
- **Router online or offline**: filter by status (`offline`, `online`).
- **Internet connection lost or restored**: filter by status (`down`, `up`); variables `status` and `interface`.
- **Router restarted**: the uptime went back to zero; variable `router`.

**Actions**:

- **Read the router**: reads the router right away and gives the next actions `online`, `wan_up`, `connected_devices`, `download_kbps`, `upload_kbps`.
- **Check a device**: tells whether the chosen device is connected (`connected`) and its IP address (`ip`).

**"Router" widget**: live connected devices and rates, list of the connected devices (with the names given in Gladys), router and Internet status, uptime, model, and a **Refresh** button.

## Troubleshooting

- "The router does not answer SNMP": check the address, the community, that SNMP is enabled on the LAN side and that the Gladys address is allowed.
- No rates: set the WAN interface by hand (see its name in the interface status menu of the router).

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-zyxel-draytek/issues).
