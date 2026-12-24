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

const ROLE_ORGANIZER = 'organisateur';
const ROLE_VOLUNTEER = 'benevole';
const PAYMENT_METHODS = ['Espèces', 'Mobile Money', 'Virement'];
const MIN_PIN_LENGTH = 6;
const MAX_LOGIN_FAILURES = 5;
const LOGIN_BLOCK_SECONDS = 300;

function getSetting(PDO $pdo, string $key): string
{
    $stmt = $pdo->prepare('SELECT setting_value FROM app_settings WHERE setting_key = :k LIMIT 1');
    $stmt->execute([':k' => $key]);
    $value = $stmt->fetchColumn();
    return $value === false ? '' : (string)$value;
}

/** PIN organisateur : celui défini au premier lancement. */
function getOrganizerPinHash(PDO $pdo): string
{
    return ADMIN_PIN_HASH !== '' ? ADMIN_PIN_HASH : getSetting($pdo, 'admin_pin_hash');
}

function requireValidNewPin(string $pin): void
{
    if (strlen($pin) < MIN_PIN_LENGTH || strlen($pin) > 32) {
        jsonResponse(['error' => 'Le code PIN doit contenir entre ' . MIN_PIN_LENGTH . ' et 32 caractères.'], 400);
    }
}

/**
 * Compte la tentative AVANT de vérifier le PIN, pour que des essais simultanés ne contournent pas la limite.
 * Retourne le nombre d'essais restants, ou répond 429 si l'adresse est bloquée.
 */
function registerLoginAttempt(PDO $pdo, string $ipHash): int
{
    $now = date('Y-m-d H:i:s');
    $cut = date('Y-m-d H:i:s', time() - LOGIN_BLOCK_SECONDS);

    $purge = $pdo->prepare('DELETE FROM login_attempts WHERE last_at < :cut');
    $purge->execute([':cut' => $cut]);

    // Au-delà de la limite, last_at ne bouge plus : le blocage dure 5 minutes et ne se prolonge pas
    $stmt = $pdo->prepare(
        'INSERT INTO login_attempts (ip_hash, attempts, last_at) VALUES (:h, 1, :now1)
         ON DUPLICATE KEY UPDATE
            last_at = IF(attempts < ' . MAX_LOGIN_FAILURES . ', :now2, last_at),
            attempts = LEAST(attempts + 1, 100)'
    );
    $stmt->execute([':h' => $ipHash, ':now1' => $now, ':now2' => $now]);

    $read = $pdo->prepare('SELECT attempts, last_at FROM login_attempts WHERE ip_hash = :h');
    $read->execute([':h' => $ipHash]);
    $row = $read->fetch();
    $attempts = $row ? (int)$row['attempts'] : 1;

    if ($attempts > MAX_LOGIN_FAILURES) {
        $wait = max(1, (int)ceil((strtotime((string)$row['last_at']) + LOGIN_BLOCK_SECONDS - time()) / 60));
        jsonResponse(['error' => "Trop d’essais incorrects. Réessayez dans {$wait} min."], 429);
    }
    return MAX_LOGIN_FAILURES - $attempts;
}

function createSession(PDO $pdo, string $agentName, string $role): string
{
    $token = bin2hex(random_bytes(32));
    $expiresAt = date('Y-m-d H:i:s', time() + SESSION_TTL_SECONDS);

    // Purge opportuniste des sessions expirées
    $pdo->exec('DELETE FROM auth_sessions WHERE expires_at < NOW()');

    $stmt = $pdo->prepare(
        'INSERT INTO auth_sessions (token_hash, agent_name, role, expires_at) VALUES (:h, :a, :r, :e)'
    );
    $stmt->execute([
        ':h' => hash('sha256', $token),
        ':a' => $agentName,
        ':r' => $role,
        ':e' => $expiresAt,
    ]);

    return $token;
}

function findSession(PDO $pdo): ?array
{
    $token = getBearerToken();
    if ($token === null) {
        return null;
    }
    $stmt = $pdo->prepare(
        'SELECT agent_name, role FROM auth_sessions WHERE token_hash = :h AND expires_at > NOW() LIMIT 1'
    );
    $stmt->execute([':h' => hash('sha256', $token)]);
    return $stmt->fetch() ?: null;
}

/**
 * Ce qu'un poste a le droit de voir. Un bénévole ne reçoit ni montant, ni téléphone, ni e-mail,
 * ni notes, ni jeton QR (qui permettrait de fabriquer un billet).
 */
