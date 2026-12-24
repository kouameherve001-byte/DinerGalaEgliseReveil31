import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import JSZip from 'jszip';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const EVENT_NAME = 'Dîner Gala du 31 Décembre';
const EVENT_VENUE = 'Salle des Fêtes Communautaire';
const EVENT_DATE_LABEL = '31 Décembre 2026 · 19h30';
const TICKET_PRICE_FCFA = 10000;
const TICKET_PREFIX = 'GALA31';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 heures

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'gala-store.json');
const HOSTINGER_DIR = path.resolve(__dirname, 'hostinger');

interface ParticipantRecord {
  id: number;
  ticket_code: string;
  qr_token: string;
  full_name: string;
  phone: string;
  email: string | null;
  seats: number;
  table_name: string | null;
  amount_fcfa: number;
  payment_status: 'PAYÉ' | 'EN ATTENTE';
  payment_method: 'Espèces' | 'Mobile Money' | 'Virement';
  checkin_status: 'NON SCANNÉ' | 'SCANNÉ';
  scanned_at: string | null;
  scanned_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface ScanLogRecord {
  id: number;
  participant_id: number | null;
  ticket_code: string | null;
  guest_name: string | null;
  result: 'VALIDÉ' | 'DOUBLE_SCAN' | 'NON_PAYÉ' | 'INCONNU';
  message: string;
  agent_name: string;
  scanned_at: string;
}

interface StoreData {
  nextParticipantId: number;
  nextLogId: number;
  nextTicketSeq: number;
  adminPinHash: string | null;
  participants: ParticipantRecord[];
  scanLogs: ScanLogRecord[];
}

interface SessionRecord {
  tokenHash: string;
  agentName: string;
  expiresAt: number;
}

const sessions = new Map<string, SessionRecord>();

// Simple async mutex simulating MySQLInnoDB SELECT ... FOR UPDATE transactions
let txQueue: Promise<unknown> = Promise.resolve();
function withTransaction<T>(fn: () => Promise<T> | T): Promise<T> {
  const next = txQueue.then(fn, fn);
  txQueue = next.catch(() => {});
  return next;
}

function createDemoParticipants(): { participants: ParticipantRecord[]; scanLogs: ScanLogRecord[]; nextParticipantId: number; nextLogId: number; nextTicketSeq: number } {
  const baseTime = '2026-12-28 10:00:00';
  const scannedTime = '2026-12-31 19:42:15';
  const participants: ParticipantRecord[] = [
    {
      id: 1,
      ticket_code: 'GALA31-0001',
      qr_token: 'a4f9c2e17b08d341',
      full_name: 'Kouassi Emmanuel',
      phone: '+225 07 48 12 90 11',
      email: 'emmanuel.kouassi@exemple.org',
      seats: 2,
      table_name: 'Table Grâce',
      amount_fcfa: 20000,
      payment_status: 'PAYÉ',
      payment_method: 'Mobile Money',
      checkin_status: 'SCANNÉ',
      scanned_at: scannedTime,
      scanned_by: 'ENTREE-1',
      notes: 'Couple chorale',
      created_at: baseTime,
      updated_at: scannedTime,
    },
    {
      id: 2,
      ticket_code: 'GALA31-0002',
      qr_token: 'b71d0e5a93c4f218',
      full_name: 'Amina Diallo',
      phone: '+225 05 64 33 18 22',
      email: 'amina.diallo@exemple.org',
      seats: 1,
      table_name: 'Table Lumière',
      amount_fcfa: 10000,
      payment_status: 'PAYÉ',
      payment_method: 'Espèces',
      checkin_status: 'NON SCANNÉ',
      scanned_at: null,
      scanned_by: null,
      notes: 'Arrivée prévue 20h15',
      created_at: baseTime,
      updated_at: baseTime,
    },
    {
      id: 3,
      ticket_code: 'GALA31-0003',
      qr_token: 'c902a8f41e6b7d53',
      full_name: "Jean-Baptiste N'Guessan",
      phone: '+225 01 52 77 44 09',
      email: 'jb.nguessan@exemple.org',
      seats: 1,
      table_name: 'Table Paix',
      amount_fcfa: 10000,
      payment_status: 'EN ATTENTE',
      payment_method: 'Espèces',
      checkin_status: 'NON SCANNÉ',
      scanned_at: null,
      scanned_by: null,
      notes: "À régler à l'accueil",
      created_at: baseTime,
      updated_at: baseTime,
    },
    {
      id: 4,
      ticket_code: 'GALA31-0004',
      qr_token: 'd3e71b9c05a28f64',
      full_name: 'Marie-Claire Tchoua',
      phone: '+225 07 89 01 55 34',
      email: 'mc.tchoua@exemple.org',
      seats: 2,
      table_name: 'Table Grâce',
      amount_fcfa: 20000,
      payment_status: 'PAYÉ',
      payment_method: 'Virement',
      checkin_status: 'NON SCANNÉ',
      scanned_at: null,
      scanned_by: null,
      notes: 'Virement confirmé',
      created_at: baseTime,
      updated_at: baseTime,
    },
    {
      id: 5,
      ticket_code: 'GALA31-0005',
      qr_token: 'e58c4d2a19f03b76',
      full_name: 'Patrick Mbarga',
      phone: '+225 05 19 68 42 70',
      email: null,
      seats: 1,
      table_name: 'Table Espérance',
      amount_fcfa: 10000,
      payment_status: 'PAYÉ',
      payment_method: 'Mobile Money',
      checkin_status: 'NON SCANNÉ',
      scanned_at: null,
      scanned_by: null,
      notes: 'Accueil protocole',
      created_at: baseTime,
      updated_at: baseTime,
    },
  ];

  const scanLogs: ScanLogRecord[] = [
    {
      id: 1,
      participant_id: 1,
      ticket_code: 'GALA31-0001',
      guest_name: 'Kouassi Emmanuel',
      result: 'VALIDÉ',
      message: 'Bienvenue Kouassi Emmanuel — Billet GALA31-0001 validé (2 places)',
      agent_name: 'ENTREE-1',
      scanned_at: scannedTime,
    },
  ];

  return {
    participants,
    scanLogs,
    nextParticipantId: 6,
    nextLogId: 2,
    nextTicketSeq: 6,
  };
}

function loadStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(STORE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as StoreData;
      if (Array.isArray(parsed.participants) && Array.isArray(parsed.scanLogs)) {
        return parsed;
      }
    } catch {
      // fallback below
    }
  }
  const demo = createDemoParticipants();
  const initial: StoreData = {
    ...demo,
    adminPinHash: null,
  };
  saveStore(initial);
  return initial;
}

