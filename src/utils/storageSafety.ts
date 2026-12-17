// Utilitaires de résilience et de gestion sécurisée du stockage local (WebView2 / Navigateur)
// Protège le TPV contre QuotaExceededError (notamment lors de l'encaissement) et nettoie les caches redondants.

const DAILY_COUNTER_PREFIX = 'pizzeria_daily_order_counter_';
const RECEIPT_ITEM_PREFIX = 'aquadro_receipt_';
const RECEIPT_SALE_PREFIX = 'aquadro_receipt_sale_';
const RECEIPTS_HISTORY_KEY = 'aquadro_receipts_history';
const LEGACY_BACKUP_JSON_KEY = 'aquadro_last_backup_json';
const MAX_STORED_RECEIPT_HISTORY = 25;
const MAX_RECEIPT_HISTORY_CHARS = 180_000;

/**
 * Liste de manière sûre les clés présentes dans localStorage (compatible avec les mocks de tests minimaux).
 */
export function getLocalStorageKeys(): string[] {
  if (typeof localStorage === 'undefined') return [];
  const keys: string[] = [];
  try {
    if (typeof localStorage.length === 'number' && typeof localStorage.key === 'function') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (typeof k === 'string') keys.push(k);
      }
    }
  } catch {
    // Ignorer si l'énumération est indisponible
  }
  return keys;
}

/**
 * Compresse et limite `aquadro_receipts_history` à un nombre borné de tickets récents
 * tout en évitant la duplication (numéro de ticket + ID vente).
 */
export function trimReceiptHistoryStorage(maxEntries = MAX_STORED_RECEIPT_HISTORY): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (maxEntries <= 0) {
      localStorage.removeItem(RECEIPTS_HISTORY_KEY);
      return;
    }
    const raw = localStorage.getItem(RECEIPTS_HISTORY_KEY);
    if (!raw) return;

    const history = JSON.parse(raw) as Record<string, any>;
    if (!history || typeof history !== 'object') {
      localStorage.removeItem(RECEIPTS_HISTORY_KEY);
      return;
    }

    const uniqueByReceipt = new Map<string, { key: string; value: any }>();
    for (const [k, v] of Object.entries(history)) {
      if (!v || typeof v !== 'object') continue;
      const canonicalKey = String((v as any).receiptNumber || k);
      uniqueByReceipt.set(canonicalKey, { key: canonicalKey, value: v });
    }

    let currentEntries = Array.from(uniqueByReceipt.values()).slice(-maxEntries);
    const buildJson = (items: Array<{ key: string; value: any }>) => {
      const obj: Record<string, any> = {};
      for (const item of items) obj[item.key] = item.value;
      return JSON.stringify(obj);
    };

    let serialized = buildJson(currentEntries);
    while (serialized.length > MAX_RECEIPT_HISTORY_CHARS && currentEntries.length > 1) {
      currentEntries = currentEntries.slice(Math.ceil(currentEntries.length / 2));
      serialized = buildJson(currentEntries);
    }

    localStorage.setItem(RECEIPTS_HISTORY_KEY, serialized);
  } catch {
    try {
      localStorage.removeItem(RECEIPTS_HISTORY_KEY);
    } catch {}
  }
}

/**
 * Nettoie les caches redondants et clés obsolètes de localStorage qui épuisent le quota WebView2
 * sans jamais supprimer les données critiques (licence, authentification, config imprimante, commandes en attente).
 */
export function cleanupBloatedLocalStorage(options?: {
  keepDailyCounterKey?: string;
  aggressive?: boolean;
}): number {
  if (typeof localStorage === 'undefined') return 0;
  let removedCount = 0;

  try {
    // 1. Supprimer le dump JSON complet hérité qui pouvait occuper plusieurs Mo
    if (localStorage.getItem(LEGACY_BACKUP_JSON_KEY) !== null) {
      localStorage.removeItem(LEGACY_BACKUP_JSON_KEY);
      removedCount++;
    }

    const todayCounterKey = `${DAILY_COUNTER_PREFIX}${new Date().toISOString().slice(0, 10)}`;
    const keepCounter = options?.keepDailyCounterKey || todayCounterKey;
    const keys = getLocalStorageKeys();

    for (const k of keys) {
      // 2. Nettoyer les anciens compteurs journaliers des jours passés
      if (k.startsWith(DAILY_COUNTER_PREFIX)) {
        if (k !== keepCounter) {
          localStorage.removeItem(k);
          removedCount++;
        }
        continue;
      }

      // 3. Purger les anciens reçus individuels non bornés (`aquadro_receipt_*` et `aquadro_receipt_sale_*`)
      // en préservant impérativement la configuration du modèle `aquadro_receipt_template_config`
      if (
        (k.startsWith(RECEIPT_ITEM_PREFIX) || k.startsWith(RECEIPT_SALE_PREFIX)) &&
        k !== 'aquadro_receipt_template_config' &&
        k !== RECEIPTS_HISTORY_KEY
      ) {
        localStorage.removeItem(k);
        removedCount++;
      }
    }

    // 4. Éliminer la duplication de gros logos (> 64 Ko) entre pizzeria_store_logo et aquadro_store_logo
    const primaryLogo = localStorage.getItem('aquadro_store_logo');
    const legacyLogo = localStorage.getItem('pizzeria_store_logo');
    if (primaryLogo && legacyLogo && primaryLogo === legacyLogo && primaryLogo.length > 65_536) {
      localStorage.removeItem('pizzeria_store_logo');
      removedCount++;
    } else if (!primaryLogo && legacyLogo && legacyLogo.length > 65_536) {
      try {
        localStorage.setItem('aquadro_store_logo', legacyLogo);
        localStorage.removeItem('pizzeria_store_logo');
        removedCount++;
      } catch {}
    }

    // 5. Compacter ou libérer l'historique des tickets
    if (options?.aggressive) {
      if (localStorage.getItem(RECEIPTS_HISTORY_KEY) !== null) {
        localStorage.removeItem(RECEIPTS_HISTORY_KEY);
        removedCount++;
      }
      if (localStorage.getItem('aquadro_last_receipt') !== null) {
        localStorage.removeItem('aquadro_last_receipt');
        removedCount++;
      }
    } else {
      trimReceiptHistoryStorage(MAX_STORED_RECEIPT_HISTORY);
    }
  } catch {
    // Ne jamais bloquer l'exécution en cas d'échec de nettoyage
  }

  return removedCount;
}

