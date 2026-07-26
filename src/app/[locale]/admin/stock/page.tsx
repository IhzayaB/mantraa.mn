"use client";

import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, Save, Search, AlertTriangle, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "next-auth/react";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { LOW_STOCK_THRESHOLD, availableOnline } from "@/lib/inventory";
import * as XLSX from "xlsx";

const REASONS = [
  { value: "purchase", label: "Худалдан авалт" },
  { value: "return_supplier", label: "Нийлүүлэгчид буцаалт" },
  { value: "loss", label: "Алдагдал / Хуучирсан" },
  { value: "correction", label: "Засварлалт" },
  { value: "transfer", label: "Агуулах шилжүүлэг" },
  { value: "other", label: "Бусад" },
];

type StockDraft = { online: number; offline: number };

type ImportStatus = "ready" | "skipped" | "invalid";

interface ImportPreviewRow {
  rowNumber: number;
  status: ImportStatus;
  message: string;
  sku: string;
  variantId: string;
  productName: string;
  online?: number;
  offline?: number;
}

interface Variant {
  id: string;
  size: string | null;
  color?: string | null;
  colorMn?: string | null;
  sku?: string | null;
  stock: number;
  onlineStock?: number | null;
  reservedOnlineStock?: number | null;
  offlineStock?: number | null;
}

interface Product {
  id: string;
  name: string;
  nameMn: string;
  inventoryType?: string | null;
  variants: Variant[];
  category?: { nameMn: string } | null;
}

