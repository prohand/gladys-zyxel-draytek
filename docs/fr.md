# Zyxel / DrayTek

Surveillez votre routeur Zyxel ou DrayTek depuis Gladys : état du routeur, connexion Internet (WAN) et débits, temps de fonctionnement, et présence de chaque appareil connecté au réseau (téléphones, ordinateurs, TV…), comme le suivi d'appareils de Home Assistant.

Tout passe par le **SNMP, sur le réseau local** : pas de cloud, pas de mot de passe du routeur. L'intégration ne fait que lire le routeur, elle ne modifie jamais sa configuration.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Zyxel / DrayTek** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Activer le SNMP sur le routeur

- **DrayTek Vigor** : **System Maintenance > SNMP**, cochez **Enable SNMP Agent**, notez la **Get Community** (`public` par défaut) et, si la liste existe, autorisez l'adresse de la machine Gladys dans les hôtes de gestion.
- **Zyxel** (VMG, EX, NR, USG/ATP…) : **Maintenance > Remote Management** (ou **System > SNMP** selon le modèle), activez le service SNMP pour le **LAN** et notez la communauté de lecture.

Utilisez SNMP **v2c** si le routeur le propose (débits sur 64 bits), sinon v1.

## Configuration

Dans l'onglet **Configuration** de l'intégration :

| Champ               | Rôle                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| Adresse du routeur  | IP ou nom d'hôte du routeur sur le réseau local, par exemple `192.168.1.1`.                        |
| Communauté SNMP     | Communauté de lecture. Vide : `public`.                                                            |
| Version SNMP        | `v2c` (recommandée) ou `v1`.                                                                       |
| Port SNMP           | `161` sauf réglage particulier.                                                                    |
| Interface WAN       | Nom ou index de l'interface Internet (`WAN1`, `ppp0`…). Vide : trouvée automatiquement.            |
| Délai d'absence (s) | Durée pendant laquelle un appareil doit manquer avant d'être marqué déconnecté (180 s par défaut). |
| Intervalle (s)      | Fréquence de lecture du routeur (60 s par défaut, 30 s minimum).                                   |

Cliquez sur **Tester la connexion** : le message indique le modèle du routeur, le nombre d'appareils vus et l'état du WAN.

## Appareils

Dans l'onglet **Découverte** apparaissent :

- **le routeur** : nombre d'appareils connectés, débit descendant et montant du WAN (kbit/s), temps de fonctionnement (heures). Son badge passe à « injoignable » quand il ne répond plus ;
- **un appareil par client du réseau**, identifié par son adresse MAC, avec une fonctionnalité **Connecté** (1 / 0). Ajoutez ceux que vous voulez suivre et renommez-les (« Téléphone d'Alice »).

La présence vient de la table ARP du routeur : un appareil est connecté tant que le routeur le voit, et déconnecté une fois absent plus longtemps que le délai d'absence. Les téléphones en veille Wi-Fi peuvent disparaître quelques minutes : augmentez ce délai si besoin. Les téléphones qui utilisent une adresse MAC aléatoire doivent utiliser l'adresse fixe sur le réseau de la maison.

## Scènes et tableaux de bord

**Déclencheurs** (carte « Zyxel / DrayTek » dans l'éditeur de scènes) :

- **Appareil connecté au réseau** / **Appareil parti du réseau** : filtrables par appareil ; variables `mac` et `ip`. Un événement par changement, jamais un par lecture.
- **Routeur en ligne ou hors ligne** : filtrable par état (`offline`, `online`).
- **Connexion Internet coupée ou rétablie** : filtrable par état (`down`, `up`) ; variables `status` et `interface`.
- **Routeur redémarré** : le temps de fonctionnement est revenu à zéro ; variable `router`.

**Actions** :

- **Lire le routeur** : relit le routeur tout de suite et donne aux actions suivantes `online`, `wan_up`, `connected_devices`, `download_kbps`, `upload_kbps`.
- **Vérifier un appareil** : indique si l'appareil choisi est connecté (`connected`) et son adresse IP (`ip`).

**Widget « Routeur »** : appareils connectés et débits en direct, liste des appareils connectés (avec les noms donnés dans Gladys), état du routeur et d'Internet, temps de fonctionnement, modèle, et un bouton **Actualiser**.

## Dépannage

- « Le routeur ne répond pas en SNMP » : vérifiez l'adresse, la communauté, que le SNMP est activé côté LAN et que l'adresse de Gladys est autorisée.
- Pas de débits : indiquez l'interface WAN à la main (voir son nom dans le menu d'état des interfaces du routeur).

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-zyxel-draytek/issues).