function participantView(array $p, bool $isOrganizer): array
{
    if ($isOrganizer) {
        return $p;
    }
    return array_intersect_key($p, array_flip([
        'id', 'ticket_code', 'full_name', 'seats', 'table_name', 'payment_status', 'checkin_status', 'scanned_at', 'scanned_by',
    ]));
}

function logScan(PDO $pdo, ?array $p, string $code, string $result, string $message, string $agentName, string $now): void
{
    $stmt = $pdo->prepare(
        'INSERT INTO scan_logs (participant_id, ticket_code, guest_name, result, message, agent_name, scanned_at)
         VALUES (:pid, :tc, :gn, :r, :m, :a, :dt)'
    );
    $stmt->execute([
        ':pid' => $p['id'] ?? null,
        ':tc' => mb_substr($p['ticket_code'] ?? $code, 0, 64),
        ':gn' => $p['full_name'] ?? null,
        ':r' => $result,
        ':m' => mb_substr($message, 0, 255),
        ':a' => $agentName,
        ':dt' => $now,
    ]);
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
        $current = findSession($pdo);
        jsonResponse([
            'configured' => getOrganizerPinHash($pdo) !== '',
            'authenticated' => $current !== null,
            'role' => $current['role'] ?? null,
            'agentName' => $current['agent_name'] ?? 'ENTREE-1',
            'eventName' => EVENT_NAME,
            'eventVenue' => EVENT_VENUE,
            'eventDateLabel' => EVENT_DATE_LABEL,
        ]);
    }

    // ---- Configuration initiale unique du code PIN organisateur ----
    if ($action === 'auth/setup' && $method === 'POST') {
        if (getOrganizerPinHash($pdo) !== '') {
            jsonResponse(['error' => 'Le code PIN est déjà configuré.'], 409);
        }

        $body = readJsonBody();
        $pin = trim((string)($body['pin'] ?? ''));
        $agentName = sanitizeAgentName((string)($body['agentName'] ?? 'ENTREE-1'));

        requireValidNewPin($pin);

        $hash = password_hash($pin, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare(
            "INSERT INTO app_settings (setting_key, setting_value) VALUES ('admin_pin_hash', :h)"
        );
        $stmt->execute([':h' => $hash]);

        $token = createSession($pdo, $agentName, ROLE_ORGANIZER);
        jsonResponse(['token' => $token, 'agentName' => $agentName, 'role' => ROLE_ORGANIZER], 201);
    }

    // ---- Connexion : le code PIN saisi détermine le rôle ----
    if ($action === 'auth/login' && $method === 'POST') {
        $organizerHash = getOrganizerPinHash($pdo);
        if ($organizerHash === '') {
            jsonResponse(['error' => 'Veuillez d’abord configurer le code PIN initial.'], 409);
        }

        $body = readJsonBody();
        $pin = trim((string)($body['pin'] ?? ''));
        $agentName = sanitizeAgentName((string)($body['agentName'] ?? 'ENTREE-1'));

        $ipHash = hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? ''));
        $remaining = registerLoginAttempt($pdo, $ipHash);

        $volunteerHash = getSetting($pdo, 'volunteer_pin_hash');
        $role = null;
        if (password_verify($pin, $organizerHash)) {
            $role = ROLE_ORGANIZER;
        } elseif ($volunteerHash !== '' && password_verify($pin, $volunteerHash)) {
            $role = ROLE_VOLUNTEER;
        }

        if ($role === null) {
            jsonResponse(['error' => $remaining > 0
                ? "Code PIN incorrect. Essais restants : {$remaining}."
                : 'Code PIN incorrect. Connexion bloquée pendant 5 minutes.'], 401);
        }

        $clear = $pdo->prepare('DELETE FROM login_attempts WHERE ip_hash = :h');
        $clear->execute([':h' => $ipHash]);

        $token = createSession($pdo, $agentName, $role);
        jsonResponse(['token' => $token, 'agentName' => $agentName, 'role' => $role]);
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

    // Toutes les routes ci-dessous nécessitent une session valide
    $session = findSession($pdo);
    if ($session === null) {
        jsonResponse(['error' => 'Session expirée ou invalide. Veuillez vous reconnecter.'], 401);
    }
    $isOrganizer = $session['role'] === ROLE_ORGANIZER;
    $agentName = (string)$session['agent_name'];

    // Refus par défaut : un bénévole n'accède qu'à ces trois actions
    if (!$isOrganizer && !in_array($action, ['stats', 'participants/lookup', 'scan'], true)) {
        jsonResponse(['error' => 'Action réservée à un organisateur.'], 403);
    }

    // ---- Codes PIN (organisateur) ----
    if ($action === 'auth/pins' && $method === 'GET') {
        jsonResponse(['volunteerConfigured' => getSetting($pdo, 'volunteer_pin_hash') !== '']);
    }

    if ($action === 'auth/pins' && $method === 'POST') {
        $body = readJsonBody();
        $target = (string)($body['role'] ?? '');
        $newPin = trim((string)($body['new_pin'] ?? ''));
        $organizerHash = getOrganizerPinHash($pdo);

        if (!in_array($target, [ROLE_ORGANIZER, ROLE_VOLUNTEER], true)) {
            jsonResponse(['error' => 'Rôle invalide.'], 400);
        }
        if ($target === ROLE_ORGANIZER && ADMIN_PIN_HASH !== '') {
            jsonResponse(['error' => 'Le PIN organisateur est fixé dans config.php.'], 409);
        }
        requireValidNewPin($newPin);
        if (!password_verify(trim((string)($body['current_pin'] ?? '')), $organizerHash)) {
            usleep(500000);
            jsonResponse(['error' => 'PIN organisateur actuel incorrect.'], 403);
        }
        $otherHash = $target === ROLE_VOLUNTEER ? $organizerHash : getSetting($pdo, 'volunteer_pin_hash');
        if ($otherHash !== '' && password_verify($newPin, $otherHash)) {
            jsonResponse(['error' => 'Les deux rôles doivent avoir des codes PIN différents.'], 400);
        }

        $pdo->beginTransaction();
        $stmt = $pdo->prepare('REPLACE INTO app_settings (setting_key, setting_value) VALUES (:k, :v)');
        $stmt->execute([
            ':k' => $target === ROLE_ORGANIZER ? 'admin_pin_hash' : 'volunteer_pin_hash',
            ':v' => password_hash($newPin, PASSWORD_DEFAULT),
        ]);
        // L'ancien code ne doit plus donner accès : on ferme les sessions de ce rôle, sauf celle-ci
        $stmt = $pdo->prepare('DELETE FROM auth_sessions WHERE role = :r AND token_hash <> :h');
        $stmt->execute([':r' => $target, ':h' => hash('sha256', (string)getBearerToken())]);
        $pdo->commit();
        jsonResponse(['ok' => true]);
    }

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

        if (!$isOrganizer) {
            // Sans montant ni nombre de billets payés, qui permettrait de déduire les recettes
            jsonResponse([
                'totalTickets' => (int)$kpi['totalTickets'],
                'checkedInTickets' => $checkedIn,
                'recentLogs' => array_map(
                    static fn(array $l): array => array_intersect_key($l, array_flip(['id', 'guest_name', 'result', 'agent_name', 'scanned_at'])),
                    $logs
                ),
            ]);
        }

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
                amount_fcfa, payment_status, payment_method, notes, paid_at, paid_by
            ) VALUES (
                :code, :token, :name, :phone, :email, :seats, :tbl,
                :amount, :pstatus, :pmethod, :notes, :paidat, :paidby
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
            ':paidat' => $paymentStatus === 'PAYÉ' ? date('Y-m-d H:i:s') : null,
            ':paidby' => $paymentStatus === 'PAYÉ' ? $agentName : null,
        ]);

        $newId = (int)$pdo->lastInsertId();
        $pdo->commit();

        $fetch = $pdo->prepare('SELECT * FROM participants WHERE id = :id');
        $fetch->execute([':id' => $newId]);
        jsonResponse(['participant' => $fetch->fetch()], 201);
    }

    // ---- Corriger un paiement : changer le mode, ou remettre en attente ----
    if ($action === 'participants/update' && $method === 'POST') {
        $body = readJsonBody();
        $id = (int)($body['id'] ?? 0);

        if (($body['payment_status'] ?? '') === 'EN ATTENTE') {
            $stmt = $pdo->prepare(
                "UPDATE participants SET payment_status = 'EN ATTENTE', paid_at = NULL, paid_by = NULL WHERE id = :id"
            );
            $stmt->execute([':id' => $id]);
        } elseif (in_array($body['payment_method'] ?? '', PAYMENT_METHODS, true)) {
            $stmt = $pdo->prepare('UPDATE participants SET payment_method = :pm WHERE id = :id');
            $stmt->execute([':pm' => $body['payment_method'], ':id' => $id]);
        } else {
            jsonResponse(['error' => 'Modification invalide.'], 400);
        }

        $fetch = $pdo->prepare('SELECT * FROM participants WHERE id = :id');
        $fetch->execute([':id' => $id]);
        $participant = $fetch->fetch();
        if (!$participant) {
            jsonResponse(['error' => 'Participant introuvable.'], 404);
        }
        jsonResponse(['participant' => $participant]);
    }

    // ---- Encaisser la totalité, et faire entrer l'invité si demandé ----
    if ($action === 'participants/collect' && $method === 'POST') {
        $body = readJsonBody();
        $paymentMethod = (string)($body['payment_method'] ?? '');
        $admit = ($body['admit'] ?? false) === true;
        if (!in_array($paymentMethod, PAYMENT_METHODS, true)) {
            jsonResponse(['error' => 'Choisissez un mode de paiement.'], 400);
        }

        $pdo->beginTransaction();
        $stmt = $pdo->prepare('SELECT * FROM participants WHERE id = :id FOR UPDATE');
        $stmt->execute([':id' => (int)($body['id'] ?? 0)]);
        $participant = $stmt->fetch();
        if (!$participant) {
            $pdo->rollBack();
            jsonResponse(['error' => 'Participant introuvable.'], 404);
        }
        if ($participant['payment_status'] === 'PAYÉ') {
            $pdo->rollBack();
            jsonResponse(['error' => 'Ce billet est déjà payé' . ($participant['paid_by'] ? " (encaissé par {$participant['paid_by']})" : '') . '.'], 409);
        }

        $now = date('Y-m-d H:i:s');
        $upd = $pdo->prepare(
            "UPDATE participants SET payment_status = 'PAYÉ', payment_method = :pm, paid_at = :dt, paid_by = :a WHERE id = :id"
        );
        $upd->execute([':pm' => $paymentMethod, ':dt' => $now, ':a' => $agentName, ':id' => $participant['id']]);

        $entered = $admit && $participant['checkin_status'] !== 'SCANNÉ';
        if ($entered) {
            $in = $pdo->prepare(
                "UPDATE participants SET checkin_status = 'SCANNÉ', scanned_at = :dt, scanned_by = :a WHERE id = :id"
            );
            $in->execute([':dt' => $now, ':a' => $agentName, ':id' => $participant['id']]);
            logScan($pdo, $participant, '', 'VALIDÉ', "Encaissé ({$paymentMethod}) et validé — Billet {$participant['ticket_code']}", $agentName, $now);
        }
        $stmt->execute([':id' => $participant['id']]);
        $participant = $stmt->fetch();
        $pdo->commit();

        jsonResponse([
            'status' => $entered ? 'VALID' : 'PAID',
            'label' => $entered ? 'ENCAISSÉ ET VALIDÉ' : 'PAIEMENT ENREGISTRÉ',
            'message' => $entered
                ? 'Paiement reçu, l’invité peut entrer.'
                : ($admit ? 'Paiement reçu. Cet invité était déjà entré.' : 'Le billet est payé, mais pas encore scanné.'),
            'participant' => $participant,
        ]);
    }

    // ---- Recherche à l'entrée : nom, numéro de billet ou téléphone (aucune validation ici) ----
    if ($action === 'participants/lookup' && $method === 'POST') {
        $q = trim((string)(readJsonBody()['q'] ?? ''));
        if (mb_strlen($q) < 3) {
            jsonResponse(['error' => 'Tapez au moins 3 caractères.'], 400);
        }

        $where = 'ticket_code = :code OR full_name LIKE :name';
        $params = [':code' => $q, ':name' => '%' . addcslashes($q, '%_\\') . '%'];
        // Les 10 derniers chiffres suffisent : l'indicatif (+225) peut être saisi ou non
        $digits = substr(preg_replace('/\D+/', '', $q) ?? '', -10);
        if (!preg_match('/\p{L}/u', $q) && strlen($digits) >= 6) {
            $where .= " OR REPLACE(REPLACE(REPLACE(phone, ' ', ''), '.', ''), '-', '') LIKE :phone";
            $params[':phone'] = '%' . $digits;
        }

        $stmt = $pdo->prepare("SELECT * FROM participants WHERE {$where} ORDER BY full_name ASC LIMIT 20");
        $stmt->execute($params);
        jsonResponse(['participants' => array_map(
            static fn(array $p): array => participantView($p, $isOrganizer),
            $stmt->fetchAll()
        )]);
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

    // ---- SCAN ATOMIQUE (le verrou FOR UPDATE empêche deux téléphones de valider le même billet) ----
    // QR code : { code } avec son jeton secret. Saisie manuelle : { participant_id }, après vérification du nom.
    if ($action === 'scan' && $method === 'POST') {
        $body = readJsonBody();
        $participantId = (int)($body['participant_id'] ?? 0);
        $rawCode = trim((string)($body['code'] ?? ''));
        if ($participantId <= 0 && $rawCode === '') {
            jsonResponse(['error' => 'QR code requis.'], 400);
        }

        $ticketCode = '';
        $qrToken = '';
        if (str_starts_with($rawCode, '{')) {
            $parsed = json_decode($rawCode, true);
            if (is_array($parsed) && is_scalar($parsed['id'] ?? null) && is_scalar($parsed['token'] ?? null)) {
                $ticketCode = trim((string)$parsed['id']);
                $qrToken = trim((string)$parsed['token']);
            }
        }

        $now = date('Y-m-d H:i:s');
        $pdo->beginTransaction();
        $participant = false;
        if ($participantId > 0) {
            $stmt = $pdo->prepare('SELECT * FROM participants WHERE id = :id FOR UPDATE');
            $stmt->execute([':id' => $participantId]);
            $participant = $stmt->fetch();
        } elseif ($ticketCode !== '' && $qrToken !== '') {
            // Un QR code sans jeton valide est refusé : un simple numéro de billet se devine
            $stmt = $pdo->prepare('SELECT * FROM participants WHERE ticket_code = :c AND qr_token = :t FOR UPDATE');
            $stmt->execute([':c' => $ticketCode, ':t' => $qrToken]);
            $participant = $stmt->fetch();
        }

        if (!$participant) {
            $status = 'UNKNOWN';
            $label = 'BILLET INVALIDE';
            $message = 'Billet invalide ou introuvable.';
            logScan($pdo, null, $ticketCode !== '' ? $ticketCode : 'QR inconnu', 'INCONNU', $message, $agentName, $now);
        } elseif ($participant['checkin_status'] === 'SCANNÉ') {
            $status = 'ALREADY_SCANNED';
            $label = 'ALERTE DOUBLE SCAN';
            $prevAt = $participant['scanned_at'] ? date('d/m/Y à H:i:s', strtotime((string)$participant['scanned_at'])) : 'précédemment';
            $message = "Déjà scanné le {$prevAt} par " . ($participant['scanned_by'] ?: 'inconnu') . '.';
            logScan($pdo, $participant, '', 'DOUBLE_SCAN', $message, $agentName, $now);
        } elseif ($participant['payment_status'] !== 'PAYÉ') {
            $status = 'UNPAID';
            $label = 'PAIEMENT EN ATTENTE';
            $message = $isOrganizer ? 'Encaissez le paiement pour valider l’entrée.' : 'Orientez l’invité vers un organisateur.';
            logScan($pdo, $participant, '', 'NON_PAYÉ', 'Paiement en attente : entrée refusée.', $agentName, $now);
        } else {
            $upd = $pdo->prepare(
                "UPDATE participants SET checkin_status = 'SCANNÉ', scanned_at = :dt, scanned_by = :a WHERE id = :id"
            );
            $upd->execute([':dt' => $now, ':a' => $agentName, ':id' => $participant['id']]);
            $participant['checkin_status'] = 'SCANNÉ';
            $participant['scanned_at'] = $now;
            $participant['scanned_by'] = $agentName;
            $status = 'VALID';
            $label = 'BILLET VALIDÉ';
            $message = 'Bienvenue !';
            logScan($pdo, $participant, '', 'VALIDÉ', "Billet {$participant['ticket_code']} validé" . ($participantId > 0 ? ' (saisie manuelle)' : ''), $agentName, $now);
        }
        $pdo->commit();

        jsonResponse([
            'status' => $status,
            'label' => $label,
            'message' => $message,
            'participant' => $participant ? participantView($participant, $isOrganizer) : null,
        ]);
    }

    // ---- Export CSV ----
    if ($action === 'participants/export' && $method === 'GET') {
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="gala31-participants.csv"');
        $out = fopen('php://output', 'w');
        fwrite($out, "\xEF\xBB\xBF"); // BOM UTF-8 pour Excel
        fputcsv($out, ['ID Billet', 'Nom complet', 'Telephone', 'Email', 'Places', 'Table', 'Montant FCFA', 'Statut paiement', 'Mode paiement', 'Statut entree', 'Scanne le', 'Agent', 'Encaisse le', 'Encaisse par'], ';', '"', '');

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
                csvSafeCell($r['paid_at']),
                csvSafeCell($r['paid_by']),
            ], ';', '"', '');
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
                    amount_fcfa, payment_status, payment_method, paid_at, paid_by
                ) VALUES (
                    :code, :token, :name, :phone, :email, :seats, :tbl,
                    :amount, :ps, :pm, :paidat, :paidby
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
                ':paidat' => $paymentStatus === 'PAYÉ' ? date('Y-m-d H:i:s') : null,
                ':paidby' => $paymentStatus === 'PAYÉ' ? $agentName : null,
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