export default function AdminStockPage() {
  const { data: session, status } = useSession();
  const canRead = hasAdminPermission(session ?? null, "stock.read");
  const canWrite = hasAdminPermission(session ?? null, "stock.write");

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showLowOnly, setShowLowOnly] = useState(false);
  const [reason, setReason] = useState("purchase");
  const [globalNote, setGlobalNote] = useState("");
  const [importing, setImporting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewRows, setPreviewRows] = useState<ImportPreviewRow[]>([]);
  const [pendingImported, setPendingImported] = useState<Record<string, StockDraft>>({});
  const [pendingReason, setPendingReason] = useState<string | null>(null);
  const [pendingNote, setPendingNote] = useState<string | null>(null);
  // variantId → { online, offline }
  const [changes, setChanges] = useState<Record<string, StockDraft>>({});

  const normalizeHeader = (value: string) =>
    value
      .toLowerCase()
      .replace(/\s+/g, "")
      .replace(/[_-]/g, "");

  const parseStockInt = (value: unknown): number | undefined => {
    if (value === null || value === undefined) return undefined;
    const text = String(value).trim();
    if (!text) return undefined;
    const n = Number(text);
    if (!Number.isFinite(n)) return undefined;
    return Math.max(0, Math.floor(n));
  };

  useEffect(() => {
    if (status === "loading") return;
    if (!canRead) { setLoading(false); return; }

    fetch("/api/admin/products")
      .then((r) => r.json())
      .then((data: Product[]) => {
        setProducts(data.filter((p) => p.variants?.length > 0));
      })
      .catch(() => toast.error("Ачаалахад алдаа гарлаа"))
      .finally(() => setLoading(false));
  }, [canRead, status]);

  const getOnline = (v: Variant) => changes[v.id]?.online ?? (v.onlineStock ?? v.stock);
  const getOffline = (v: Variant) => changes[v.id]?.offline ?? (v.offlineStock ?? 0);
  const getTotal = (v: Variant) => getOnline(v) + getOffline(v);
  const getReserved = (v: Variant) => v.reservedOnlineStock ?? 0;
  const isChanged = (v: Variant) => changes[v.id] !== undefined;

  const lowStockCount = useMemo(() => {
    let count = 0;
    for (const p of products) {
      for (const v of p.variants) {
        if (getTotal(v) <= LOW_STOCK_THRESHOLD) count++;
      }
    }
    return count;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, changes]);

  const filtered = useMemo(() => {
    let result = products;
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.nameMn.toLowerCase().includes(q) ||
          p.variants.some((v) =>
            [v.size, v.colorMn, v.color, v.sku]
              .filter(Boolean)
              .some((field) => field!.toLowerCase().includes(q))
          )
      );
    }
    if (showLowOnly) {
      result = result.filter((p) =>
        p.variants.some((v) => getTotal(v) <= LOW_STOCK_THRESHOLD)
      );
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, search, showLowOnly, changes]);

  const updateVariant = (variantId: string, field: "online" | "offline", val: string) => {
    const n = parseInt(val, 10);
    const value = Number.isNaN(n) || n < 0 ? 0 : n;
    setChanges((prev) => {
      const v = products.flatMap((p) => p.variants).find((vv) => vv.id === variantId);
      const current = prev[variantId] ?? {
        online: v?.onlineStock ?? v?.stock ?? 0,
        offline: v?.offlineStock ?? 0,
      };
      return { ...prev, [variantId]: { ...current, [field]: value } };
    });
  };

  const revertVariant = (variantId: string) => {
    setChanges((prev) => {
      const next = { ...prev };
      delete next[variantId];
      return next;
    });
  };

  const changedCount = Object.keys(changes).length;

  const downloadImportTemplate = () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["sku", "variantId", "onlineStock", "offlineStock", "reasonCode", "note"],
      ["MNS-RING-585-16", "", 5, 2, "correction", "Сарын тооллогын шинэчлэлт"],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "stock_import");
    XLSX.writeFile(wb, "stock-import-template.xlsx");
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!canWrite) {
      toast.error("Танд нөөц засах эрх алга байна");
      e.target.value = "";
      return;
    }

    setImporting(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error("Excel хуудас олдсонгүй");

      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: "",
      });
      if (rows.length === 0) throw new Error("Импортлох мөр олдсонгүй");

      const allVariants = products.flatMap((p) => p.variants);
      const byId = new Map(allVariants.map((v) => [v.id, v]));
      const variantProduct = new Map<string, string>();
      for (const p of products) {
        for (const v of p.variants) {
          variantProduct.set(v.id, p.nameMn);
        }
      }

      const bySku = new Map<string, Variant[]>();
      for (const v of allVariants) {
        const sku = String(v.sku ?? "").trim().toUpperCase();
        if (!sku) continue;
        bySku.set(sku, [...(bySku.get(sku) ?? []), v]);
      }

      const imported: Record<string, StockDraft> = {};
      const nextPreviewRows: ImportPreviewRow[] = [];
      const reasonSet = new Set<string>();
      const noteSet = new Set<string>();

      for (const [index, rawRow] of rows.entries()) {
        const row: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(rawRow)) {
          row[normalizeHeader(key)] = value;
        }

        const rowVariantId = String(
          row.variantid ?? row.variant ?? row.id ?? ""
        ).trim();
        const rowSku = String(
          row.sku ?? row.barcode ?? row.code ?? ""
        )
          .trim()
          .toUpperCase();

        const onlineParsed = parseStockInt(
          row.onlinestock ?? row.online ?? row.webstock ?? row.web
        );
        const offlineParsed = parseStockInt(
          row.offlinestock ?? row.offline ?? row.storestock ?? row.store
        );

        const baseRow: ImportPreviewRow = {
          rowNumber: index + 2,
          status: "invalid",
          message: "",
          sku: rowSku,
          variantId: rowVariantId,
          productName: "-",
          online: onlineParsed,
          offline: offlineParsed,
        };

        if (!rowVariantId && !rowSku) {
          nextPreviewRows.push({
            ...baseRow,
            status: "skipped",
            message: "SKU эсвэл хувилбарын ID байхгүй",
          });
          continue;
        }

        let variant: Variant | undefined;
        if (rowVariantId) {
          variant = byId.get(rowVariantId);
        } else if (rowSku) {
          const skuMatches = bySku.get(rowSku) ?? [];
          if (skuMatches.length > 1) {
            nextPreviewRows.push({
              ...baseRow,
              status: "invalid",
              message: "Ижил SKU олон хувилбарт байна (хувилбарын ID ашиглана уу)",
            });
            continue;
          }
          variant = skuMatches[0];
        }

        if (!variant) {
          nextPreviewRows.push({
            ...baseRow,
            status: "skipped",
            message: "Хувилбар олдсонгүй",
          });
          continue;
        }

        if (onlineParsed === undefined && offlineParsed === undefined) {
          nextPreviewRows.push({
            ...baseRow,
            status: "invalid",
            variantId: variant.id,
            productName: variantProduct.get(variant.id) ?? "-",
            message: "Вэбийн эсвэл дэлгүүрийн нөөцийн утга хоосон/буруу байна",
          });
          continue;
        }

        const nextDraft = {
          online: onlineParsed ?? (variant.onlineStock ?? variant.stock ?? 0),
          offline: offlineParsed ?? (variant.offlineStock ?? 0),
        };

        const existing = imported[variant.id];
        if (
          existing &&
          (existing.online !== nextDraft.online || existing.offline !== nextDraft.offline)
        ) {
          nextPreviewRows.push({
            ...baseRow,
            status: "invalid",
            variantId: variant.id,
            productName: variantProduct.get(variant.id) ?? "-",
            message: "Нэг хувилбарт зөрүүтэй 2 мөр байна",
            online: nextDraft.online,
            offline: nextDraft.offline,
          });
          continue;
        }

        imported[variant.id] = nextDraft;
        nextPreviewRows.push({
          ...baseRow,
          status: "ready",
          variantId: variant.id,
          productName: variantProduct.get(variant.id) ?? "-",
          message: "Бэлэн",
          online: nextDraft.online,
          offline: nextDraft.offline,
        });

        const rowReason = String(row.reasoncode ?? row.reason ?? "").trim();
        const rowNote = String(row.note ?? "").trim();
        if (rowReason) reasonSet.add(rowReason);
        if (rowNote) noteSet.add(rowNote);
      }

      const importedCount = Object.keys(imported).length;
      if (importedCount === 0) {
        throw new Error("Хүчинтэй импортын мөр олдсонгүй");
      }

      const autoReason = reasonSet.size === 1 ? Array.from(reasonSet)[0] : null;
      const autoNote = noteSet.size === 1 ? Array.from(noteSet)[0] : null;

      setPreviewRows(nextPreviewRows);
      setPendingImported(imported);
      setPendingReason(
        autoReason && REASONS.some((r) => r.value === autoReason) ? autoReason : null
      );
      setPendingNote(autoNote || null);
      setPreviewOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Excel импортод алдаа гарлаа");
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  const applyImportPreview = () => {
    const importedCount = Object.keys(pendingImported).length;
    if (importedCount === 0) {
      toast.error("Оруулахад бэлэн мөр олдсонгүй");
      return;
    }

    setChanges((prev) => ({ ...prev, ...pendingImported }));

    if (pendingReason) {
      setReason(pendingReason);
    }
    if (pendingNote && !globalNote.trim()) {
      setGlobalNote(pendingNote);
    }

    const readyCount = previewRows.filter((r) => r.status === "ready").length;
    const skippedCount = previewRows.filter((r) => r.status === "skipped").length;
    const invalidCount = previewRows.filter((r) => r.status === "invalid").length;

    toast.success(
      `Импорт амжилттай: ${readyCount} мөр нэмэгдлээ, алгассан ${skippedCount}, алдаатай ${invalidCount}`
    );

    setPreviewOpen(false);
    setPendingImported({});
    setPreviewRows([]);
    setPendingReason(null);
    setPendingNote(null);
  };

  const handleSave = async () => {
    if (!canWrite) { toast.error("Танд нөөц засах эрх алга байна"); return; }
    if (changedCount === 0) { toast.info("Өөрчлөлт байхгүй"); return; }

    // Guard: online stock cannot drop below quantities already reserved for pending orders.
    const allVariants = products.flatMap((p) =>
      p.variants.map((v) => ({ variant: v, product: p }))
    );
    for (const id of Object.keys(changes)) {
      const found = allVariants.find((x) => x.variant.id === id);
      if (!found) continue;
      const reserved = found.variant.reservedOnlineStock ?? 0;
      const nextOnline = changes[id].online;
      if (nextOnline < reserved) {
        const label = [found.variant.size, found.variant.colorMn ?? found.variant.color]
          .filter(Boolean)
          .join(" / ") || "хувилбар";
        toast.error(
          `"${found.product.nameMn}" (${label}): онлайн нөөц ${nextOnline} нь захиалгад авсан ${reserved}-аас бага байна`
        );
        return;
      }
    }

    const updates = Object.entries(changes).map(([id, draft]) => ({
      id,
      onlineStock: draft.online,
      offlineStock: draft.offline,
      stock: draft.online,
      movementType: "stock_in",
      channel: "admin",
      reasonCode: reason,
      note: globalNote || undefined,
    }));

    setSaving(true);
    try {
      const res = await fetch("/api/admin/stock", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Хадгалахад алдаа");
      }
      setProducts((prev) =>
        prev.map((p) => ({
          ...p,
          variants: p.variants.map((v) => {
            if (!changes[v.id]) return v;
            return {
              ...v,
              stock: changes[v.id].online,
              onlineStock: changes[v.id].online,
              offlineStock: changes[v.id].offline,
            };
          }),
        }))
      );
      setChanges({});
      setGlobalNote("");
      toast.success(`${updates.length} хувилбарын нөөц хадгалагдлаа`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Хадгалахад алдаа гарлаа");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="py-16 text-center"><Loader2 className="h-8 w-8 animate-spin mx-auto" /></div>;

  if (!canRead) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-muted-foreground">
          Танд нөөц харах эрх алга байна.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-hidden p-0" showCloseButton={false}>
          <DialogHeader className="px-4 pt-4">
            <DialogTitle>Excel импорт шалгах</DialogTitle>
            <DialogDescription>
              Доорх мөрүүдээс зөвхөн &quot;Бэлэн&quot; төлөвтэй мөрийг баталгаажуулсны дараа нөөцийн өөрчлөлтөд нэмнэ.
            </DialogDescription>
          </DialogHeader>

          <div className="px-4 pb-2 text-xs text-muted-foreground">
            Нийт: {previewRows.length} | Бэлэн: {previewRows.filter((r) => r.status === "ready").length} | Алгассан: {previewRows.filter((r) => r.status === "skipped").length} | Алдаатай: {previewRows.filter((r) => r.status === "invalid").length}
          </div>

          <div className="overflow-auto px-4 pb-4">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 sticky top-0">
                <tr>
                  <th className="text-left px-2 py-2">Мөр</th>
                  <th className="text-left px-2 py-2">Төлөв</th>
                  <th className="text-left px-2 py-2">Бараа</th>
                  <th className="text-left px-2 py-2">SKU/ID</th>
                  <th className="text-right px-2 py-2">Вэб</th>
                  <th className="text-right px-2 py-2">Дэлгүүр</th>
                  <th className="text-left px-2 py-2">Тайлбар</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row) => (
                  <tr key={`${row.rowNumber}-${row.variantId}-${row.sku}`} className="border-t align-top">
                    <td className="px-2 py-1.5">{row.rowNumber}</td>
                    <td className="px-2 py-1.5">
                      <span
                        className={`inline-flex rounded px-1.5 py-0.5 ${
                          row.status === "ready"
                            ? "bg-emerald-100 text-emerald-700"
                            : row.status === "skipped"
                            ? "bg-amber-100 text-amber-700"
                            : "bg-rose-100 text-rose-700"
                        }`}
                      >
                        {row.status === "ready"
                          ? "Бэлэн"
                          : row.status === "skipped"
                          ? "Алгассан"
                          : "Алдаа"}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">{row.productName}</td>
                    <td className="px-2 py-1.5 text-muted-foreground">{row.sku || row.variantId || "-"}</td>
                    <td className="px-2 py-1.5 text-right">{row.online ?? "-"}</td>
                    <td className="px-2 py-1.5 text-right">{row.offline ?? "-"}</td>
                    <td className="px-2 py-1.5 text-muted-foreground">{row.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPreviewOpen(false);
                setPendingImported({});
                setPreviewRows([]);
                setPendingReason(null);
                setPendingNote(null);
              }}
            >
              Цуцлах
            </Button>
            <Button
              type="button"
              onClick={applyImportPreview}
              disabled={Object.keys(pendingImported).length === 0}
            >
              Бэлэн мөрүүдийг нэмэх ({Object.keys(pendingImported).length})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h1 className="text-xl sm:text-2xl font-bold">Нөөцийн удирдлага</h1>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-9 w-[200px]"
                placeholder="Нэр, хэмжээ, SKU..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Button
              variant={showLowOnly ? "default" : "outline"}
              size="sm"
              className="h-10 shrink-0"
              onClick={() => setShowLowOnly(!showLowOnly)}
            >
              <AlertTriangle className="mr-1 h-4 w-4" />
              Бага нөөц ({lowStockCount})
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Вэбийн нөөц нь сайтаар зарагдах үлдэгдэл, дэлгүүрийн нөөц нь салон дээрх үлдэгдэл. Захиалгад авсан тоо нь зөвхөн вэбийн нөөцөөс хасагдана.
        </p>

        {canWrite && (
          <Card className="border-dashed">
            <CardContent className="py-3 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium whitespace-nowrap">Шалтгаан:</span>
                <Select value={reason} onValueChange={(v) => { if (v) setReason(v); }}>
                  <SelectTrigger className="h-9 w-[180px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REASONS.map((r) => (
                      <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Input
                className="h-9 min-w-[200px] flex-1"
                placeholder="Тэмдэглэл (заавал биш)"
                value={globalNote}
                onChange={(e) => setGlobalNote(e.target.value)}
              />
              <Button
                onClick={handleSave}
                disabled={saving || changedCount === 0}
                className="h-9 shrink-0"
              >
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                Хадгалах {changedCount > 0 ? `(${changedCount})` : ""}
              </Button>
              {changedCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 text-muted-foreground"
                  onClick={() => setChanges({})}
                >
                  Цуцлах
                </Button>
              )}
              <input
                id="stock-import-file"
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleImportFile}
                disabled={importing}
              />
              <Button
                type="button"
                variant="outline"
                className="h-9"
                disabled={importing}
                onClick={() => document.getElementById("stock-import-file")?.click()}
              >
                {importing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Excel импорт
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-9"
                onClick={downloadImportTemplate}
              >
                Загвар татах
              </Button>
              <p className="w-full text-[11px] text-muted-foreground">
                Багана: SKU эсвэл хувилбарын ID, вэбийн нөөц, дэлгүүрийн нөөц, шалтгааны код, тэмдэглэл.
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Product cards */}
      {filtered.length === 0 ? (
        <Card>
          <CardContent className="text-center py-12 text-muted-foreground">
            {showLowOnly ? "Бага үлдэгдэлтэй бүтээгдэхүүн байхгүй ✅" : "Бүтээгдэхүүн олдсонгүй"}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((product) => (
            <Card key={product.id}>
              <CardHeader className="pb-2 pt-3 px-4">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-medium">
                    {product.nameMn}
                    {product.category && (
                      <span className="text-xs text-muted-foreground font-normal ml-2">
                        ({product.category.nameMn})
                      </span>
                    )}
                  </CardTitle>
                  {product.inventoryType && (
                    <Badge variant="outline" className="text-xs shrink-0">
                      {product.inventoryType === "gold" ? "Алт" :
                       product.inventoryType === "coral" ? "Шүр" :
                       product.inventoryType === "jewelry" ? "Гоёл" : "Бусад"}
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="px-4 pb-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {product.variants.map((v) => {
                    const online = getOnline(v);
                    const offline = getOffline(v);
                    const total = online + offline;
                    const reserved = getReserved(v);
                    const available = availableOnline(online, reserved);
                    const changed = isChanged(v);
                    const isLow = total <= LOW_STOCK_THRESHOLD;
                    const belowReserved = online < reserved;
                    const label = [
                      v.size ?? null,
                      v.colorMn ?? v.color ?? null,
                    ].filter(Boolean).join(" / ") || "Хэмжээгүй";

                    return (
                      <div
                        key={v.id}
                        className={`rounded-lg border p-3 space-y-2 ${
                          belowReserved
                            ? "border-rose-400 bg-rose-50/60"
                            : changed
                            ? "border-primary bg-primary/5"
                            : isLow
                            ? "border-amber-300 bg-amber-50/60"
                            : ""
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">{label}</div>
                            {v.sku && (
                              <div className="text-[10px] text-muted-foreground truncate">SKU: {v.sku}</div>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            {isLow && !changed && (
                              <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-amber-100 text-amber-700">Бага</Badge>
                            )}
                            {changed && canWrite && (
                              <button
                                type="button"
                                onClick={() => revertVariant(v.id)}
                                className="text-muted-foreground hover:text-foreground"
                                title="Буцаах"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          <div>
                            <label className="text-[11px] text-muted-foreground block mb-1">Вэбийн нөөц</label>
                            <Input
                              type="number"
                              min={0}
                              value={online}
                              disabled={!canWrite}
                              onChange={(e) => updateVariant(v.id, "online", e.target.value)}
                              className={`h-8 text-center text-sm ${online === 0 ? "text-rose-600" : online <= LOW_STOCK_THRESHOLD ? "text-amber-600" : ""}`}
                            />
                          </div>
                          <div>
                            <label className="text-[11px] text-muted-foreground block mb-1">Дэлгүүрийн нөөц</label>
                            <Input
                              type="number"
                              min={0}
                              value={offline}
                              disabled={!canWrite}
                              onChange={(e) => updateVariant(v.id, "offline", e.target.value)}
                              className="h-8 text-center text-sm"
                            />
                          </div>
                        </div>

                        {reserved > 0 && (
                          <div className={`flex items-center justify-between text-[11px] rounded px-1.5 py-1 ${belowReserved ? "bg-rose-100 text-rose-700" : "bg-muted text-muted-foreground"}`}>
                            <span title="Хүлээгдэж буй захиалгад авсан">Захиалгад: <span className="font-medium">{reserved}</span></span>
                            <span title="Онлайнаар зарж болох үлдэгдэл">Боломжтой: <span className="font-medium">{available}</span></span>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-0.5">
                          <span>Нийт: <span className={`font-medium ${total === 0 ? "text-rose-600" : ""}`}>{total}</span></span>
                          {belowReserved ? (
                            <span className="text-rose-600 text-[10px]">⚠ Захиалгаас бага</span>
                          ) : changed ? (
                            <span className="text-primary text-[10px]">✎ өөрчилсөн</span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
