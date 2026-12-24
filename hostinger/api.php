<?php
/**
 * API REST — Dîner Gala du 31 Décembre (PHP 8+ / MySQL InnoDB)
 * Compatible hébergement mutualisé Hostinger.
 * Synchronisation multi-téléphones via transactions SQL (SELECT ... FOR UPDATE).
 */

declare(strict_types=1);

require_once __DIR__ . '/config.php';

// ---------------------------------------------------------------------------
// En-têtes HTTP & CORS strict (même origine par défaut)
// ---------------------------------------------------------------------------
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store, no-cache, must-revalidate');

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (ALLOWED_ORIGIN !== '' && $origin === ALLOWED_ORIGIN) {
    header('Access-Control-Allow-Origin: ' . ALLOWED_ORIGIN);
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    header('Access-Control-Allow-Methods: GET, POST, PATCH, PUT, DELETE, OPTIONS');
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// ---------------------------------------------------------------------------
// Fonctions utilitaires
// ---------------------------------------------------------------------------
function jsonResponse(array $payload, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function readJsonBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        jsonResponse(['error' => 'Corps JSON invalide.'], 400);
    }
    return $decoded;
}

function getBearerToken(): ?string
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/^Bearer\s+([a-f0-9]{64})$/i', trim($header), $matches)) {
        return strtolower($matches[1]);
    }
    return null;
}

function getStoredPinHash(PDO $pdo): string
{
    if (defined('ADMIN_PIN_HASH') && ADMIN_PIN_HASH !== '') {
        return ADMIN_PIN_HASH;
    }
    $stmt = $pdo->prepare('SELECT setting_value FROM app_settings WHERE setting_key = :k LIMIT 1');
    $stmt->execute([':k' => 'admin_pin_hash']);
    $row = $stmt->fetch();
    return $row ? (string)$row['setting_value'] : '';
}

function createSession(PDO $pdo, string $agentName): string
{
    $token = bin2hex(random_bytes(32));
    $tokenHash = hash('sha256', $token);
    $expiresAt = date('Y-m-d H:i:s', time() + SESSION_TTL_SECONDS);

    // Purge opportuniste des sessions expirées
    $pdo->exec('DELETE FROM auth_sessions WHERE expires_at < NOW()');

    $stmt = $pdo->prepare(
        'INSERT INTO auth_sessions (token_hash, agent_name, expires_at) VALUES (:h, :a, :e)'
    );
    $stmt->execute([
        ':h' => $tokenHash,
        ':a' => mb_substr(trim($agentName) ?: 'ENTREE-1', 0, 60),
        ':e' => $expiresAt,
    ]);

    return $token;
}

function requireAuth(PDO $pdo): array
{
    $token = getBearerToken();
    if ($token === null) {
        jsonResponse(['error' => 'Authentification requise.'], 401);
    }

    $tokenHash = hash('sha256', $token);
    $stmt = $pdo->prepare(
        'SELECT agent_name, expires_at FROM auth_sessions WHERE token_hash = :h AND expires_at > NOW() LIMIT 1'
    );
    $stmt->execute([':h' => $tokenHash]);
    $session = $stmt->fetch();

    if (!$session) {
        jsonResponse(['error' => 'Session expirée ou invalide. Veuillez vous reconnecter.'], 401);
    }

    return $session;
}

function nextTicketCode(PDO $pdo): string
{
    $stmt = $pdo->query(
        "SELECT ticket_code FROM participants WHERE ticket_code LIKE '" . TICKET_PREFIX . "-%' ORDER BY id DESC LIMIT 1"
    );
    $last = $stmt->fetchColumn();
    $nextNumber = 1;
    if (is_string($last) && preg_match('/-(\d+)$/', $last, $m)) {
        $nextNumber = ((int)$m[1]) + 1;
    }
    return sprintf('%s-%04d', TICKET_PREFIX, $nextNumber);
}

function sanitizeAgentName(string $value): string
{
    $clean = preg_replace('/[^\p{L}\p{N}\s\-_]/u', '', trim($value)) ?? '';
    return mb_substr($clean !== '' ? $clean : 'ENTREE-1', 0, 60);
}

