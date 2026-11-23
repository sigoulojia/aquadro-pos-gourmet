// Aquadro POS Algérie — Modal Pizza Moitié-Moitié (2 Saisons / 2 Choix)
// RÈGLE COMMERCIALE EXIGÉE : Le prix de base est automatiquement fixé sur le prix de la pizza la plus chère sélectionnée.

import React, { useState, useEffect, useMemo } from "react";
import { Product } from "../../types/database";
import { supplementService, PizzaSupplement } from "../../services/supplement.service";
import { CurrencyUtil } from "../../core/currency/currency";
import {
  X,
  Plus,
  Minus,
  Check,
  Pizza,
  Sparkles,
  ShoppingBag,
  Search
} from "lucide-react";

interface MultiPartPizzaModalProps {
  isOpen: boolean;
  onClose: () => void;
  availablePizzas: Product[];
  onAddToCart: (item: {
    compositeProduct: Product;
    quantity: number;
    supplements: PizzaSupplement[];
    notes: string;
    totalUnitPrice: number;
    multiParts: {
      type: "2_PARTS";
      parts: Array<{ name: string; price: number; id: string }>;
    };
  }) => void;
}

export const MultiPartPizzaModal: React.FC<MultiPartPizzaModalProps> = ({
  isOpen,
  onClose,
  availablePizzas,
  onAddToCart
}) => {
  const [part1, setPart1] = useState<string>("");
  const [part2, setPart2] = useState<string>("");
  const [activeHalf, setActiveHalf] = useState<1 | 2>(1);
  const [searchPizza, setSearchPizza] = useState<string>("");

  const [supplements, setSupplements] = useState<PizzaSupplement[]>([]);
  const [selectedSupplements, setSelectedSupplements] = useState<PizzaSupplement[]>([]);
  const [quantity, setQuantity] = useState<number>(1);
  const [notes, setNotes] = useState<string>("");

  // Détection des articles composites multi-parts virtuels pour les exclure de la liste des saveurs
  const isMultiPartComposite = (p: Product) => {
    const lowerName = (p.name_fr || "").toLowerCase();
    const arName = p.name_ar || "";
    return (
      lowerName.includes("moitié") ||
      lowerName.includes("moitie") ||
      lowerName.includes("4 saisons") ||
      lowerName.includes("quatre saisons") ||
      arName.includes("نصف") ||
      arName.includes("فصلين") ||
      arName.includes("4 فصول")
    );
  };

  // Filtrer toutes les pizzas réelles de la carte (cat-pizza, nom contenant pizza ou catégorie personnalisée)
  const isPizzaProduct = (p: Product) => {
    const lowerCat = (p.category_id || "").toLowerCase();
    const lowerName = (p.name_fr || "").toLowerCase();
    const arName = p.name_ar || "";
    return (
      !p.category_id ||
      lowerCat === "cat-pizza" ||
      lowerCat.includes("pizza") ||
      lowerName.includes("pizza") ||
      arName.includes("بيتزا")
    );
  };

  const pizzaList = useMemo(() => {
    return availablePizzas.filter(p => isPizzaProduct(p) && !isMultiPartComposite(p));
  }, [availablePizzas]);

  // Pizzas filtrées par recherche textuelle
  const filteredPizzaList = useMemo(() => {
    if (!searchPizza.trim()) return pizzaList;
    const q = searchPizza.toLowerCase().trim();
    return pizzaList.filter(
      p =>
        (p.name_fr || "").toLowerCase().includes(q) ||
        (p.name_ar || "").includes(q) ||
        (p.sku || "").toLowerCase().includes(q)
    );
  }, [pizzaList, searchPizza]);

  useEffect(() => {
    if (isOpen) {
      supplementService.getSupplements().then(setSupplements).catch(() => {});
      setSelectedSupplements([]);
      setQuantity(1);
      setNotes("");
      setActiveHalf(1);
      setSearchPizza("");

      if (pizzaList.length >= 2) {
        setPart1(pizzaList[0].id);
        setPart2(pizzaList[1].id);
      } else if (pizzaList.length === 1) {
        setPart1(pizzaList[0].id);
        setPart2(pizzaList[0].id);
      }
    }
  }, [isOpen, pizzaList]);

  if (!isOpen) return null;

  const getPizzaById = (id: string) => pizzaList.find(p => p.id === id);

  const selectedP1 = getPizzaById(part1);
  const selectedP2 = getPizzaById(part2);

  // RÈGLE : Calcul automatique du prix le plus élevé entre les 2 moitiés
  const highestBasePrice = Math.max(
    selectedP1?.selling_price_ttc || 0,
    selectedP2?.selling_price_ttc || 0
  );

  const supplementsTotal = selectedSupplements.reduce(
    (sum, s) => sum + s.price * (s.quantity || 1),
    0
  );
  const unitPrice = highestBasePrice + supplementsTotal;
  const totalPrice = unitPrice * quantity;

  const handleSelectPizza = (pizzaId: string) => {
    if (activeHalf === 1) {
      setPart1(pizzaId);
      // Passe automatiquement à la 2ème moitié pour faciliter la sélection rapide tactile
      setActiveHalf(2);
    } else {
      setPart2(pizzaId);
    }
  };

  const handleAddPortion = (supp: PizzaSupplement, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedSupplements(prev => {
      const existing = prev.find(s => s.id === supp.id);
      if (existing) {
        return prev.map(s => (s.id === supp.id ? { ...s, quantity: (s.quantity || 1) + 1 } : s));
      } else {
        return [...prev, { ...supp, quantity: 1 }];
      }
    });
  };

  const handleRemovePortion = (supp: PizzaSupplement, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedSupplements(prev => {
      const existing = prev.find(s => s.id === supp.id);
      if (!existing) return prev;
      const currentQty = existing.quantity || 1;
      if (currentQty <= 1) {
        return prev.filter(s => s.id !== supp.id);
      } else {
        return prev.map(s => (s.id === supp.id ? { ...s, quantity: currentQty - 1 } : s));
      }
    });
  };

  const toggleSupplement = (supp: PizzaSupplement) => {
    setSelectedSupplements(prev => {
      const exists = prev.some(s => s.id === supp.id);
      if (exists) return prev.filter(s => s.id !== supp.id);
      return [...prev, { ...supp, quantity: 1 }];
    });
  };

  const handleConfirm = () => {
    const partsArray = [
      { id: selectedP1?.id || "", name: selectedP1?.name_fr || "Moitié 1", price: selectedP1?.selling_price_ttc || 0 },
      { id: selectedP2?.id || "", name: selectedP2?.name_fr || "Moitié 2", price: selectedP2?.selling_price_ttc || 0 }
    ];

    const variantName = `1/2 ${selectedP1?.name_fr || ""} + 1/2 ${selectedP2?.name_fr || ""}`;

    const baseProductRef = selectedP1 || availablePizzas[0] || {
      id: "prod-multi-pizza",
      name_fr: "Pizza Moitié-Moitié",
      name_ar: "بيتزا نصف-نصف (فصلين)",
      sku: "PIZ-MULTI",
      barcode: "PIZ-MULTI",
      selling_price_ttc: unitPrice,
      purchase_cost: Math.round(unitPrice * 0.4),
      min_selling_price_ttc: unitPrice,
      tva_rate: 0,
      current_stock: 100,
      min_stock_alert: 5,
      is_active: 0,
      unit_of_measure: "UNIT" as any,
      box_conversion_ratio: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const compositeProduct: Product = {
      ...baseProductRef,
      name_fr: "Pizza Moitié-Moitié",
      name_ar: "بيتزا نصف-نصف (فصلين)",
      variant: variantName,
      selling_price_ttc: unitPrice
    };

    onAddToCart({
      compositeProduct,
      quantity,
      supplements: selectedSupplements,
      notes: notes.trim(),
      totalUnitPrice: unitPrice,
      multiParts: {
        type: "2_PARTS",
        parts: partsArray
      }
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 select-none animate-in fade-in duration-150">
      <div className="bg-white border border-[#E9DCCB] rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* En-tête Pizza 2 Saisons / Moitié - Moitié */}
        <div className="p-4 sm:p-5 border-b border-[#E9DCCB] bg-[#FFF8EF] flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-[#E87524] text-white flex items-center justify-center shadow-xs shrink-0">
              <Pizza className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold bg-[#FFF3EB] text-[#E87524] px-2 py-0.5 rounded-md border border-[#E87524]/20 uppercase">
                  2 Saisons (Moitié - Moitié)
                </span>
                <span className="text-xs font-mono font-bold text-stone-600">
                  Règle : Prix de la moitié la plus chère
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-black text-[#292522] leading-tight mt-0.5">
                Pizza Moitié - Moitié (بيتزا نصفين)
              </h2>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white border border-[#E9DCCB] hover:bg-stone-100 flex items-center justify-center text-stone-500 hover:text-[#292522] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corps : Choix des 2 moitiés */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Bannière récapitulative du prix */}
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between">
            <div>
              <p className="font-bold">Calcul automatique de la base :</p>
              <p className="text-[11px] text-amber-700 mt-0.5">
                {selectedP1 && selectedP2 ? (
                  <span>
                    Moitié 1 ({CurrencyUtil.formatDZD(selectedP1.selling_price_ttc)}) vs Moitié 2 ({CurrencyUtil.formatDZD(selectedP2.selling_price_ttc)})
                  </span>
                ) : (
                  "Choisissez les deux moitiés parmi toutes les pizzas disponibles"
                )}
              </p>
            </div>
            <div className="text-right shrink-0">
              <span className="text-[10px] uppercase font-bold text-amber-600 block">Base retenue</span>
              <p className="text-base font-black text-[#E87524] font-mono">
                {CurrencyUtil.formatDZD(highestBasePrice)}
              </p>
            </div>
          </div>

          {/* Deux Cartes d'Affichage & Sélection des Moitiés (Tactile) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Moitié 1 */}
            <div
              onClick={() => setActiveHalf(1)}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer select-none ${
                activeHalf === 1
                  ? "bg-[#FFF8EF] border-[#E87524] ring-2 ring-[#E87524]/20 shadow-xs"
                  : "bg-stone-50/70 border-[#E9DCCB] hover:bg-[#FFFDFB]"
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-extrabold text-[#E87524] uppercase flex items-center gap-1">
                  <span>Première Moitié (1/2)</span>
                  {activeHalf === 1 && (
                    <span className="text-[9px] bg-[#E87524] text-white px-1.5 py-0.2 rounded font-mono font-bold">
                      Actif
                    </span>
                  )}
                </span>
                <span className="text-xs font-mono font-bold text-stone-700">
                  {CurrencyUtil.formatDZD(selectedP1?.selling_price_ttc || 0)}
                </span>
              </div>
              <p className="font-black text-sm text-[#292522] truncate">
                {selectedP1?.name_fr || "Sélectionnez une pizza"}
              </p>
              {selectedP1?.name_ar && (
                <p className="text-[11px] text-stone-500 font-arabic truncate mt-0.5" dir="rtl">
                  {selectedP1.name_ar}
                </p>
              )}

              {/* Sélecteur Dropdown synchronisé */}
              <div className="mt-2.5 pt-2 border-t border-[#E9DCCB]/60" onClick={e => e.stopPropagation()}>
                <select
                  value={part1}
                  onChange={e => setPart1(e.target.value)}
                  className="w-full p-2 rounded-xl bg-white border border-[#E9DCCB] text-xs font-bold text-[#292522] focus:ring-2 focus:ring-[#E87524] outline-none cursor-pointer"
                >
                  {pizzaList.map(p => (
                    <option key={`p1-${p.id}`} value={p.id}>
                      {p.name_fr} {p.name_ar ? `(${p.name_ar})` : ""} — {CurrencyUtil.formatDZD(p.selling_price_ttc)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Moitié 2 */}
            <div
              onClick={() => setActiveHalf(2)}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer select-none ${
                activeHalf === 2
                  ? "bg-[#FFF8EF] border-[#E87524] ring-2 ring-[#E87524]/20 shadow-xs"
                  : "bg-stone-50/70 border-[#E9DCCB] hover:bg-[#FFFDFB]"
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-extrabold text-[#E87524] uppercase flex items-center gap-1">
                  <span>Deuxième Moitié (1/2)</span>
                  {activeHalf === 2 && (
                    <span className="text-[9px] bg-[#E87524] text-white px-1.5 py-0.2 rounded font-mono font-bold">
                      Actif
                    </span>
                  )}
                </span>
                <span className="text-xs font-mono font-bold text-stone-700">
                  {CurrencyUtil.formatDZD(selectedP2?.selling_price_ttc || 0)}
                </span>
              </div>
              <p className="font-black text-sm text-[#292522] truncate">
                {selectedP2?.name_fr || "Sélectionnez une pizza"}
              </p>
              {selectedP2?.name_ar && (
                <p className="text-[11px] text-stone-500 font-arabic truncate mt-0.5" dir="rtl">
                  {selectedP2.name_ar}
                </p>
              )}

              {/* Sélecteur Dropdown synchronisé */}
              <div className="mt-2.5 pt-2 border-t border-[#E9DCCB]/60" onClick={e => e.stopPropagation()}>
                <select
                  value={part2}
                  onChange={e => setPart2(e.target.value)}
                  className="w-full p-2 rounded-xl bg-white border border-[#E9DCCB] text-xs font-bold text-[#292522] focus:ring-2 focus:ring-[#E87524] outline-none cursor-pointer"
                >
                  {pizzaList.map(p => (
                    <option key={`p2-${p.id}`} value={p.id}>
                      {p.name_fr} {p.name_ar ? `(${p.name_ar})` : ""} — {CurrencyUtil.formatDZD(p.selling_price_ttc)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Grille Tactile de Choix des Pizzas (Toutes les pizzas sont toujours visibles et sélectionnables) */}
          <div className="p-3 bg-[#FFFDFB] rounded-2xl border border-[#E9DCCB] space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold text-[#292522]">
                  Choisir pour la <strong className="text-[#E87524]">Moitié {activeHalf}</strong> :
                </span>
                <div className="inline-flex rounded-lg border border-[#E9DCCB] p-0.5 bg-stone-100 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setActiveHalf(1)}
                    className={`px-2.5 py-0.5 rounded-md transition-all cursor-pointer ${
                      activeHalf === 1 ? "bg-white text-[#E87524] shadow-2xs font-black" : "text-stone-600"
                    }`}
                  >
                    1/2 Gauche
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveHalf(2)}
                    className={`px-2.5 py-0.5 rounded-md transition-all cursor-pointer ${
                      activeHalf === 2 ? "bg-white text-[#E87524] shadow-2xs font-black" : "text-stone-600"
                    }`}
                  >
                    1/2 Droite
                  </button>
                </div>
              </div>

              {/* Barre de recherche */}
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  placeholder="Filtrer une pizza..."
                  value={searchPizza}
                  onChange={e => setSearchPizza(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-1 bg-white border border-[#E9DCCB] rounded-lg text-xs font-medium focus:outline-none focus:ring-1 focus:ring-[#E87524]"
                />
              </div>
            </div>

            {/* Liste en boutons tactiles */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-1">
              {filteredPizzaList.map(p => {
                const isPart1 = part1 === p.id;
                const isPart2 = part2 === p.id;
                const isBoth = isPart1 && isPart2;

                return (
                  <button
                    key={`btn-${p.id}`}
                    type="button"
                    onClick={() => handleSelectPizza(p.id)}
                    className={`p-2 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer select-none active:scale-[0.98] ${
                      isBoth
                        ? "bg-amber-100/80 border-[#E87524] ring-2 ring-[#E87524]/30"
                        : isPart1 && activeHalf === 1
                        ? "bg-[#FFF3EB] border-[#E87524] ring-2 ring-[#E87524]/20"
                        : isPart2 && activeHalf === 2
                        ? "bg-[#FFF3EB] border-[#E87524] ring-2 ring-[#E87524]/20"
                        : isPart1 || isPart2
                        ? "bg-orange-50/60 border-orange-200"
                        : "bg-white border-[#E9DCCB] hover:border-amber-300 hover:bg-[#FFFDFB]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-[10px] font-extrabold font-mono text-[#E87524]">
                          {CurrencyUtil.formatDZD(p.selling_price_ttc)}
                        </span>
                        {isBoth ? (
                          <span className="text-[9px] font-black bg-[#E87524] text-white px-1 rounded shadow-2xs">
                            1/2 + 1/2
                          </span>
                        ) : isPart1 ? (
                          <span className="text-[9px] font-bold bg-orange-100 text-[#E87524] border border-orange-300 px-1 rounded">
                            Moitié 1
                          </span>
                        ) : isPart2 ? (
                          <span className="text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300 px-1 rounded">
                            Moitié 2
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs font-bold text-[#292522] leading-tight line-clamp-1">
                        {p.name_fr}
                      </p>
                      {p.name_ar && (
                        <p className="text-[10px] text-stone-500 font-arabic truncate mt-0.5" dir="rtl">
                          {p.name_ar}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section Suppléments / Extras */}
          <div className="pt-2 border-t border-[#E9DCCB]/60">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center space-x-1.5">
                <Sparkles className="w-4 h-4 text-[#E87524]" />
                <h3 className="font-extrabold text-sm text-[#292522]">
                  Ajouter des Suppléments à la Pizza
                </h3>
              </div>
              <span className="text-[11px] text-stone-400 font-medium">
                Possibilité d'ajouter plusieurs portions (2x, 3x...)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
              {supplements.map(supp => {
                const selectedItem = selectedSupplements.find(s => s.id === supp.id);
                const isSelected = !!selectedItem;
                const suppQty = selectedItem?.quantity || 1;
                return (
                  <div
                    key={supp.id}
                    onClick={() => toggleSupplement(supp)}
                    className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between select-none ${
                      isSelected
                        ? "bg-[#FFF3EB] border-[#E87524] ring-2 ring-[#E87524]/20 shadow-xs"
                        : "bg-white border-[#E9DCCB] hover:border-amber-300"
                    }`}
                  >
                    <div className="flex items-center space-x-2 min-w-0 pr-1">
                      <div
                        className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                          isSelected ? "bg-[#E87524] border-[#E87524] text-white" : "bg-white border-stone-300"
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <span className={`text-xs font-bold truncate ${isSelected ? "text-[#E87524]" : "text-[#292522]"}`}>
                        {supp.name_fr}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isSelected ? (
                        <div className="flex items-center space-x-1 bg-white border border-[#E87524] rounded-xl p-0.5 shadow-2xs">
                          <button
                            type="button"
                            onClick={(e) => handleRemovePortion(supp, e)}
                            className="w-5 h-5 rounded-lg bg-orange-50 hover:bg-orange-100 flex items-center justify-center text-[#E87524] font-black active:scale-90 transition-transform cursor-pointer"
                          >
                            <Minus className="w-2.5 h-2.5 stroke-[3]" />
                          </button>
                          <span className="w-4 text-center font-black text-xs text-[#E87524] font-mono">
                            {suppQty}x
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleAddPortion(supp, e)}
                            className="w-5 h-5 rounded-lg bg-[#E87524] hover:bg-[#D46317] flex items-center justify-center text-white font-black active:scale-90 transition-transform cursor-pointer"
                          >
                            <Plus className="w-2.5 h-2.5 stroke-[3]" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs font-black text-[#E87524] font-mono">
                          +{CurrencyUtil.formatDZD(supp.price)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Instructions de cuisson */}
          <div className="pt-2 border-t border-[#E9DCCB]/60">
            <label className="block text-xs font-bold text-stone-700 mb-1">
              Instructions spéciales Chef :
            </label>
            <input
              type="text"
              placeholder="Ex: Pâte bien cuite, séparer les moitiés..."
              value={notes}
              onChange={e => setNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FFF8EF] border border-[#E9DCCB] text-xs text-[#292522] placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-[#E87524] transition-all"
            />
          </div>
        </div>

        {/* Pied : Quantité & Validation */}
        <div className="p-4 sm:p-5 border-t border-[#E9DCCB] bg-[#FFF8EF] flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-2 bg-white border border-[#E9DCCB] p-1 rounded-2xl shadow-2xs">
            <button
              onClick={() => setQuantity(Math.max(1, quantity - 1))}
              className="w-8 h-8 rounded-xl bg-[#FFF8EF] hover:bg-[#FFF3EB] flex items-center justify-center text-stone-700 font-bold active:scale-95 transition-all cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="w-8 text-center font-black text-sm text-[#292522] font-mono">
              {quantity}
            </span>
            <button
              onClick={() => setQuantity(quantity + 1)}
              className="w-8 h-8 rounded-xl bg-[#E87524] hover:bg-[#D46317] flex items-center justify-center text-white font-bold active:scale-95 transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={handleConfirm}
            className="w-full sm:w-auto flex-1 py-3 px-5 rounded-2xl bg-[#E87524] hover:bg-[#D46317] text-white font-bold text-sm shadow-md shadow-orange-500/25 flex items-center justify-between gap-3 active:scale-[0.98] transition-all cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <ShoppingBag className="w-4 h-4" />
              <span>Ajouter Pizza Moitié-Moitié</span>
            </div>
            <div className="bg-black/20 px-3 py-1 rounded-xl font-mono font-black text-sm">
              {CurrencyUtil.formatDZD(totalPrice)}
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};
