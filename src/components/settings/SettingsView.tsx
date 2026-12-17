// Aquadro POS Algérie V2 — Paramètres du Système & Configuration Fiscale
// Design sobre blanc ERP, gestion profil fiscal DGI (IFU / Régime Réel), imprimantes 58/80mm, sauvegardes & sync

import React, { useState, useEffect } from 'react';
import { printerService } from '../../services/printer.service';
import { backupService } from '../../services/backup.service';
import { syncService } from '../../services/sync.service';
import { authService } from '../../services/auth.service';
import { db } from '../../db/sqlite';
import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { compressImageFileToDataUrl, safeLocalStorageSet, saveStoreLogoSafely } from '../../utils/storageSafety';

const isTauri = typeof window !== 'undefined' && typeof (window as any).__TAURI_INTERNALS__?.invoke === 'function';

async function invoke(cmd: string, args?: any): Promise<any> {
  if (cmd === 'get_store') {
    return await authService.getStore();
  }
  if (cmd === 'update_store') {
    await authService.updateStore(args?.store, args?.token);
    return {};
  }
  if (isTauri) {
    return await tauriInvoke(cmd, args);
  }
  if (cmd === 'verify_danger_zone') {
    const { usageSessionService } = await import('../../services/usageSession.service');
    const check = await usageSessionService.verifyRecoveryCode(String(args?.secret || ''));
    if (!check.valid) {
      throw new Error(check.error || 'Code secret ou PIN Propriétaire invalide');
    }
    return true;
  }
  return {};
}
import { Store, FiscalProfile } from '../../types/database';
import { useToast } from '../common/Toast';
import { AlgeriaCities } from '../../data/AlgeriaCities';
import {
  Store as StoreIcon,
  FileSpreadsheet,
  Printer,
  Database,
  Cloud,
  CheckCircle2,
  Save,
  RotateCcw,
  Upload,
  Download,
  AlertTriangle,
  AlertCircle,
  Trash2,
  ShieldCheck,
  HardDrive,
  Folder,
  Bike,
  FileText,
  Sliders,
  FolderOpen,
  FolderArchive,
  ArrowRight,
  Sparkles
} from 'lucide-react';

import { updateService, UpdateState } from '../../services/update.service';
import { PeriodicReportsSection } from './PeriodicReportsSection';
import { TicketDesignerSection } from './TicketDesignerSection';
import { UsageSessionsSection } from './UsageSessionsSection';
import { LicenseSettingsSection } from './LicenseSettingsSection';
import { drawerLogService, DrawerLogEntry } from '../../services/drawerLog.service';
import { logger } from '../../services/logger.service';
import { useAuth } from '../../hooks/useAuth';
import { APP_VERSION } from '../../constants/app';

type TabKey = 'store' | 'fiscal' | 'hardware' | 'ticket' | 'backup' | 'reports' | 'sessions' | 'sync' | 'updates' | 'license';