/**
 * Lecture sécurisée depuis localStorage (ne lève jamais d'exception).
 */
export function safeLocalStorageGet(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Écriture sécurisée dans localStorage avec libération automatique du quota en cas de dépassement.
 * Retourne true si l'écriture a réussi, false sinon (sans jamais planter l'application).
 */
export function safeLocalStorageSet(
  key: string,
  value: string,
  options?: { keepDailyCounterKey?: string }
): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    const keepDaily =
      options?.keepDailyCounterKey ||
      (key.startsWith(DAILY_COUNTER_PREFIX) ? key : undefined);

    cleanupBloatedLocalStorage({
      keepDailyCounterKey: keepDaily,
      aggressive: false
    });

    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      if (key !== RECEIPTS_HISTORY_KEY && key !== 'aquadro_last_receipt') {
        cleanupBloatedLocalStorage({
          keepDailyCounterKey: keepDaily,
          aggressive: true
        });
        try {
          if (key !== 'aquadro_drawer_open_logs') {
            const logsRaw = localStorage.getItem('aquadro_drawer_open_logs');
            if (logsRaw && logsRaw.length > 10_000) {
              localStorage.removeItem('aquadro_drawer_open_logs');
            }
          }
          localStorage.setItem(key, value);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }
}

/**
 * Suppression sécurisée depuis localStorage.
 */
export function safeLocalStorageRemove(key: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(key);
  } catch {}
}

/**
 * Écriture sécurisée dans sessionStorage (ne lève jamais QuotaExceededError).
 */
export function safeSessionStorageSet(key: string, value: string): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    sessionStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Redimensionne et compresse une image téléversée (logo ou photo produit) avant stockage Base64
 * afin de préserver la réactivité et éviter d'épuiser le quota localStorage / SQLite.
 */
export async function compressImageFileToDataUrl(
  file: File,
  options?: { maxDimension?: number; quality?: number }
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Impossible de lire le fichier image.'));
    };
    reader.onerror = () => reject(reader.error || new Error('Erreur lecture image.'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return rawDataUrl;
  }

  const maxDim = options?.maxDimension ?? 360;
  const quality = options?.quality ?? 0.82;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = rawDataUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return rawDataUrl;

    if (srcW <= maxDim && srcH <= maxDim && rawDataUrl.length <= 80_000) {
      return rawDataUrl;
    }

    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;

    ctx.drawImage(img, 0, 0, targetW, targetH);

    const isPng = file.type === 'image/png';
    let compressed = isPng
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/webp', quality);

    if (!compressed.startsWith('data:image/')) {
      compressed = canvas.toDataURL('image/jpeg', quality);
    }

    if (isPng && compressed.length > 150_000) {
      const webp = canvas.toDataURL('image/webp', quality);
      if (webp.startsWith('data:image/webp') && webp.length < compressed.length) {
        compressed = webp;
      } else {
        const jpeg = canvas.toDataURL('image/jpeg', quality);
        if (jpeg.length < compressed.length) compressed = jpeg;
      }
    }

    return compressed.length < rawDataUrl.length ? compressed : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

/**
 * Enregistre le logo du magasin de façon sûre dans localStorage sans duplication excessive ni dépassement de quota.
 */
export function saveStoreLogoSafely(base64: string): boolean {
  if (!base64) return false;
  const savedPrimary = safeLocalStorageSet('aquadro_store_logo', base64);
  if (base64.length <= 65_536) {
    safeLocalStorageSet('pizzeria_store_logo', base64);
  } else {
    safeLocalStorageRemove('pizzeria_store_logo');
  }
  return savedPrimary;
}

