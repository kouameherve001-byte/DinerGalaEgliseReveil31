-- Mise à jour d'une base déjà installée : rôles organisateur / bénévole et suivi des encaissements.
-- À importer dans phpMyAdmin AVANT de déposer les nouveaux fichiers. Conserve les billets et le code PIN.
-- Inutile pour une nouvelle installation (déjà inclus dans schema.sql). Peut être relancé sans risque.

SET NAMES utf8mb4;

ALTER TABLE `participants`
  ADD COLUMN IF NOT EXISTS `paid_at` DATETIME DEFAULT NULL AFTER `payment_method`,
  ADD COLUMN IF NOT EXISTS `paid_by` VARCHAR(60) DEFAULT NULL COMMENT 'Poste qui a encaissé' AFTER `paid_at`;

ALTER TABLE `auth_sessions`
  ADD COLUMN IF NOT EXISTS `role` ENUM('organisateur', 'benevole') NOT NULL DEFAULT 'benevole' AFTER `agent_name`;

CREATE TABLE IF NOT EXISTS `login_attempts` (
  `ip_hash` CHAR(64) NOT NULL,
  `attempts` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `last_at` DATETIME NOT NULL,
  PRIMARY KEY (`ip_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Déconnecte tous les postes : chacun se reconnecte avec le code PIN de son rôle
DELETE FROM `auth_sessions`;
