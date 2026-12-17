import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  cleanupBloatedLocalStorage,
  safeLocalStorageSet,
  safeLocalStorageGet
} from '../src/utils/storageSafety';
import { salesService } from '../src/services/sales.service';
import { printerService, ReceiptPrintData } from '../src/services/printer.service';
import { backupService } from '../src/services/backup.service';
import { db } from '../src/db/sqlite';

function createQuotaLimitedStorage(initialBudget: number) {
  let maxCharsBudget = initialBudget;
  const store = new Map<string, string>();

  const totalChars = () => {
    let total = 0;
    for (const [k, v] of store.entries()) {
      total += k.length + v.length;
    }
    return total;
  };

  return {
    get length() {
      return store.size;
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const strVal = String(v);
      const prevLen = (store.has(k) ? k.length + store.get(k)!.length : 0);
      const nextTotal = totalChars() - prevLen + k.length + strVal.length;
      if (nextTotal > maxCharsBudget) {
        const err = new Error(
          `Failed to execute 'setItem' on 'Storage': Setting the value of '${k}' exceeded the quota.`
        );
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(k, strVal);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    setBudgetToCurrentPlus: (extraChars: number) => {
      maxCharsBudget = totalChars() + extraChars;
    },
    _rawStore: store
  };
}

describe('Storage Quota Resilience & LocalStorage Bloat Prevention', () => {
  const originalLocalStorage = (globalThis as any).localStorage;
  const originalWindow = (globalThis as any).window;

  beforeEach(async () => {
    (globalThis as any).window = globalThis;
    await db.initialize();
  });

  afterEach(() => {
    (globalThis as any).localStorage = originalLocalStorage;
    (globalThis as any).window = originalWindow;
  });

  it('recovers automatically during checkout getNextDailyOrderNumber() when localStorage quota is saturated by legacy receipt & backup dumps', async () => {
    const quotaStorage = createQuotaLimitedStorage(10_000);
    (globalThis as any).localStorage = quotaStorage;

    const todayPrefix = new Date().toISOString().slice(0, 10);
    // Remplir le quota jusqu'au seuil critique uniquement avec les caches redondants (reçus / dump JSON)
    quotaStorage.setItem('aquadro_receipt_template_config', '{"storeName":"Pizzeria"}');
    quotaStorage.setItem('aquadro_web_license_status', '{"is_licensed":true}');
    quotaStorage.setItem('aquadro_db_secret_key', 'secret-123');
    quotaStorage.setItem('pizzeria_held_orders', '[{"id":"held-1"}]');
    quotaStorage.setItem('aquadro_last_backup_json', 'X'.repeat(2500));
    quotaStorage.setItem('aquadro_receipt_TK-20261215-001', 'Y'.repeat(1200));
    quotaStorage.setItem('aquadro_receipt_sale_sale-001', 'Z'.repeat(1000));
    // Verrouiller le plafond à +10 octets seulement (le compteur du jour ne rentre pas sans libération)
    quotaStorage.setBudgetToCurrentPlus(10);

    // Vérifier que le quota est saturé : une écriture directe naïve échoue immédiatement
    expect(() =>
      quotaStorage.setItem(`pizzeria_daily_order_counter_${todayPrefix}`, '99')
    ).toThrow(/exceeded the quota/i);

    // L'appel officiel à getNextDailyOrderNumber doit libérer le quota, persister sans exception et incrémenter proprement
    const first = await salesService.getNextDailyOrderNumber();
    const second = await salesService.getNextDailyOrderNumber();

    expect(first).toBeGreaterThanOrEqual(1);
    expect(second).toBe(first + 1);
    expect(quotaStorage.getItem(`pizzeria_daily_order_counter_${todayPrefix}`)).toBe(String(second));
    expect(quotaStorage.getItem('aquadro_last_backup_json')).toBeNull();
    expect(quotaStorage.getItem('aquadro_receipt_TK-20261215-001')).toBeNull();
    expect(quotaStorage.getItem('aquadro_receipt_sale_sale-001')).toBeNull();

    // Les clés critiques ne doivent JAMAIS être supprimées
    expect(quotaStorage.getItem('aquadro_receipt_template_config')).toBe('{"storeName":"Pizzeria"}');
    expect(quotaStorage.getItem('aquadro_web_license_status')).toBe('{"is_licensed":true}');
    expect(quotaStorage.getItem('aquadro_db_secret_key')).toBe('secret-123');
    expect(quotaStorage.getItem('pizzeria_held_orders')).toBe('[{"id":"held-1"}]');
  });

  it('automatically purges stale daily order counters from previous dates', async () => {
    const quotaStorage = createQuotaLimitedStorage(50_000);
    (globalThis as any).localStorage = quotaStorage;

    const todayPrefix = new Date().toISOString().slice(0, 10);
    quotaStorage.setItem('pizzeria_daily_order_counter_2025-01-01', '42');
    quotaStorage.setItem('pizzeria_daily_order_counter_2025-12-31', '99');

    const current = await salesService.getNextDailyOrderNumber();
    expect(current).toBeGreaterThanOrEqual(1);
    expect(quotaStorage.getItem(`pizzeria_daily_order_counter_${todayPrefix}`)).toBe(String(current));
    expect(quotaStorage.getItem('pizzeria_daily_order_counter_2025-01-01')).toBeNull();
    expect(quotaStorage.getItem('pizzeria_daily_order_counter_2025-12-31')).toBeNull();
  });

  it('keeps incrementing daily order numbers in memory even if localStorage stays completely read-only / locked at 0 quota', async () => {
    const lockedStorage = createQuotaLimitedStorage(0);
    (globalThis as any).localStorage = lockedStorage;

    const n1 = await salesService.getNextDailyOrderNumber();
    const n2 = await salesService.getNextDailyOrderNumber();
    const n3 = await salesService.getNextDailyOrderNumber();

    expect(n2).toBe(n1 + 1);
    expect(n3).toBe(n2 + 1);
    expect(safeLocalStorageSet('test_key', 'val')).toBe(false);
    expect(safeLocalStorageGet('test_key')).toBeNull();
  });

  it('does not leak unbounded per-receipt keys and strictly caps aquadro_receipts_history at 25 entries', () => {
    const storage = createQuotaLimitedStorage(500_000);
    (globalThis as any).localStorage = storage;

    for (let i = 1; i <= 40; i++) {
      const receipt: ReceiptPrintData & { saleId?: string } = {
        saleId: `sale-${i}`,
        receiptNumber: `TK-20261216-${String(i).padStart(3, '0')}`,
        dailyOrderNumber: i,
        dateTime: '16/12/2026 14:00',
        cashierName: 'Caissier',
        orderType: 'SUR_PLACE',
        items: [{ name: 'Pizza Margherita', quantity: 1, unitPrice: 600, total: 600 }],
        totalTTC: 600
      };
      printerService.archiveReceipt(receipt);
    }

    // Aucune clé individuelle `aquadro_receipt_<NUM>` ou `aquadro_receipt_sale_<ID>` ne doit être créée
    const keys = Array.from(storage._rawStore.keys());
    const perReceiptKeys = keys.filter(
      k =>
        (k.startsWith('aquadro_receipt_') || k.startsWith('aquadro_receipt_sale_')) &&
        k !== 'aquadro_receipt_template_config' &&
        k !== 'aquadro_receipts_history'
    );
    expect(perReceiptKeys).toHaveLength(0);

    // L'historique persistant est strictement plafonné à 25 entrées (et non plus 400+ en croissance infinie)
    const historyRaw = storage.getItem('aquadro_receipts_history');
    expect(historyRaw).toBeTruthy();
    const history = JSON.parse(historyRaw!);
    expect(Object.keys(history).length).toBeLessThanOrEqual(25);
    expect(history['TK-20261216-040']).toBeDefined();
    expect(history['TK-20261216-001']).toBeUndefined();

    // La récupération fonctionne à la fois par numéro de ticket et par ID de vente
    expect(printerService.getArchivedReceipt('TK-20261216-040')?.receiptNumber).toBe('TK-20261216-040');
    expect(printerService.getArchivedReceipt('sale-40')?.receiptNumber).toBe('TK-20261216-040');
  });

  it('deduplicates oversized duplicate logo keys (>64KB) while preserving template config', () => {
    const storage = createQuotaLimitedStorage(500_000);
    (globalThis as any).localStorage = storage;

    const hugeLogo = 'data:image/png;base64,' + 'A'.repeat(70_000);
    storage.setItem('aquadro_store_logo', hugeLogo);
    storage.setItem('pizzeria_store_logo', hugeLogo);
    storage.setItem('aquadro_receipt_template_config', '{"showLogo":true}');

    cleanupBloatedLocalStorage();

    expect(storage.getItem('aquadro_store_logo')).toBe(hugeLogo);
    expect(storage.getItem('pizzeria_store_logo')).toBeNull();
    expect(storage.getItem('aquadro_receipt_template_config')).toBe('{"showLogo":true}');
  });

  it('backupService.createBackup never writes full backup JSON dump into localStorage', async () => {
    const storage = createQuotaLimitedStorage(500_000);
    (globalThis as any).localStorage = storage;
    storage.setItem('aquadro_last_backup_json', '{"stale":"dump"}');

    const meta = await backupService.createBackup();
    expect(meta.filename).toContain('aquadro_backup_');
    expect(storage.getItem('aquadro_last_backup_json')).toBeNull();
    expect(storage.getItem('aquadro_last_backup_meta')).toBeTruthy();
  });
});
