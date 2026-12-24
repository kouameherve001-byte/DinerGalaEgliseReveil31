# Guide de déploiement sur Hostinger (5 étapes rapides)

Arborescence à déposer dans `public_html/` (ou un sous-domaine `gala.mondomaine.com`) :

```text
public_html/
├── .htaccess
├── api.php
├── config.php
├── index.html
└── schema.sql   (à importer dans phpMyAdmin, puis facultatif à supprimer)
```

## Étape 1 — Créer la base de données MySQL dans hPanel
1. Connectez-vous à **hPanel Hostinger**.
2. Allez dans **Bases de données → Gestion**.
3. Créez une nouvelle base (ex. `u123456789_gala31`), un utilisateur et un mot de passe fort.
4. Conservez ces 3 informations.

## Étape 2 — Importer `schema.sql` dans phpMyAdmin
1. Toujours dans **Bases de données → Gestion**, cliquez sur **Entrer dans phpMyAdmin** en face de votre base.
2. Ouvrez l'onglet **Importer**.
3. Sélectionnez le fichier `schema.sql` puis cliquez sur **Importer / Exécuter**.
4. Les tables (`participants`, `scan_logs`, `app_settings`, `auth_sessions`) et **5 invités de démonstration** (dont 1 en attente et 1 déjà scanné) sont créés automatiquement.

## Étape 3 — Configurer `config.php`
Ouvrez `config.php` et renseignez :
- `DB_NAME`, `DB_USER`, `DB_PASS` avec les identifiants créés à l'étape 1.
- (Optionnel) `ADMIN_PIN_HASH` généré avec `password_hash()`. Si vous laissez `''`, l'application vous demandera de définir le code PIN directement lors de la première visite.

## Étape 4 — Téléverser les fichiers dans `public_html/`
1. Ouvrez **Fichiers → Gestionnaire de fichiers** (ou utilisez FileZilla en FTP/SFTP).
2. Envoyez `.htaccess`, `api.php`, `config.php` et `index.html` dans `public_html/` (ou le dossier de votre sous-domaine).
3. Vérifiez que le fichier `.htaccess` est bien présent (activez « Afficher les fichiers cachés » dans FileZilla si besoin).

## Étape 5 — Activer le SSL (HTTPS) et tester
1. Dans hPanel, ouvrez **Avancé → SSL** et activez le certificat SSL gratuit Hostinger.
2. Accédez à `https://gala.mondomaine.com` depuis votre smartphone.
3. Créez/saisissez le code PIN bénévole, nommez le poste (`ENTREE-1`, `ENTREE-2`) et autorisez la caméra pour tester un scan QR code.
4. Avant le jour J, utilisez **Paramètres → Réinitialiser les scans** (ou effacer les tests) pour partir d'une liste propre.
