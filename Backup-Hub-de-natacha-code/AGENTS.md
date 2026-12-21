# Directives & Règles Projet - Hub Monday.com Groupe Facility

Ce document définit les règles de sécurité, les droits stricts, l'architecture des tableaux et la mémoire métier exhaustive du projet.
Il est chargé automatiquement à chaque session et pour chaque agent intervenant sur ce code.

---

## 1. Règles Strictes de Sécurité & Droits Accordés

### 🚫 ACTIONS STRICTEMENT INTERDITES
1. **INTERDICTION TOTALE DE SUPPRIMER DES COLONNES** sur les tableaux monday.com.
2. **INTERDICTION DE SUPPRIMER DES TABLEAUX OU DES GROUPES** sur monday.com.
3. **INTERDICTION DE SUPPRIMER LE PROJET** ou de vider des répertoires locaux.
4. **AUCUNE MODIFICATION DE STRUCTURE** sur monday.com sans demande écrite explicite de l'utilisateur.

### ✅ ACTIONS AUTORISÉES
1. Lecture des tableaux et données via l'API monday.com GraphQL.
2. Création et archivage d'éléments d'inventaire nécessaires au fonctionnement du Hub (ex : validation d'un inventaire créant l'historique dans « inventaires réalisés » et archivant l'ancienne ligne « à faire »).
3. Mise à jour des valeurs de cellules nécessaires (quantités inventoriées, cases à cocher de réalisation d'action).
4. Compilation (`npm run build`) et déploiement du code client sur Monday Code CDN (`npm run deploy` / `apps-cli code:push`).
5. Édition et optimisation du code source local du projet (`src/`).

---

## 2. Cartographie & Architecture des Applications Déployées

| Hub | Dossier Local | App ID Monday | Version ID CDN | URL de Production Live |
| :--- | :--- | :--- | :--- | :--- |
| **Hub Global (Portail Multi-Hubs — PROD)** | `Hub-Global-Facility` | `12725463` | `20500380` | `https://v298446e1525d36d3d322f957b4290909.cdn2.monday.app` |
| **Hub Global (TEST / Recette)** | `Hub-Global-Facility` (`npm run deploy:test`) | `12906174` | `20993868` | `https://vbbad862eb2c1d8d8a932f2b363c3673c.cdn2.monday.app` |
| **Hub BDESE & RH (intégré dans Hub Global)** | `Hub-Global-Facility` (`BdeseHubView.tsx`) | `12725463` / `12906174` | Natif | Espace privé `📊 BDESE & RH` (`8524206`) · Tableaux `5109854819` & `5109854823` |
| **Base Documentaire (intégrée dans Hub Global — TEST)** | `Hub-Global-Facility` (`BaseDocHubView.tsx`) | `12906174` (TEST) | Natif | Espace ouvert `📚 Base Documentaire` (`8630329`) · Tableaux `5110609406` & `5110609410` |
| **Hub Responsable de Secteur** (unifié toutes animatrices) | `Backup-Hub-de-natacha-code` | `12538620` | `19760498` | `https://v4f02898b5089caaa1aab8b5114da62ee.cdn2.monday.app` |
| **ERP Parc Matériel** (Atelier / Parc Machines) | `ERP-Monday` | `12514584` | `20004306` | `https://vb0e51dbd8fbf57664b5ec275468cb683.cdn2.monday.app` |
| **Hub Facturation & Flotte (Christine)** | `Hub-Christine` | `12742359` | `20267872` | `https://v22ee6623695ca4f24afdcef705ad37ad.cdn2.monday.app` |
| **Hub Communication & Contacts (Léa)** | `Hub-Lea` | `12768686` | `20377620` | `https://v35f08750a3aaae38eb0904b41deaf718.cdn2.monday.app` |
| **Hub Direction & Flotte (Vincent)** | `Hub-Vincent` | `12780613` | `20428306` | `https://veb2db5fe34ecc3e1c1519f91c8d97c5a.cdn2.monday.app` |
| **Hub QHSE (Fiona — TEST)** | `Hub-Fiona` | `12919166` | `21006513` | `https://v601f152e4b1e5df6456f985d655ecf0f.cdn2.monday.app` |

*Règle d'or Nouveaux Hubs : À CHAQUE CRÉATION OU ÉVOLUTION D'UN HUB :*
1. Créer son dossier local dédié et propre sur le Bureau (`Hub-[Nom]`).
2. L'intégrer systématiquement dans le monorepo GitHub (`Stage-A4-sync/[Nom-du-Hub]`) et pousser sur `origin/main`.
3. L'intégrer systématiquement dans le **Hub Global** (`Hub-Global-Facility`) sous son pôle métier (avec son bouton, badge et iframe live).
4. Mettre à jour cette table de cartographie dans `AGENTS.md` et `GEMINI.md` avec son App ID, Version ID et URL de production live.

*Note déploiement : Sur Windows, toujours exécuter `npm run deploy` avec `BypassSandbox: true` pour accéder au réseau et aux serveurs Monday CDN.*
*Règle d'or Sauvegarde GitHub (`Resetou21/Stage-A4`) :* **À CHAQUE GROSSE MODIFICATION OU DÉPLOIEMENT**, synchroniser systématiquement tous les Hubs modifiés dans le monorepo GitHub (`https://github.com/Resetou21/Stage-A4`, clone local `Stage-A4-sync`) et pousser sur `origin/main` (en excluant strictement `.env*`, `.mappsrc`, `node_modules`, `dist`, `dist.zip`, tokens et fichiers Excel nominatifs).
*Règle d'or ABSOLUE Déploiement PROD (TOUS LES HUBS) : **TOUJOURS demander l'autorisation explicite à Guillaume AVANT de pousser/déployer en PROD** sur n'importe quel Hub. Ne JAMAIS déployer une fonctionnalité non finalisée ou non validée sur la version de PROD : utiliser la version TEST (`npm run deploy:test` ➔ Version `20993868`, badge orange `TEST` dans le header) ou garder en local jusqu'à validation explicite.*
*Règle d'or Espaces de travail : Dans Monday Administration -> Gestion des applications -> [Nom du Hub] -> Gestion des applications, TOUJOURS cocher « Tous les espaces de travail ». Si l'app est restreinte à un espace spécifique (ex: Animatrices), Monday bloque silencieusement les requêtes cross-workspaces (ex: Enchantement client) pour tous les utilisateurs autres que le développeur créateur.*

---

## 3. Architecture des Tableaux Monday.com & Colonnes Clés

### A. Tableau Complet Chantier (`1976599627`)
* **Animateur** : `color_mkrbk3jy` (`Natacha THOMAS`, `Ketty PAULIN`, `Emilie TOBIE`). *(Note : André LEVESQUE n'est plus dans l'entreprise).*
* **Groupe chantiers en cours** : `topics`.
* **Contrôles qualité** :
  * `c1` : `color_mkzyz3ay` (Dernier contrôle)
  * `c2` : `color_mkzyx621` (Avant-dernier contrôle)
  * `c3` : `color_mkzycd34` (3e contrôle avant)
  * `rsultatDernierContrle` : `color_mkzyheka`
  * `dernierContrle` : `date_mkzy6s01` / `dernierContrle1` : `date_mkzy5nw9`
* **Formules d'alertes & étoiles** :
  * `alerte2` : `formula_mkzzfvq1` (Alerte 2 : 3 contrôles consécutifs non satisfaisants)
  * `alerte3` : `formula_mkzzqbf3` (Alerte 3 : Contrôle insatisfaisant > 2 mois sans nouvelle vérification)
  * `column3` : `formula_mkzzabga` (3🌟)
  * `column2` : `formula_mkzzk0qv` (2🌟)
  * `column1` : `formula_mkzzxqe8` (1🌟)
  * `column` : `formula_mkzzevbg` (🙁)
* **Visites des 2 mois** :
  * `texteDalerteAnimatrice1` : `text_mkzbnbe9`
  * `datePrvRdvDes2Mois` : `date_mkzbpth5`
  * `rdv2Mois` : `boolean_mkzad1h`
* **Coordonnées, Accès & Exploitation** :
  * `codeChantier` : `text_mm2kscgb`
  * `adresse` : `text_mm3k9x1n` / `codePostal` : `numeric_mkrba3xc` / `ville` : `color_mkrb1yqe`
  * `interlocuteur` : `dropdown_mkrb9ma` / `telephone` : `dropdown_mkrbfhrg` / `email` : `dropdown_mkrbwbya`
  * `cle` : `text_mkrb5wn0` / `doubleCle` : `text_mkrbmf98` / `keycafe` : `text_mkwpfnx6` / `cahierLiaison` : `text_mkrb280x`
  * `heuresMois` : `numeric_mkxwwma1` / `activite` : `color_mm0v1k6a` / `sensible` : `boolean_mm0v3fg`

### B. Inventaires Consommables (`5105902205`)
* **Groupes** :
  * `topics` : « Inventaire des consommables » (inventaires à faire, tous les 182 jours).
  * `group_mm8adwxm` : « inventaires réalisés » (historique des inventaires validés).
* **Liaison chantier** : `board_relation_mm82mpb7` (*Tableau complet chantier*).
* **Champs de suivi** :
  * `dateInventaireActuel` : `date_mm843j0k`
  * `inventaireValidOk` : `boolean_mm84z0a4`
  * `rcuprationRalise` : `boolean_mm8cddz6`
  * `avenantRalis` : `boolean_mm8capb3`
  * `economieDirecte` : `formula_mm8ccrzs`
  * `economie12Mois` : `formula_mm8czcsd`

### C. Visites Clients (`1977798116`) & Sous-éléments (`1978388826`)
* `qualitDeLaPrestation` : `status` ('Globalement bon' pour la satisfaction client)
* `nomChantier` : `board_relation_mktd1vha`
* `animateur` : `lookup_mkvgpaca` (Miroir de l'animateur chantier)
* **Sous-éléments (plans d'action)** :
  * `actionMener` : `text_mkrhcpzc`
  * `statut` : `color_mkv1tk6f` ('En cours', 'Fait', etc.)
  * `dateRalisation` : `date_mkwrr950`
  * `catgorie` : `dropdown_mkv1j4z1`

### D. Communication Animatrices (`5044808167`)
* `personneConcerne` : `color_mkzat86a`
* `clientConcern` : `board_relation_mkwrnhwg`
* `date` : `date_mkwrkqy5`
* `vu` : `boolean_mkwrnzkb`
* `group_mkzb19j1` : Groupe des messages en attente.

---

## 4. Logique Métier & Conditions Strictes des Alertes (Identiques à Vibe)

### A. Pop-up & Centre d'Alertes
1. **Clients insatisfaits (3 contrôles de suite)** :
   * Condition : `Alerte 2 > 0` OU (`isBad(C1)` **ET** `isBad(C2)` **ET** `isBad(C3)`)
   * *Où `isBad(x)` = `x === 'Bases non respectées' || x === "Plan d'action urgent"`.*
   * **ATTENTION** : Ne JAMAIS compter un client si seulement C1 est mauvais ! Les 3 contrôles doivent impérativement être mauvais.
2. **Contrôle insatisfaisant (> 2 mois sans vérification)** :
   * Condition : `Alerte 3 = 1` OU (`isBad(C1)` **ET** `date du contrôle > 2 mois`).
3. **Chantiers non vus depuis 11 mois** :
   * Condition : `date du dernier contrôle <= 11 mois` sur les chantiers en cours du groupe `topics`.
4. **Visites des 2 mois** :
   * Condition : `texte d'alerte non vide` **ET** `Rdv 2 mois non coché`.
5. **Inventaires à faire** :
   * Condition : Chantiers avec contrat consommables, `inventaireValidOk !== true`, et `date du dernier inventaire > 182 jours` (ou jamais fait).
6. **Actions suite inventaire (Stocks à récupérer & Avenants)** :
   * Sur le groupe `group_mm8adwxm`, dédupliqué par chantier (ne garder que la ligne la plus récente).
   * Ligne affichée si `À Récupérer > 0` et `rcuprationRalise !== true`, ou `Avenant > 0` et `avenantRalis !== true`.
7. **Rappels & Messages** :
   * Messages du tableau `Communication animatrices` attribués à l'animatrice avec `vu !== true`.

### B. Formules Consommables & Économies (Calcul Direct en Dur)
*Règle d'or : Ne jamais dépendre uniquement du retour API des colonnes formules `formula_*` de Monday (souvent vides). Toujours recalculer en fallback avec les données réelles de contrat et d'inventaire :*
1. **Stock Mini** :
   $$\text{Stock Mini} = \max\left(1, \operatorname{arrondi}\left(\frac{\text{Contrat}}{12} \times 2\right)\right)$$
2. **À Récupérer** :
   $$\text{À Récupérer} = \max(0, \text{Inventaire} - \text{Stock Mini})$$
3. **Durée de consommation** :
   $$\text{Mois} = \frac{\text{À Récupérer} \times 12}{\text{Contrat}} \quad \text{(affiché : « X (Y mois) »)}$$
4. **Avenant calculé** :
   $$\text{Avenant} = \min(\text{À Récupérer}, \operatorname{arrondi}(\text{Contrat} \times 0{,}25))$$
5. **Économie Directe** :
   $$\text{Économie Directe} = \sum (\text{À Récupérer} \times \text{PU HT})$$
6. **Économie Contrat (12 mois)** :
   $$\text{Économie 12 Mois} = \sum (\text{Avenant} \times \text{PU HT})$$

### C. Jauges Étoiles & Satisfaction
* **3🌟** : C1, C2 et C3 = `Globalement bon`
* **2🌟** : C1 et C2 = `Globalement bon` (et pas 3)
* **1🌟** : C1 = `Globalement bon` (et pas 2 ni 3)
* **🙁** : C1 = `Bases non respectées` ou `Plan d'action urgent`
* **Satisfaction globale (%)** : `(Total Visites 'Globalement bon' / Total Visites notées) * 100`

---

## 5. UI, Animations & Bonnes Pratiques
* **Animations Dialog (Radix UI)** : Les animations d'ouverture (ressort doux `scale: 0.94 → 1`, `translate: -50% -48% → -50% -50%`, `opacity: 0 → 1`) et de fermeture (`scale: 1 → 0.94`, `opacity: 1 → 0`) sont accélérées GPU (`will-change: transform, opacity`) dans `src/index.css`.
* **Centrage CSS** : Ne pas ajouter `translate-x-[-50%] translate-y-[-50%]` dans les classes Tailwind du dialog, car le centrage et la translation sont gérés par les keyframes CSS pour éviter les conflits de transformation.
* **Affichage de la modale d'alerte** : S'ouvre automatiquement à la première visite de chaque journée/session, et reste toujours accessible en 1 clic via le bouton orange en haut à droite.

---

## 6. Procédure pour un Nouveau Hub (Repartir de Zéro ou Besoins Différents)

Si l'utilisateur indique vouloir créer un **nouveau hub complètement différent** ou **repartir de zéro** sur un nouveau sujet :

### 1. Ce qu'on conserve impérativement (Le Socle Technique & Sécurité)
* **La Section 1 (Sécurité & Droits)** : Elle s'applique universellement à tous les projets. Interdiction stricte de supprimer des colonnes, des groupes ou des tableaux Monday.
* **Le socle technique prêt à l'emploi** : Vite + React 18 + TypeScript + Tailwind CSS + SDK Monday (`mondayApi.ts`) + authentification CLI (`.mappsrc`). Ne pas réinventer la roue technique.

### 2. Les étapes de réinitialisation automatique par l'agent
1. **Zéro pollution** : Aucun fichier de sondage ou script temporaire (`*.cjs`, `check_*.js`, `dist.zip`) ne doit être conservé.
2. **Réinitialisation du code métier (`src/`)** :
   * Supprimer les fichiers métiers obsolètes de l'ancien domaine (ex : `visits.ts`, `inventory.ts`, jauges étoiles...).
   * Conserver la plomberie Monday (`mondayApi.ts`) et les primitives UI utiles.
   * Remettre `App.tsx` sous forme d'une interface d'accueil propre et moderne, prête pour les nouveaux écrans.
3. **Socle Partagé & Composants Mutualisés pour les Nouveaux Hubs (`Stage-A4/shared/`)** :
   * Pour tout nouveau Hub, importer directement les briques centralisées depuis le dossier `shared/` du monorepo GitHub :
     - `shared/components/SearchableSelect.tsx` (sélection déroulante avec recherche, création et suppression de tags)
     - `shared/components/Dialog.tsx` (modales fluides accélérées GPU)
     - `shared/components/UsersBadge.tsx` (détection des profils connectés)
     - `shared/skills/xlsx-export.ts` (moteur ExcelJS avec charte Facility, filtres automatiques et alternance de couleurs)
     - `shared/api/mondayApi.ts` (moteur GraphQL avec pagination par curseur, file d'attente anti-saturation et cache mémoire)
     - `shared/styles/theme-tokens.css` (variables CSS officielles Groupe Facility)
4. **Mise à jour de la mémoire du projet (`AGENTS.md` / `GEMINI.md`)** :
   * Conserver la Section 1 (Sécurité) et la Section 6.
   * Remplacer les Sections 2, 3 et 4 par la cartographie des nouveaux tableaux, nouveaux champs et nouvelles règles métiers demandées par l'utilisateur.

---

## 7. Cartographie & Architecture Maintenance & Parc Machines (ERP-Monday)

| Composant | Tableau Monday | Board ID | Colonnes Clés & Nouveautés |
| :--- | :--- | :--- | :--- |
| **Tableau 1** | **Liste des machines** | `5106585240` | `boolean_mm8tv8zy` (Maintenance préventive), `color_mm8t3v6z` (Fréquence), 12 mois (`boolean_mm8tw6vh` à `boolean_mm8t4bz2`), `numeric_mm8v97ja` (Heures compteur dernier relevé) |
| **Tableau 2** | **Référentiel - Points de contrôle** | `5107261391` | Groupes par type : `group_mm8td794` (Autolaveuse), `group_mm8tcssq` (Monobrosse), `group_mm8t56kz` (Aspirateur), `group_mm8tket6` (Haute pression), `group_mm8tkaq1` (Chariot/Manutention) |
| **Tableau 3** | **Fiche de Contrôle** | `5107262948` | `date_mm8txw52` (Date), `color_mm8tmqfc` (État général : Vert/Orange/Rouge), `dropdown_mm8ty165` (Catégorie intervention), `color_mm8thp7f` (Propreté : Propre/Sale), `color_mm8t1swv` (Entretien : Entretenue/Négligée), `color_mm8tqegk` (Fiche site : Oui/Non), `numeric_mm8tg9cz` (Temps passé), `numeric_mm8v3mw` (Heures compteur), `color_mm8tnjtd` (Bavettes/Suceurs), `color_mm8t6n09` (Brosses), `color_mm8tkhav` (Filtres/Cuves), `color_mm8tbmpe` (Batteries/Câbles), `color_mm8vmnff` (Roues & Roulettes), `color_mm8v31da` (Flexibles/Lances/Buses), `color_mm8vkxty` (Commandes & Mécanique), `long_text_mm8tjqkm` (Détail anomalies) |
| **Tableau 4** | **Réparation machines** | `5106693291` | `board_relation_mm8gc4mh` (Lien machine), `color_mm8gs7c7` (Type: Curative), `date_mm8g4vq6` (Date), `color_mm8vp2nd` (Statut de suivi : 'À traiter', 'En attente de devis', 'En cours de réparation', 'Réparée'), `text_mm8vhwst` (Description panne / Action) |

### Flux d'Automatisation Contrôle Technique ➔ Réparations
Lors de la validation d'une fiche de contrôle dans le Hub :
1. Si un ou plusieurs points sont **Non Conformes (NC)** :
   * Création automatique d'un ticket d'intervention curative dans le **Tableau 4 (Réparations machines)**.
   * `Statut de suivi` initialisé à **« À traiter »**.
   * Insertion de la description détaillée et des actions à mener saisies par le technicien dans `Description panne / Action` (`text_mm8vhwst`).
   * Publication automatique d'un compte-rendu HTML formaté dans le fil d'activité / discussion de l'élément Monday.
2. Si le cadran horaire est renseigné : mise à jour simultanée des heures dans la fiche de contrôle ET dans la colonne `Heures compteur (dernier relevé)` de la machine.

---

## 8. Feuille de Route & Règles Métier Piliers (Christine, Vincent, Léa, Christophe & Hub Global)

### A. Feuille de Route Responsivité Multi-Appareils (Transition Modèle High)
* **Objectif Prioritaire** : Dès le passage au modèle payant Gemini High, assurer une responsivité mobile / tablette / desktop irréprochable sur l'ensemble de l'écosystème, en particulier le **Hub Global (`Hub-Global-Facility`)** qui centralise tous les accès.
* **Nomenclature officielle des Pôles Métiers** :
  * **Vincent** : Hub Véhicules & Direction
  * **Léa** : Hub Communication & Contacts
  * **Christine** : Hub Fournisseurs & Facturation
  * **Christophe** : Hub Matériel & Atelier (ERP)
  * **Natacha / Animatrices** : Hub Responsables de Secteur

### B. Contrôle & Statut ERP Parc Machines (Christophe)
* **Validation & Barre de progression (Déjà en place dans `IndicatorsActionPlan.tsx`)** :
  * Chaque machine en réparation non conforme dispose d'une checklist avec barre d'avancement.
  * Dès que tous les sous-points défaillants sont cochés, la machine bascule automatiquement en **« Réparée / Conforme »** et sort de l'encadré actif sans intervention manuelle sur Monday.

### C. Facturation & Imports (Christine)
* **Saisie factures véhicules (`SaisieVehiculeButton.tsx`)** :
  * Choix du véhicule : sélecteur trié par ordre alphabétique (`SearchableSelect`).
  * Date et Montant obligatoires.
  * Enrichissement dynamique à la volée des listes (Fournisseurs, Prestations, Types de saisie).
  * Affichage de la traçabilité via `UsersBadge` (qui consomme la donnée et sur quel Hub).
* **Gestion des imports & Dédoublonnage** :
  * **Chargemap** : Dédoublonnage strict avec prévisualisation claire des lignes retenues.
  * **Total** : Prise en compte de 2 factures par mois (quinzaines du 15 et du 30).
  * **Wellborne** : Ignorer les lignes antérieures au 15/05, temporisation anti-surcharge (pause 1s / 50 requêtes).
  * Affichage des 3 dernières factures scannées sous l'outil d'importation.

### D. Flotte, Coûts Fixes, Géolocalisation & Immatriculations (Vincent)
* **Coûts fixes mensuels (`Data sur véhicule` -> groupe `Fixe`)** :
  * Chaque nouveau mois, réplication des véhicules actifs du parc avec leur montant mensuel HT dans le groupe `Fixe`. Si un véhicule est restitué, arrêt automatique de la charge fixe le mois suivant.
* **Synthèse Géolocalisation (`📍 Synthèse Géolocalisation` — Board ID `5108497111`, workspace `🚗Suivi véhicules` `5824035`)** :
  * Architecture hybride (Option 3) dans **Hub-Vincent** (`GeolocCard.tsx` + `geolocParser.ts` + `geoloc.ts`) : exploration complète en mémoire des 32 onglets / 1 110+ trajets bruts Excel (`.xlsx`) avec timeline journalière et recherche globale d'adresses + archivage propre sur Monday (1 groupe par semaine, 1 ligne par véhicule = ~39 lignes/semaine, anti-doublon par `Semaine + Immatriculation`, liaison automatique `board_relation_mm9dnt7z` vers `❎Suivi du parc véhicules` `5092005027`).
* **Harmonisation stricte des Immatriculations** :
  * Toutes les liaisons (contrôles visuels, interventions atelier, consommations carburant/bornes, charges fixes, géolocalisation) doivent obligatoirement s'appuyer sur la **plaque d'immatriculation officielle** (format `AA-123-AA`) et non sur un simple numéro de flotte interne, afin d'éliminer tout biais dans le top des consommations importantes.

### E. Feuille de Route Enchantement Salarié & RH / Groupes WhatsApp (À finaliser après réunion du 01/12 & arrivée compte Mélanie)
* **Espace déjà créé dans le Hub Global (`SalariesHubView.tsx`)** : branché sur `Enchantement salarié` (`8288835`, ex-`Pole RH`) → `👥 Liste des Salariés` (`5108574616`) & `📚 Accompagnements & Messages WhatsApp` (`5108574626`). Socle partagé pour RH, Animatrices et Hub Véhicules.
* **Prochaine étape (après validation mardi 01/12)** :
  * Tableau `📣 Groupes de Diffusion Salariés` relié à `👥 Liste des Salariés` (création/modification réservée exclusivement à **Mélanie (RH)** + Admins, pastille d'information chez les autres utilisateurs).
  * Retrait automatique des salariés `Sorti` de tous leurs groupes + vue d'affectation des nouveaux salariés pour Mélanie.
  * Envoi WhatsApp multi-salariés ou par groupe + case à cocher **« Message suivi »** (pastille info) remontant dans le **Dossier Salarié RH**.
  * Suivi chez l'expéditeur du nombre de **Reçus / Non lus + liste nominative des non lus** (mode gratuit `wa.me` manuel ou automatique via Meta WhatsApp Business API selon décision Direction).

### F. Feuille de Route Version Finale — Boîte de Réception & Alertes Personnalisées (Style Pennylane)
* **Concept cible (Hub Global, version finale)** : Un centre de notifications / **Boîte de réception** personnel dans le header du Hub Global, inspiré de Pennylane :
  * Onglets : **À faire** / **@ Mentions** / **Alertes** (filtrées par Hubs autorisés de la personne) / **Nouveautés** (uniquement celles qui la concernent).
  * Filtre `Non lues & lues` + icône roue crantée pour **personnaliser ses alertes** par collaborateur et par Hub.

---

## 9. Charte Graphique Officielle — Groupe Facility (Les essentiels 2026)

*Source officielle : `Bureau/COMMU - Charte Graphique Groupe Facility - Les essentiels 2026.pdf`. À respecter systématiquement sur tous les Hubs, pages mobiles QR, e-mails, exports Excel, PDF et documents Word.*

### A. Le Logo (intouchable)
* **Logo principal** (2 bulles bleu + jaune/orange + « GROUPE FACILITY ») à privilégier dès que le format le permet ; **logo secondaire** pour documents internes ou formats contraints.
* **À retenir** : utiliser uniquement les fichiers officiels fournis, respecter l'espace libre autour, conserver ses proportions, adapter la version au fond.
* **INTERDIT** : déformer/étirer, tourner/incliner, modifier les couleurs, changer la typographie, recadrer, supprimer ou déplacer un élément.

### B. Palette de Couleurs Officielle
* **Couleurs principales** :
  * Bleu principal : `#39A9DC` (HSL `199 70% 54%`)
  * Jaune principal : `#F7AC37` (HSL `37 92% 59%`)
* **Couleurs secondaires** :
  * Orange : `#D66927` (HSL `22 69% 50%`)
  * Bleu foncé : `#3989B7` (HSL `202 52% 47%`)
* **Couleur pour les textes** : Bleu `#3989B7` (et variantes plus foncées type `#1B4565` si besoin de contraste maximal sur fond clair).
* **Règle d'équilibre** : Privilégier **une couleur principale** par support ; les autres servent à compléter, structurer et hiérarchiser.
* **Lisibilité & contraste** :
  * Sur un fond de couleur plein → **texte blanc** (`#FFFFFF`).
  * Sur un fond coloré transparent/pastel → **teinte plus foncée**.

### C. Typographies (2 polices, 2 rôles)
* **`Ruda`** : titres, informations importantes, éléments qui doivent attirer l'attention.
* **`Plus Jakarta Sans`** : paragraphes, informations courantes, tableaux et contenus à lire (`Regular` pour le corps, `Bold` pour les intertitres).

### D. Réglages Officiels pour Documents Word / Diffusion Interne & Externe
* **Titre** : `Ruda` (graisse selon niveau), couleur issue de la palette.
* **Intertitres** : `Plus Jakarta Sans` **Bold**, couleur issue de la palette (éviter de multiplier tailles, couleurs et styles).
* **Corps de texte** : `Plus Jakarta Sans` Regular, couleur bleu `#3989B7`, mise en page aérée.
* **Logo** : placé dans le pied de page lorsque nécessaire, sans aucune déformation.
* **Style rédactionnel** : *Une idée = une phrase · Aller à l'essentiel · Mots simples · Faire ressortir les informations importantes.*

---

## 10. Mémoire Académique — Grille d'Évaluation Stage A4 (CESI FISE)

*Source officielle : `Downloads/PGE 2025 - DGP Grille d'évaluation - Stage A4 (académique)- FISE v.01 - FR.pdf`. À garder en mémoire pour aider Guillaume sur son rapport de stage et sa soutenance en fin de stage.*

* **Barème (6 critères × 5 pts = 30 pts)** : **A** si total ≥ 28 · **B** si 22–27 · **C** si 10–21 · **D** ≤ 9 (A = 5 pts, B = 4 pts, C = 2 pts, D = 1 pt).
* **Règle critique** : Pour un même critère, si des items sont cochés dans plusieurs colonnes, **la note la plus basse est retenue**.
* **Les 6 critères à sécuriser en niveau A** :
  1. **Contexte entreprise** : activité & situation socio-économique vérifiées (structure, chiffres clés, concurrence, historique, stratégie) + politiques sécurité et environnementale approfondies avec exemples concrets.
  2. **Définition de la mission** : analyse détaillée de l'existant, mission & contexte clairs, lien stratégie/enjeux, **objectifs quantifiés**, périmètre complet, acteurs internes/externes et rôles détaillés.
  3. **Démarche et organisation** : méthodes par étape, **planning précis avec jalons**, priorisation justifiée, **réflexion détaillée Coûts / Délais / Qualité (QCD)**, **indicateurs de suivi (KPIs)**.
  4. **Déroulement de la mission** : étapes cohérentes, outils/technologies identifiés et justifiés, **choix et arbitrages explicités**, prise en compte réfléchie des **enjeux sociétaux et environnementaux** (RGPD/BDESE, QHSE/AT-MP, sobriété papier/consommables, flotte électrique, optimisation quotas API).
  5. **Bilan et analyse** : retour chiffré sur objectifs, **mesure & explication des écarts (planning réel vs prévisionnel, indicateurs, causes & effets)**, **difficultés rencontrées & comment elles ont été surmontées**, **impact mesuré sur l'entreprise ET projection professionnelle**.
  6. **Restitution** : compréhension claire, supports pro/complémentaires/adaptés au public, **contraintes formelles strictes** (temps, contenu, pages, orthographe), argumentation solide face au jury avec exemples concrets.




