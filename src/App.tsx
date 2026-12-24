import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  LayoutDashboard,
  Ticket,
  ScanLine,
  Settings,
  Lock,
  Plus,
} from 'lucide-react';
import type {
  AuthStatus,
  DashboardStats,
  HostingerFileSummary,
  Participant,
  PaymentMethod,
  PaymentStatus,
  ScanApiResponse,
} from './types';
import { DashboardView } from './components/DashboardView';
import { ParticipantsView } from './components/ParticipantsView';
import { ScannerView } from './components/ScannerView';
import { SettingsView } from './components/SettingsView';
import { TicketModal } from './components/TicketModal';
import { EmergencyPrintSheet } from './components/EmergencyPrintSheet';
import { parseCsvParticipants } from './utils/ticketExport';

type AppTab = 'dashboard' | 'tickets' | 'scanner' | 'settings';

export default function App() {
  // Bearer token held strictly in memory (never stored in localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    configured: true,
    authenticated: false,
    agentName: 'ENTREE-1',
    eventName: 'Dîner Gala du 31 Décembre',
    eventVenue: 'Salle des Fêtes Communautaire',
    eventDateLabel: '31 Décembre 2026 · 19h30',
    ticketPriceFcfa: 10000,
    envPinActive: false,
  });
  const [booting, setBooting] = useState(true);
  const [agentName, setAgentName] = useState('ENTREE-1');

  // Auth form state
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Navigation & data state
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [loadingStats, setLoadingStats] = useState(false);
  const [search, setSearch] = useState('');
  const [filterPayment, setFilterPayment] = useState('');
  const [filterCheckin, setFilterCheckin] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<Participant | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const apiFetch = useCallback(
    async <T,>(url: string, init: RequestInit = {}, overrideToken?: string | null): Promise<T> => {
      const headers = new Headers(init.headers);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const activeToken = overrideToken !== undefined ? overrideToken : token;
      if (activeToken) {
        headers.set('Authorization', `Bearer ${activeToken}`);
      }
      const res = await fetch(url, { ...init, headers });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && url !== '/api/auth/login' && url !== '/api/auth/status') {
        setToken(null);
        setAuthStatus((prev) => ({ ...prev, authenticated: false }));
      }
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || 'Une erreur est survenue.');
      }
      return data as T;
    },
    [token]
  );

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((data: AuthStatus) => {
        if (!active) return;
        setAuthStatus(data);
        if (data.agentName) setAgentName(data.agentName);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshStats = useCallback(
    async (overrideToken?: string) => {
      setLoadingStats(true);
      try {
        const data = await apiFetch<DashboardStats>('/api/stats', {}, overrideToken);
        setStats(data);
      } catch {
        // Silent background refresh error
      } finally {
        setLoadingStats(false);
      }
    },
    [apiFetch]
  );

  const refreshParticipants = useCallback(
    async (overrideToken?: string) => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (filterPayment) qs.set('payment', filterPayment);
      if (filterCheckin) qs.set('checkin', filterCheckin);
      try {
        const data = await apiFetch<{ participants: Participant[] }>(
          `/api/participants?${qs.toString()}`,
          {},
          overrideToken
        );
        setParticipants(data.participants || []);
      } catch {
        // Keep current list on transient error
      }
    },
    [apiFetch, search, filterPayment, filterCheckin]
  );

  // Refresh participant list when authenticated or filters change
  useEffect(() => {
    if (!token) return;
    void refreshParticipants();
  }, [token, search, filterPayment, filterCheckin, refreshParticipants]);

  // Real-time KPI polling every 6 seconds while dashboard is visible
  useEffect(() => {
    if (!token) return;
    void refreshStats();
    const timer = window.setInterval(() => {
      void refreshStats();
    }, 6000);
    return () => window.clearInterval(timer);
  }, [token, refreshStats]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const pin = pinInput.trim();
    if (pin.length < 4) {
      setAuthError('Le code PIN doit contenir au moins 4 caractères.');
      return;
    }
    if (!authStatus.configured && pin !== pinConfirm.trim()) {
      setAuthError('Les deux codes PIN ne correspondent pas.');
      return;
    }
    setAuthBusy(true);
    try {
      const endpoint = authStatus.configured ? '/api/auth/login' : '/api/auth/setup';
      const data = await apiFetch<{ token: string; agentName: string }>(
        endpoint,
        {
          method: 'POST',
          body: JSON.stringify({ pin, agentName: agentName.trim() || 'ENTREE-1' }),
        },
        null
      );
      setToken(data.token);
      setAgentName(data.agentName);
      setAuthStatus((prev) => ({ ...prev, configured: true, authenticated: true }));
      setPinInput('');
      setPinConfirm('');
      await Promise.all([refreshStats(data.token), refreshParticipants(data.token)]);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Échec de connexion.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setToken(null);
    setStats(null);
    setParticipants([]);
    setAuthStatus((prev) => ({ ...prev, authenticated: false }));
  };

  const handleCreateParticipant = async (payload: {
    full_name: string;
    phone: string;
    email: string;
    seats: number;
    table_name: string;
    payment_status: PaymentStatus;
    payment_method: PaymentMethod;
    notes: string;
  }): Promise<Participant | null> => {
    const res = await apiFetch<{ participant: Participant }>('/api/participants', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    notify(`Billet ${res.participant.ticket_code} généré.`);
    await Promise.all([refreshParticipants(), refreshStats()]);
    return res.participant;
  };

  const handleMarkPaid = async (participant: Participant) => {
    await apiFetch(`/api/participants/${participant.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ payment_status: 'PAYÉ' }),
    });
    notify(`Paiement validé pour ${participant.full_name}.`);
    await Promise.all([refreshParticipants(), refreshStats()]);
  };

  const handleDeleteParticipant = async (id: number) => {
    await apiFetch(`/api/participants/${id}`, { method: 'DELETE' });
    notify('Participant supprimé.');
    await Promise.all([refreshParticipants(), refreshStats()]);
  };

  const handleImportRows = async (rows: ReturnType<typeof parseCsvParticipants>) => {
    const res = await apiFetch<{ imported: number }>('/api/participants/import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
    notify(`${res.imported} participant(s) importé(s) avec QR codes.`);
    await Promise.all([refreshParticipants(), refreshStats()]);
  };

  const handleExportCsv = async () => {
    if (!token) return;
    const res = await fetch('/api/participants/export', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      notify('Échec de l’export CSV.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gala31-participants.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('Liste CSV exportée.');
  };

  const handleScanCode = async (code: string): Promise<ScanApiResponse> => {
    const result = await apiFetch<ScanApiResponse>('/api/scan', {
      method: 'POST',
      body: JSON.stringify({ code, agentName }),
    });
    void Promise.all([refreshStats(), refreshParticipants()]);
    return result;
  };

  const handleReset = async (mode: 'scans' | 'demo' | 'all') => {
    const res = await apiFetch<{ ok: boolean; message: string }>('/api/reset', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
    notify(res.message);
    await Promise.all([refreshStats(), refreshParticipants()]);
  };

  const fetchHostingerFiles = useCallback(async (): Promise<HostingerFileSummary[]> => {
    const res = await apiFetch<{ files: HostingerFileSummary[] }>('/api/hostinger/files');
    return res.files || [];
  }, [apiFetch]);

  const fetchHostingerFileContent = useCallback(
    async (name: string): Promise<string> => {
      const res = await apiFetch<{ content: string }>(
        `/api/hostinger/file/${encodeURIComponent(name)}`
      );
      return res.content || '';
    },
    [apiFetch]
  );

  const handleDownloadHostingerZip = async () => {
    if (!token) return;
    const res = await fetch('/api/hostinger/zip', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      notify('Échec du téléchargement de l’archive ZIP.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gala31-hostinger-php-mysql.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const eventMeta = {
    eventName: authStatus.eventName,
    eventVenue: authStatus.eventVenue,
    eventDateLabel: authStatus.eventDateLabel,
    ticketPriceFcfa: authStatus.ticketPriceFcfa,
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-[#060B18] flex items-center justify-center">
        <p className="font-display text-2xl text-[#D4AF37]">Chargement…</p>
      </div>
    );
  }

  // Volunteer PIN login / first-run setup screen
  if (!token || !authStatus.authenticated) {
    return (
      <div className="min-h-screen bg-[#060B18] relative flex items-center justify-center p-4 overflow-hidden">
        <img
          src="/src/assets/images/gala_hall_backdrop_1798136028729.jpg"
          alt="Salle illuminée pour le Dîner Gala"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#060B18]/70 via-[#060B18]/80 to-[#060B18]" />

        <div className="relative w-full max-w-md rounded-2xl bg-[#0D1528]/95 backdrop-blur-md border border-[#D4AF37]/30 p-7 sm:p-9 shadow-2xl">
          <div className="flex items-center gap-2.5 text-[#D4AF37] text-xs font-medium mb-4">
            <Lock className="w-4 h-4" />
            <span>Accès bénévoles sécurisé</span>
          </div>

          <h1 className="font-display text-4xl font-semibold text-[#F8F5EC] leading-tight">
            {authStatus.eventName}
          </h1>
          <p className="text-sm text-[#9BA8C2] mt-2 leading-relaxed">
            {authStatus.configured
              ? 'Entrez le code PIN bénévole et identifiez votre poste pour accéder à la billetterie et au scanner.'
              : 'Premier lancement : choisissez un code PIN (4 caractères minimum) pour protéger l’accès de l’équipe d’accueil.'}
          </p>

          {authError && (
            <p className="mt-4 text-sm text-red-400" role="alert">
              {authError}
            </p>
          )}

          <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
            <label className="block text-xs text-[#9BA8C2]">
              Nom du poste de scan
              <input
                type="text"
                required
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                placeholder="Ex. ENTREE-1"
                className="mt-1.5 w-full min-h-[46px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm font-mono text-[#F8F5EC] focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="block text-xs text-[#9BA8C2]">
              {authStatus.configured ? 'Code PIN' : 'Nouveau code PIN'}
              <input
                type="password"
                required
                minLength={4}
                maxLength={32}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="••••••"
                autoComplete={authStatus.configured ? 'current-password' : 'new-password'}
                className="mt-1.5 w-full min-h-[46px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm font-mono tracking-widest text-[#F8F5EC] focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            {!authStatus.configured && (
              <label className="block text-xs text-[#9BA8C2]">
                Confirmer le code PIN
                <input
                  type="password"
                  required
                  minLength={4}
                  maxLength={32}
                  value={pinConfirm}
                  onChange={(e) => setPinConfirm(e.target.value)}
                  placeholder="••••••"
                  autoComplete="new-password"
                  className="mt-1.5 w-full min-h-[46px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm font-mono tracking-widest text-[#F8F5EC] focus:outline-none focus:border-[#D4AF37]"
                />
              </label>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full min-h-[48px] mt-2 rounded-lg bg-[#D4AF37] text-[#060B18] text-sm font-semibold hover:bg-[#E5C454] transition-colors disabled:opacity-50"
            >
              {authBusy
                ? 'Vérification…'
                : authStatus.configured
                  ? 'Ouvrir la billetterie'
                  : 'Créer le code PIN et démarrer'}
            </button>
          </form>

          <p className="text-xs text-[#7E8CA8] mt-6 text-center">
            {authStatus.eventDateLabel} · Tarif unique 10 000 FCFA / place
          </p>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AppTab; label: string; shortLabel: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', icon: LayoutDashboard },
    { id: 'tickets', label: 'Participants', shortLabel: 'Billets', icon: Ticket },
    { id: 'scanner', label: 'Scanner QR', shortLabel: 'Scanner', icon: ScanLine },
    { id: 'settings', label: 'Paramètres', shortLabel: 'Outils', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#060B18] text-[#F8F5EC]">
      {/* Strict 3-zone Top Bar Contract (desktop) & compact mobile top bar */}
      <header className="no-print sticky top-0 z-30 h-14 md:h-16 bg-[#060B18]/92 backdrop-blur-md border-b border-white/8">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="font-display text-2xl font-semibold text-[#D4AF37] whitespace-nowrap shrink-0"
          >
            Gala du 31
          </button>

          {/* Zone 2: 4 clean single-line nav links */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Navigation principale">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? 'border-[#D4AF37] text-[#F8F5EC]'
                      : 'border-transparent text-[#9BA8C2] hover:text-[#F8F5EC]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('tickets');
                setShowAddForm(true);
              }}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#D4AF37] text-[#060B18] text-xs font-semibold hover:bg-[#E5C454] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Nouveau billet
            </button>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="no-print max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12">
        {activeTab === 'dashboard' && (
          <DashboardView
            stats={stats}
            loading={loadingStats}
            onRefresh={() => void refreshStats()}
            onGoToScanner={() => setActiveTab('scanner')}
            onGoToTickets={() => setActiveTab('tickets')}
            eventMeta={eventMeta}
          />
        )}

        {activeTab === 'tickets' && (
          <ParticipantsView
            participants={participants}
            search={search}
            filterPayment={filterPayment}
            filterCheckin={filterCheckin}
            ticketPriceFcfa={eventMeta.ticketPriceFcfa}
            showAddForm={showAddForm}
            onToggleAddForm={setShowAddForm}
            onSearchChange={setSearch}
            onFilterPaymentChange={setFilterPayment}
            onFilterCheckinChange={setFilterCheckin}
            onCreateParticipant={handleCreateParticipant}
            onMarkPaid={handleMarkPaid}
            onDeleteParticipant={handleDeleteParticipant}
            onImportRows={handleImportRows}
            onExportCsv={handleExportCsv}
            onViewTicket={setSelectedTicket}
            onNotify={notify}
          />
        )}

        {activeTab === 'scanner' && (
          <ScannerView agentName={agentName} onScanCode={handleScanCode} />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            agentName={agentName}
            onAgentNameChange={setAgentName}
            participants={participants}
            onReset={handleReset}
            onLogout={handleLogout}
            fetchHostingerFiles={fetchHostingerFiles}
            fetchHostingerFileContent={fetchHostingerFileContent}
            onDownloadHostingerZip={handleDownloadHostingerZip}
            onNotify={notify}
          />
        )}
      </main>

      {/* Mobile bottom tab bar (thumb-friendly, total sticky <= 15% viewport height) */}
      <nav
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 pb-safe bg-[#0D1528]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-4 items-center"
        aria-label="Navigation mobile"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                active ? 'text-[#D4AF37]' : 'text-[#9BA8C2]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Digital ticket modal */}
      {selectedTicket && (
        <TicketModal
          participant={selectedTicket}
          eventMeta={eventMeta}
          onClose={() => setSelectedTicket(null)}
          onNotify={notify}
        />
      )}

      {/* Subtle toast feedback */}
      {toast && (
        <div
          className="no-print fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 max-w-sm rounded-lg bg-[#131E36] border border-[#D4AF37]/40 px-4 py-3 text-sm text-[#F8F5EC] shadow-xl"
          role="status"
        >
          {toast}
        </div>
      )}

      {/* Emergency alphabetical printable sheet */}
      <EmergencyPrintSheet
        participants={participants}
        eventName={eventMeta.eventName}
        eventDateLabel={eventMeta.eventDateLabel}
        eventVenue={eventMeta.eventVenue}
      />
    </div>
  );
}
