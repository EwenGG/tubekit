# TubeKit

Micro-extension Chromium (Manifest V3) ultra-légère et zéro télémétrie qui regroupe 3 outils essentiels en un seul :

1. **YouTube Original Audio Track** — Force automatiquement la piste audio originale sur YouTube via l'API native du lecteur (`#movie_player`), sans ouvrir de menus ni clignoter.
2. **Copy YouTube Transcript** — Extrait les sous-titres directement depuis YouTube (`json3`), avec aperçu en direct, mise en paragraphes, choix de langue, copie en 1 clic et export `.txt`.
3. **Video Speed Controller (Opt-in)** — Contrôle clavier + HUD discret (Shadow DOM) sur tous les lecteurs `<video>` et `<audio>` HTML5. **Opt-in par défaut** : actif uniquement sur `youtube.com` au départ (zéro overhead et zéro HUD sur les autres sites), avec un bouton **« + Activer ici »** en 1 clic dans la popup pour activer n'importe quel site instantanément.

## Raccourcis clavier (vitesse vidéo)

| Touche | Action |
| :--- | :--- |
| `S` / `D` | Ralentir / Accélérer (`±0.1x`) |
| `R` | Réinitialiser à `1.0x` |
| `G` | Basculer à `2.0x` (et retour) |
| `Z` / `X` | Reculer / Avancer de `10s` |
| `M` / `J` | Poser un marqueur / Sauter au marqueur |
| `V` | Afficher / Masquer le HUD |

## Installation (Helium / Chromium)

1. Ouvre `chrome://extensions`
2. Active le **Mode développeur**
3. Clique sur **Charger l'extension non empaquetée** et sélectionne ce dossier.
