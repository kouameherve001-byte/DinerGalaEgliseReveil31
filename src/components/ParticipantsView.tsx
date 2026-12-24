import { useRef, useState, type FormEvent } from 'react';
import {
  Search,
  Plus,
  Download,
  Upload,
  QrCode,
  CheckCircle2,
  Trash2,
  X,
} from 'lucide-react';
import type { Participant, PaymentMethod, PaymentStatus } from '../types';
import { formatFcfa, parseCsvParticipants } from '../utils/ticketExport';

interface ParticipantsViewProps {
  participants: Participant[];
  search: string;
  filterPayment: string;
  filterCheckin: string;
  ticketPriceFcfa: number;
  showAddForm: boolean;
  onToggleAddForm: (open: boolean) => void;
  onSearchChange: (val: string) => void;
  onFilterPaymentChange: (val: string) => void;
  onFilterCheckinChange: (val: string) => void;
  onCreateParticipant: (payload: {
    full_name: string;
    phone: string;
    email: string;
    seats: number;
    table_name: string;
    payment_status: PaymentStatus;
    payment_method: PaymentMethod;
    notes: string;
  }) => Promise<Participant | null>;
  onMarkPaid: (participant: Participant) => Promise<void>;
  onDeleteParticipant: (id: number) => Promise<void>;
  onImportRows: (rows: ReturnType<typeof parseCsvParticipants>) => Promise<void>;
  onExportCsv: () => Promise<void>;
  onViewTicket: (participant: Participant) => void;
  onNotify: (msg: string) => void;
}

