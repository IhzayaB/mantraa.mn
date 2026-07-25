"use client";

import { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, Eye, CheckCircle, Search, ListFilter } from "lucide-react";
import { toast } from "sonner";

type VariantRow = {
  variant_id: string;
  product_id: string;
  product_name: string;
  size: string | null;
  color_mn: string | null;
  online_stock: number;
  reserved_online_stock: number;
  offline_stock: number;
  total_weight_grams: string | number;
  purity_value: number | null;
  purity_label: string | null;
};

type CountInput = {
  online: string;
  offline: string;
  weight: string;
  note: string;
};

type PreviewDiff = {
  variantId: string;
  quantityDelta: number;
  weightDelta: number;
  nextOnline: number;
  nextOffline: number;
  nextWeight: number;
};

function formatWeight(v: string | number) {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return "0";
  return n.toFixed(3);
}

function DeltaBadge({ delta }: { delta: number }) {
  if (delta === 0) return <span className="text-muted-foreground">0</span>;
  if (delta > 0) return <span className="text-emerald-600 font-semibold">+{delta}</span>;
  return <span className="text-rose-600 font-semibold">{delta}</span>;
}

export default function InventoryCycleCountPage() {
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PreviewDiff[]>([]);
  const [inputs, setInputs] = useState<Record<string, CountInput>>({});
  const [search, setSearch] = useState("");
  const [showChangedOnly, setShowChangedOnly] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetch("/api/admin/inventory/cycle-count?limit=200")
      .then((r) => r.json())
      .then((data) => {
        if (!mounted) return;
        const rows = (data?.variants ?? []) as VariantRow[];
        setVariants(rows);
        const init: Record<string, CountInput> = {};
        for (const row of rows) {
          init[row.variant_id] = {
            online: String(row.online_stock ?? 0),
            offline: String(row.offline_stock ?? 0),
            weight: formatWeight(row.total_weight_grams),
            note: "",
          };
        }
        setInputs(init);
      })
      .catch(() => toast.error("Тооллогын өгөгдөл ачаалж чадсангүй"))
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => { mounted = false; };
  }, []);

  // Entries that actually differ from the current system values
  const changedEntries = useMemo(() => {
    return variants
      .map((row) => {
        const input = inputs[row.variant_id];
        if (!input) return null;

        const nextOnline = Number(input.online);
        const nextOffline = Number(input.offline);
        const nextWeight = Number(input.weight);

        if (!Number.isFinite(nextOnline) || !Number.isFinite(nextOffline) || !Number.isFinite(nextWeight)) return null;

        const currentWeight = Number(row.total_weight_grams ?? 0);
        const changed =
          Math.floor(nextOnline) !== row.online_stock ||
          Math.floor(nextOffline) !== row.offline_stock ||
          Number(nextWeight.toFixed(3)) !== Number(currentWeight.toFixed(3));

        if (!changed) return null;

        return {
          variantId: row.variant_id,
          countedOnlineStock: Math.max(0, Math.floor(nextOnline)),
          countedOfflineStock: Math.max(0, Math.floor(nextOffline)),
          countedWeightGrams: Number(Math.max(0, nextWeight).toFixed(3)),
          note: input.note || undefined,
        };
      })
      .filter((e): e is NonNullable<typeof e> => !!e);
  }, [inputs, variants]);

  const changedVariantIds = useMemo(
    () => new Set(changedEntries.map((e) => e.variantId)),
    [changedEntries]
  );

  const filteredVariants = useMemo(() => {
    let result = variants;
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(
        (r) =>
          r.product_name.toLowerCase().includes(q) ||
          (r.size ?? "").toLowerCase().includes(q)
      );
    }
    if (showChangedOnly) {
      result = result.filter((r) => changedVariantIds.has(r.variant_id));
    }
    return result;
  }, [variants, search, showChangedOnly, changedVariantIds]);

  // Build a map from variantId → preview diff for inline display
  const previewMap = useMemo(() => {
    const m: Record<string, PreviewDiff> = {};
    for (const d of preview) m[d.variantId] = d;
    return m;
  }, [preview]);

  const updateInput = (variantId: string, field: keyof CountInput, value: string) => {
    setInputs((prev) => ({
      ...prev,
      [variantId]: { ...prev[variantId], [field]: value },
    }));
    // Clear preview when inputs change
    if (field !== "note") setPreview([]);
  };

  const previewChanges = async () => {
    if (changedEntries.length === 0) {
      toast.message("Өөрчлөлт алга байна");
      setPreview([]);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/inventory/cycle-count", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: changedEntries, apply: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Preview алдаа");
      setPreview((data?.diffs ?? []) as PreviewDiff[]);
      toast.success(`Preview бэлэн: ${data?.summary?.changedRows ?? 0} мөр өөрчлөгдөнө`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Preview алдаа");
    } finally {
      setBusy(false);
    }
  };

  const applyChanges = async () => {
    if (changedEntries.length === 0) {
      toast.message("Өөрчлөлт алга байна");
      return;
    }
    if (!confirm(`${changedEntries.length} мөрийн нөөцийг тулгаж засварлах уу? Энэ үйлдлийг буцаах боломжгүй.`)) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/inventory/cycle-count", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: changedEntries, apply: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Apply алдаа");
      toast.success(`Амжилттай: ${data?.applied ?? 0} мөр тулгагдлаа`);
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Apply алдаа");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center">
        <Loader2 className="h-8 w-8 animate-spin mx-auto" />
        <p className="text-sm text-muted-foreground mt-3">Тооллогын мэдээлэл ачаалж байна...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold">Нөөцийн тооллого</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Бодит агуулахын тоог оруулна уу. Системийн үлдэгдэлтэй тулгаж зөрүүг засварлана.
        </p>
      </div>

      {/* Sticky action bar */}
      <div className="sticky top-2 z-20">
        <Card className={`shadow-md ${changedEntries.length > 0 ? "border-primary" : ""}`}>
          <CardContent className="py-3 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Өөрчлөгдсөн:</span>
              <Badge variant={changedEntries.length > 0 ? "default" : "secondary"}>
                {changedEntries.length} мөр
              </Badge>
            </div>

            <div className="flex items-center gap-2 ml-auto flex-wrap">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-9 h-9 w-[180px]"
                  placeholder="Хайх..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <Button
                size="sm"
                variant={showChangedOnly ? "default" : "outline"}
                className="h-9"
                onClick={() => setShowChangedOnly(!showChangedOnly)}
              >
                <ListFilter className="mr-1 h-4 w-4" />
                Зөвхөн өөрчилсөн
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-9"
                onClick={previewChanges}
                disabled={busy || changedEntries.length === 0}
              >
                {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Eye className="mr-1 h-4 w-4" />}
                Урьдчилан харах
              </Button>
              <Button
                size="sm"
                className="h-9"
                onClick={applyChanges}
                disabled={busy || changedEntries.length === 0}
              >
                {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-1 h-4 w-4" />}
                Хадгалах
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Preview inline summary */}
      {preview.length > 0 && (
        <Card className="border-emerald-300 bg-emerald-50/40">
          <CardHeader className="pb-2 pt-3">
            <CardTitle className="text-sm text-emerald-800">
              Урьдчилсан харагдац — {preview.length} мөр өөрчлөгдөнө
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm space-y-1 pb-3">
            {preview.slice(0, 10).map((p) => {
              const row = variants.find((v) => v.variant_id === p.variantId);
              return (
                <div key={p.variantId} className="flex justify-between border-b last:border-0 py-1 gap-4">
                  <span className="truncate text-xs">
                    {row?.product_name ?? p.variantId} {row?.size ? `(${row.size})` : ""}
                  </span>
                  <span className="shrink-0 text-xs space-x-3">
                    <span>Ширхэг: <DeltaBadge delta={p.quantityDelta} /></span>
                    <span>Жин: <DeltaBadge delta={Number(p.weightDelta.toFixed(3))} /></span>
                  </span>
                </div>
              );
            })}
            {preview.length > 10 && (
              <p className="text-xs text-muted-foreground">…болон {preview.length - 10} бусад мөр</p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Table */}
      {filteredVariants.length === 0 ? (
        <Card>
          <CardContent className="text-center py-12 text-muted-foreground">
            {showChangedOnly
              ? "Өөрчлөлт оруулсан мөр байхгүй байна"
              : search
              ? "Тохирох бараа олдсонгүй"
              : "Бараа байхгүй байна"}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 border-b">
                  <tr>
                    <th className="text-left px-3 py-2.5 font-medium">Бараа / Хэмжээ</th>
                    <th className="text-right px-3 py-2.5 font-medium">Систем<br/><span className="font-normal text-[11px] text-muted-foreground">онлайн / оффлайн</span></th>
                    <th className="text-right px-3 py-2.5 font-medium">Reserved</th>
                    <th className="text-right px-3 py-2.5 font-medium">Систем жин (гр)</th>
                    <th className="px-3 py-2.5 font-medium text-primary">Тоолсон онлайн</th>
                    <th className="px-3 py-2.5 font-medium text-primary">Тоолсон оффлайн</th>
                    <th className="px-3 py-2.5 font-medium text-primary">Тоолсон жин (гр)</th>
                    <th className="px-3 py-2.5 font-medium text-muted-foreground">Зөрүү</th>
                    <th className="px-3 py-2.5 font-medium">Тайлбар</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredVariants.map((row) => {
                    const input = inputs[row.variant_id];
                    if (!input) return null;
                    const isRowChanged = changedVariantIds.has(row.variant_id);
                    const diff = previewMap[row.variant_id];
                    const nextOnline = Number(input.online);
                    const nextOffline = Number(input.offline);
                    const onlineDelta = Number.isFinite(nextOnline) ? nextOnline - row.online_stock : 0;
                    const offlineDelta = Number.isFinite(nextOffline) ? nextOffline - row.offline_stock : 0;
                    const totalDelta = onlineDelta + offlineDelta;

                    return (
                      <tr
                        key={row.variant_id}
                        className={isRowChanged ? "bg-primary/5" : ""}
                      >
                        <td className="px-3 py-2 min-w-[200px]">
                          <div className="font-medium text-xs leading-tight">{row.product_name}</div>
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            {[row.size, row.purity_label ?? (row.purity_value ? `${row.purity_value}%` : null)].filter(Boolean).join(" · ") || "—"}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right text-xs whitespace-nowrap">
                          <span className="font-medium">{row.online_stock}</span>
                          <span className="text-muted-foreground"> / {row.offline_stock}</span>
                        </td>
                        <td className="px-3 py-2 text-right text-xs text-muted-foreground">{row.reserved_online_stock}</td>
                        <td className="px-3 py-2 text-right text-xs">{formatWeight(row.total_weight_grams)}</td>
                        <td className="px-3 py-2 w-[110px]">
                          <Input
                            type="number"
                            min={0}
                            value={input.online}
                            onChange={(e) => updateInput(row.variant_id, "online", e.target.value)}
                            className="h-8 text-center text-sm"
                          />
                        </td>
                        <td className="px-3 py-2 w-[110px]">
                          <Input
                            type="number"
                            min={0}
                            value={input.offline}
                            onChange={(e) => updateInput(row.variant_id, "offline", e.target.value)}
                            className="h-8 text-center text-sm"
                          />
                        </td>
                        <td className="px-3 py-2 w-[120px]">
                          <Input
                            type="number"
                            min={0}
                            step="0.001"
                            value={input.weight}
                            onChange={(e) => updateInput(row.variant_id, "weight", e.target.value)}
                            className="h-8 text-center text-sm"
                          />
                        </td>
                        <td className="px-3 py-2 text-center text-xs whitespace-nowrap">
                          {isRowChanged ? (
                            <div className="space-y-0.5">
                              {diff ? (
                                <>
                                  <div><DeltaBadge delta={diff.quantityDelta} /> ш</div>
                                  {diff.weightDelta !== 0 && <div><DeltaBadge delta={Number(diff.weightDelta.toFixed(3))} /> гр</div>}
                                </>
                              ) : (
                                <DeltaBadge delta={totalDelta} />
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 min-w-[160px]">
                          <Input
                            value={input.note}
                            placeholder="Жишээ: агуулах тооллого"
                            onChange={(e) => updateInput(row.variant_id, "note", e.target.value)}
                            className="h-8 text-sm"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
