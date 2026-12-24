import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import type { Participant, ScanApiResponse } from '../types';

export function formatFcfa(amount: number): string {
  return new Intl.NumberFormat('fr-FR').format(Math.round(amount || 0)) + ' FCFA';
}

export function buildQrPayload(participant: Pick<Participant, 'ticket_code' | 'qr_token'>): string {
  return JSON.stringify({ id: participant.ticket_code, token: participant.qr_token });
}

export function formatDateTimeFr(sqlDate: string | null): string {
  if (!sqlDate) return '—';
  const normalized = sqlDate.replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return sqlDate;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatTimeOnlyFr(sqlDate: string | null): string {
  if (!sqlDate) return '—';
  const normalized = sqlDate.replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return sqlDate;
  return d.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function playScanTone(status: ScanApiResponse['status']): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const beep = (freq: number, startOffset: number, duration: number, type: OscillatorType, volume = 0.12) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(volume, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (status === 'VALID') {
      beep(659.25, 0, 0.12, 'sine', 0.14);
      beep(880, 0.11, 0.22, 'sine', 0.15);
    } else if (status === 'UNPAID') {
      beep(440, 0, 0.15, 'triangle', 0.16);
      beep(349.23, 0.18, 0.24, 'triangle', 0.16);
    } else {
      beep(210, 0, 0.18, 'sawtooth', 0.1);
      beep(165, 0.21, 0.28, 'sawtooth', 0.1);
    }

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore audio context restrictions
  }
}

export async function renderTicketToCanvas(
  participant: Participant,
  eventMeta: { eventName: string; eventVenue: string; eventDateLabel: string }
): Promise<HTMLCanvasElement> {
  const width = 1200;
  const height = 620;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Deep midnight navy gradient background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#070E20');
  bg.addColorStop(0.55, '#0D1833');
  bg.addColorStop(1, '#050914');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle gold radial ambient glow
  const glow = ctx.createRadialGradient(260, 140, 10, 260, 140, 480);
  glow.addColorStop(0, 'rgba(212, 175, 55, 0.14)');
  glow.addColorStop(1, 'rgba(212, 175, 55, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer gold double frame
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.65)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, width - 48, height - 48);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(34, 34, width - 68, height - 68);

  // Perforation vertical dashed line separating stub & QR
  const splitX = 790;
  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(splitX, 46);
  ctx.lineTo(splitX, height - 46);
  ctx.stroke();
  ctx.restore();

  // Semicircle ticket notches
  ctx.fillStyle = '#060B18';
  ctx.beginPath();
  ctx.arc(splitX, 24, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(splitX, height - 24, 16, 0, Math.PI * 2);
  ctx.fill();

  // Left section content
  ctx.fillStyle = '#D4AF37';
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('BILLET OFFICIEL · INVITATION PERSONNELLE', 72, 96);

  ctx.fillStyle = '#F8F5EC';
  ctx.font = '700 54px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(eventMeta.eventName, 72, 164);

  ctx.fillStyle = '#9BA8C2';
  ctx.font = '400 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${eventMeta.eventDateLabel}  ·  ${eventMeta.eventVenue}`, 72, 206);

  // Gold horizontal hairline
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(72, 242);
  ctx.lineTo(splitX - 54, 242);
  ctx.stroke();

  // Guest name
  ctx.fillStyle = '#9BA8C2';
  ctx.font = '500 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Invité(e)', 72, 286);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 40px "Plus Jakarta Sans", system-ui, sans-serif';
  const displayName = participant.full_name.length > 28
    ? participant.full_name.slice(0, 27) + '…'
    : participant.full_name;
  ctx.fillText(displayName, 72, 336);

  // Structured details grid
  const drawField = (label: string, value: string, x: number, y: number, color = '#F8F5EC') => {
    ctx.fillStyle = '#9BA8C2';
    ctx.font = '500 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(label, x, y);
    ctx.fillStyle = color;
    ctx.font = '600 24px "IBM Plex Mono", monospace';
    ctx.fillText(value, x, y + 34);
  };

  drawField('Identifiant billet', participant.ticket_code, 72, 412, '#D4AF37');
  drawField('Places', `${participant.seats} ${participant.seats > 1 ? 'places' : 'place'}`, 360, 412);
  drawField('Table', participant.table_name || 'Placement libre', 530, 412);

  drawField('Montant total', formatFcfa(participant.amount_fcfa), 72, 504);
  drawField(
    'Statut paiement',
    participant.payment_status,
    360,
    504,
    participant.payment_status === 'PAYÉ' ? '#4ADE80' : '#FBBF24'
  );

  // Right stub: QR code
  const qrSize = 276;
  const qrX = splitX + (width - splitX - qrSize) / 2;
  const qrY = 128;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36);

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, buildQrPayload(participant), {
    width: qrSize,
    margin: 0,
    errorCorrectionLevel: 'M',
    color: { dark: '#060B18', light: '#FFFFFF' },
  });
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

  ctx.textAlign = 'center';
  const stubCenterX = splitX + (width - splitX) / 2;
  ctx.fillStyle = '#D4AF37';
  ctx.font = '600 20px "IBM Plex Mono", monospace';
  ctx.fillText(participant.ticket_code, stubCenterX, 466);

  ctx.fillStyle = '#9BA8C2';
  ctx.font = '400 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Présentez ce QR code à l’accueil', stubCenterX, 502);
  ctx.fillText('Billet à usage unique', stubCenterX, 528);
  ctx.textAlign = 'left';

  return canvas;
}