export const SettingsView: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<TabKey>('store');
  const [updateState, setUpdateState] = useState<UpdateState>(updateService.getState());
  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState<boolean>(() => updateService.isAutoUpdateEnabled());

  // Contrôle & Audit du Tiroir-Caisse
  const [allowManualDrawer, setAllowManualDrawer] = useState<boolean>(() => drawerLogService.isManualDrawerAllowed());
  const [drawerLogs, setDrawerLogs] = useState<DrawerLogEntry[]>([]);

  useEffect(() => {
    const unsub = updateService.subscribe((state) => {
      setUpdateState(state);
    });
    return () => unsub();
  }, []);

  // Modal Danger Zone
  const [showDangerModal, setShowDangerModal] = useState(false);
  const [hasAgreed, setHasAgreed] = useState(false);
  const [dangerPin, setDangerPin] = useState('');

  // État Magasin & Fiscalité
  const [store, setStore] = useState<Partial<Store>>({
    name_fr: '',
    name_ar: '',
    address: '',
    wilaya: '',
    commune: '',
    phone: '',
    rc_number: '',
    nif_number: '',
    nis_number: '',
    activity: '',
    fiscal_regime: 'IFU',
    default_tva_rate: 0
  });

  useEffect(() => {
    invoke('get_store').then(storeData => {
      if (storeData) {
        setStore(storeData);
      }
    }).catch(err => console.error("Error loading store:", err));
  }, []);

  // Logo du Magasin
  const [storeLogo, setStoreLogo] = useState<string | null>(() => {
    return localStorage.getItem('aquadro_store_logo') || localStorage.getItem('pizzeria_store_logo');
  });

  useEffect(() => {
    const handleLogoSync = () => {
      const current = localStorage.getItem('aquadro_store_logo') || localStorage.getItem('pizzeria_store_logo');
      setStoreLogo(current);
    };
    window.addEventListener('store_logo_updated', handleLogoSync);
    return () => window.removeEventListener('store_logo_updated', handleLogoSync);
  }, []);

  // Frais de livraison par défaut
  const [defaultDeliveryFee, setDefaultDeliveryFee] = useState<number>(() => {
    const saved = localStorage.getItem('pizzeria_delivery_fee');
    return saved ? parseFloat(saved) || 200 : 200;
  });

  // Imprimante
  const initialPrinterCfg = printerService.getConfig();
  const [printerPaperSize, setPrinterPaperSize] = useState<'58mm' | '80mm'>(initialPrinterCfg.paperWidth || '80mm');
  const [autoPrintReceipt, setAutoPrintReceipt] = useState<boolean>(initialPrinterCfg.autoPrint ?? true);
  const [cutterEnabled, setCutterEnabled] = useState<boolean>(initialPrinterCfg.cutterEnabled !== false);
  const [printersList, setPrintersList] = useState<Array<{ name: string; device_type: string; path_or_id: string; is_default: boolean }>>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>(printerService.getSelectedPrinterName() || '');
  const [isLoadingPrinters, setIsLoadingPrinters] = useState<boolean>(false);

  // Sauvegarde & Restauration
  const [ownerPinForRestore, setOwnerPinForRestore] = useState<string>('');
  const [restoreJson, setRestoreJson] = useState<string>('');
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [runtimePaths, setRuntimePaths] = useState<any>(null);
  const [dbBackups, setDbBackups] = useState<any[]>([]);
  const [integrityStatus, setIntegrityStatus] = useState<string | null>(null);
  const [isBackingUp, setIsBackingUp] = useState<boolean>(false);

  useEffect(() => {
    loadSettings();
  }, []);

  useEffect(() => {
    if (activeTab === 'backup') {
      loadBackupDetails();
    }
    if (activeTab === 'hardware') {
      loadPrinters();
      loadDrawerLogs();
    }
  }, [activeTab]);

  const loadDrawerLogs = async () => {
    try {
      const logs = await drawerLogService.getRecentLogs(35);
      setDrawerLogs(logs);
    } catch (e) {
      console.warn('Erreur chargement logs tiroir:', e);
    }
  };

  const handleToggleManualDrawer = (checked: boolean) => {
    setAllowManualDrawer(checked);
    drawerLogService.setDrawerEnabled(checked);
    showToast(
      checked
        ? "درج النقود مفعّل: يظهر الزر في الشريط العلوي ويفتح تلقائياً عند الدفع نقداً"
        : "تم تعطيل درج النقود: الزر مخفي ولن يفتح تلقائياً عند الدفع",
      'info'
    );
  };

  const handleSelectPrinter = (name: string) => {
    setSelectedPrinter(name);
    printerService.setSelectedPrinterName(name || null);
    showToast(name ? `Imprimante sélectionnée : ${name}` : 'Imprimante par défaut du système activée', 'info');
  };

  const handleTestDrawer = async () => {
    try {
      await printerService.kickCashDrawer('Test Matériel (Paramètres)', user?.name || 'Admin', user?.role, true);
      showToast('Signal impulsion RJ11 envoyé au tiroir-caisse avec succès', 'success');
      await loadDrawerLogs();
    } catch (err: any) {
      showToast(`Erreur tiroir-caisse : ${err.message}`, 'error');
    }
  };

  const loadBackupDetails = async () => {
    try {
      const paths = await backupService.getRuntimePaths();
      if (paths) setRuntimePaths(paths);
      const list = await backupService.listBackups();
      setDbBackups(list);
    } catch (e) {
      console.warn('Erreur chargement détails sauvegarde:', e);
    }
  };

  const loadSettings = async () => {
    try {
      const storeData = await invoke('get_store');
      if (storeData) {
        setStore(storeData);
      }
      const count = await syncService.getPendingCount();
      setPendingSyncCount(count);
      
      const savedLogo = localStorage.getItem('aquadro_store_logo') || localStorage.getItem('pizzeria_store_logo');
      if (savedLogo) setStoreLogo(savedLogo);
    } catch (err) {
      console.error('Erreur chargement paramètres:', err);
    }
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await invoke('update_store', {
        token: authService.getSessionToken() || localStorage.getItem('aquadro_session_token') || null,
        store: {
          id: store.id || 'store-alg-01',
          name_fr: store.name_fr || '',
          name_ar: store.name_ar || '',
          wilaya: store.wilaya || '',
          commune: store.commune || '',
          address: store.address || '',
          phone: store.phone || '',
          email: store.email || null,
          rc_number: store.rc_number || '',
          nif_number: store.nif_number || '',
          nis_number: store.nis_number || '',
          ai_number: store.ai_number || 'AI-0000',
          fiscal_regime: store.fiscal_regime || 'IFU',
          default_tva_rate: store.fiscal_regime === 'IFU' ? 0 : (store.default_tva_rate || 0),
          receipt_header: store.receipt_header || null,
          receipt_footer: store.receipt_footer || null,
          currency: store.currency || 'DZD',
          is_active: store.is_active !== undefined ? store.is_active : 1,
          created_at: store.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString()
        }
      });
      safeLocalStorageSet('pizzeria_delivery_fee', defaultDeliveryFee.toString());
      showToast('Configuration magasin enregistrée avec succès', 'success');
    } catch (err: any) {
      showToast(`Erreur : ${err.message}`, 'error');
    }
  };

  const handleChangePaperSize = (size: '58mm' | '80mm') => {
    setPrinterPaperSize(size);
    const cfg = printerService.getConfig();
    printerService.saveConfig({ ...cfg, paperWidth: size });
  };

  const handleToggleAutoPrint = (enabled: boolean) => {
    setAutoPrintReceipt(enabled);
    const cfg = printerService.getConfig();
    printerService.saveConfig({ ...cfg, autoPrint: enabled });
  };

  const handleToggleCutter = (enabled: boolean) => {
    setCutterEnabled(enabled);
    const cfg = printerService.getConfig();
    printerService.saveConfig({ ...cfg, cutterEnabled: enabled });
    showToast(
      enabled
        ? "Découpe automatique activée (pour imprimantes avec massicot motorisé)"
        : "Découpe automatique désactivée (recommandé pour POS-80 à découpe manuelle)",
      'info'
    );
  };

  const handleTestPrint = async () => {
    try {
      await printerService.printReceipt({
        storeName: store.name_fr || 'Aquadro POS Gourmet',
        storeNameAr: store.name_ar || 'أكوادرو بيتزا غورميه',
        storeAddress: store.address || 'Alger, Algérie',
        storePhone: store.phone || '0550 00 00 00',
        receiptNumber: 'TKT-TEST-0001',
        dateTime: new Date().toLocaleString('fr-FR'),
        cashierName: 'Testeur POS',
        items: [
          { name: 'Pizza Margherita Royale', variant: 'Large', quantity: 1, unitPrice: 850, total: 850, supplements: ['Fromage Mozzarella Extra'] },
          { name: 'Canette Boisson Fraîche 33cl', quantity: 2, unitPrice: 150, total: 300 }
        ],
        subtotal: 1150,
        discountTotal: 0,
        taxAmount: store.fiscal_regime === 'REEL' ? 218 : 0,
        taxRate: store.fiscal_regime === 'REEL' ? 0.19 : 0,
        grandTotal: 1150,
        payments: [{ method: 'CASH', amount: 1150, tendered: 1500, change: 350 }],
        footerMessage: 'Merci pour votre confiance ! شكراً لزيارتكم ونسعد بخدمتكم دائماً.',
        paperWidth: printerPaperSize
      }, true);
      showToast('Ticket de test thermique envoyé avec succès à l\'imprimante', 'success');
    } catch (err: any) {
      showToast(`Erreur impression : ${err.message}`, 'error');
    }
  };

  const handleTestDiagnostic = async () => {
    try {
      await printerService.printDiagnosticReceipt(true);
      showToast('Ticket de test diagnostic matériel POS-80 envoyé avec succès', 'success');
    } catch (err: any) {
      showToast(`Erreur impression diagnostic : ${err.message}`, 'error');
    }
  };

  const loadPrinters = async () => {
    try {
      setIsLoadingPrinters(true);
      const list = await printerService.getAvailablePrinters();
      setPrintersList(list);
    } catch (e) {
      console.warn('Could not load hardware printers:', e);
    } finally {
      setIsLoadingPrinters(false);
    }
  };

  const handleCreateSqliteBackup = async () => {
    try {
      setIsBackingUp(true);
      const meta = await backupService.createBackup('manuel');
      if (meta) {
        showToast(`Instantané SQLite créé avec succès (${meta.filename})`, 'success');
        await loadBackupDetails();
      }
    } catch (err: any) {
      showToast(`Erreur sauvegarde SQLite : ${err.message || err}`, 'error');
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleCheckIntegrity = async () => {
    try {
      const report = await backupService.verifyDatabaseIntegrity();
      if (report.is_healthy) {
        setIntegrityStatus('Base saine et intègre (PRAGMA integrity_check: OK)');
        showToast('Intégrité de la base de données vérifiée : 100% Saine', 'success');
      } else {
        setIntegrityStatus(`Problème détecté : ${report.checks.join(', ')}`);
        showToast('Avertissement sur l\'intégrité de la base', 'error');
      }
    } catch (err: any) {
      showToast(`Erreur test intégrité : ${err.message || err}`, 'error');
    }
  };

  const handleExportBackup = async () => {
    try {
      const meta = await backupService.exportJsonBackup();
      showToast(`Sauvegarde JSON exportée avec succès (${meta.filename})`, 'success');
    } catch (err: any) {
      showToast(`Erreur sauvegarde JSON : ${err.message || err}`, 'error');
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async event => {
      const content = event.target?.result as string;
      setRestoreJson(content);
      showToast('Fichier de sauvegarde chargé. Veuillez entrer le code PIN Propriétaire pour restaurer.', 'info');
    };
    reader.readAsText(file);
  };

  const handleExecuteRestore = async () => {
    if (!restoreJson) {
      showToast('Veuillez d\'abord charger un fichier de sauvegarde JSON valide.', 'warning');
      return;
    }
    if (!ownerPinForRestore) {
      showToast('Veuillez renseigner le code PIN Propriétaire.', 'warning');
      return;
    }

    try {
      await backupService.restoreBackup(restoreJson, ownerPinForRestore);
      showToast('Base de données restaurée avec succès ! Rechargement...', 'success');
      setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (err: any) {
      showToast(`Erreur restauration : ${err.message}`, 'error');
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const base64 = await compressImageFileToDataUrl(file, { maxDimension: 360, quality: 0.85 });
      setStoreLogo(base64);
      const ok = saveStoreLogoSafely(base64);
      window.dispatchEvent(new Event('store_logo_updated'));
      if (ok) {
        showToast('Logo du magasin mis à jour', 'success');
      } else {
        showToast('Image trop volumineuse pour le stockage local, veuillez choisir une image plus légère', 'warning');
      }
    } catch {
      showToast('Erreur lors du chargement du logo', 'error');
    }
  };

  const handleFullFactoryReset = async () => {
    try {
      const token = authService.getSessionToken() || localStorage.getItem('aquadro_session_token') || '';
      
      // Vérification stricte : code secret Setup Charter (verify_danger_zone) ou PIN Propriétaire (Owner exclusivement)
      let valid = false;
      try {
        valid = await invoke('verify_danger_zone', { secret: dangerPin, token });
      } catch (e: any) {
        const ownerCheck = await authService.verifyOwnerPin(dangerPin);
        if (ownerCheck.valid && ownerCheck.user?.role === 'owner') {
          valid = true;
        } else {
          throw new Error(e?.message || e || 'Accès refusé : Code secret Setup Charter ou PIN Propriétaire (Owner) requis.');
        }
      }
      if (!valid) return;
      
      try {
        showToast('Création de la sauvegarde en cours...', 'info');
        await backupService.createBackup();
      } catch (backupErr) {
        console.warn('Backup before reset skipped:', backupErr);
      }
      
      showToast('Effacement de la base de données en cours...', 'info');
      await import('../../db/sqlite').then(async ({ db }) => {
        await db.resetAll();
      });

      localStorage.removeItem('aquadro_setup_completed');
      localStorage.removeItem('pizzeria_setup_completed');
      localStorage.removeItem('aquadro_store_logo');
      localStorage.removeItem('aquadro_session_token');
      localStorage.removeItem('pizzeria_defaults_cleaned_v1_0_2');
      
      showToast('Système réinitialisé avec succès. Redémarrage...', 'success');
      setTimeout(() => {
        window.location.reload();
      }, 1200);
    } catch (error: any) {
      showToast(`Erreur réinitialisation: ${error?.message || error}`, 'error');
    }
  };

  return (
    <div className="flex-1 bg-[#FFF8EF] p-4 flex flex-col overflow-hidden text-xs select-none">
      {/* En-tête */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">Paramètres Généraux du Système</h2>
          <span className="text-[11px] text-gray-500">
            Profil fiscal algérien DGI, matériel caisse, sauvegardes locales et synchronisation
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => logger.openReportsFolder()}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-semibold shadow-2xs transition-colors cursor-pointer text-xs"
            title="Ouvrir le dossier local des rapports"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#E87524]" />
            <span>مجلد التقارير</span>
          </button>

          <button
            type="button"
            onClick={() => logger.openLogsFolder()}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-semibold shadow-2xs transition-colors cursor-pointer text-xs"
            title="Ouvrir le dossier de tous les événements et historique"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
            <span>سجلات النشاط (سجل كل ما حدث)</span>
          </button>
        </div>
      </div>

      {/* Onglets blancs épurés */}
      <div className="flex space-x-1 border-b border-[#E9DCCB] bg-white px-3 pt-2 rounded-t border">
        <button
          onClick={() => setActiveTab('store')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors ${
            activeTab === 'store'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <StoreIcon className="w-4 h-4" />
          <span>Fiche Magasin</span>
        </button>

        <button
          onClick={() => setActiveTab('fiscal')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors ${
            activeTab === 'fiscal'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Régime Fiscal DGI</span>
        </button>

        <button
          onClick={() => setActiveTab('hardware')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors ${
            activeTab === 'hardware'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <Printer className="w-4 h-4" />
          <span>Matériel & Caisse</span>
        </button>

        <button
          onClick={() => setActiveTab('ticket')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors ${
            activeTab === 'ticket'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <Sliders className="w-4 h-4" />
          <span>تخصيص التيكيت (Ticket)</span>
        </button>

        <button
          onClick={() => setActiveTab('backup')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors ${
            activeTab === 'backup'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <Database className="w-4 h-4" />
          <span>Sauvegardes Locales</span>
        </button>

        <button
          onClick={() => setActiveTab('reports')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors ${
            activeTab === 'reports'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Rapports & PDF (التقارير)</span>
        </button>

        <button
          onClick={() => setActiveTab('sessions')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors cursor-pointer ${
            activeTab === 'sessions'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <FolderArchive className="w-4 h-4 text-[#E87524]" />
          <span>فترات الاستخدام والأرشيف والتهيئة (Sessions & Formatage)</span>
        </button>

        <button
          onClick={() => setActiveTab('sync')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors ${
            activeTab === 'sync'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <Cloud className="w-4 h-4" />
          <span>Synchronisation Cloud</span>
        </button>

        <button
          onClick={() => setActiveTab('updates')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors ${
            activeTab === 'updates'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <RotateCcw className="w-4 h-4" />
          <span>Mises à Jour</span>
          {updateState.status === 'available' && (
            <span className="w-2 h-2 rounded-full bg-[#E87524] animate-pulse" />
          )}
        </button>

        <button
          onClick={() => setActiveTab('license')}
          className={`px-3 py-2 font-bold flex items-center space-x-2 border-b-2 text-xs transition-colors ${
            activeTab === 'license'
              ? 'border-[#E87524] text-[#D46317] bg-[#FFF3EB]/40'
              : 'border-transparent text-gray-600 hover:text-gray-900'
          }`}
        >
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>الترخيص والحماية (Licence)</span>
        </button>
      </div>

      {/* Contenu principal */}
      <div className="flex-1 bg-white border border-[#E9DCCB] border-t-0 p-5 overflow-y-auto rounded-b">
        {/* TAB 1: IDENTITÉ MAGASIN */}
        {activeTab === 'store' && (
          <form onSubmit={handleSaveStore} className="max-w-3xl space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-gray-700 font-bold mb-1">Raison Sociale (Français)</label>
                <input
                  type="text"
                  value={store.name_fr || ''}
                  onChange={e => setStore({ ...store, name_fr: e.target.value })}
                  className="w-full p-2 border border-[#E9DCCB] rounded text-xs text-gray-900"
                  required
                />
              </div>
              <div>
                <label className="block text-gray-700 font-bold mb-1">الاسم التجاري (بالعربية)</label>
                <input
                  type="text"
                  value={store.name_ar || ''}
                  onChange={e => setStore({ ...store, name_ar: e.target.value })}
                  className="w-full p-2 border border-[#E9DCCB] rounded text-xs text-gray-900 text-right"
                  dir="rtl"
                />
              </div>
            </div>

            {/* Upload Logo */}
            <div className="pt-2 pb-2 border-b border-gray-100">
              <label className="block text-gray-700 font-bold mb-2">Logo du Magasin (Pour Impression sur Ticket)</label>
              <div className="flex items-center space-x-4">
                {storeLogo ? (
                  <div className="relative w-20 h-20 border border-[#E9DCCB] rounded p-1 bg-gray-50 flex items-center justify-center">
                    <img src={storeLogo} alt="Logo" className="max-w-full max-h-full object-contain" />
                    <button
                      type="button"
                      onClick={() => {
                        setStoreLogo(null);
                        localStorage.removeItem('aquadro_store_logo');
                        localStorage.removeItem('pizzeria_store_logo');
                        window.dispatchEvent(new Event('store_logo_updated'));
                      }}
                      className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 shadow hover:bg-red-600"
                    >
                      <AlertTriangle className="w-3 h-3 hidden" /> {/* Just to ignore unused import if needed */}
                      <span className="w-4 h-4 flex items-center justify-center text-xs">x</span>
                    </button>
                  </div>
                ) : (
                  <div className="w-20 h-20 border-2 border-dashed border-[#E9DCCB] rounded bg-gray-50 flex flex-col items-center justify-center text-gray-400">
                    <StoreIcon className="w-6 h-6 mb-1" />
                    <span className="text-[9px]">Aucun logo</span>
                  </div>
                )}
                <div className="flex-1">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="block w-full text-xs text-gray-500 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-[#FFF3EB] file:text-[#D46317] hover:file:bg-blue-100"
                  />
                  <p className="text-[10px] text-gray-500 mt-1">
                    L'image sera convertie en noir et blanc pour l'imprimante thermique. Format carré recommandé.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="block text-gray-700 font-bold mb-1">Wilaya</label>
                <select
                  value={store.wilaya || ''}
                  onChange={e => {
                    const selectedWilaya = e.target.value;
                    let newCommune = store.commune;
                    if (selectedWilaya) {
                      const wilayaCode = parseInt(selectedWilaya.split(' - ')[0], 10);
                      const communes = AlgeriaCities.getCommunes(wilayaCode);
                      if (communes.length > 0) newCommune = communes[0];
                    }
                    setStore({ ...store, wilaya: selectedWilaya, commune: newCommune });
                  }}
                  className="w-full p-2 border border-[#E9DCCB] rounded text-xs text-gray-900 bg-white"
                >
                  <option value="">Sélectionner une wilaya</option>
                  {AlgeriaCities.getWilayas().map(w => (
                    <option key={w.code} value={w.label}>{w.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-gray-700 font-bold mb-1">Commune / Daira</label>
                <select
                  value={store.commune || ''}
                  onChange={e => setStore({ ...store, commune: e.target.value })}
                  className="w-full p-2 border border-[#E9DCCB] rounded text-xs text-gray-900 bg-white"
                >
                  {store.wilaya ? (
                    AlgeriaCities.getCommunes(parseInt(store.wilaya.split(' - ')[0], 10)).map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))
                  ) : (
                    <option value="">Sélectionnez d'abord une wilaya</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-gray-700 font-bold mb-1">Téléphone Magasin</label>
                <input
                  type="text"
                  value={store.phone || ''}
                  onChange={e => setStore({ ...store, phone: e.target.value })}
                  className="w-full p-2 border border-[#E9DCCB] rounded text-xs text-gray-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-gray-700 font-bold mb-1">Adresse Complète</label>
              <input
                type="text"
                value={store.address || ''}
                onChange={e => setStore({ ...store, address: e.target.value })}
                className="w-full p-2 border border-[#E9DCCB] rounded text-xs text-gray-900"
              />
            </div>

            <div className="grid grid-cols-3 gap-4 pt-2 border-t border-gray-100">
              <div>
                <label className="block text-gray-700 font-bold mb-1">Registre de Commerce (RC)</label>
                <input
                  type="text"
                  value={store.rc_number || ''}
                  onChange={e => setStore({ ...store, rc_number: e.target.value })}
                  className="w-full p-2 border border-[#E9DCCB] rounded text-xs font-mono text-gray-900"
                  placeholder=""
                />
              </div>
              <div>
                <label className="block text-gray-700 font-bold mb-1">NIF (Identification Fiscale)</label>
                <input
                  type="text"
                  value={store.nif_number || ''}
                  onChange={e => setStore({ ...store, nif_number: e.target.value })}
                  className="w-full p-2 border border-[#E9DCCB] rounded text-xs font-mono text-gray-900"
                  placeholder=""
                />
              </div>
              <div>
                <label className="block text-gray-700 font-bold mb-1">NIS (Identification Statistique)</label>
                <input
                  type="text"
                  value={store.nis_number || ''}
                  onChange={e => setStore({ ...store, nis_number: e.target.value })}
                  className="w-full p-2 border border-[#E9DCCB] rounded text-xs font-mono text-gray-900"
                  placeholder=""
                />
              </div>
            </div>

            <div>
              <label className="block text-gray-700 font-bold mb-1">Activité Commerciale Déclarée</label>
              <input
                type="text"
                value={store.activity || ''}
                onChange={e => setStore({ ...store, activity: e.target.value })}
                className="w-full p-2 border border-[#E9DCCB] rounded text-xs text-gray-900"
              />
            </div>

            {/* Service Livraison & Pizzeria */}
            <div className="pt-3 pb-3 border-t border-b border-[#E9DCCB] bg-[#FFF8EF]/50 p-3.5 rounded-xl">
              <div className="flex items-center gap-2 mb-2 text-[#E87524]">
                <Bike className="w-5 h-5" />
                <h4 className="font-extrabold text-sm text-[#292522]">Service Livraison Pizzeria</h4>
              </div>
              <p className="text-[11px] text-stone-500 mb-3">
                Configurez le montant ou le gain standard du livreur appliqué automatiquement lors de la sélection de "Livraison" sur l'écran de vente.
              </p>
              <div className="max-w-xs">
                <label className="block text-gray-700 font-bold mb-1">
                  Frais / Gain de Livraison par Défaut (DZD)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={defaultDeliveryFee}
                    onChange={e => setDefaultDeliveryFee(parseFloat(e.target.value) || 0)}
                    className="w-full p-2 border border-[#E9DCCB] rounded-lg text-sm font-black font-mono text-[#E87524] bg-white focus:ring-2 focus:ring-[#E87524]"
                    placeholder=""
                  />
                  <span className="font-bold text-xs text-stone-600">DA</span>
                </div>
                <span className="text-[10px] text-stone-400 mt-1 block">
                  Valeur par défaut : 200 DA (modifiable également par commande au comptoir)
                </span>
              </div>
            </div>

            <div className="pt-3">
              <button
                type="submit"
                className="px-4 py-2 bg-[#E87524] hover:bg-[#D46317] text-white font-bold rounded flex items-center space-x-1.5"
              >
                <Save className="w-4 h-4" />
                <span>Enregistrer les coordonnées</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: RÉGIME FISCAL DGI */}
        {activeTab === 'fiscal' && (
          <form onSubmit={handleSaveStore} className="max-w-2xl space-y-4">
            <div className="p-3 bg-[#FFF3EB] border border-blue-200 rounded text-blue-900 text-xs">
              <span className="font-bold">Directive DGI Algérie :</span>
              <p className="mt-1 text-[11px] leading-relaxed">
                Les commerçants assujettis à l'<strong>IFU (Impôt Forfaitaire Unique)</strong> ne facturent pas de TVA 
                et émettent des tickets/factures en prix TTC direct. 
                Les assujettis au <strong>Régime Réel</strong> appliquent les taux légaux en vigueur (Taux Normal 19%, Taux Réduit 9%, ou Exonéré 0%).
              </p>
            </div>

            <div className="space-y-3">
              <label className="block text-gray-800 font-bold">Sélection du Régime d'Imposition :</label>

              <div className="flex items-center space-x-4 p-3 border border-[#E9DCCB] rounded bg-gray-50">
                <input
                  type="radio"
                  id="regime-ifu"
                  name="fiscal_regime"
                  value="IFU"
                  checked={store.fiscal_regime === 'IFU'}
                  onChange={() => setStore({ ...store, fiscal_regime: 'IFU', default_tva_rate: 0 })}
                  className="w-4 h-4 text-[#E87524]"
                />
                <label htmlFor="regime-ifu" className="cursor-pointer">
                  <div className="font-bold text-gray-900">Régime IFU (Impôt Forfaitaire Unique)</div>
                  <div className="text-[11px] text-gray-500">
                    Non assujetti à la TVA. Ventes directes en TTC. Recommandé pour la majorité des boutiques de détail.
                  </div>
                </label>
              </div>

              <div className="flex items-center space-x-4 p-3 border border-[#E9DCCB] rounded bg-gray-50">
                <input
                  type="radio"
                  id="regime-reel"
                  name="fiscal_regime"
                  value="REEL"
                  checked={store.fiscal_regime === 'REEL'}
                  onChange={() => setStore({ ...store, fiscal_regime: 'REEL', default_tva_rate: 19 })}
                  className="w-4 h-4 text-[#E87524]"
                />
                <label htmlFor="regime-reel" className="cursor-pointer">
                  <div className="font-bold text-gray-900">Régime Réel (Assujetti à la TVA)</div>
                  <div className="text-[11px] text-gray-500">
                    Décomposition HT + TVA (19% standard ou 9% réduit) avec mention obligatoire sur factures.
                  </div>
                </label>
              </div>
            </div>

            {store.fiscal_regime === 'REEL' && (
              <div className="p-3 border border-[#E9DCCB] rounded bg-white space-y-2">
                <label className="block text-gray-800 font-bold">Taux de TVA par défaut pour les compléments :</label>
                <select
                  value={store.default_tva_rate || 19}
                  onChange={e => setStore({ ...store, default_tva_rate: parseFloat(e.target.value) })}
                  className="p-2 border border-[#E9DCCB] rounded text-xs text-gray-900 bg-white"
                >
                  <option value={19}>19% — Taux Normal (Compléments alimentaires, Shakers, Vêtements)</option>
                  <option value={9}>9% — Taux Réduit (Produits diététiques de base spécifiques)</option>
                  <option value={0}>0% — Exonéré</option>
                </select>
              </div>
            )}

            <div className="pt-2">
              <button
                type="submit"
                className="px-4 py-2 bg-[#E87524] hover:bg-[#D46317] text-white font-bold rounded flex items-center space-x-1.5"
              >
                <Save className="w-4 h-4" />
                <span>Appliquer le profil fiscal</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: MATÉRIEL & CAISSE */}
        {activeTab === 'hardware' && (
          <div className="max-w-2xl space-y-5">
            <div>
              <h3 className="font-bold text-gray-900 text-sm mb-1">Imprimante Thermique Ticket de Caisse</h3>
              <p className="text-[11px] text-gray-500 mb-3">
                Prend en charge les formats ESC/POS standard (58mm et 80mm) et les tiroirs-caisses connectés via RJ11.
              </p>

              <div className="grid grid-cols-2 gap-4">
                <div className="p-3 border border-[#E9DCCB] rounded bg-gray-50 col-span-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-gray-700 font-bold text-xs">Imprimante Thermique Détectée :</label>
                    <button
                      type="button"
                      onClick={loadPrinters}
                      disabled={isLoadingPrinters}
                      className="text-xs text-[#E87524] hover:underline flex items-center gap-1 font-semibold"
                    >
                      <RotateCcw className={`w-3.5 h-3.5 ${isLoadingPrinters ? 'animate-spin' : ''}`} />
                      Actualiser la liste
                    </button>
                  </div>
                  <select
                    value={selectedPrinter}
                    onChange={e => handleSelectPrinter(e.target.value)}
                    className="w-full p-2 border border-[#E9DCCB] rounded text-xs bg-white text-gray-900 font-medium"
                  >
                    <option value="">[Imprimante par défaut de Windows / Détection automatique]</option>
                    {printersList.map(p => (
                      <option key={p.name} value={p.name}>
                        {p.name} {p.is_default ? '(Par défaut du système)' : ''} — [{p.device_type}]
                      </option>
                    ))}
                  </select>
                  <p className="text-[10.5px] text-gray-500 mt-1.5">
                    Sélectionnez votre imprimante thermique (ex: Xprinter, POS-80, Epson). Les commandes d'impression directe et d'ouverture du tiroir-caisse lui seront transmises sans aucune fenêtre PowerShell.
                  </p>
                </div>

                <div className="p-3 border border-[#E9DCCB] rounded bg-gray-50">
                  <label className="block text-gray-700 font-bold mb-1">Format de papier ticket :</label>
                  <select
                    value={printerPaperSize}
                    onChange={e => handleChangePaperSize(e.target.value as any)}
                    className="w-full p-2 border border-[#E9DCCB] rounded text-xs bg-white text-gray-900"
                  >
                    <option value="80mm">80 mm (Recommandé - Format standard avec logo et détails)</option>
                    <option value="58mm">58 mm (Format compact économique)</option>
                  </select>
                </div>

                <div className="p-3 border border-[#E9DCCB] rounded bg-gray-50 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-gray-800">Impression automatique</div>
                    <div className="text-[11px] text-gray-500">Imprimer le ticket dès la validation de vente</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoPrintReceipt}
                    onChange={e => handleToggleAutoPrint(e.target.checked)}
                    className="w-4 h-4 text-[#E87524]"
                  />
                </div>

                <div className="p-3 border border-[#E9DCCB] rounded bg-gray-50 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-gray-800">Découpe automatique du papier (Auto-cutter)</div>
                    <div className="text-[11px] text-gray-500">Désactiver pour POS-80 sans massicot motorisé (découpe manuelle)</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={cutterEnabled}
                    onChange={e => handleToggleCutter(e.target.checked)}
                    className="w-4 h-4 text-[#E87524]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 mt-3">
                <button
                  type="button"
                  onClick={handleTestPrint}
                  className="px-3 py-2 bg-[#FFF8EF] hover:bg-gray-200 text-gray-800 font-bold rounded border border-[#E9DCCB] flex items-center space-x-1.5"
                >
                  <Printer className="w-4 h-4 text-gray-600" />
                  <span>Imprimer un ticket de test DZD</span>
                </button>

                <button
                  type="button"
                  onClick={handleTestDiagnostic}
                  className="px-3 py-2 bg-[#FFF3EB] hover:bg-[#FFE5D3] text-[#E87524] font-bold rounded border border-[#E87524] flex items-center space-x-1.5"
                >
                  <FileText className="w-4 h-4 text-[#E87524]" />
                  <span>Test Diagnostic Matériel (Pattern & Langues)</span>
                </button>

                <button
                  type="button"
                  onClick={handleTestDrawer}
                  className="px-3 py-2 bg-[#FFF8EF] hover:bg-gray-200 text-gray-800 font-bold rounded border border-[#E9DCCB] flex items-center space-x-1.5"
                >
                  <RotateCcw className="w-4 h-4 text-gray-600" />
                  <span>Tester l'ouverture du tiroir-caisse</span>
                </button>
              </div>
            </div>

            {/* CONTRÔLE D'ACCÈS & AUDIT DU TIROIR-CAISSE (RJ11) */}
            <div className="pt-4 border-t border-[#E9DCCB] space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#E87524]" />
                    <span>Contrôle & Sécurité du Tiroir-Caisse (RJ11)</span>
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    Gestion des autorisations d'ouverture et suivi chronologique certifié des impulsions RJ11
                  </p>
                </div>

                <button
                  type="button"
                  onClick={loadDrawerLogs}
                  className="px-2.5 py-1 bg-[#FFF8EF] hover:bg-gray-200 text-gray-700 font-bold rounded border border-[#E9DCCB] text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-gray-500" />
                  <span>Actualiser l'historique</span>
                </button>
              </div>

              {/* Option d'activation/désactivation du tiroir-caisse */}
              <div className="p-3 border border-[#E9DCCB] rounded bg-white flex items-center justify-between">
                <div>
                  <div className="font-bold text-gray-800 text-xs flex items-center gap-2">
                    <span>تفعيل درج النقود (Activer le tiroir-caisse RJ11)</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${allowManualDrawer ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                      {allowManualDrawer ? 'مفعّل (Activé)' : 'معطّل (Désactivé)'}
                    </span>
                  </div>
                  <div className="text-[11px] text-gray-500 max-w-xl mt-0.5">
                    عند تفعيل هذا الخيار: يظهر زر فتح الدرج في الشريط العلوي ويفتح تلقائياً عند الدفع نقداً. <strong>عند إلغاء التحديد (تعطيل الدرج):</strong> يختفي الزر من كل الواجهات ولا يفتح الدرج أبداً عند عمليات الدفع.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={allowManualDrawer}
                  onChange={e => handleToggleManualDrawer(e.target.checked)}
                  className="w-4 h-4 text-[#E87524] rounded cursor-pointer"
                />
              </div>

              {/* Table d'Audit & Horodatage des Ouvertures */}
              <div className="border border-[#E9DCCB] rounded-lg overflow-hidden bg-white">
                <div className="px-3 py-2 bg-gray-50 border-b border-[#E9DCCB] flex items-center justify-between">
                  <span className="font-bold text-gray-800 text-xs">
                    Historique des Ouvertures du Tiroir-Caisse (Audit & Horodatage)
                  </span>
                  <span className="text-[10px] text-gray-500 font-mono">
                    Derniers événements ({drawerLogs.length})
                  </span>
                </div>

                <div className="overflow-x-auto max-h-60 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-gray-100/70 text-[10px] text-gray-500 uppercase font-bold border-b border-[#E9DCCB] sticky top-0">
                        <th className="p-2">Date & Heure d'Ouverture</th>
                        <th className="p-2">Utilisateur</th>
                        <th className="p-2">Rôle</th>
                        <th className="p-2">Motif / Déclencheur</th>
                        <th className="p-2 text-right">Impulsion RJ11</th>
                      </tr>
                    </thead>
                    <tbody>
                      {drawerLogs.length > 0 ? (
                        drawerLogs.map((log) => (
                          <tr key={log.id} className="border-b border-gray-100 hover:bg-gray-50/60 font-mono text-[11px]">
                            <td className="p-2 text-gray-800 whitespace-nowrap">
                              {new Date(log.opened_at).toLocaleDateString('fr-FR', {
                                day: '2-digit', month: '2-digit', year: 'numeric'
                              })} à {new Date(log.opened_at).toLocaleTimeString('fr-FR', {
                                hour: '2-digit', minute: '2-digit', second: '2-digit'
                              })}
                            </td>
                            <td className="p-2 font-bold text-gray-900 font-sans">{log.user_name}</td>
                            <td className="p-2">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                log.role === 'owner' || log.role === 'admin'
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-blue-100 text-blue-800'
                              }`}>
                                {log.role === 'owner' ? 'Propriétaire' : log.role === 'admin' ? 'Admin' : log.role === 'cashier' ? 'Caissier' : log.role}
                              </span>
                            </td>
                            <td className="p-2 text-gray-800 font-sans">{log.reason}</td>
                            <td className="p-2 text-right whitespace-nowrap">
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                Signal Envoyé
                              </span>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5} className="p-4 text-center text-gray-400 italic">
                            Aucun événement d'ouverture de tiroir pour le moment. Chaque ouverture (encaissement espèces, test ou manuel) est enregistrée ici avec date et heure précises.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E9DCCB]">
              <h3 className="font-bold text-gray-900 text-sm mb-1">Coupures de Billets en Caisse (Dinars Algériens)</h3>
              <p className="text-[11px] text-gray-500 mb-2">
                Coupures prises en compte pour le comptage de fond de caisse et de clôture Z :
              </p>
              <div className="flex flex-wrap gap-2">
                {['200 DA', '500 DA', '1 000 DA', '2 000 DA', 'Pièces de monnaie'].map((den, idx) => (
                  <span key={idx} className="px-2.5 py-1 bg-[#FFF8EF] border border-[#E9DCCB] rounded font-mono font-bold text-gray-700">
                    {den}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB TICKET DESIGNER */}
        {activeTab === 'ticket' && (
          <TicketDesignerSection onShowToast={showToast} />
        )}

        {/* TAB 4: SAUVEGARDES LOCALES & RESTAURATION */}
        {activeTab === 'backup' && (
          <div className="max-w-3xl space-y-6">
            {/* Architecture Runtime & Emplacements Windows */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2 text-slate-800 font-bold text-sm">
                  <HardDrive className="w-4 h-4 text-[#E87524]" />
                  <span>Architecture des Données Runtime (AppData Découplé)</span>
                </div>
                <span className="text-[10px] bg-green-100 text-green-800 font-bold px-2 py-0.5 rounded-full border border-green-200">
                  Persistance Garantie
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Aquadro POS sépare rigoureusement les binaires applicatifs de vos données de caisse.
                Toutes vos données résident dans l'espace utilisateur Windows sécurisé et persistent après redémarrage, mise à jour ou réinstallation.
              </p>

              {runtimePaths && (
                <div className="grid grid-cols-1 gap-2 pt-2 border-t border-slate-200 text-xs font-mono">
                  <div className="flex items-center justify-between bg-white p-2 rounded border border-slate-200">
                    <span className="text-slate-500 font-sans font-medium">Base de Données SQLite :</span>
                    <span className="text-slate-900 truncate max-w-md select-all" title={runtimePaths.database_path}>
                      {runtimePaths.database_path}
                    </span>
                  </div>
                  <div className="flex items-center justify-between bg-white p-2 rounded border border-slate-200">
                    <span className="text-slate-500 font-sans font-medium">Journaux Rotatifs (Logs) :</span>
                    <span className="text-slate-900 truncate max-w-md select-all" title={runtimePaths.logs_dir}>
                      {runtimePaths.logs_dir}
                    </span>
                  </div>
                  <div className="flex items-center justify-between bg-white p-2 rounded border border-slate-200">
                    <span className="text-slate-500 font-sans font-medium">Dossier des Sauvegardes :</span>
                    <span className="text-slate-900 truncate max-w-md select-all" title={runtimePaths.backups_dir}>
                      {runtimePaths.backups_dir}
                    </span>
                  </div>
                </div>
              )}

              {/* Actions Sauvegarde Native & Intégrité */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleCreateSqliteBackup}
                  disabled={isBackingUp}
                  className="px-3.5 py-2 bg-[#E87524] hover:bg-[#D46317] text-white font-bold rounded text-xs flex items-center space-x-2 shadow-sm transition disabled:opacity-50"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>{isBackingUp ? 'Création en cours...' : 'Créer un Instantané SQLite Atomique (VACUUM INTO)'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCheckIntegrity}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs flex items-center space-x-2 shadow-sm transition"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Tester l'Intégrité de la Base (PRAGMA integrity_check)</span>
                </button>
              </div>

              {integrityStatus && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-800 font-medium flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{integrityStatus}</span>
                </div>
              )}
            </div>

            {/* Liste des Instantanés Physiques */}
            {dbBackups.length > 0 && (
              <div className="bg-white border border-[#E9DCCB] rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-gray-900 text-xs uppercase tracking-wider flex items-center space-x-1.5">
                    <Folder className="w-3.5 h-3.5 text-gray-500" />
                    <span>Instantanés SQLite Disponibles ({dbBackups.length})</span>
                  </h4>
                </div>
                <div className="divide-y divide-gray-100 max-h-48 overflow-y-auto border border-gray-100 rounded">
                  {dbBackups.map((bkp, i) => (
                    <div key={i} className="py-2 px-3 flex items-center justify-between text-xs hover:bg-gray-50">
                      <div>
                        <div className="font-mono font-bold text-gray-800">{bkp.filename}</div>
                        <div className="text-[10px] text-gray-500">{new Date(bkp.created_at).toLocaleString('fr-FR')}</div>
                      </div>
                      <div className="flex items-center space-x-3">
                        <span className="text-[11px] font-mono text-gray-600">
                          {(bkp.size_bytes / 1024).toFixed(1)} Ko
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${bkp.is_valid ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                          {bkp.is_valid ? 'Valide' : 'Invalide'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Sauvegarde JSON Externe */}
            <div className="bg-white border border-[#E9DCCB] rounded-lg p-4 space-y-3">
              <h3 className="font-bold text-gray-900 text-sm mb-1">Export / Migration de Données (Format JSON)</h3>
              <p className="text-[11px] text-gray-500">
                Générez un fichier d'échange universel JSON contenant l'ensemble de vos tables (articles, stocks, ventes, lots FEFO, tiers).
              </p>

              <button
                type="button"
                onClick={handleExportBackup}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-800 text-white font-bold rounded flex items-center space-x-2 text-xs"
              >
                <Download className="w-4 h-4" />
                <span>Exporter le Grand Livre en JSON</span>
              </button>
            </div>

            <div className="pt-4 border-t border-[#E9DCCB]">
              <h3 className="font-bold text-gray-900 text-sm mb-1 text-red-700 flex items-center space-x-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>Zone Sensible : Restauration d'une Sauvegarde</span>
              </h3>
              <p className="text-[11px] text-gray-500 mb-3">
                La restauration remplace les données locales par le contenu du fichier sélectionné. Cette opération exige obligatoirement le <strong>Code PIN du Propriétaire</strong>.
              </p>

              <div className="space-y-3 bg-red-50/50 border border-red-200 p-3 rounded">
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Sélectionner le fichier JSON de sauvegarde :</label>
                  <input
                    type="file"
                    accept=".json"
                    onChange={handleImportBackup}
                    className="block w-full text-xs text-gray-500 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-gray-200 file:text-gray-700 hover:file:bg-gray-300"
                  />
                </div>

                <div>
                  <label className="block text-gray-700 font-bold mb-1">Code PIN Propriétaire (Owner PIN) :</label>
                  <input
                    type="password"
                    maxLength={8}
                    value={ownerPinForRestore}
                    onChange={e => setOwnerPinForRestore(e.target.value)}
                    placeholder="Saisissez le PIN propriétaire..."
                    className="w-64 p-2 border border-[#E9DCCB] rounded text-xs bg-white text-gray-900 font-mono"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleExecuteRestore}
                  disabled={!restoreJson || !ownerPinForRestore}
                  className="px-3 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded disabled:opacity-50 flex items-center space-x-1.5"
                >
                  <Upload className="w-4 h-4" />
                  <span>Exécuter la Restauration des Données</span>
                </button>
              </div>
            </div>

            {/* DANGER ZONE : Réinitialisation */}
            <div className="bg-red-50 border border-red-200 rounded-lg overflow-hidden mt-6">
              <div className="p-4 border-b border-red-200 flex items-center space-x-2">
                <AlertCircle className="w-5 h-5 text-red-600" />
                <span className="font-bold text-red-900">Zone de Danger : Réinitialisation Système</span>
              </div>
              <div className="p-4 space-y-4">
                <p className="text-xs text-red-800">
                  ATTENTION : Cette action effacera immédiatement toutes les transactions (ventes, sessions de caisse, règlements) et remettra la base de données à zéro (état d'usine initial). Cette action est IRRÉVERSIBLE.
                </p>
                
                <button
                  type="button"
                  onClick={() => setActiveTab('sessions')}
                  className="px-4 py-3 bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-bold rounded-xl shadow-xs flex items-center justify-between transition-colors w-full cursor-pointer"
                >
                  <div className="flex items-center space-x-2">
                    <FolderArchive className="w-4 h-4 text-emerald-200" />
                    <span>🔄 إعادة نقطة الصفر وإنشاء مجلد استخدام جديد مع أرشفة السابق بأمان (موصى به حتى لا تختلط البيانات)</span>
                  </div>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const { db } = await import('../../db/sqlite');
                    await db.resetTransactionsOnly();
                    showToast("تم تفريغ كافة المعاملات بنجاح. جاري تحديث الصفحة...", "success");
                    setTimeout(() => window.location.reload(), 1000);
                  }}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded shadow-sm flex items-center space-x-2 transition-colors w-full cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Vider les Transactions Seulement (Garder le catalogue)</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm("Êtes-vous sûr de vouloir supprimer tous les produits, suppléments, dépenses et transactions de test pour démarrer à zéro tout en conservant vos paramètres magasin et mot de passe ?")) {
                      return;
                    }
                    const { db } = await import('../../db/sqlite');
                    await db.resetTestCatalogAndSales();
                    showToast("تم تنظيف كافة المنتجات والمعاملات والإضافات التجريبية بنجاح. جاري التحديث...", "success");
                    setTimeout(() => window.location.reload(), 1000);
                  }}
                  className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded shadow-sm flex items-center space-x-2 transition-colors w-full cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Démarrage Propre : Vider Produits, Suppléments & Ventes de Test (تنظيف شامل للبدء)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('sessions')}
                  className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded shadow-sm flex items-center justify-between transition-colors w-full cursor-pointer"
                >
                  <div className="flex items-center space-x-2">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Formatage complet (التهيئة الشاملة وإعادة ضبط المصنع)</span>
                  </div>
                  <span className="text-[10px] bg-red-800/60 px-2.5 py-0.5 rounded-full font-medium">
                    انتقل لقسم فترات الاستخدام والأرشيف ➔
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB: RAPPORTS PÉRIODIQUES (JOURNALIER 22:00, HEBDO, MENSUEL) */}
        {activeTab === 'reports' && (
          <PeriodicReportsSection store={store} storeLogo={storeLogo} />
        )}

        {/* TAB: GESTION DES DOSSIERS D'EXERCICE & ARCHIVES */}
        {activeTab === 'sessions' && (
          <UsageSessionsSection onShowToast={showToast} />
        )}

        {/* TAB 5: SYNCHRONISATION CLOUD */}
        {activeTab === 'sync' && (
          <div className="max-w-2xl space-y-4">
            <h3 className="font-bold text-gray-900 text-sm mb-1">File d'attente de synchronisation locale (Outbox SQLite)</h3>
            <p className="text-[11px] text-gray-500">
              Le logiciel est 100% autonome et fonctionne sans connexion Internet. Dès qu'une connexion réseau est active, 
              les opérations enregistrées sont synchronisées avec le serveur central PostgreSQL / Supabase de façon idempotente.
            </p>

            <div className="p-3 border border-[#E9DCCB] rounded bg-gray-50 flex items-center justify-between">
              <div>
                <span className="font-bold text-gray-800">Opérations en attente de synchronisation :</span>
                <p className="text-[11px] text-gray-500">Transactions de vente, réceptions de stock, mouvements FEFO</p>
              </div>
              <span className="text-sm font-mono font-bold px-3 py-1 bg-white border border-[#E9DCCB] rounded text-gray-800">
                {pendingSyncCount} en attente
              </span>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={async () => {
                  await syncService.processSyncQueue();
                  const count = await syncService.getPendingCount();
                  setPendingSyncCount(count);
                  showToast('File de synchronisation traitée avec succès', 'success');
                }}
                className="px-3 py-2 bg-[#E87524] hover:bg-[#D46317] text-white font-bold rounded flex items-center space-x-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Synchroniser manuellement maintenant</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 6: MISES À JOUR DU SYSTÈME */}
        {activeTab === 'updates' && (
          <div className="max-w-3xl space-y-6">
            <div>
              <h3 className="text-sm font-bold text-gray-900 border-b pb-2">
                Mises à Jour Automatiques & Intégrité du Système
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                Aquadro POS utilise le moteur officiel Tauri 2 Updater avec vérification cryptographique Minisign et téléchargement HTTPS sécurisé.
              </p>
            </div>

            {/* Carte التحديث التلقائي الصامت في الخلفية */}
            <div className="p-4 bg-gradient-to-r from-amber-50/70 to-orange-50/40 border border-[#E9DCCB] rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-[#E87524]/10 text-[#E87524] rounded-lg">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-stone-900">
                      التحديث التلقائي الصامت في الخلفية (Mises à jour silencieuses)
                    </h4>
                    <p className="text-[11px] text-stone-500 mt-0.5">
                      فحص، تنزيل، وتثبيت الإصدارات الجديدة تلقائياً وبشكل صامت فور صدورها دون إظهار أي نوافذ منبثقة أو مقاطعة الكاسة.
                    </p>
                  </div>
                </div>

                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoUpdateEnabled}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setAutoUpdateEnabled(val);
                      updateService.setAutoUpdateEnabled(val);
                      showToast(
                        val
                          ? 'تم تفعيل التحديث التلقائي الصامت في الخلفية.'
                          : 'تم تعطيل التحديث التلقائي الصامت.',
                        val ? 'success' : 'info'
                      );
                    }}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-stone-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#E87524]"></div>
                </label>
              </div>

              <div className="text-[11px] text-stone-600 bg-white/90 border border-[#E9DCCB] rounded-lg p-2.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-medium">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>حالة التحديث الذكي المستمر :</span>
                </span>
                <span className="font-bold text-[#E87524]">
                  {autoUpdateEnabled ? '✅ نشط ومفعّل (تحديث هادئ في الخلفية)' : '⏸️ متوقف مؤقتاً (فحص يدوي)'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="border border-[#E9DCCB] rounded p-4 bg-gray-50/50">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">Version Installée</span>
                <p className="text-lg font-bold text-gray-900 font-mono mt-0.5">v{APP_VERSION}</p>
                <span className="text-[11px] text-green-700 font-medium flex items-center gap-1 mt-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Canal Production Stable (NSIS Windows)
                </span>
              </div>

              <div className="border border-[#E9DCCB] rounded p-4 bg-gray-50/50">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">Dernière vérification</span>
                <p className="text-xs font-mono text-gray-700 mt-1">
                  {updateState.lastChecked ? new Date(updateState.lastChecked).toLocaleString() : 'Jamais vérifié'}
                </p>
                <span className="text-[11px] text-gray-500 block mt-1">
                  Endpoint : GitHub Releases HTTPS
                </span>
              </div>
            </div>

            {/* État de la mise à jour */}
            {updateState.status === 'checking' && (
              <div className="flex items-center gap-3 p-4 bg-[#FFF3EB] border border-blue-200 rounded text-blue-900 text-xs">
                <RotateCcw className="w-4 h-4 animate-spin text-[#E87524]" />
                <span>Recherche de nouvelles versions publiées en cours...</span>
              </div>
            )}

            {updateState.status === 'available' && updateState.updateInfo && (
              <div className="p-4 bg-indigo-50 border border-indigo-200 rounded space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-ping" />
                    <span className="font-bold text-sm text-indigo-900">
                      Mise à jour v{updateState.updateInfo.version} disponible !
                    </span>
                  </div>
                </div>

                {updateState.updateInfo.body && (
                  <div className="p-3 bg-white border border-indigo-100 rounded text-xs text-gray-700 font-mono whitespace-pre-line max-h-32 overflow-y-auto">
                    {updateState.updateInfo.body}
                  </div>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await updateService.downloadAndInstall();
                    } catch (e: any) {
                      showToast(`Erreur mise à jour: ${e.message}`, 'error');
                    }
                  }}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Télécharger et installer maintenant</span>
                </button>
              </div>
            )}

            {updateState.status === 'downloading' && (
              <div className="p-4 bg-[#FFF3EB] border border-blue-200 rounded space-y-2">
                <div className="flex justify-between text-xs font-bold text-blue-900">
                  <span>Téléchargement en cours...</span>
                  <span>{updateState.progress.percent}%</span>
                </div>
                <div className="w-full bg-blue-200 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#E87524] h-2 rounded-full transition-all"
                    style={{ width: `${updateState.progress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {updateState.status === 'up-to-date' && (
              <div className="flex items-center gap-2 p-3 bg-green-50 border border-green-200 rounded text-green-800 text-xs font-medium">
                <CheckCircle2 className="w-4 h-4 text-green-600" />
                <span>Votre système Aquadro POS est parfaitement à jour (v{APP_VERSION}).</span>
              </div>
            )}

            {updateState.error && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded text-amber-900 text-xs space-y-1">
                <div className="flex items-center gap-2 font-bold">
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                  <span>Information de mise à jour</span>
                </div>
                <p className="text-amber-800">{updateState.error}</p>
              </div>
            )}

            <div className="pt-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const info = await updateService.checkForUpdates(false);
                    if (!info) {
                      showToast('Votre système Aquadro POS est à jour', 'info');
                    } else {
                      showToast(`Nouvelle version v${info.version} détectée !`, 'success');
                    }
                  } catch (e: any) {
                    showToast(`Échec de la recherche: ${e.message}`, 'error');
                  }
                }}
                disabled={updateState.status === 'checking' || updateState.status === 'downloading'}
                className="px-4 py-2 bg-[#E87524] hover:bg-[#D46317] disabled:opacity-50 text-white font-bold text-xs rounded flex items-center space-x-2"
              >
                <RotateCcw className={`w-4 h-4 ${updateState.status === 'checking' ? 'animate-spin' : ''}`} />
                <span>Rechercher les mises à jour maintenant</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 10: LICENCE & HWID AEGIS */}
        {activeTab === 'license' && (
          <LicenseSettingsSection />
        )}
      </div>

      {/* MODAL DANGER ZONE FACTORY RESET */}
      {showDangerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white rounded shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 bg-red-600 text-white flex items-center space-x-2">
              <AlertTriangle className="w-6 h-6" />
              <h2 className="text-lg font-bold">DANGER ZONE : FACTORY RESET</h2>
            </div>
            
            <div className="p-5 overflow-y-auto flex-1">
              <h3 className="font-bold text-gray-900 text-base mb-2">ميثاق الاستخدام</h3>
              <div className="text-sm text-gray-700 text-right direction-rtl space-y-2 border border-[#E9DCCB] p-4 rounded bg-gray-50 mb-4 h-48 overflow-y-auto">
                <p>بموافقتك على استخدام هذا النظام (Aquadro POS)، فإنك تتعهد وتوافق على الميثاق التالي:</p>
                <ul className="list-disc pr-5 space-y-1">
                  <li>النظام مصمم لتسهيل عمليات البيع والإدارة، ولا يتحمل المطور أي مسؤولية عن أخطاء إدخال البيانات أو ضياعها.</li>
                  <li>رمز قاعدة البيانات (DB PIN) هو مسؤوليتك الخاصة. فقدانه أو تسريبه قد يؤدي إلى فقدان بياناتك بالكامل في حال عمل Reset.</li>
                  <li>عند قيامك بطلب (Factory Reset)، توافق على أن النظام سيقوم بمسح كافة البيانات من الجهاز نهائياً بعد استخراج نسخة احتياطية.</li>
                  <li>يمنع منعاً باتاً الهندسة العكسية للبرنامج أو توزيعه بدون إذن مسبق من المطور بوضلعة يوسف الصديق.</li>
                </ul>
                <p className="mt-4 font-bold">تطوير: بوضلعة يوسف الصديق (Boudelaa Youcef Seddik)</p>
              </div>

              <label className="flex items-start space-x-2 cursor-pointer mb-6 border-b border-[#E9DCCB] pb-4">
                <input
                  type="checkbox"
                  checked={hasAgreed}
                  onChange={e => setHasAgreed(e.target.checked)}
                  className="mt-1 rounded text-red-600 focus:ring-red-500 w-4 h-4"
                />
                <span className="text-sm font-bold text-gray-900">
                  هل أنت موافق على هذا الميثاق ومستعد لحذف جميع البيانات والعودة لنقطة الصفر؟
                </span>
              </label>

              {hasAgreed && (
                <div className="space-y-2 animate-in fade-in duration-300">
                  <label className="block text-gray-800 font-bold text-sm">أدخل رمز PIN الخاص بالمالك (Owner PIN) أو الرمز السري أو RESET:</label>
                  <p className="text-[11px] text-gray-500 mb-2">أدخل رمز الدخول PIN الخاص بحساب المالك لتأكيد مسح كافة البيانات والعودة للبداية.</p>
                  <input
                    type="password"
                    value={dangerPin}
                    onChange={e => setDangerPin(e.target.value)}
                    placeholder="رمز PIN المالك أو RESET..."
                    className="w-full p-2 border border-[#E9DCCB] rounded text-center text-xl font-mono tracking-widest text-gray-900 focus:border-red-500 focus:ring-red-500"
                  />
                </div>
              )}
            </div>

            <div className="p-4 border-t border-[#E9DCCB] bg-gray-50 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setShowDangerModal(false);
                  setHasAgreed(false);
                  setDangerPin('');
                }}
                className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 font-bold rounded"
              >
                إلغاء
              </button>
              
              <button
                type="button"
                onClick={handleFullFactoryReset}
                disabled={!hasAgreed || dangerPin.length < 4}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded flex items-center space-x-2 disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>تنزيل نسخة ثم مسح كل شيء</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
