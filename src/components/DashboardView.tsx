import { CheckCircle2, AlertTriangle, XCircle, RefreshCw, ArrowRight } from 'lucide-react';
import type { DashboardStats, ScanResultKind } from '../types';
import { formatFcfa, formatTimeOnlyFr } from '../utils/ticketExport';

interface DashboardViewProps {
  stats: DashboardStats | null;
  loading: boolean;
  onRefresh: () => void;
  onGoToScanner: () => void;
  onGoToTickets: () => void;
  eventMeta: {
    eventName: string;
    eventVenue: string;
    eventDateLabel: string;
    ticketPriceFcfa: number;
  };
}

function renderScanResultLabel(result: ScanResultKind) {
  if (result === 'VALIDÉ') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Validé
      </span>
    );
  }
  if (result === 'NON_PAYÉ') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        Non payé
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 whitespace-nowrap">
      <XCircle className="w-3.5 h-3.5 shrink-0" />
      {result === 'DOUBLE_SCAN' ? 'Double scan' : 'Inconnu'}
    </span>
  );
}

export function DashboardView({
  stats,
  loading,
  onRefresh,
  onGoToScanner,
  onGoToTickets,
  eventMeta,
}: DashboardViewProps) {
  const s = stats ?? {
    totalTickets: 0,
    totalSeats: 0,
    paidTickets: 0,
    pendingTickets: 0,
    totalRevenueFcfa: 0,
    pendingRevenueFcfa: 0,
    checkedInTickets: 0,
    checkedInSeats: 0,
    attendanceRate: 0,
    recentLogs: [],
    serverTime: '',
  };

  return (
    <div className="space-y-8">
      {/* Atmospheric Gala Banner */}
      <section className="relative rounded-2xl overflow-hidden border border-[#D4AF37]/20 bg-[#0D1528]">
        <img
          src="/src/assets/images/gala_hall_backdrop_1798136028729.jpg"
          alt="Salle illuminée pour le Dîner Gala du 31 Décembre"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div className="relative bg-gradient-to-r from-[#060B18]/92 via-[#060B18]/75 to-[#060B18]/50 px-6 py-8 sm:px-9 sm:py-10 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div className="max-w-xl">
            <p className="text-xs font-medium text-[#D4AF37] tracking-wide">
              {eventMeta.eventDateLabel} · {eventMeta.eventVenue}
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-semibold text-[#F8F5EC] mt-2 leading-tight [text-wrap:balance]">
              {eventMeta.eventName}
            </h1>
            <p className="text-sm text-[#C4CDE0] mt-2.5 leading-relaxed">
              Contrôle d’accès par QR code synchronisé multi-postes · Tarif unique {formatFcfa(eventMeta.ticketPriceFcfa)} par place.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onGoToScanner}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#D4AF37] text-[#060B18] text-sm font-semibold hover:bg-[#E5C454] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              Ouvrir le scanner
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onGoToTickets}
              className="min-h-[44px] px-4 py-2.5 rounded-lg border border-white/20 bg-[#060B18]/55 text-sm font-medium text-[#F8F5EC] hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              Gérer les billets
            </button>
          </div>
        </div>
      </section>

      {/* 4-column KPI strip */}
      <section aria-label="Indicateurs clés">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl bg-[#0D1528] border border-white/10 p-5">
            <p className="text-xs font-medium text-[#9BA8C2]">Billets émis</p>
            <p className="font-mono text-3xl font-semibold text-[#F8F5EC] tabular-nums mt-2">
              {loading && !stats ? '—' : s.totalTickets}
            </p>
            <p className="text-xs text-[#9BA8C2] mt-2 tabular-nums">
              {s.totalSeats} places · {s.paidTickets} payés · {s.pendingTickets} en attente
            </p>
          </div>

          <div className="rounded-xl bg-[#0D1528] border border-white/10 p-5">
            <p className="text-xs font-medium text-[#9BA8C2]">Recettes encaissées</p>
            <p className="font-mono text-2xl sm:text-[26px] font-semibold text-[#D4AF37] tabular-nums mt-2">
              {loading && !stats ? '—' : formatFcfa(s.totalRevenueFcfa)}
            </p>
            <p className="text-xs text-[#9BA8C2] mt-2 tabular-nums">
              {s.pendingRevenueFcfa > 0
                ? `${formatFcfa(s.pendingRevenueFcfa)} en attente`
                : 'Tous les billets sont réglés'}
            </p>
          </div>

          <div className="rounded-xl bg-[#0D1528] border border-white/10 p-5">
            <p className="text-xs font-medium text-[#9BA8C2]">Invités entrés</p>
            <p className="font-mono text-3xl font-semibold text-emerald-400 tabular-nums mt-2">
              {loading && !stats ? '—' : s.checkedInTickets}
            </p>
            <p className="text-xs text-[#9BA8C2] mt-2 tabular-nums">
              {s.checkedInSeats} {s.checkedInSeats > 1 ? 'personnes' : 'personne'} dans la salle
            </p>
          </div>

          <div className="rounded-xl bg-[#0D1528] border border-white/10 p-5">
            <p className="text-xs font-medium text-[#9BA8C2]">Taux de présence</p>
            <p className="font-mono text-3xl font-semibold text-[#F8F5EC] tabular-nums mt-2">
              {loading && !stats ? '—' : `${s.attendanceRate.toFixed(1)} %`}
            </p>
            <p className="text-xs text-[#9BA8C2] mt-2 tabular-nums">
              Sur {s.paidTickets} billet{s.paidTickets > 1 ? 's' : ''} payé{s.paidTickets > 1 ? 's' : ''}
            </p>
          </div>
        </div>
      </section>

      {/* Progress & Recent Scans */}
      <section className="grid grid-cols-1 lg:grid-cols-[1fr_1.6fr] gap-6 items-start">
        <div className="rounded-xl bg-[#0D1528] border border-white/10 p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-[#F8F5EC]">Progression des arrivées</h2>
            <button
              type="button"
              onClick={onRefresh}
              className="min-h-[36px] px-3 rounded-lg border border-white/10 text-xs text-[#9BA8C2] hover:text-[#F8F5EC] hover:bg-white/5 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Actualiser
            </button>
          </div>

          <div>
            <div className="flex items-baseline justify-between mb-2">
              <span className="text-xs text-[#9BA8C2]">Billets validés à l’entrée</span>
              <span className="font-mono text-sm font-semibold text-[#F8F5EC] tabular-nums">
                {s.checkedInTickets} / {s.paidTickets}
              </span>
            </div>
            <div className="h-3 w-full rounded-full bg-[#060B18] overflow-hidden border border-white/5">
              <div
                className="h-full bg-[#D4AF37] rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, s.attendanceRate))}%` }}
              />
            </div>
          </div>

          <div className="divide-y divide-white/8 text-sm pt-2">
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#9BA8C2]">Billets payés restants</span>
              <span className="font-mono text-[#F8F5EC] tabular-nums">
                {Math.max(0, s.paidTickets - s.checkedInTickets)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#9BA8C2]">Paiements à régulariser</span>
              <span className="font-mono text-amber-400 tabular-nums">{s.pendingTickets}</span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#9BA8C2]">Mise à jour automatique</span>
              <span className="font-mono text-xs text-[#9BA8C2] tabular-nums">Toutes les 6 s</span>
            </div>
          </div>
        </div>

        {/* Recent scan logs */}
        <div className="rounded-xl bg-[#0D1528] border border-white/10 p-6">
          <div className="flex items-baseline justify-between gap-4 mb-4">
            <h2 className="text-base font-semibold text-[#F8F5EC]">Journal des derniers scans</h2>
            {s.serverTime && (
              <span className="text-xs font-mono text-[#9BA8C2] tabular-nums">
                {formatTimeOnlyFr(s.serverTime)}
              </span>
            )}
          </div>

          {s.recentLogs.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#9BA8C2]">
              Aucun scan enregistré pour le moment. Ouvrez le mode Scanner pour valider votre premier billet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-[#9BA8C2]">
                    <th className="py-2.5 pr-4 font-medium">Heure</th>
                    <th className="py-2.5 pr-4 font-medium">Invité / Billet</th>
                    <th className="py-2.5 pr-4 font-medium">Statut</th>
                    <th className="py-2.5 font-medium text-right">Poste</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6 text-sm">
                  {s.recentLogs.slice(0, 8).map((log) => (
                    <tr key={log.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 pr-4 font-mono text-xs text-[#9BA8C2] tabular-nums whitespace-nowrap">
                        {formatTimeOnlyFr(log.scanned_at)}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-[#F8F5EC]">
                          {log.guest_name || log.ticket_code || 'Billet inconnu'}
                        </div>
                        <div className="text-xs text-[#9BA8C2] font-mono tabular-nums">
                          {log.ticket_code || '—'}
                        </div>
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">{renderScanResultLabel(log.result)}</td>
                      <td className="py-3 font-mono text-xs text-[#9BA8C2] text-right whitespace-nowrap">
                        {log.agent_name}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
