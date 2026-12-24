import { useEffect, useState } from 'react';
import {
  Printer,
  RotateCcw,
  Trash2,
  Download,
  Copy,
  Check,
  LogOut,
  Server,
} from 'lucide-react';
import type { HostingerFileSummary, Participant } from '../types';

interface SettingsViewProps {
  agentName: string;
  onAgentNameChange: (name: string) => void;
  participants: Participant[];
  onReset: (mode: 'scans' | 'demo' | 'all') => Promise<void>;
  onLogout: () => Promise<void>;
  fetchHostingerFiles: () => Promise<HostingerFileSummary[]>;
  fetchHostingerFileContent: (name: string) => Promise<string>;
  onDownloadHostingerZip: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function SettingsView({
  agentName,
  onAgentNameChange,
  participants,
  onReset,
  onLogout,
  fetchHostingerFiles,
  fetchHostingerFileContent,
  onDownloadHostingerZip,
  onNotify,
}: SettingsViewProps) {
  const [draftAgent, setDraftAgent] = useState(agentName);
  const [pendingReset, setPendingReset] = useState<'scans' | 'demo' | 'all' | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const [files, setFiles] = useState<HostingerFileSummary[]>([]);
  const [selectedFile, setSelectedFile] = useState<string>('schema.sql');
  const [fileContent, setFileContent] = useState<string>('');
  const [loadingCode, setLoadingCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);

  useEffect(() => {
    setDraftAgent(agentName);
  }, [agentName]);

  useEffect(() => {
    let active = true;
    fetchHostingerFiles()
      .then((list) => {
        if (!active) return;
        setFiles(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [fetchHostingerFiles]);

  useEffect(() => {
    let active = true;
    setLoadingCode(true);
    fetchHostingerFileContent(selectedFile)
      .then((content) => {
        if (active) setFileContent(content);
      })
      .catch(() => {
        if (active) setFileContent('');
      })
      .finally(() => {
        if (active) setLoadingCode(false);
      });
    return () => {
      active = false;
    };
  }, [selectedFile, fetchHostingerFileContent]);

  const handleSaveAgent = () => {
    const clean = draftAgent.trim() || 'ENTREE-1';
    onAgentNameChange(clean);
    onNotify(`Nom du poste enregistré : ${clean}`);
  };

  const handleConfirmReset = async () => {
    if (!pendingReset) return;
    setResetBusy(true);
    try {
      await onReset(pendingReset);
      setPendingReset(null);
    } finally {
      setResetBusy(false);
    }
  };

  const handleCopyCode = async () => {
    if (!fileContent) return;
    await navigator.clipboard.writeText(fileContent);
    setCopiedCode(true);
    onNotify(`Contenu de ${selectedFile} copié.`);
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleZip = async () => {
    setZipBusy(true);
    try {
      await onDownloadHostingerZip();
      onNotify('Archive Hostinger téléchargée.');
    } finally {
      setZipBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#F8F5EC]">
          Paramètres & Déploiement Hostinger
        </h1>
        <p className="text-sm text-[#9BA8C2] mt-1">
          Poste de scan, liste d’émargement papier et pack PHP 8+ / MySQL prêt pour <span className="font-mono text-[#C4CDE0]">public_html/</span>.
        </p>
      </div>

      {/* Top row: Station settings & Emergency tools */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl bg-[#0D1528] border border-white/10 p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-[#F8F5EC]">Poste d’accueil & Session</h2>
            <p className="text-xs text-[#9BA8C2] mt-1">
              Identifie quel smartphone a validé chaque billet dans le journal anti double-scan.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={draftAgent}
              onChange={(e) => setDraftAgent(e.target.value)}
              placeholder="Ex. ENTREE-1"
              className="flex-1 min-h-[44px] px-3.5 rounded-lg bg-[#060B18] border border-white/15 text-sm font-mono text-[#F8F5EC] focus:outline-none focus:border-[#D4AF37]"
            />
            <button
              type="button"
              onClick={handleSaveAgent}
              className="min-h-[44px] px-5 rounded-lg bg-[#D4AF37] text-[#060B18] text-sm font-semibold hover:bg-[#E5C454] transition-colors whitespace-nowrap"
            >
              Enregistrer
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#9BA8C2]">Presets :</span>
            {['ENTREE-1', 'ENTREE-2', 'VIP-ACCUEIL', 'CAISSE-SOLDE'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setDraftAgent(preset);
                  onAgentNameChange(preset);
                  onNotify(`Poste actif : ${preset}`);
                }}
                className="px-2.5 py-1.5 rounded-md border border-white/10 font-mono text-[#C4CDE0] hover:bg-white/5"
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="pt-3 border-t border-white/8 flex items-center justify-between">
            <span className="text-xs text-[#9BA8C2]">Verrouiller l’accès bénévole</span>
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[40px] px-4 rounded-lg border border-white/15 text-xs font-medium text-[#F8F5EC] hover:bg-white/5 inline-flex items-center gap-2"
            >
              <LogOut className="w-3.5 h-3.5" />
              Déconnexion
            </button>
          </div>
        </section>

        <section className="rounded-xl bg-[#0D1528] border border-white/10 p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-[#F8F5EC]">Outils de secours & Jour J</h2>
            <p className="text-xs text-[#9BA8C2] mt-1">
              Liste alphabétique imprimable en cas de coupure réseau, et réinitialisation avant l’ouverture des portes.
            </p>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="w-full min-h-[46px] px-4 rounded-lg border border-[#D4AF37]/45 text-[#D4AF37] text-sm font-medium hover:bg-[#D4AF37]/10 transition-colors inline-flex items-center justify-center gap-2"
          >
            <Printer className="w-4 h-4" />
            Imprimer la liste de secours ({participants.length} invités)
          </button>

          <div className="pt-3 border-t border-white/8 space-y-2.5">
            <p className="text-xs font-medium text-[#9BA8C2]">Réinitialisation sécurisée</p>
            {pendingReset ? (
              <div className="rounded-lg bg-red-950/50 border border-red-500/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-red-100">
                  {pendingReset === 'scans' && 'Remettre tous les billets à « NON SCANNÉ » ?'}
                  {pendingReset === 'demo' && 'Restaurer les 5 invités de démonstration ?'}
                  {pendingReset === 'all' && 'Supprimer définitivement tous les billets et logs de test ?'}
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPendingReset(null)}
                    className="px-3 py-1.5 rounded-md border border-white/20 text-xs text-white"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={handleConfirmReset}
                    className="px-3 py-1.5 rounded-md bg-red-600 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                  >
                    {resetBusy ? 'Traitement…' : 'Confirmer'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setPendingReset('scans')}
                  className="min-h-[40px] px-3.5 rounded-lg border border-amber-500/35 text-xs font-medium text-amber-300 hover:bg-amber-500/10 inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Réinitialiser les scans
                </button>
                <button
                  type="button"
                  onClick={() => setPendingReset('demo')}
                  className="min-h-[40px] px-3.5 rounded-lg border border-white/15 text-xs font-medium text-[#C4CDE0] hover:bg-white/5"
                >
                  Restaurer la démo
                </button>
                <button
                  type="button"
                  onClick={() => setPendingReset('all')}
                  className="min-h-[40px] px-3.5 rounded-lg border border-red-500/35 text-xs font-medium text-red-400 hover:bg-red-500/10 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Effacer les tests
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Hostinger PHP/MySQL Deliverables Browser */}
      <section className="rounded-xl bg-[#0D1528] border border-[#D4AF37]/25 overflow-hidden">
        <div className="p-6 border-b border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Server className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-[#F8F5EC]">
                Pack de déploiement Hostinger (PHP 8+ / MySQL)
              </h2>
              <p className="text-xs text-[#9BA8C2] mt-1">
                Inclut <span className="font-mono text-[#C4CDE0]">schema.sql</span>, <span className="font-mono text-[#C4CDE0]">config.php</span>, <span className="font-mono text-[#C4CDE0]">api.php</span> (avec <span className="font-mono text-[#C4CDE0]">SELECT ... FOR UPDATE</span>), <span className="font-mono text-[#C4CDE0]">.htaccess</span>, <span className="font-mono text-[#C4CDE0]">index.html</span> et le guide 5 étapes.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleZip}
            disabled={zipBusy}
            className="min-h-[44px] px-5 rounded-lg bg-[#D4AF37] text-[#060B18] text-sm font-semibold hover:bg-[#E5C454] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {zipBusy ? 'Préparation…' : 'Télécharger le pack ZIP'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr]">
          <div className="border-b lg:border-b-0 lg:border-r border-white/10 p-3 flex lg:flex-col gap-1.5 overflow-x-auto">
            {files.map((f) => (
              <button
                key={f.name}
                type="button"
                onClick={() => setSelectedFile(f.name)}
                className={`text-left px-3 py-2.5 rounded-lg transition-colors shrink-0 lg:shrink ${
                  selectedFile === f.name
                    ? 'bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#D4AF37]'
                    : 'border border-transparent text-[#C4CDE0] hover:bg-white/5'
                }`}
              >
                <div className="font-mono text-xs font-semibold">{f.name}</div>
                <div className="text-[11px] text-[#9BA8C2] mt-0.5 hidden lg:block">{f.description}</div>
              </button>
            ))}
          </div>

          <div className="p-4 bg-[#060B18]">
            <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/10">
              <span className="font-mono text-xs text-[#D4AF37]">{selectedFile}</span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="min-h-[34px] px-3 rounded-md border border-white/15 text-xs text-[#C4CDE0] hover:text-white inline-flex items-center gap-1.5"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCode ? 'Copié' : 'Copier'}
              </button>
            </div>
            <pre className="text-xs font-mono text-[#D5DCEB] leading-relaxed overflow-auto max-h-[360px] whitespace-pre">
              {loadingCode ? 'Chargement…' : fileContent}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