export function ParticipantsView({
  participants,
  search,
  filterPayment,
  filterCheckin,
  ticketPriceFcfa,
  showAddForm,
  onToggleAddForm,
  onSearchChange,
  onFilterPaymentChange,
  onFilterCheckinChange,
  onCreateParticipant,
  onMarkPaid,
  onDeleteParticipant,
  onImportRows,
  onExportCsv,
  onViewTicket,
  onNotify,
}: ParticipantsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [formError, setFormError] = useState('');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [seats, setSeats] = useState(1);
  const [tableName, setTableName] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('PAYÉ');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Mobile Money');
  const [notes, setNotes] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!fullName.trim() || !phone.trim()) {
      setFormError('Veuillez renseigner le nom complet et le téléphone.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await onCreateParticipant({
        full_name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        seats,
        table_name: tableName.trim(),
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        notes: notes.trim(),
      });
      if (created) {
        setFullName('');
        setPhone('');
        setEmail('');
        setSeats(1);
        setTableName('');
        setPaymentStatus('PAYÉ');
        setPaymentMethod('Mobile Money');
        setNotes('');
        onToggleAddForm(false);
        onViewTicket(created);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCsvSelect = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const rows = parseCsvParticipants(text);
    if (rows.length === 0) {
      onNotify('CSV invalide : incluez au moins les colonnes Nom et Téléphone.');
      return;
    }
    await onImportRows(rows);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Header & actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#F8F5EC]">
            Participants & Billets
          </h1>
          <p className="text-sm text-[#9BA8C2] mt-1">
            {participants.length} billet{participants.length > 1 ? 's' : ''} affiché{participants.length > 1 ? 's' : ''} · Tarif unique {formatFcfa(ticketPriceFcfa)} / place
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => handleCsvSelect(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-white/15 text-sm font-medium text-[#F8F5EC] hover:bg-white/5 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Importer CSV
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-white/15 text-sm font-medium text-[#F8F5EC] hover:bg-white/5 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Exporter CSV
          </button>
          <button
            type="button"
            onClick={() => onToggleAddForm(!showAddForm)}
            className="min-h-[44px] px-5 py-2 rounded-lg bg-[#D4AF37] text-[#060B18] text-sm font-semibold hover:bg-[#E5C454] transition-colors inline-flex items-center gap-2 whitespace-nowrap"
          >
            {showAddForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showAddForm ? 'Fermer' : 'Ajouter un invité'}
          </button>
        </div>
      </div>

      {/* Quick add form */}
      {showAddForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl bg-[#0D1528] border border-[#D4AF37]/30 p-6 space-y-5"
        >
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-base font-semibold text-[#F8F5EC]">Nouveau billet</h2>
            <p className="font-mono text-sm text-[#D4AF37] tabular-nums">
              Total : {formatFcfa(seats * ticketPriceFcfa)}
            </p>
          </div>

          {formError && (
            <p className="text-sm text-red-400" role="alert">
              {formError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="block text-xs text-[#9BA8C2]">
              Nom complet *
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex. Sarah Koné"
                className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm text-[#F8F5EC] placeholder:text-[#5B6884] focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="block text-xs text-[#9BA8C2]">
              Téléphone *
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+225 07 00 00 00 00"
                className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm text-[#F8F5EC] placeholder:text-[#5B6884] focus:outline-none focus:border-[#D4AF37] font-mono"
              />
            </label>

            <label className="block text-xs text-[#9BA8C2]">
              Email (optionnel)
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="invite@exemple.org"
                className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm text-[#F8F5EC] placeholder:text-[#5B6884] focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="block text-xs text-[#9BA8C2]">
              Table / Placement
              <input
                type="text"
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                placeholder="Ex. Table Grâce"
                className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm text-[#F8F5EC] placeholder:text-[#5B6884] focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="block text-xs text-[#9BA8C2]">
              Nombre de places
              <input
                type="number"
                min={1}
                max={20}
                value={seats}
                onChange={(e) => setSeats(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm text-[#F8F5EC] font-mono tabular-nums focus:outline-none focus:border-[#D4AF37]"
              />
            </label>

            <label className="block text-xs text-[#9BA8C2]">
              Statut de paiement
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm text-[#F8F5EC] focus:outline-none focus:border-[#D4AF37]"
              >
                <option value="PAYÉ">PAYÉ</option>
                <option value="EN ATTENTE">EN ATTENTE</option>
              </select>
            </label>

            <label className="block text-xs text-[#9BA8C2]">
              Mode de paiement
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm text-[#F8F5EC] focus:outline-none focus:border-[#D4AF37]"
              >
                <option value="Mobile Money">Mobile Money</option>
                <option value="Espèces">Espèces</option>
                <option value="Virement">Virement</option>
              </select>
            </label>

            <label className="block text-xs text-[#9BA8C2]">
              Note (optionnel)
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex. Invité d’honneur"
                className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm text-[#F8F5EC] placeholder:text-[#5B6884] focus:outline-none focus:border-[#D4AF37]"
              />
            </label>
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => onToggleAddForm(false)}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-white/15 text-sm text-[#9BA8C2] hover:text-[#F8F5EC] transition-colors"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-6 py-2 rounded-lg bg-[#D4AF37] text-[#060B18] text-sm font-semibold hover:bg-[#E5C454] transition-colors disabled:opacity-50"
            >
              {submitting ? 'Génération…' : 'Générer le billet QR'}
            </button>
          </div>
        </form>
      )}

      {/* Search & segmented filter controls */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#9BA8C2] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Rechercher par nom, téléphone, ID billet ou table…"
            className="w-full min-h-[44px] pl-10 pr-4 rounded-lg bg-[#0D1528] border border-white/10 text-sm text-[#F8F5EC] placeholder:text-[#6B7996] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 rounded-lg bg-[#0D1528] border border-white/10" role="group" aria-label="Filtrer par paiement">
            {[
              { value: '', label: 'Tous' },
              { value: 'PAYÉ', label: 'Payés' },
              { value: 'EN ATTENTE', label: 'En attente' },
            ].map((opt) => (
              <button
                key={opt.value || 'all-pay'}
                type="button"
                onClick={() => onFilterPaymentChange(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filterPayment === opt.value
                    ? 'bg-[#D4AF37] text-[#060B18]'
                    : 'text-[#9BA8C2] hover:text-[#F8F5EC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center p-1 rounded-lg bg-[#0D1528] border border-white/10" role="group" aria-label="Filtrer par entrée">
            {[
              { value: '', label: 'Toutes entrées' },
              { value: 'SCANNÉ', label: 'Scannés' },
              { value: 'NON SCANNÉ', label: 'À venir' },
            ].map((opt) => (
              <button
                key={opt.value || 'all-check'}
                type="button"
                onClick={() => onFilterCheckinChange(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filterCheckin === opt.value
                    ? 'bg-white/15 text-[#F8F5EC]'
                    : 'text-[#9BA8C2] hover:text-[#F8F5EC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Desktop table & mobile cards */}
      {participants.length === 0 ? (
        <div className="rounded-xl bg-[#0D1528] border border-white/10 py-14 px-6 text-center">
          <p className="text-sm text-[#9BA8C2]">
            Aucun participant ne correspond à votre recherche.
          </p>
          <button
            type="button"
            onClick={() => onToggleAddForm(true)}
            className="mt-4 min-h-[44px] px-5 py-2 rounded-lg bg-[#D4AF37] text-[#060B18] text-sm font-semibold hover:bg-[#E5C454] transition-colors"
          >
            Créer un billet
          </button>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block rounded-xl bg-[#0D1528] border border-white/10 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-xs text-[#9BA8C2]">
                  <th className="py-3 px-4 font-medium">ID Billet</th>
                  <th className="py-3 px-4 font-medium">Participant</th>
                  <th className="py-3 px-4 font-medium">Table</th>
                  <th className="py-3 px-4 font-medium text-right">Places / Montant</th>
                  <th className="py-3 px-4 font-medium">Paiement</th>
                  <th className="py-3 px-4 font-medium">Entrée</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-sm">
                {participants.map((p) => (
                  <tr key={p.id} className="hover:bg-white/[0.025] transition-colors">
                    <td className="py-3.5 px-4 font-mono text-xs text-[#D4AF37] tabular-nums whitespace-nowrap">
                      {p.ticket_code}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#F8F5EC]">{p.full_name}</div>
                      <div className="text-xs text-[#9BA8C2] font-mono tabular-nums">{p.phone}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#C4CDE0]">
                      {p.table_name || 'Libre'}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="font-mono text-sm text-[#F8F5EC] tabular-nums">
                        {formatFcfa(p.amount_fcfa)}
                      </div>
                      <div className="text-xs text-[#9BA8C2] tabular-nums">
                        {p.seats} {p.seats > 1 ? 'places' : 'place'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div
                        className={`text-xs font-semibold ${
                          p.payment_status === 'PAYÉ' ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {p.payment_status}
                      </div>
                      <div className="text-xs text-[#9BA8C2]">{p.payment_method}</div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div
                        className={`text-xs font-medium ${
                          p.checkin_status === 'SCANNÉ' ? 'text-emerald-400' : 'text-[#9BA8C2]'
                        }`}
                      >
                        {p.checkin_status === 'SCANNÉ' ? 'Scanné' : 'Non scanné'}
                      </div>
                      {p.scanned_by && (
                        <div className="text-xs text-[#9BA8C2] font-mono">{p.scanned_by}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewTicket(p)}
                          className="min-h-[36px] px-3 rounded-md border border-[#D4AF37]/35 text-xs font-medium text-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors inline-flex items-center gap-1.5"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          Billet
                        </button>
                        {p.payment_status !== 'PAYÉ' && (
                          <button
                            type="button"
                            onClick={() => onMarkPaid(p)}
                            className="min-h-[36px] px-2.5 rounded-md border border-emerald-500/35 text-xs font-medium text-emerald-400 hover:bg-emerald-500/10 transition-colors inline-flex items-center gap-1"
                            title="Marquer comme payé"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Valider paiement
                          </button>
                        )}
                        {confirmDeleteId === p.id ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteParticipant(p.id);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[36px] px-2.5 rounded-md bg-red-600 text-xs font-medium text-white hover:bg-red-500"
                          >
                            Confirmer
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(p.id)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-[#9BA8C2] hover:text-red-400 hover:bg-red-500/10 transition-colors"
                            aria-label={`Supprimer ${p.full_name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-3">
            {participants.map((p) => (
              <div
                key={p.id}
                className="rounded-xl bg-[#0D1528] border border-white/10 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs text-[#D4AF37] tabular-nums">{p.ticket_code}</p>
                    <p className="text-base font-semibold text-[#F8F5EC] mt-0.5">{p.full_name}</p>
                    <p className="text-xs text-[#9BA8C2] font-mono tabular-nums mt-0.5">{p.phone}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-semibold text-[#F8F5EC] tabular-nums">
                      {formatFcfa(p.amount_fcfa)}
                    </p>
                    <p className="text-xs text-[#9BA8C2] tabular-nums">
                      {p.seats} {p.seats > 1 ? 'places' : 'place'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-[#9BA8C2] border-t border-white/8 pt-2.5">
                  <span className={p.payment_status === 'PAYÉ' ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                    {p.payment_status}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{p.payment_method}</span>
                  <span aria-hidden="true">·</span>
                  <span className={p.checkin_status === 'SCANNÉ' ? 'text-emerald-400' : ''}>
                    {p.checkin_status === 'SCANNÉ' ? `Scanné (${p.scanned_by || ''})` : 'Non scanné'}
                  </span>
                  {p.table_name && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{p.table_name}</span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onViewTicket(p)}
                    className="flex-1 min-h-[44px] rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] inline-flex items-center justify-center gap-2"
                  >
                    <QrCode className="w-4 h-4" />
                    Afficher billet
                  </button>
                  {p.payment_status !== 'PAYÉ' && (
                    <button
                      type="button"
                      onClick={() => onMarkPaid(p)}
                      className="min-h-[44px] px-3 rounded-lg border border-emerald-500/40 text-xs font-medium text-emerald-400"
                    >
                      Payé
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (confirmDeleteId === p.id) {
                        onDeleteParticipant(p.id).then(() => setConfirmDeleteId(null));
                      } else {
                        setConfirmDeleteId(p.id);
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-lg border border-white/10 text-xs text-[#9BA8C2] hover:text-red-400"
                    aria-label={`Supprimer ${p.full_name}`}
                  >
                    {confirmDeleteId === p.id ? 'Oui' : <Trash2 className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <p className="text-xs text-[#9BA8C2]">
        Astuce import CSV : colonnes attendues <span className="font-mono text-[#C4CDE0]">Nom, Telephone, Email, Places, Table, Statut, Mode</span> (séparateur virgule ou point-virgule).
      </p>
    </div>
  );
}
