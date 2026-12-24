import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, FileText, Share2, X, Check } from 'lucide-react';
import type { Participant } from '../types';
import {
  buildQrPayload,
  downloadTicketPdf,
  downloadTicketPng,
  formatFcfa,
  shareTicket,
} from '../utils/ticketExport';

interface TicketModalProps {
  participant: Participant;
  eventMeta: {
    eventName: string;
    eventVenue: string;
    eventDateLabel: string;
  };
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function TicketModal({ participant, eventMeta, onClose, onNotify }: TicketModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(buildQrPayload(participant), {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#060B18', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [participant]);

  const handlePng = async () => {
    setBusy('png');
    try {
      await downloadTicketPng(participant, eventMeta);
      onNotify(`Billet PNG téléchargé (${participant.ticket_code}).`);
    } finally {
      setBusy(null);
    }
  };

  const handlePdf = async () => {
    setBusy('pdf');
    try {
      await downloadTicketPdf(participant, eventMeta);
      onNotify(`Billet PDF téléchargé (${participant.ticket_code}).`);
    } finally {
      setBusy(null);
    }
  };

  const handleShare = async () => {
    setBusy('share');
    try {
      const outcome = await shareTicket(participant, eventMeta);
      if (outcome === 'copied') {
        setCopied(true);
        onNotify('Informations du billet copiées pour WhatsApp / SMS.');
        window.setTimeout(() => setCopied(false), 2400);
      } else {
        onNotify('Billet partagé avec succès.');
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#03060E]/85 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Billet électronique ${participant.ticket_code}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#0D1528] border border-[#D4AF37]/30 rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="text-base font-semibold text-[#F8F5EC]">Billet électronique</h2>
            <p className="text-xs text-[#9BA8C2] font-mono tabular-nums">{participant.ticket_code}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#9BA8C2] hover:text-[#F8F5EC] hover:bg-white/5 transition-colors"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Gala ticket card preview */}
        <div className="p-5 sm:p-6">
          <div className="relative rounded-xl border border-[#D4AF37]/40 bg-[#060B18] overflow-hidden">
            <img
              src="/src/assets/images/gala_hall_backdrop_1798136028729.jpg"
              alt="Salle de réception illuminée pour le Dîner Gala"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
            />
            <div className="relative bg-gradient-to-br from-[#060B18]/85 via-[#0D1730]/80 to-[#060B18]/92 grid grid-cols-1 md:grid-cols-[1fr_220px]">
              {/* Left ticket info */}
              <div className="p-6 flex flex-col justify-between gap-5">
                <div>
                  <p className="text-xs text-[#D4AF37] font-medium tracking-wider">
                    Invitation personnelle · Tarif unique 10 000 FCFA
                  </p>
                  <h3 className="font-display text-3xl sm:text-4xl font-semibold text-[#F8F5EC] mt-1 leading-tight">
                    {eventMeta.eventName}
                  </h3>
                  <p className="text-xs text-[#9BA8C2] mt-1.5">
                    {eventMeta.eventDateLabel} · {eventMeta.eventVenue}
                  </p>
                </div>

                <div className="border-t border-[#D4AF37]/25 pt-4">
                  <p className="text-xs text-[#9BA8C2]">Participant</p>
                  <p className="text-xl font-semibold text-white mt-0.5">{participant.full_name}</p>
                  <p className="text-xs text-[#9BA8C2] mt-0.5">{participant.phone}</p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 pt-1 text-xs">
                  <div>
                    <p className="text-[#9BA8C2]">Places</p>
                    <p className="font-mono text-sm font-medium text-[#F8F5EC] tabular-nums mt-0.5">
                      {participant.seats} {participant.seats > 1 ? 'places' : 'place'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#9BA8C2]">Montant</p>
                    <p className="font-mono text-sm font-medium text-[#D4AF37] tabular-nums mt-0.5">
                      {formatFcfa(participant.amount_fcfa)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#9BA8C2]">Paiement</p>
                    <p
                      className={`font-medium text-sm mt-0.5 ${
                        participant.payment_status === 'PAYÉ' ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {participant.payment_status}
                    </p>
                  </div>
                  {participant.table_name && (
                    <div className="col-span-2 sm:col-span-3">
                      <p className="text-[#9BA8C2]">Placement</p>
                      <p className="text-sm text-[#F8F5EC] mt-0.5">{participant.table_name}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Right QR stub */}
              <div className="border-t md:border-t-0 md:border-l border-dashed border-[#D4AF37]/35 p-6 flex flex-col items-center justify-center gap-3 bg-[#060B18]/60">
                <div className="bg-white p-2.5 rounded-lg w-36 h-36 flex items-center justify-center">
                  {qrUrl ? (
                    <img src={qrUrl} alt={`QR code ${participant.ticket_code}`} className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-xs text-slate-500">Chargement…</span>
                  )}
                </div>
                <p className="font-mono text-sm font-semibold text-[#D4AF37] tabular-nums">
                  {participant.ticket_code}
                </p>
                <p className="text-[11px] text-[#9BA8C2] text-center leading-snug">
                  À présenter à l’accueil. Usage unique.
                </p>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleShare}
              disabled={busy !== null}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-white/15 text-sm font-medium text-[#F8F5EC] hover:bg-white/5 transition-colors inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
              {copied ? 'Copié' : 'Partager'}
            </button>
            <button
              type="button"
              onClick={handlePdf}
              disabled={busy !== null}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-[#D4AF37]/45 text-sm font-medium text-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="w-4 h-4" />
              {busy === 'pdf' ? 'Export…' : 'Télécharger PDF'}
            </button>
            <button
              type="button"
              onClick={handlePng}
              disabled={busy !== null}
              className="min-h-[44px] px-5 py-2 rounded-lg bg-[#D4AF37] text-[#060B18] text-sm font-semibold hover:bg-[#E5C454] transition-colors inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              {busy === 'png' ? 'Export…' : 'Télécharger PNG'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