function saveStore(data: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = STORE_PATH + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

let store: StoreData = loadStore();

function nowSql(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatFcfa(amount: number): string {
  return new Intl.NumberFormat('fr-FR').format(amount) + ' FCFA';
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPinHash(pin: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(pin, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function verifyPlainSecret(input: string, envSecret: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(envSecret).digest();
  return crypto.timingSafeEqual(a, b);
}

function getEnvPin(): string {
  return (process.env.GALA_ADMIN_PIN || '').trim();
}

function isPinConfigured(): boolean {
  return getEnvPin().length > 0 || Boolean(store.adminPinHash);
}

function sanitizeAgentName(value: unknown): string {
  const str = String(value ?? '').trim();
  const clean = str.replace(/[^\p{L}\p{N}\s\-_]/gu, '').trim();
  return (clean || 'ENTREE-1').slice(0, 60);
}

function extractBearer(req: express.Request): string | null {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+([a-f0-9]{64})$/i);
  return match ? match[1].toLowerCase() : null;
}

function createSessionToken(agentName: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  // Purge expired sessions
  const now = Date.now();
  for (const [k, v] of sessions.entries()) {
    if (v.expiresAt < now) sessions.delete(k);
  }
  sessions.set(tokenHash, {
    tokenHash,
    agentName: sanitizeAgentName(agentName),
    expiresAt: now + SESSION_TTL_MS,
  });
  return token;
}

function getActiveSession(req: express.Request): SessionRecord | null {
  const token = extractBearer(req);
  if (!token) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const sess = sessions.get(tokenHash);
  if (!sess || sess.expiresAt < Date.now()) {
    if (sess) sessions.delete(tokenHash);
    return null;
  }
  return sess;
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const sess = getActiveSession(req);
  if (!sess) {
    res.status(401).json({ error: 'Session expirée ou authentification requise.' });
    return;
  }
  (req as express.Request & { session?: SessionRecord }).session = sess;
  next();
}

function formatTicketCode(seq: number): string {
  return `${TICKET_PREFIX}-${String(seq).padStart(4, '0')}`;
}

function csvSafeCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

const HOSTINGER_FILES: Array<{ name: string; description: string }> = [
  { name: 'schema.sql', description: 'Tables MySQL InnoDB + 5 participants de démo' },
  { name: 'config.php', description: 'Identifiants MySQL hPanel et constantes' },
  { name: 'api.php', description: 'API REST PHP 8+ avec transactions FOR UPDATE' },
  { name: '.htaccess', description: 'Force HTTPS et protège config.php / schema.sql' },
  { name: 'index.html', description: 'Interface autonome prête pour public_html' },
  { name: 'styles.css', description: 'Mise en forme de l’interface' },
  { name: 'html5-qrcode.min.js', description: 'Lecteur de QR codes (caméra)' },
  { name: 'qrcode.min.js', description: 'Générateur des QR codes des billets' },
  { name: 'README_HOSTINGER.md', description: 'Guide de déploiement en 5 étapes' },
];

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ---- Auth routes ----
app.get('/api/auth/status', (req, res) => {
  const sess = getActiveSession(req);
  res.json({
    configured: isPinConfigured(),
    authenticated: Boolean(sess),
    agentName: sess ? sess.agentName : 'ENTREE-1',
    eventName: EVENT_NAME,
    eventVenue: EVENT_VENUE,
    eventDateLabel: EVENT_DATE_LABEL,
    ticketPriceFcfa: TICKET_PRICE_FCFA,
    envPinActive: getEnvPin().length > 0,
  });
});

app.post('/api/auth/setup', async (req, res) => {
  try {
    const result = await withTransaction(() => {
      if (isPinConfigured()) {
        return { error: 'Le code PIN est déjà configuré.', status: 409 as const };
      }
      const pin = String(req.body?.pin ?? '').trim();
      const agentName = sanitizeAgentName(req.body?.agentName);
      if (pin.length < 4 || pin.length > 32) {
        return { error: 'Le code PIN doit contenir entre 4 et 32 caractères.', status: 400 as const };
      }
      store.adminPinHash = hashPin(pin);
      saveStore(store);
      const token = createSessionToken(agentName);
      return { token, agentName, status: 201 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(result.status).json({ token: result.token, agentName: result.agentName });
  } catch {
    res.status(500).json({ error: 'Impossible de configurer le code PIN.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const envPin = getEnvPin();
  if (!isPinConfigured()) {
    res.status(409).json({ error: 'Veuillez d’abord configurer le code PIN initial.' });
    return;
  }
  const pin = String(req.body?.pin ?? '').trim();
  const agentName = sanitizeAgentName(req.body?.agentName);

  const valid = envPin.length > 0
    ? verifyPlainSecret(pin, envPin)
    : store.adminPinHash
      ? verifyPinHash(pin, store.adminPinHash)
      : false;

  if (!valid) {
    await new Promise((r) => setTimeout(r, 250));
    res.status(401).json({ error: 'Code PIN incorrect.' });
    return;
  }

  const token = createSessionToken(agentName);
  res.json({ token, agentName });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearer(req);
  if (token) {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    sessions.delete(tokenHash);
  }
  res.json({ ok: true });
});

// ---- Protected dashboard stats ----
app.get('/api/stats', requireAuth, (_req, res) => {
  const totalTickets = store.participants.length;
  const totalSeats = store.participants.reduce((acc, p) => acc + p.seats, 0);
  const paidList = store.participants.filter((p) => p.payment_status === 'PAYÉ');
  const paidTickets = paidList.length;
  const pendingTickets = totalTickets - paidTickets;
  const totalRevenueFcfa = paidList.reduce((acc, p) => acc + p.amount_fcfa, 0);
  const pendingRevenueFcfa = store.participants
    .filter((p) => p.payment_status === 'EN ATTENTE')
    .reduce((acc, p) => acc + p.amount_fcfa, 0);
  const checkedList = store.participants.filter((p) => p.checkin_status === 'SCANNÉ');
  const checkedInTickets = checkedList.length;
  const checkedInSeats = checkedList.reduce((acc, p) => acc + p.seats, 0);
  const attendanceRate = paidTickets > 0 ? Math.round((checkedInTickets / paidTickets) * 1000) / 10 : 0;

  const recentLogs = [...store.scanLogs]
    .sort((a, b) => b.id - a.id)
    .slice(0, 25);

  res.json({
    totalTickets,
    totalSeats,
    paidTickets,
    pendingTickets,
    totalRevenueFcfa,
    pendingRevenueFcfa,
    checkedInTickets,
    checkedInSeats,
    attendanceRate,
    recentLogs,
    serverTime: nowSql(),
  });
});

// ---- Protected participants CRUD ----
app.get('/api/participants', requireAuth, (req, res) => {
  const search = String(req.query.search || '').trim().toLowerCase();
  const payment = String(req.query.payment || '').trim();
  const checkin = String(req.query.checkin || '').trim();

  const filtered = store.participants
    .filter((p) => {
      if (payment === 'PAYÉ' || payment === 'EN ATTENTE') {
        if (p.payment_status !== payment) return false;
      }
      if (checkin === 'SCANNÉ' || checkin === 'NON SCANNÉ') {
        if (p.checkin_status !== checkin) return false;
      }
      if (search) {
        const hay = `${p.full_name} ${p.phone} ${p.ticket_code} ${p.table_name || ''} ${p.email || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => b.id - a.id);

  res.json({ participants: filtered });
});

app.post('/api/participants', requireAuth, async (req, res) => {
  const fullName = String(req.body?.full_name ?? '').trim();
  const phone = String(req.body?.phone ?? '').trim();
  const emailRaw = String(req.body?.email ?? '').trim();
  const email = emailRaw || null;
  const seats = Math.max(1, Math.min(20, Math.floor(Number(req.body?.seats ?? 1) || 1)));
  const tableName = String(req.body?.table_name ?? '').trim() || null;
  const paymentStatus: 'PAYÉ' | 'EN ATTENTE' = req.body?.payment_status === 'PAYÉ' ? 'PAYÉ' : 'EN ATTENTE';
  const rawMethod = String(req.body?.payment_method ?? 'Espèces');
  const paymentMethod: 'Espèces' | 'Mobile Money' | 'Virement' =
    rawMethod === 'Mobile Money' || rawMethod === 'Virement' ? rawMethod : 'Espèces';
  const notes = String(req.body?.notes ?? '').trim() || null;

  if (!fullName || !phone) {
    res.status(400).json({ error: 'Le nom complet et le numéro de téléphone sont obligatoires.' });
    return;
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Adresse e-mail invalide.' });
    return;
  }

  const created = await withTransaction(() => {
    const ts = nowSql();
    const record: ParticipantRecord = {
      id: store.nextParticipantId++,
      ticket_code: formatTicketCode(store.nextTicketSeq++),
      qr_token: crypto.randomBytes(8).toString('hex'),
      full_name: fullName.slice(0, 160),
      phone: phone.slice(0, 40),
      email: email ? email.slice(0, 160) : null,
      seats,
      table_name: tableName ? tableName.slice(0, 60) : null,
      amount_fcfa: seats * TICKET_PRICE_FCFA,
      payment_status: paymentStatus,
      payment_method: paymentMethod,
      checkin_status: 'NON SCANNÉ',
      scanned_at: null,
      scanned_by: null,
      notes: notes ? notes.slice(0, 255) : null,
      created_at: ts,
      updated_at: ts,
    };
    store.participants.push(record);
    saveStore(store);
    return record;
  });

  res.status(201).json({ participant: created });
});

app.patch('/api/participants/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant participant invalide.' });
    return;
  }

  const updated = await withTransaction(() => {
    const p = store.participants.find((item) => item.id === id);
    if (!p) return null;

    if (req.body?.payment_status === 'PAYÉ' || req.body?.payment_status === 'EN ATTENTE') {
      p.payment_status = req.body.payment_status;
    }
    if (
      req.body?.payment_method === 'Espèces' ||
      req.body?.payment_method === 'Mobile Money' ||
      req.body?.payment_method === 'Virement'
    ) {
      p.payment_method = req.body.payment_method;
    }
    if (typeof req.body?.table_name === 'string') {
      p.table_name = req.body.table_name.trim().slice(0, 60) || null;
    }
    if (typeof req.body?.notes === 'string') {
      p.notes = req.body.notes.trim().slice(0, 255) || null;
    }
    p.updated_at = nowSql();
    saveStore(store);
    return p;
  });

  if (!updated) {
    res.status(404).json({ error: 'Participant introuvable.' });
    return;
  }
  res.json({ participant: updated });
});

app.delete('/api/participants/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }

  const removed = await withTransaction(() => {
    const idx = store.participants.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    store.participants.splice(idx, 1);
    saveStore(store);
    return true;
  });

  if (!removed) {
    res.status(404).json({ error: 'Participant introuvable.' });
    return;
  }
  res.json({ ok: true });
});

// ---- Atomic QR scan endpoint ----
app.post('/api/scan', requireAuth, async (req, res) => {
  const sess = (req as express.Request & { session?: SessionRecord }).session;
  const rawCode = String(req.body?.code ?? '').trim();
  const agentName = sanitizeAgentName(req.body?.agentName ?? sess?.agentName ?? 'ENTREE-1');

  if (!rawCode) {
    res.status(400).json({ error: 'Veuillez scanner un QR code ou saisir un ID billet / téléphone.' });
    return;
  }

  const outcome = await withTransaction(() => {
    let parsedCode = '';
    let parsedToken = '';

    if (rawCode.startsWith('{')) {
      try {
        const obj = JSON.parse(rawCode) as Record<string, unknown>;
        parsedCode = String(obj.id ?? '').trim();
        parsedToken = String(obj.token ?? '').trim();
      } catch {
        // fallback to raw lookup
      }
    } else if (rawCode.includes('|')) {
      const parts = rawCode.split('|');
      parsedCode = String(parts[0] ?? '').trim();
      parsedToken = String(parts[1] ?? '').trim();
    }

    const upperRaw = rawCode.toUpperCase();
    const digitsOnly = rawCode.replace(/\D+/g, '');

    let participant: ParticipantRecord | undefined;
    if (parsedCode && parsedToken) {
      participant = store.participants.find(
        (p) => p.ticket_code.toUpperCase() === parsedCode.toUpperCase() && p.qr_token === parsedToken
      );
    } else {
      participant = store.participants.find((p) => {
        if (p.ticket_code.toUpperCase() === upperRaw) return true;
        if (p.qr_token === rawCode) return true;
        if (digitsOnly.length >= 6) {
          const pDigits = p.phone.replace(/\D+/g, '');
          if (pDigits.endsWith(digitsOnly) || digitsOnly.endsWith(pDigits)) return true;
        }
        return false;
      });
    }

    const ts = nowSql();

    if (!participant) {
      const message = 'Billet invalide ou introuvable.';
      store.scanLogs.push({
        id: store.nextLogId++,
        participant_id: null,
        ticket_code: rawCode.slice(0, 64),
        guest_name: null,
        result: 'INCONNU',
        message,
        agent_name: agentName,
        scanned_at: ts,
      });
      saveStore(store);
      return {
        status: 'UNKNOWN' as const,
        label: 'BILLET INVALIDE',
        message,
        scannedAt: ts,
        agentName,
      };
    }

    if (participant.payment_status !== 'PAYÉ') {
      const message = `Paiement en attente — ${formatFcfa(participant.amount_fcfa)} à régler.`;
      store.scanLogs.push({
        id: store.nextLogId++,
        participant_id: participant.id,
        ticket_code: participant.ticket_code,
        guest_name: participant.full_name,
        result: 'NON_PAYÉ',
        message,
        agent_name: agentName,
        scanned_at: ts,
      });
      saveStore(store);
      return {
        status: 'UNPAID' as const,
        label: 'PAIEMENT EN ATTENTE',
        message,
        participant: { ...participant },
        scannedAt: ts,
        agentName,
      };
    }

    if (participant.checkin_status === 'SCANNÉ') {
      const prevAt = participant.scanned_at || 'précédemment';
      const prevBy = participant.scanned_by || 'inconnu';
      const message = `Déjà scanné le ${prevAt} par ${prevBy}.`;
      store.scanLogs.push({
        id: store.nextLogId++,
        participant_id: participant.id,
        ticket_code: participant.ticket_code,
        guest_name: participant.full_name,
        result: 'DOUBLE_SCAN',
        message,
        agent_name: agentName,
        scanned_at: ts,
      });
      saveStore(store);
      return {
        status: 'ALREADY_SCANNED' as const,
        label: 'ALERTE DOUBLE SCAN',
        message,
        participant: { ...participant },
        scannedAt: ts,
        agentName,
      };
    }

    // Atomic check-in transition
    participant.checkin_status = 'SCANNÉ';
    participant.scanned_at = ts;
    participant.scanned_by = agentName;
    participant.updated_at = ts;

    const seatsLabel = participant.seats > 1 ? ` (${participant.seats} places)` : '';
    const message = `Bienvenue ${participant.full_name} — Billet ${participant.ticket_code} validé${seatsLabel}`;

    store.scanLogs.push({
      id: store.nextLogId++,
      participant_id: participant.id,
      ticket_code: participant.ticket_code,
      guest_name: participant.full_name,
      result: 'VALIDÉ',
      message,
      agent_name: agentName,
      scanned_at: ts,
    });
    saveStore(store);

    return {
      status: 'VALID' as const,
      label: 'BILLET VALIDÉ',
      message,
      participant: { ...participant },
      scannedAt: ts,
      agentName,
    };
  });

  res.json(outcome);
});

// ---- CSV export & import ----
app.get('/api/participants/export', requireAuth, (_req, res) => {
  const header = [
    'ID Billet',
    'Nom complet',
    'Telephone',
    'Email',
    'Places',
    'Table',
    'Montant FCFA',
    'Statut paiement',
    'Mode paiement',
    'Statut entree',
    'Scanne le',
    'Agent',
  ].join(',');

  const sorted = [...store.participants].sort((a, b) => a.full_name.localeCompare(b.full_name, 'fr'));
  const lines = sorted.map((p) =>
    [
      csvSafeCell(p.ticket_code),
      csvSafeCell(p.full_name),
      csvSafeCell(p.phone),
      csvSafeCell(p.email),
      csvSafeCell(p.seats),
      csvSafeCell(p.table_name),
      csvSafeCell(p.amount_fcfa),
      csvSafeCell(p.payment_status),
      csvSafeCell(p.payment_method),
      csvSafeCell(p.checkin_status),
      csvSafeCell(p.scanned_at),
      csvSafeCell(p.scanned_by),
    ].join(',')
  );

  const csv = '\uFEFF' + [header, ...lines].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="gala31-participants.csv"');
  res.send(csv);
});

app.post('/api/participants/import', requireAuth, async (req, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    res.status(400).json({ error: 'Aucune ligne valide à importer.' });
    return;
  }

  const imported = await withTransaction(() => {
    let count = 0;
    const ts = nowSql();
    for (const raw of rows.slice(0, 500)) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const fullName = String(item.full_name ?? '').trim();
      const phone = String(item.phone ?? '').trim();
      if (!fullName || !phone) continue;
      const seats = Math.max(1, Math.min(20, Math.floor(Number(item.seats ?? 1) || 1)));
      const payRaw = String(item.payment_status ?? 'EN ATTENTE').trim().toUpperCase();
      const paymentStatus: 'PAYÉ' | 'EN ATTENTE' =
        payRaw === 'PAYÉ' || payRaw === 'PAYE' || payRaw === 'PAID' ? 'PAYÉ' : 'EN ATTENTE';
      const methRaw = String(item.payment_method ?? 'Espèces').trim();
      const paymentMethod: 'Espèces' | 'Mobile Money' | 'Virement' =
        methRaw === 'Mobile Money' || methRaw === 'Virement' ? methRaw : 'Espèces';
      const email = String(item.email ?? '').trim() || null;
      const tableName = String(item.table_name ?? '').trim() || null;

      store.participants.push({
        id: store.nextParticipantId++,
        ticket_code: formatTicketCode(store.nextTicketSeq++),
        qr_token: crypto.randomBytes(8).toString('hex'),
        full_name: fullName.slice(0, 160),
        phone: phone.slice(0, 40),
        email: email ? email.slice(0, 160) : null,
        seats,
        table_name: tableName ? tableName.slice(0, 60) : null,
        amount_fcfa: seats * TICKET_PRICE_FCFA,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        checkin_status: 'NON SCANNÉ',
        scanned_at: null,
        scanned_by: null,
        notes: null,
        created_at: ts,
        updated_at: ts,
      });
      count++;
    }
    saveStore(store);
    return count;
  });

  res.json({ imported });
});

// ---- Reset controls (before event day) ----
app.post('/api/reset', requireAuth, async (req, res) => {
  const mode = String(req.body?.mode ?? 'scans');

  const message = await withTransaction(() => {
    if (mode === 'demo') {
      const demo = createDemoParticipants();
      store.participants = demo.participants;
      store.scanLogs = demo.scanLogs;
      store.nextParticipantId = demo.nextParticipantId;
      store.nextLogId = demo.nextLogId;
      store.nextTicketSeq = demo.nextTicketSeq;
      saveStore(store);
      return 'Données de démonstration restaurées (5 participants).';
    }
    if (mode === 'all') {
      store.participants = [];
      store.scanLogs = [];
      store.nextParticipantId = 1;
      store.nextLogId = 1;
      store.nextTicketSeq = 1;
      saveStore(store);
      return 'Tous les billets et journaux de test ont été effacés.';
    }
    store.scanLogs = [];
    for (const p of store.participants) {
      p.checkin_status = 'NON SCANNÉ';
      p.scanned_at = null;
      p.scanned_by = null;
    }
    saveStore(store);
    return 'Tous les statuts de scan ont été réinitialisés.';
  });

  res.json({ ok: true, message });
});

// ---- Hostinger deliverables explorer & ZIP download ----
app.get('/api/hostinger/files', requireAuth, (_req, res) => {
  const files = HOSTINGER_FILES.map((item) => {
    const filePath = path.resolve(HOSTINGER_DIR, item.name);
    let sizeBytes = 0;
    if (filePath.startsWith(HOSTINGER_DIR + path.sep) && fs.existsSync(filePath)) {
      sizeBytes = fs.statSync(filePath).size;
    }
    return { ...item, sizeBytes };
  });
  res.json({ files });
});

app.get('/api/hostinger/file/:name', requireAuth, (req, res) => {
  const requested = String(req.params.name || '');
  const allowed = HOSTINGER_FILES.some((f) => f.name === requested);
  if (!allowed) {
    res.status(404).json({ error: 'Fichier Hostinger introuvable.' });
    return;
  }
  const resolved = path.resolve(HOSTINGER_DIR, requested);
  if (!resolved.startsWith(HOSTINGER_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Fichier introuvable sur le serveur.' });
    return;
  }
  res.json({ name: requested, content: fs.readFileSync(resolved, 'utf8') });
});

app.get('/api/hostinger/zip', requireAuth, async (_req, res) => {
  try {
    const zip = new JSZip();
    for (const item of HOSTINGER_FILES) {
      const resolved = path.resolve(HOSTINGER_DIR, item.name);
      if (resolved.startsWith(HOSTINGER_DIR + path.sep) && fs.existsSync(resolved)) {
        zip.file(item.name, fs.readFileSync(resolved, 'utf8'));
      }
    }
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="gala31-hostinger-php-mysql.zip"');
    res.send(buffer);
  } catch {
    res.status(500).json({ error: 'Impossible de générer l’archive ZIP.' });
  }
});

// ---- Mount Vite dev middleware or static dist ----
async function start(): Promise<void> {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gala du 31 server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