export async function downloadTicketPng(
  participant: Participant,
  eventMeta: { eventName: string; eventVenue: string; eventDateLabel: string }
): Promise<void> {
  const canvas = await renderTicketToCanvas(participant, eventMeta);
  const url = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = url;
  link.download = `${participant.ticket_code}-${participant.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadTicketPdf(
  participant: Participant,
  eventMeta: { eventName: string; eventVenue: string; eventDateLabel: string }
): Promise<void> {
  const canvas = await renderTicketToCanvas(participant, eventMeta);
  const imgData = canvas.toDataURL('image/png');
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a5' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  pdf.setFillColor(6, 11, 24);
  pdf.rect(0, 0, pageW, pageH, 'F');
  const imgW = pageW - 16;
  const imgH = (canvas.height / canvas.width) * imgW;
  pdf.addImage(imgData, 'PNG', 8, (pageH - imgH) / 2, imgW, imgH);
  pdf.save(`${participant.ticket_code}.pdf`);
}

export async function shareTicket(
  participant: Participant,
  eventMeta: { eventName: string; eventVenue: string; eventDateLabel: string }
): Promise<'shared' | 'copied'> {
  const text = `${eventMeta.eventName} (${eventMeta.eventDateLabel})\nInvité(e) : ${participant.full_name}\nBillet : ${participant.ticket_code}\nPlaces : ${participant.seats} (${formatFcfa(participant.amount_fcfa)})\nStatut : ${participant.payment_status}`;

  try {
    if (navigator.share) {
      const canvas = await renderTicketToCanvas(participant, eventMeta);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (blob) {
        const file = new File([blob], `${participant.ticket_code}.png`, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ title: eventMeta.eventName, text, files: [file] });
          return 'shared';
        }
      }
      await navigator.share({ title: eventMeta.eventName, text });
      return 'shared';
    }
  } catch {
    // Fallback to clipboard
  }

  await navigator.clipboard.writeText(text);
  return 'copied';
}

export interface ImportedParticipantRow {
  full_name: string;
  phone: string;
  email?: string;
  seats?: number;
  table_name?: string;
  payment_status?: string;
  payment_method?: string;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseCsvParticipants(rawText: string): ImportedParticipantRow[] {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];

  const first = lines[0];
  const delimiter = first.split(';').length > first.split(',').length ? ';' : ',';
  const headers = splitCsvLine(first, delimiter).map((h) =>
    h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  );

  const findIdx = (keys: string[]) => headers.findIndex((h) => keys.some((k) => h.includes(k)));
  const nameIdx = findIdx(['nom', 'name', 'invite', 'participant']);
  const phoneIdx = findIdx(['tel', 'phone', 'numero', 'whatsapp']);
  const emailIdx = findIdx(['mail', 'courriel']);
  const seatsIdx = findIdx(['place', 'seat', 'qty', 'nombre']);
  const tableIdx = findIdx(['table']);
  const statusIdx = findIdx(['statut', 'status', 'paiement']);
  const methodIdx = findIdx(['mode', 'method', 'moyen']);

  if (nameIdx === -1 || phoneIdx === -1) return [];

  const rows: ImportedParticipantRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const fullName = cols[nameIdx] || '';
    const phone = cols[phoneIdx] || '';
    if (!fullName || !phone) continue;
    rows.push({
      full_name: fullName,
      phone,
      email: emailIdx >= 0 ? cols[emailIdx] : undefined,
      seats: seatsIdx >= 0 ? Math.max(1, Number(cols[seatsIdx]) || 1) : 1,
      table_name: tableIdx >= 0 ? cols[tableIdx] : undefined,
      payment_status: statusIdx >= 0 ? cols[statusIdx] : 'EN ATTENTE',
      payment_method: methodIdx >= 0 ? cols[methodIdx] : 'Espèces',
    });
  }
  return rows;
}
