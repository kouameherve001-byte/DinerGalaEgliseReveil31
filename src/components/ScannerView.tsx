import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Search,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ScanApiResponse } from '../types';
import { formatDateTimeFr, formatFcfa, playScanTone } from '../utils/ticketExport';

interface ScannerViewProps {
  agentName: string;
  onScanCode: (code: string) => Promise<ScanApiResponse>;
}

export function ScannerView({ agentName, onScanCode }: ScannerViewProps) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scanBusyRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [overlayResult, setOverlayResult] = useState<ScanApiResponse | null>(null);
  const [lastResult, setLastResult] = useState<ScanApiResponse | null>(null);

  const stopCamera = async () => {
    const instance = scannerRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // Ignore stop errors on unmount
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const executeScan = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code || scanBusyRef.current) return;
    scanBusyRef.current = true;
    setVerifying(true);
    try {
      const result = await onScanCode(code);
      setLastResult(result);
      setOverlayResult(result);
      if (soundEnabled) {
        playScanTone(result.status);
      }
    } finally {
      setVerifying(false);
      window.setTimeout(() => {
        scanBusyRef.current = false;
      }, 900);
    }
  };

  const startCamera = async () => {
    setCameraError('');
    try {
      await stopCamera();
      const qr = new Html5Qrcode('gala-qr-reader');
      scannerRef.current = qr;
      await qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          void executeScan(decodedText);
        },
        () => {
          // Ignore frame-by-frame decode misses
        }
      );
      setCameraActive(true);
    } catch {
      setCameraActive(false);
      setCameraError(
        'Caméra inaccessible. Vérifiez l’autorisation caméra de votre navigateur (HTTPS requis sur mobile) ou utilisez la saisie manuelle ci-dessous.'
      );
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    await executeScan(manualInput);
    setManualInput('');
  };

  const dismissOverlay = () => {
    setOverlayResult(null);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#F8F5EC]">
            Scanner QR Code
          </h1>
          <p className="text-sm text-[#9BA8C2] mt-1">
            Poste actif : <span className="font-mono text-[#D4AF37]">{agentName}</span> · Validation atomique anti double-scan
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSoundEnabled((v) => !v)}
          className="min-h-[40px] px-3.5 rounded-lg border border-white/15 text-xs font-medium text-[#C4CDE0] hover:text-white hover:bg-white/5 inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap"
        >
          {soundEnabled ? <Volume2 className="w-4 h-4 text-[#D4AF37]" /> : <VolumeX className="w-4 h-4" />}
          {soundEnabled ? 'Son activé' : 'Son coupé'}
        </button>
      </div>

      {/* Camera viewfinder */}
      <section className="rounded-2xl bg-[#0D1528] border border-white/10 p-4 sm:p-6 space-y-4">
        <div className="relative min-h-[260px] rounded-xl bg-[#060B18] border border-dashed border-[#D4AF37]/30 overflow-hidden flex flex-col items-center justify-center">
          <div id="gala-qr-reader" className={`w-full ${cameraActive ? 'block' : 'hidden'}`} />
          {!cameraActive && (
            <div className="p-8 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-full bg-[#D4AF37]/10 border border-[#D4AF37]/30 flex items-center justify-center text-[#D4AF37]">
                <Camera className="w-6 h-6" />
              </div>
              <p className="text-sm text-[#C4CDE0] max-w-sm">
                Appuyez sur « Activer la caméra » pour scanner les billets électroniques en direct.
              </p>
            </div>
          )}
        </div>

        {cameraError && (
          <p className="text-xs text-amber-400 leading-relaxed" role="alert">
            {cameraError}
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          {!cameraActive ? (
            <button
              type="button"
              onClick={startCamera}
              className="flex-1 min-h-[48px] px-5 py-3 rounded-lg bg-[#D4AF37] text-[#060B18] text-sm font-semibold hover:bg-[#E5C454] transition-colors inline-flex items-center justify-center gap-2"
            >
              <Camera className="w-4 h-4" />
              Activer la caméra
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="flex-1 min-h-[48px] px-5 py-3 rounded-lg border border-white/20 text-sm font-medium text-[#F8F5EC] hover:bg-white/5 transition-colors inline-flex items-center justify-center gap-2"
            >
              <CameraOff className="w-4 h-4" />
              Arrêter la caméra
            </button>
          )}
        </div>
      </section>

      {/* Manual fallback lookup */}
      <section className="rounded-xl bg-[#0D1528] border border-white/10 p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold text-[#F8F5EC]">Saisie manuelle de secours</h2>
        <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#9BA8C2] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="ID billet (ex. GALA31-0002) ou téléphone…"
              className="w-full min-h-[48px] pl-10 pr-4 rounded-lg bg-[#060B18] border border-white/15 text-sm font-mono text-[#F8F5EC] placeholder:text-[#6B7996] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <button
            type="submit"
            disabled={verifying || !manualInput.trim()}
            className="min-h-[48px] px-6 rounded-lg bg-white/10 hover:bg-white/15 text-sm font-semibold text-[#F8F5EC] transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {verifying ? 'Vérification…' : 'Vérifier le billet'}
          </button>
        </form>

        {/* Quick simulation strip for testing all 4 states without a second phone */}
        <div className="pt-2 border-t border-white/8 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#9BA8C2]">Tests rapides :</span>
          <button
            type="button"
            onClick={() => void executeScan('GALA31-0002')}
            className="px-2.5 py-1.5 rounded-md border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10 font-mono"
          >
            GALA31-0002 (Valide)
          </button>
          <button
            type="button"
            onClick={() => void executeScan('GALA31-0001')}
            className="px-2.5 py-1.5 rounded-md border border-red-500/30 text-red-400 hover:bg-red-500/10 font-mono"
          >
            GALA31-0001 (Déjà scanné)
          </button>
          <button
            type="button"
            onClick={() => void executeScan('GALA31-0003')}
            className="px-2.5 py-1.5 rounded-md border border-amber-500/30 text-amber-400 hover:bg-amber-500/10 font-mono"
          >
            GALA31-0003 (Non payé)
          </button>
          <button
            type="button"
            onClick={() => void executeScan('GALA31-9999')}
            className="px-2.5 py-1.5 rounded-md border border-white/15 text-[#9BA8C2] hover:bg-white/5 font-mono"
          >
            GALA31-9999 (Inconnu)
          </button>
        </div>
      </section>

      {/* Last scan summary inline */}
      {lastResult && !overlayResult && (
        <section
          className={`rounded-xl p-5 border ${
            lastResult.status === 'VALID'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100'
              : lastResult.status === 'UNPAID'
                ? 'bg-amber-950/40 border-amber-500/40 text-amber-100'
                : 'bg-red-950/40 border-red-500/40 text-red-100'
          }`}
        >
          <p className="text-xs font-semibold tracking-wide">{lastResult.label}</p>
          <p className="text-sm mt-1">{lastResult.message}</p>
        </section>
      )}

      {/* Fullscreen immediate visual feedback overlay */}
      {overlayResult && (
        <div
          className={`no-print fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-center transition-colors ${
            overlayResult.status === 'VALID'
              ? 'bg-[#073B23]'
              : overlayResult.status === 'UNPAID'
                ? 'bg-[#4E2C04]'
                : 'bg-[#4B0E14]'
          }`}
          role="alertdialog"
          aria-modal="true"
          aria-label={overlayResult.label}
        >
          <div className="max-w-lg w-full space-y-6">
            <div className="mx-auto w-24 h-24 rounded-full bg-white/12 flex items-center justify-center">
              {overlayResult.status === 'VALID' ? (
                <CheckCircle2 className="w-14 h-14 text-emerald-300" />
              ) : overlayResult.status === 'UNPAID' ? (
                <AlertTriangle className="w-14 h-14 text-amber-300" />
              ) : (
                <XCircle className="w-14 h-14 text-red-300" />
              )}
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold tracking-widest text-white/85">
                {overlayResult.label}
              </p>
              <h2 className="font-display text-4xl sm:text-5xl font-semibold text-white leading-tight">
                {overlayResult.participant ? overlayResult.participant.full_name : 'Billet introuvable'}
              </h2>
              <p className="text-lg text-white/95 pt-1 leading-relaxed">
                {overlayResult.message}
              </p>
            </div>

            {overlayResult.participant && (
              <div className="rounded-xl bg-black/25 border border-white/15 p-4 grid grid-cols-2 gap-3 text-left text-sm">
                <div>
                  <p className="text-xs text-white/65">Identifiant</p>
                  <p className="font-mono font-semibold text-white mt-0.5">
                    {overlayResult.participant.ticket_code}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-white/65">Places / Montant</p>
                  <p className="font-mono text-white mt-0.5 tabular-nums">
                    {overlayResult.participant.seats} · {formatFcfa(overlayResult.participant.amount_fcfa)}
                  </p>
                </div>
                {overlayResult.participant.table_name && (
                  <div>
                    <p className="text-xs text-white/65">Table</p>
                    <p className="text-white mt-0.5">{overlayResult.participant.table_name}</p>
                  </div>
                )}
                <div>
                  <p className="text-xs text-white/65">Horodatage</p>
                  <p className="font-mono text-xs text-white mt-1 tabular-nums">
                    {formatDateTimeFr(overlayResult.scannedAt)}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={dismissOverlay}
              className="w-full min-h-[54px] rounded-xl bg-white text-[#060B18] text-base font-semibold hover:bg-white/90 transition-colors"
            >
              Scanner le billet suivant
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
