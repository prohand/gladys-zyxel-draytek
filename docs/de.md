# Zyxel / DrayTek

Überwachen Sie Ihren Zyxel- oder DrayTek-Router in Gladys: Router-Status, Internetverbindung (WAN) und Datenraten, Laufzeit sowie die Anwesenheit jedes mit dem Netzwerk verbundenen Geräts (Smartphones, Computer, Fernseher…), wie die Geräteverfolgung von Home Assistant.

Alles läuft über **SNMP im lokalen Netzwerk**: keine Cloud, kein Router-Passwort. Die Integration liest den Router nur aus und ändert nie seine Konfiguration.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Zyxel / DrayTek** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## SNMP am Router aktivieren

- **DrayTek Vigor**: **System Maintenance > SNMP**, **Enable SNMP Agent** aktivieren, die **Get Community** notieren (standardmäßig `public`) und, falls vorhanden, die Adresse des Gladys-Rechners als Manager-Host erlauben.
- **Zyxel** (VMG, EX, NR, USG/ATP…): **Maintenance > Remote Management** (oder je nach Modell **System > SNMP**), den SNMP-Dienst für das **LAN** aktivieren und die Lese-Community notieren.

Verwenden Sie SNMP **v2c**, wenn der Router es anbietet (64-Bit-Zähler), sonst v1.

## Konfiguration

Im Tab **Konfiguration** der Integration:

| Feld                         | Zweck                                                                                    |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| Adresse des Routers          | IP oder Hostname des Routers im LAN, zum Beispiel `192.168.1.1`.                         |
| SNMP-Community               | Lese-Community. Leer: `public`.                                                          |
| SNMP-Version                 | `v2c` (empfohlen) oder `v1`.                                                             |
| SNMP-Port                    | `161`, sofern nicht anders eingestellt.                                                  |
| WAN-Schnittstelle            | Name oder Index der Internet-Schnittstelle (`WAN1`, `ppp0`…). Leer: automatisch erkannt. |
| Abwesenheitsverzögerung (s)  | Wie lange ein Gerät fehlen muss, bevor es als getrennt gilt (standardmäßig 180 s).       |
| Aktualisierungsintervall (s) | Wie oft der Router gelesen wird (standardmäßig 60 s, mindestens 30 s).                   |

Klicken Sie auf **Verbindung testen**: Die Meldung nennt das Router-Modell, die Anzahl der gesehenen Geräte und den WAN-Status.

## Geräte

Im Tab **Entdecken** erscheinen:

- **der Router**: Anzahl verbundener Geräte, WAN-Download- und Upload-Rate (kbit/s), Laufzeit (Stunden). Sein Badge wechselt auf „nicht erreichbar“, wenn er nicht mehr antwortet;
- **ein Gerät pro Netzwerk-Client**, erkannt an seiner MAC-Adresse, mit der Funktion **Verbunden** (1 / 0). Fügen Sie die Geräte hinzu, die Sie verfolgen möchten, und benennen Sie sie um („Alices Handy“).

Die Anwesenheit stammt aus der ARP-Tabelle des Routers: Ein Gerät ist verbunden, solange der Router es sieht, und getrennt, sobald es länger als die Abwesenheitsverzögerung fehlt. Smartphones im WLAN-Ruhezustand können einige Minuten verschwinden: Erhöhen Sie die Verzögerung bei Bedarf. Smartphones mit zufälliger MAC-Adresse sollten im Heimnetz ihre feste Adresse verwenden.

## Szenen und Dashboards

**Auslöser** (Karte „Zyxel / DrayTek“ im Szenen-Editor):

- **Gerät mit dem Netzwerk verbunden** / **Gerät hat das Netzwerk verlassen**: Filter nach Gerät; Variablen `mac` und `ip`. Ein Ereignis pro Änderung, nie eines pro Abfrage.
- **Router online oder offline**: Filter nach Status (`offline`, `online`).
- **Internetverbindung getrennt oder wiederhergestellt**: Filter nach Status (`down`, `up`); Variablen `status` und `interface`.
- **Router neu gestartet**: Die Laufzeit ist auf null zurückgegangen; Variable `router`.

**Aktionen**:

- **Router auslesen**: liest den Router sofort und gibt den nächsten Aktionen `online`, `wan_up`, `connected_devices`, `download_kbps`, `upload_kbps`.
- **Gerät prüfen**: gibt an, ob das gewählte Gerät verbunden ist (`connected`), und seine IP-Adresse (`ip`).

**Widget „Router“**: verbundene Geräte und Datenraten live, Liste der verbundenen Geräte (mit den in Gladys vergebenen Namen), Router- und Internetstatus, Laufzeit, Modell und eine Schaltfläche **Aktualisieren**.

## Fehlerbehebung

- „Der Router antwortet nicht per SNMP“: Adresse und Community prüfen, ob SNMP im LAN aktiviert ist und die Gladys-Adresse erlaubt ist.
- Keine Datenraten: Geben Sie die WAN-Schnittstelle manuell an (Name im Schnittstellenstatus des Routers).

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Gladys-Community-Forum](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-zyxel-draytek/issues).
