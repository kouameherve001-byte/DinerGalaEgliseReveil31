import type { Participant } from '../types';
import { formatFcfa } from '../utils/ticketExport';

interface EmergencyPrintSheetProps {
  participants: Participant[];
  eventName: string;
  eventDateLabel: string;
  eventVenue: string;
}

export function EmergencyPrintSheet({
  participants,
  eventName,
  eventDateLabel,
  eventVenue,
}: EmergencyPrintSheetProps) {
  const sorted = [...participants].sort((a, b) => a.full_name.localeCompare(b.full_name, 'fr'));
  const totalSeats = sorted.reduce((acc, p) => acc + p.seats, 0);

  return (
    <div className="print-only print-sheet">
      <div style={{ marginBottom: '16px', borderBottom: '2px solid #111827', paddingBottom: '10px' }}>
        <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>{eventName} — Liste d’émargement de secours</h1>
        <p style={{ fontSize: '11px', margin: '4px 0 0 0', color: '#4B5563' }}>
          {eventDateLabel} · {eventVenue} · {sorted.length} billets ({totalSeats} places) · Classée par ordre alphabétique
        </p>
      </div>

      <table>
        <thead>
          <tr>
            <th style={{ width: '18%' }}>Nom complet</th>
            <th style={{ width: '14%' }}>ID Billet</th>
            <th style={{ width: '14%' }}>Téléphone</th>
            <th style={{ width: '10%' }}>Places</th>
            <th style={{ width: '12%' }}>Table</th>
            <th style={{ width: '14%' }}>Paiement</th>
            <th style={{ width: '18%' }}>Émargement / Heure</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((p) => (
            <tr key={p.id}>
              <td style={{ fontWeight: 600 }}>{p.full_name}</td>
              <td style={{ fontFamily: 'monospace' }}>{p.ticket_code}</td>
              <td style={{ fontFamily: 'monospace' }}>{p.phone}</td>
              <td>{p.seats} ({formatFcfa(p.amount_fcfa)})</td>
              <td>{p.table_name || 'Libre'}</td>
              <td>{p.payment_status}</td>
              <td>{p.checkin_status === 'SCANNÉ' ? `✓ ${p.scanned_by || ''}` : '☐ _______________'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
