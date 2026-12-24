-- ============================================================================
-- Dîner Gala du 31 Décembre — Schéma MySQL / MariaDB (InnoDB)
-- Compatible hébergement mutualisé Hostinger (phpMyAdmin)
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- 1. Table principale des participants & billets
CREATE TABLE IF NOT EXISTS `participants` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `ticket_code` VARCHAR(32) NOT NULL COMMENT 'Identifiant lisible ex: GALA31-0001',
  `qr_token` CHAR(16) NOT NULL COMMENT 'Jeton aléatoire sécurisé bin2hex(random_bytes(8))',
  `full_name` VARCHAR(160) NOT NULL,
  `phone` VARCHAR(40) NOT NULL,
  `email` VARCHAR(160) DEFAULT NULL,
  `seats` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `table_name` VARCHAR(60) DEFAULT NULL,
  `amount_fcfa` INT UNSIGNED NOT NULL DEFAULT 10000,
  `payment_status` ENUM('PAYÉ', 'EN ATTENTE') NOT NULL DEFAULT 'EN ATTENTE',
  `payment_method` ENUM('Espèces', 'Mobile Money', 'Virement') NOT NULL DEFAULT 'Espèces',
  `paid_at` DATETIME DEFAULT NULL,
  `paid_by` VARCHAR(60) DEFAULT NULL COMMENT 'Poste qui a encaissé',
  `checkin_status` ENUM('NON SCANNÉ', 'SCANNÉ') NOT NULL DEFAULT 'NON SCANNÉ',
  `scanned_at` DATETIME DEFAULT NULL,
  `scanned_by` VARCHAR(60) DEFAULT NULL,
  `notes` VARCHAR(255) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_ticket_code` (`ticket_code`),
  UNIQUE KEY `uniq_qr_token` (`qr_token`),
  KEY `idx_phone` (`phone`),
  KEY `idx_payment_status` (`payment_status`),
  KEY `idx_checkin_status` (`checkin_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Journal des scans (historique temps réel & audit anti-fraude)
CREATE TABLE IF NOT EXISTS `scan_logs` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `participant_id` INT UNSIGNED DEFAULT NULL,
  `ticket_code` VARCHAR(64) DEFAULT NULL,
  `guest_name` VARCHAR(160) DEFAULT NULL,
  `result` ENUM('VALIDÉ', 'DOUBLE_SCAN', 'NON_PAYÉ', 'INCONNU') NOT NULL,
  `message` VARCHAR(255) NOT NULL,
  `agent_name` VARCHAR(60) NOT NULL DEFAULT 'ENTREE-1',
  `scanned_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_scanned_at` (`scanned_at`),
  KEY `idx_participant_id` (`participant_id`),
  CONSTRAINT `fk_scan_logs_participant`
    FOREIGN KEY (`participant_id`) REFERENCES `participants` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Paramètres de l'application (hash du code PIN bénévoles, poste, etc.)
CREATE TABLE IF NOT EXISTS `app_settings` (
  `setting_key` VARCHAR(64) NOT NULL,
  `setting_value` TEXT NOT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Sessions Bearer serveur (sans cookies tiers)
CREATE TABLE IF NOT EXISTS `auth_sessions` (
  `token_hash` CHAR(64) NOT NULL,
  `agent_name` VARCHAR(60) NOT NULL DEFAULT 'ENTREE-1',
  `role` ENUM('organisateur', 'benevole') NOT NULL DEFAULT 'benevole',
  `expires_at` DATETIME NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`token_hash`),
  KEY `idx_expires_at` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Essais de connexion (blocage après 5 PIN incorrects)
CREATE TABLE IF NOT EXISTS `login_attempts` (
  `ip_hash` CHAR(64) NOT NULL,
  `attempts` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `last_at` DATETIME NOT NULL,
  PRIMARY KEY (`ip_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- Données de démonstration (5 participants : 1 en attente, 1 déjà scanné)
-- Note : les jetons ci-dessous sont uniquement pour les données de démo.
-- Les nouveaux billets génèrent automatiquement bin2hex(random_bytes(8)).
-- ============================================================================

INSERT IGNORE INTO `participants` (
  `ticket_code`, `qr_token`, `full_name`, `phone`, `email`, `seats`, `table_name`,
  `amount_fcfa`, `payment_status`, `payment_method`, `checkin_status`,
  `scanned_at`, `scanned_by`, `notes`
) VALUES
(
  'GALA31-0001', 'a4f9c2e17b08d341', 'Kouassi Emmanuel', '+225 07 48 12 90 11',
  'emmanuel.kouassi@exemple.org', 2, 'Table Grâce',
  20000, 'PAYÉ', 'Mobile Money', 'SCANNÉ',
  '2026-12-31 19:42:15', 'ENTREE-1', 'Couple chorale'
),
(
  'GALA31-0002', 'b71d0e5a93c4f218', 'Amina Diallo', '+225 05 64 33 18 22',
  'amina.diallo@exemple.org', 1, 'Table Lumière',
  10000, 'PAYÉ', 'Espèces', 'NON SCANNÉ',
  NULL, NULL, 'Arrivée prévue 20h15'
),
(
  'GALA31-0003', 'c902a8f41e6b7d53', 'Jean-Baptiste N''Guessan', '+225 01 52 77 44 09',
  'jb.nguessan@exemple.org', 1, 'Table Paix',
  10000, 'EN ATTENTE', 'Espèces', 'NON SCANNÉ',
  NULL, NULL, 'À régler à l''accueil'
),
(
  'GALA31-0004', 'd3e71b9c05a28f64', 'Marie-Claire Tchoua', '+225 07 89 01 55 34',
  'mc.tchoua@exemple.org', 2, 'Table Grâce',
  20000, 'PAYÉ', 'Virement', 'NON SCANNÉ',
  NULL, NULL, 'Virement confirmé'
),
(
  'GALA31-0005', 'e58c4d2a19f03b76', 'Patrick Mbarga', '+225 05 19 68 42 70',
  NULL, 1, 'Table Espérance',
  10000, 'PAYÉ', 'Mobile Money', 'NON SCANNÉ',
  NULL, NULL, 'Accueil protocole'
);

INSERT INTO `scan_logs` (`participant_id`, `ticket_code`, `guest_name`, `result`, `message`, `agent_name`, `scanned_at`)
SELECT `id`, `ticket_code`, `full_name`, 'VALIDÉ', 'Bienvenue Kouassi Emmanuel — Billet GALA31-0001 validé (2 places)', 'ENTREE-1', '2026-12-31 19:42:15'
FROM `participants`
WHERE `ticket_code` = 'GALA31-0001'
  AND NOT EXISTS (SELECT 1 FROM `scan_logs` WHERE `ticket_code` = 'GALA31-0001');
