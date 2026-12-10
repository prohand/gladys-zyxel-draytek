# Zyxel / DrayTek

Supervise su router Zyxel o DrayTek desde Gladys: estado del router, conexión a Internet (WAN) y tasas, tiempo activo, y presencia de cada dispositivo conectado a la red (teléfonos, ordenadores, televisores…), como el seguimiento de dispositivos de Home Assistant.

Todo pasa por **SNMP, en la red local**: sin nube, sin contraseña del router. La integración solo lee el router, nunca cambia su configuración.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Zyxel / DrayTek** y haga clic en **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Activar SNMP en el router

- **DrayTek Vigor**: **System Maintenance > SNMP**, marque **Enable SNMP Agent**, anote la **Get Community** (`public` por defecto) y, si existe la lista, permita la dirección del equipo de Gladys entre los hosts de gestión.
- **Zyxel** (VMG, EX, NR, USG/ATP…): **Maintenance > Remote Management** (o **System > SNMP** según el modelo), active el servicio SNMP para la **LAN** y anote la comunidad de lectura.

Use SNMP **v2c** si el router lo ofrece (contadores de 64 bits); si no, v1.

## Configuración

En la pestaña **Configuración** de la integración:

| Campo                          | Función                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| Dirección del router           | IP o nombre de host del router en la LAN, por ejemplo `192.168.1.1`.                           |
| Comunidad SNMP                 | Comunidad de lectura. Vacío: `public`.                                                         |
| Versión SNMP                   | `v2c` (recomendada) o `v1`.                                                                    |
| Puerto SNMP                    | `161` salvo ajuste particular.                                                                 |
| Interfaz WAN                   | Nombre o índice de la interfaz de Internet (`WAN1`, `ppp0`…). Vacío: detección automática.     |
| Retardo de ausencia (s)        | Tiempo que un dispositivo debe faltar antes de marcarse como desconectado (180 s por defecto). |
| Intervalo de actualización (s) | Frecuencia de lectura del router (60 s por defecto, 30 s mínimo).                              |

Haga clic en **Probar la conexión**: el mensaje indica el modelo del router, el número de dispositivos vistos y el estado de la WAN.

## Dispositivos

En la pestaña **Descubrir** aparecen:

- **el router**: número de dispositivos conectados, tasas de descarga y subida de la WAN (kbit/s), tiempo activo (horas). Su insignia pasa a «inaccesible» cuando deja de responder;
- **un dispositivo por cliente de la red**, identificado por su dirección MAC, con una función **Conectado** (1 / 0). Añada los que quiera seguir y renómbrelos («Teléfono de Alicia»).

La presencia viene de la tabla ARP del router: un dispositivo está conectado mientras el router lo ve, y desconectado cuando falta más tiempo que el retardo de ausencia. Los teléfonos en reposo Wi-Fi pueden desaparecer unos minutos: aumente el retardo si hace falta. Los teléfonos con dirección MAC aleatoria deben usar su dirección fija en la red de casa.

## Escenas y paneles

**Disparadores** (tarjeta «Zyxel / DrayTek» en el editor de escenas):

- **Dispositivo conectado a la red** / **Dispositivo salió de la red**: filtrables por dispositivo; variables `mac` e `ip`. Un evento por cambio, nunca uno por lectura.
- **Router en línea o sin conexión**: filtrable por estado (`offline`, `online`).
- **Conexión a Internet perdida o restablecida**: filtrable por estado (`down`, `up`); variables `status` e `interface`.
- **Router reiniciado**: el tiempo activo volvió a cero; variable `router`.

**Acciones**:

- **Leer el router**: lee el router de inmediato y pasa a las acciones siguientes `online`, `wan_up`, `connected_devices`, `download_kbps`, `upload_kbps`.
- **Comprobar un dispositivo**: indica si el dispositivo elegido está conectado (`connected`) y su dirección IP (`ip`).

**Widget «Router»**: dispositivos conectados y tasas en directo, lista de los dispositivos conectados (con los nombres dados en Gladys), estado del router y de Internet, tiempo activo, modelo y un botón **Actualizar**.

## Solución de problemas

- «El router no responde por SNMP»: compruebe la dirección, la comunidad, que SNMP esté activo en la LAN y que la dirección de Gladys esté permitida.
- Sin tasas: indique la interfaz WAN a mano (su nombre aparece en el estado de interfaces del router).

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra un issue en el [repositorio de GitHub](https://github.com/prohand/gladys-zyxel-draytek/issues).
