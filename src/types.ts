export type PaymentStatus = 'PAYÉ' | 'EN ATTENTE';
export type PaymentMethod = 'Espèces' | 'Mobile Money' | 'Virement';
export type CheckinStatus = 'NON SCANNÉ' | 'SCANNÉ';
export type ScanResultKind = 'VALIDÉ' | 'DOUBLE_SCAN' | 'NON_PAYÉ' | 'INCONNU';

export interface Participant {
  id: number;
  ticket_code: string;
  qr_token: string;
  full_name: string;
  phone: string;
  email: string | null;
  seats: number;
  table_name: string | null;
  amount_fcfa: number;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod;
  checkin_status: CheckinStatus;
  scanned_at: string | null;
  scanned_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScanLog {
  id: number;
  participant_id: number | null;
  ticket_code: string | null;
  guest_name: string | null;
  result: ScanResultKind;
  message: string;
  agent_name: string;
  scanned_at: string;
}

export interface DashboardStats {
  totalTickets: number;
  totalSeats: number;
  paidTickets: number;
  pendingTickets: number;
  totalRevenueFcfa: number;
  pendingRevenueFcfa: number;
  checkedInTickets: number;
  checkedInSeats: number;
  attendanceRate: number;
  recentLogs: ScanLog[];
  serverTime: string;
}

export interface AuthStatus {
  configured: boolean;
  authenticated: boolean;
  agentName: string;
  eventName: string;
  eventVenue: string;
  eventDateLabel: string;
  ticketPriceFcfa: number;
  envPinActive: boolean;
}

export interface ScanApiResponse {
  status: 'VALID' | 'ALREADY_SCANNED' | 'UNPAID' | 'UNKNOWN';
  label: string;
  message: string;
  participant?: Participant;
  scannedAt: string;
  agentName: string;
}

export interface HostingerFileSummary {
  name: string;
  description: string;
  sizeBytes: number;
}
