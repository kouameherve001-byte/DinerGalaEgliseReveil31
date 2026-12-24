<?php
/**
 * Configuration unique — Dîner Gala du 31 Décembre (Hostinger PHP 8+ / MySQL)
 * Renseignez ici les identifiants MySQL créés dans hPanel Hostinger.
 * Ce fichier est protégé par le fichier .htaccess contre tout accès HTTP direct.
 */

declare(strict_types=1);

// ---------------------------------------------------------------------------
// 1. Base de données MySQL / MariaDB (hPanel > Bases de données MySQL)
// ---------------------------------------------------------------------------
define('DB_HOST', getenv('GALA_DB_HOST') ?: '127.0.0.1');
define('DB_NAME', getenv('GALA_DB_NAME') ?: 'u123456789_gala31');
define('DB_USER', getenv('GALA_DB_USER') ?: 'u123456789_galauser');
define('DB_PASS', getenv('GALA_DB_PASS') ?: 'REMPLACER_PAR_VOTRE_MOT_DE_PASSE_MYSQL');
define('DB_CHARSET', 'utf8mb4');

// ---------------------------------------------------------------------------
// 2. Paramètres de l'événement
// ---------------------------------------------------------------------------
define('EVENT_NAME', 'Dîner Gala du 31 Décembre');
define('EVENT_VENUE', 'Salle des Fêtes Communautaire');
define('EVENT_DATE_LABEL', '31 Décembre 2026 · 19h30');
define('TICKET_PRICE_FCFA', 10000);
define('TICKET_PREFIX', 'GALA31');

// ---------------------------------------------------------------------------
// 3. Sécurité bénévoles (code PIN)
// ---------------------------------------------------------------------------
// Laissez vide '' pour définir le code PIN directement depuis l'interface
// lors du tout premier lancement (stocké chiffré en bcrypt dans MySQL).
// Ou générez un hash PHP avec :
//   php -r "echo password_hash('VOTRE_PIN_6_CHIFFRES', PASSWORD_DEFAULT);"
define('ADMIN_PIN_HASH', getenv('GALA_ADMIN_PIN_HASH') ?: '');

// Durée de session bénévole en secondes (12 heures par défaut pour la soirée)
define('SESSION_TTL_SECONDS', 43200);

// Origine autorisée (laisser vide '' pour même origine uniquement, recommandé)
define('ALLOWED_ORIGIN', '');

//Fuseau horaire local (ex: 'Africa/Abidjan', 'Africa/Douala', 'Europe/Paris')
date_default_timezone_set('Africa/Abidjan');

/**
 * Retourne une connexion PDO configurée avec requêtes préparées strictes.
 */
function getDb(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $dsn = sprintf(
        'mysql:host=%s;dbname=%s;charset=%s',
        DB_HOST,
        DB_NAME,
        DB_CHARSET
    );

    $pdo = new PDO($dsn, DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);

    return $pdo;
}