function csvSafeCell(string|int|null $value): string
{
    $str = (string)($value ?? '');
    if ($str !== '' && in_array($str[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
        return "'" . $str;
    }
    return $str;
}

// ---------------------------------------------------------------------------
// Routage par paramètre ?action=... ou chemin /api/...
// ---------------------------------------------------------------------------
$action = trim((string)($_GET['action'] ?? ''), '/');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

try {
    $pdo = getDb();

    // ---- État d'authentification (public) ----
    if ($action === 'auth/status' && $method === 'GET') {
        $pinHash = getStoredPinHash($pdo);
        $token = getBearerToken();
        $authenticated = false;
        $agentName = 'ENTREE-1';

        if ($token !== null) {
            $stmt = $pdo->prepare(
                'SELECT agent_name FROM auth_sessions WHERE token_hash = :h AND expires_at > NOW() LIMIT 1'
            );
            $stmt->execute([':h' => hash('sha256', $token)]);
            $sess = $stmt->fetch();
            if ($sess) {
                $authenticated = true;
                $agentName = (string)$sess['agent_name'];
            }
        }

        jsonResponse([
            'configured' => $pinHash !== '',
            'authenticated' => $authenticated,
            'agentName' => $agentName,
            'eventName' => EVENT_NAME,
            'eventVenue' => EVENT_VENUE,
            'eventDateLabel' => EVENT_DATE_LABEL,
            'ticketPriceFcfa' => TICKET_PRICE_FCFA,
        ]);
    }

    // ---- Configuration initiale unique du code PIN ----
    if ($action === 'auth/setup' && $method === 'POST') {
        if (getStoredPinHash($pdo) !== '') {
            jsonResponse(['error' => 'Le code PIN est déjà configuré.'], 409);
        }

        $body = readJsonBody();
        $pin = trim((string)($body['pin'] ?? ''));
        $agentName = sanitizeAgentName((string)($body['agentName'] ?? 'ENTREE-1'));

        if (strlen($pin) < 4 || strlen($pin) > 32) {
            jsonResponse(['error' => 'Le code PIN doit contenir entre 4 et 32 caractères.'], 400);
        }

        $hash = password_hash($pin, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare(
            "INSERT INTO app_settings (setting_key, setting_value) VALUES ('admin_pin_hash', :h)"
        );
        $stmt->execute([':h' => $hash]);

        $token = createSession($pdo, $agentName);
        jsonResponse(['token' => $token, 'agentName' => $agentName], 201);
    }

    // ---- Connexion bénévole ----
    if ($action === 'auth/login' && $method === 'POST') {
        $pinHash = getStoredPinHash($pdo);
        if ($pinHash === '') {
            jsonResponse(['error' => 'Veuillez d’abord configurer le code PIN initial.'], 409);
        }

        $body = readJsonBody();
        $pin = trim((string)($body['pin'] ?? ''));
        $agentName = sanitizeAgentName((string)($body['agentName'] ?? 'ENTREE-1'));

        if (!password_verify($pin, $pinHash)) {
            usleep(250000); // Ralentit les tentatives par force brute
            jsonResponse(['error' => 'Code PIN incorrect.'], 401);
        }

        $token = createSession($pdo, $agentName);
        jsonResponse(['token' => $token, 'agentName' => $agentName]);
    }

    // ---- Déconnexion ----
    if ($action === 'auth/logout' && $method === 'POST') {
        $token = getBearerToken();
        if ($token !== null) {
            $stmt = $pdo->prepare('DELETE FROM auth_sessions WHERE token_hash = :h');
            $stmt->execute([':h' => hash('sha256', $token)]);
        }
        jsonResponse(['ok' => true]);
    }

    // Toutes les routes ci-dessous nécessitent une session bénévole valide
    $session = requireAuth($pdo);

    // ---- Tableau de bord / KPI temps réel ----
    if ($action === 'stats' && $method === 'GET') {
        $kpi = $pdo->query("
            SELECT
                COUNT(*) AS totalTickets,
                COALESCE(SUM(seats), 0) AS totalSeats,
                COALESCE(SUM(CASE WHEN payment_status = 'PAYÉ' THEN 1 ELSE 0 END), 0) AS paidTickets,
                COALESCE(SUM(CASE WHEN payment_status = 'EN ATTENTE' THEN 1 ELSE 0 END), 0) AS pendingTickets,
                COALESCE(SUM(CASE WHEN payment_status = 'PAYÉ' THEN amount_fcfa ELSE 0 END), 0) AS totalRevenueFcfa,
                COALESCE(SUM(CASE WHEN payment_status = 'EN ATTENTE' THEN amount_fcfa ELSE 0 END), 0) AS pendingRevenueFcfa,
                COALESCE(SUM(CASE WHEN checkin_status = 'SCANNÉ' THEN 1 ELSE 0 END), 0) AS checkedInTickets,
                COALESCE(SUM(CASE WHEN checkin_status = 'SCANNÉ' THEN seats ELSE 0 END), 0) AS checkedInSeats
            FROM participants
        ")->fetch();

        $paid = (int)($kpi['paidTickets'] ?? 0);
        $checkedIn = (int)($kpi['checkedInTickets'] ?? 0);
        $attendanceRate = $paid > 0 ? round(($checkedIn / $paid) * 100, 1) : 0.0;

        $logs = $pdo->query("
            SELECT id, ticket_code, guest_name, result, message, agent_name, scanned_at
            FROM scan_logs
            ORDER BY scanned_at DESC, id DESC
            LIMIT 25
        ")->fetchAll();

        jsonResponse([
            'totalTickets' => (int)$kpi['totalTickets'],
            'totalSeats' => (int)$kpi['totalSeats'],
            'paidTickets' => $paid,
            'pendingTickets' => (int)$kpi['pendingTickets'],
            'totalRevenueFcfa' => (int)$kpi['totalRevenueFcfa'],
            'pendingRevenueFcfa' => (int)$kpi['pendingRevenueFcfa'],
            'checkedInTickets' => $checkedIn,
            'checkedInSeats' => (int)$kpi['checkedInSeats'],
            'attendanceRate' => $attendanceRate,
            'recentLogs' => $logs,
            'serverTime' => date('Y-m-d H:i:s'),
        ]);
    }

    // ---- Liste des participants (recherche & filtres) ----
    if ($action === 'participants' && $method === 'GET') {
        $search = trim((string)($_GET['search'] ?? ''));
        $payment = trim((string)($_GET['payment'] ?? ''));
        $checkin = trim((string)($_GET['checkin'] ?? ''));

        $where = [];
        $params = [];

        if ($search !== '') {
            $where[] = '(full_name LIKE :s1 OR phone LIKE :s2 OR ticket_code LIKE :s3 OR table_name LIKE :s4)';
            // PDO sans émulation : un paramètre nommé ne peut servir qu'une fois par requête
            foreach ([':s1', ':s2', ':s3', ':s4'] as $key) {
                $params[$key] = '%' . $search . '%';
            }
        }
        if (in_array($payment, ['PAYÉ', 'EN ATTENTE'], true)) {
            $where[] = 'payment_status = :p';
            $params[':p'] = $payment;
        }
        if (in_array($checkin, ['SCANNÉ', 'NON SCANNÉ'], true)) {
            $where[] = 'checkin_status = :c';
            $params[':c'] = $checkin;
        }

        $sql = 'SELECT * FROM participants';
        if ($where !== []) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY created_at DESC, id DESC';

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        jsonResponse(['participants' => $stmt->fetchAll()]);
    }

    // ---- Création d'un participant & billet avec token cryptographique ----
    if ($action === 'participants' && $method === 'POST') {
        $body = readJsonBody();
        $fullName = trim((string)($body['full_name'] ?? ''));
        $phone = trim((string)($body['phone'] ?? ''));
        $email = trim((string)($body['email'] ?? '')) ?: null;
        $seats = max(1, min(20, (int)($body['seats'] ?? 1)));
        $tableName = trim((string)($body['table_name'] ?? '')) ?: null;
        $paymentStatus = ($body['payment_status'] ?? 'EN ATTENTE') === 'PAYÉ' ? 'PAYÉ' : 'EN ATTENTE';
        $paymentMethod = in_array($body['payment_method'] ?? '', ['Espèces', 'Mobile Money', 'Virement'], true)
            ? (string)$body['payment_method']
            : 'Espèces';
        $notes = trim((string)($body['notes'] ?? '')) ?: null;

        if ($fullName === '' || $phone === '') {
            jsonResponse(['error' => 'Le nom complet et le téléphone sont obligatoires.'], 400);
        }
        if ($email !== null && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            jsonResponse(['error' => 'Adresse e-mail invalide.'], 400);
        }

        $amountFcfa = $seats * TICKET_PRICE_FCFA;

        $pdo->beginTransaction();
        $ticketCode = nextTicketCode($pdo);
        $qrToken = bin2hex(random_bytes(8));

        $stmt = $pdo->prepare("
            INSERT INTO participants (
                ticket_code, qr_token, full_name, phone, email, seats, table_name,
                amount_fcfa, payment_status, payment_method, notes
            ) VALUES (
                :code, :token, :name, :phone, :email, :seats, :tbl,
                :amount, :pstatus, :pmethod, :notes
            )
        ");
        $stmt->execute([
            ':code' => $ticketCode,
            ':token' => $qrToken,
            ':name' => mb_substr($fullName, 0, 160),
            ':phone' => mb_substr($phone, 0, 40),
            ':email' => $email ? mb_substr($email, 0, 160) : null,
            ':seats' => $seats,
            ':tbl' => $tableName ? mb_substr($tableName, 0, 60) : null,
            ':amount' => $amountFcfa,
            ':pstatus' => $paymentStatus,
            ':pmethod' => $paymentMethod,
            ':notes' => $notes ? mb_substr($notes, 0, 255) : null,
        ]);

        $newId = (int)$pdo->lastInsertId();
        $pdo->commit();

        $fetch = $pdo->prepare('SELECT * FROM participants WHERE id = :id');
        $fetch->execute([':id' => $newId]);
        jsonResponse(['participant' => $fetch->fetch()], 201);
    }

    // ---- Mise à jour d'un participant (ex: valider le paiement) ----
    if ($action === 'participants/update' && ($method === 'PATCH' || $method === 'POST')) {
        $body = readJsonBody();
        $id = (int)($body['id'] ?? 0);
        if ($id <= 0) {
            jsonResponse(['error' => 'Identifiant participant invalide.'], 400);
        }

        $paymentStatus = isset($body['payment_status']) && $body['payment_status'] === 'PAYÉ' ? 'PAYÉ' : 'EN ATTENTE';
        $paymentMethod = in_array($body['payment_method'] ?? '', ['Espèces', 'Mobile Money', 'Virement'], true)
            ? (string)$body['payment_method']
            : 'Espèces';
        $tableName = isset($body['table_name']) ? (trim((string)$body['table_name']) ?: null) : null;

        $stmt = $pdo->prepare(
            'UPDATE participants SET payment_status = :ps, payment_method = :pm, table_name = :tn WHERE id = :id'
        );
        $stmt->execute([
            ':ps' => $paymentStatus,
            ':pm' => $paymentMethod,
            ':tn' => $tableName ? mb_substr($tableName, 0, 60) : null,
            ':id' => $id,
        ]);

        $fetch = $pdo->prepare('SELECT * FROM participants WHERE id = :id');
        $fetch->execute([':id' => $id]);
        jsonResponse(['participant' => $fetch->fetch()]);
    }

    // ---- Suppression d'un participant ----
    if ($action === 'participants/delete' && ($method === 'DELETE' || $method === 'POST')) {
        $body = readJsonBody();
        $id = (int)($body['id'] ?? ($_GET['id'] ?? 0));
        if ($id <= 0) {
            jsonResponse(['error' => 'Identifiant invalide.'], 400);
        }
        $stmt = $pdo->prepare('DELETE FROM participants WHERE id = :id');
        $stmt->execute([':id' => $id]);
        jsonResponse(['ok' => true]);
    }

    // ---- SCAN QR CODE ATOMIQUE (Protection multi-téléphones FOR UPDATE) ----
    if ($action === 'scan' && $method === 'POST') {
        $body = readJsonBody();
        $rawCode = trim((string)($body['code'] ?? ''));
        $agentName = sanitizeAgentName((string)($body['agentName'] ?? $session['agent_name'] ?? 'ENTREE-1'));

        if ($rawCode === '') {
            jsonResponse(['error' => 'Code QR, ID billet ou téléphone requis.'], 400);
        }

        // Supporte le format QR JSON {"id":"GALA31-0001","token":"..."} ou direct GALA31-0001|token ou téléphone
        $token = '';
        $ticketCode = '';
        if (str_starts_with($rawCode, '{')) {
            $parsed = json_decode($rawCode, true);
            if (is_array($parsed)) {
                $ticketCode = trim((string)($parsed['id'] ?? ''));
                $token = trim((string)($parsed['token'] ?? ''));
            }
        } elseif (str_contains($rawCode, '|')) {
            [$ticketCode, $token] = array_pad(explode('|', $rawCode, 2), 2, '');
            $ticketCode = trim($ticketCode);
            $token = trim($token);
        }

        // Début de transaction SQL stricte : verrouillage de la ligne pour empêcher tout double scan simultané
        $pdo->beginTransaction();

        if ($token !== '' && $ticketCode !== '') {
            $stmt = $pdo->prepare(
                'SELECT * FROM participants WHERE ticket_code = :c AND qr_token = :t LIMIT 1 FOR UPDATE'
            );
            $stmt->execute([':c' => $ticketCode, ':t' => $token]);
        } else {
            // Recherche par téléphone seulement si la saisie ne contient aucune lettre (sinon c'est un ID billet)
            $digitsOnly = preg_match('/\p{L}/u', $rawCode) ? '' : (preg_replace('/\D+/', '', $rawCode) ?? '');
            $stmt = $pdo->prepare("
                SELECT * FROM participants
                WHERE ticket_code = :q1
                   OR qr_token = :q2
                   OR (CHAR_LENGTH(:d) >= 6 AND REPLACE(REPLACE(phone, ' ', ''), '+', '') LIKE :dl)
                LIMIT 1
                FOR UPDATE
            ");
            $stmt->execute([
                ':q1' => $rawCode,
                ':q2' => $rawCode,
                ':d' => $digitsOnly,
                ':dl' => '%' . $digitsOnly,
            ]);
        }

        $participant = $stmt->fetch();
        $now = date('Y-m-d H:i:s');

        if (!$participant) {
            $msg = 'Billet invalide ou introuvable.';
            $logStmt = $pdo->prepare(
                'INSERT INTO scan_logs (participant_id, ticket_code, guest_name, result, message, agent_name, scanned_at) VALUES (NULL, :tc, NULL, :r, :m, :a, :dt)'
            );
            $logStmt->execute([
                ':tc' => mb_substr($rawCode, 0, 64),
                ':r' => 'INCONNU',
                ':m' => $msg,
                ':a' => $agentName,
                ':dt' => $now,
            ]);
            $pdo->commit();

            jsonResponse([
                'status' => 'UNKNOWN',
                'label' => 'BILLET INVALIDE',
                'message' => $msg,
                'scannedAt' => $now,
                'agentName' => $agentName,
            ]);
        }

        if ($participant['payment_status'] !== 'PAYÉ') {
            $due = number_format((int)$participant['amount_fcfa'], 0, ',', ' ') . ' FCFA';
            $msg = "Paiement en attente — {$due} à régler.";
            $logStmt = $pdo->prepare(
                'INSERT INTO scan_logs (participant_id, ticket_code, guest_name, result, message, agent_name, scanned_at) VALUES (:pid, :tc, :gn, :r, :m, :a, :dt)'
            );
            $logStmt->execute([
                ':pid' => $participant['id'],
                ':tc' => $participant['ticket_code'],
                ':gn' => $participant['full_name'],
                ':r' => 'NON_PAYÉ',
                ':m' => $msg,
                ':a' => $agentName,
                ':dt' => $now,
            ]);
            $pdo->commit();

            jsonResponse([
                'status' => 'UNPAID',
                'label' => 'NON PAYÉ',
                'message' => $msg,
                'participant' => $participant,
                'scannedAt' => $now,
                'agentName' => $agentName,
            ]);
        }

        if ($participant['checkin_status'] === 'SCANNÉ') {
            $prevAt = $participant['scanned_at'] ? date('d/m/Y à H:i:s', strtotime((string)$participant['scanned_at'])) : 'précédemment';
            $prevBy = $participant['scanned_by'] ?: 'inconnu';
            $msg = "Déjà scanné le {$prevAt} par {$prevBy}.";

            $logStmt = $pdo->prepare(
                'INSERT INTO scan_logs (participant_id, ticket_code, guest_name, result, message, agent_name, scanned_at) VALUES (:pid, :tc, :gn, :r, :m, :a, :dt)'
            );
            $logStmt->execute([
                ':pid' => $participant['id'],
                ':tc' => $participant['ticket_code'],
                ':gn' => $participant['full_name'],
                ':r' => 'DOUBLE_SCAN',
                ':m' => $msg,
                ':a' => $agentName,
                ':dt' => $now,
            ]);
            $pdo->commit();

            jsonResponse([
                'status' => 'ALREADY_SCANNED',
                'label' => 'ALERTE DOUBLE SCAN',
                'message' => $msg,
                'participant' => $participant,
                'scannedAt' => $now,
                'agentName' => $agentName,
            ]);
        }

        // Validation atomique
        $upd = $pdo->prepare("
            UPDATE participants
            SET checkin_status = 'SCANNÉ', scanned_at = :dt, scanned_by = :agent
            WHERE id = :id AND checkin_status = 'NON SCANNÉ'
        ");
        $upd->execute([
            ':dt' => $now,
            ':agent' => $agentName,
            ':id' => $participant['id'],
        ]);

        if ($upd->rowCount() !== 1) {
            $pdo->rollBack();
            jsonResponse([
                'status' => 'ALREADY_SCANNED',
                'label' => 'ALERTE DOUBLE SCAN',
                'message' => 'Ce billet vient tout juste d’être validé par un autre poste.',
            ]);
        }

        $participant['checkin_status'] = 'SCANNÉ';
        $participant['scanned_at'] = $now;
        $participant['scanned_by'] = $agentName;

        $msg = "Bienvenue {$participant['full_name']} — Billet {$participant['ticket_code']} validé";
        $logStmt = $pdo->prepare(
            'INSERT INTO scan_logs (participant_id, ticket_code, guest_name, result, message, agent_name, scanned_at) VALUES (:pid, :tc, :gn, :r, :m, :a, :dt)'
        );
        $logStmt->execute([
            ':pid' => $participant['id'],
            ':tc' => $participant['ticket_code'],
            ':gn' => $participant['full_name'],
            ':r' => 'VALIDÉ',
            ':m' => $msg,
            ':a' => $agentName,
            ':dt' => $now,
        ]);

        $pdo->commit();

        jsonResponse([
            'status' => 'VALID',
            'label' => 'BILLET VALIDÉ',
            'message' => $msg,
            'participant' => $participant,
            'scannedAt' => $now,
            'agentName' => $agentName,
        ]);
    }

    // ---- Export CSV ----
    if ($action === 'participants/export' && $method === 'GET') {
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="gala31-participants.csv"');
        $out = fopen('php://output', 'w');
        fwrite($out, "\xEF\xBB\xBF"); // BOM UTF-8 pour Excel
        fputcsv($out, ['ID Billet', 'Nom complet', 'Telephone', 'Email', 'Places', 'Table', 'Montant FCFA', 'Statut paiement', 'Mode paiement', 'Statut entree', 'Scanne le', 'Agent']);

        $rows = $pdo->query('SELECT * FROM participants ORDER BY full_name ASC')->fetchAll();
        foreach ($rows as $r) {
            fputcsv($out, [
                csvSafeCell($r['ticket_code']),
                csvSafeCell($r['full_name']),
                csvSafeCell($r['phone']),
                csvSafeCell($r['email']),
                csvSafeCell($r['seats']),
                csvSafeCell($r['table_name']),
                csvSafeCell($r['amount_fcfa']),
                csvSafeCell($r['payment_status']),
                csvSafeCell($r['payment_method']),
                csvSafeCell($r['checkin_status']),
                csvSafeCell($r['scanned_at']),
                csvSafeCell($r['scanned_by']),
            ]);
        }
        fclose($out);
        exit;
    }

    // ---- Import CSV en masse ----
    if ($action === 'participants/import' && $method === 'POST') {
        $body = readJsonBody();
        $rows = $body['rows'] ?? [];
        if (!is_array($rows) || $rows === []) {
            jsonResponse(['error' => 'Aucune ligne à importer.'], 400);
        }

        $imported = 0;
        $pdo->beginTransaction();
        foreach ($rows as $row) {
            if (!is_array($row)) {
                continue;
            }
            $name = trim((string)($row['full_name'] ?? ''));
            $phone = trim((string)($row['phone'] ?? ''));
            if ($name === '' || $phone === '') {
                continue;
            }
            $seats = max(1, min(20, (int)($row['seats'] ?? 1)));
            $statusRaw = mb_strtoupper(trim((string)($row['payment_status'] ?? 'EN ATTENTE')));
            $paymentStatus = ($statusRaw === 'PAYÉ' || $statusRaw === 'PAYE' || $statusRaw === 'PAID') ? 'PAYÉ' : 'EN ATTENTE';
            $methodRaw = trim((string)($row['payment_method'] ?? 'Espèces'));
            $paymentMethod = in_array($methodRaw, ['Espèces', 'Mobile Money', 'Virement'], true) ? $methodRaw : 'Espèces';

            $stmt = $pdo->prepare("
                INSERT INTO participants (
                    ticket_code, qr_token, full_name, phone, email, seats, table_name,
                    amount_fcfa, payment_status, payment_method
                ) VALUES (
                    :code, :token, :name, :phone, :email, :seats, :tbl,
                    :amount, :ps, :pm
                )
            ");
            $stmt->execute([
                ':code' => nextTicketCode($pdo),
                ':token' => bin2hex(random_bytes(8)),
                ':name' => mb_substr($name, 0, 160),
                ':phone' => mb_substr($phone, 0, 40),
                ':email' => mb_substr(trim((string)($row['email'] ?? '')), 0, 160) ?: null,
                ':seats' => $seats,
                ':tbl' => mb_substr(trim((string)($row['table_name'] ?? '')), 0, 60) ?: null,
                ':amount' => $seats * TICKET_PRICE_FCFA,
                ':ps' => $paymentStatus,
                ':pm' => $paymentMethod,
            ]);
            $imported++;
        }
        $pdo->commit();
        jsonResponse(['imported' => $imported]);
    }

    // ---- Réinitialisation sécurisée (avant le Jour J) ----
    if ($action === 'reset' && $method === 'POST') {
        $body = readJsonBody();
        $mode = (string)($body['mode'] ?? 'scans'); // 'scans' ou 'all'

        if ($mode === 'all') {
            $pdo->exec('DELETE FROM scan_logs');
            $pdo->exec('DELETE FROM participants');
            jsonResponse(['ok' => true, 'message' => 'Tous les billets et journaux de test ont été effacés.']);
        }

        $pdo->exec('DELETE FROM scan_logs');
        $pdo->exec("UPDATE participants SET checkin_status = 'NON SCANNÉ', scanned_at = NULL, scanned_by = NULL");
        jsonResponse(['ok' => true, 'message' => 'Tous les scans ont été réinitialisés.']);
    }

    jsonResponse(['error' => 'Point d’accès introuvable.'], 404);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Gala API Error: ' . $e->getMessage());
    jsonResponse(['error' => 'Erreur serveur interne. Vérifiez config.php et schema.sql.'], 500);
}
