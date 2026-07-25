"use client";

import { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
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

export default function InventoryCycleCountPage() {
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PreviewDiff[]>([]);
  const [inputs, setInputs] = useState<Record<string, CountInput>>({});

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
      .catch(() => toast.error("Cycle count өгөгдөл ачаалж чадсангүй"))
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const changedEntries = useMemo(() => {
    return variants
      .map((row) => {
        const input = inputs[row.variant_id];
        if (!input) return null;

        const nextOnline = Number(input.online);
        const nextOffline = Number(input.offline);
        const nextWeight = Number(input.weight);

        if (
          !Number.isFinite(nextOnline) ||
          !Number.isFinite(nextOffline) ||
          !Number.isFinite(nextWeight)
        ) {
          return null;
        }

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
      toast.success(`Preview бэлэн: ${data?.summary?.changedRows ?? 0} мөр`);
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

    if (!confirm(`${changedEntries.length} мөрийг reconcile хийх үү?`)) {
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
      toast.success(`Амжилттай: ${data?.applied ?? 0} мөр`);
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
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Cycle Count Reconcile</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Бодит тооллогоо системийн үлдэгдэлтэй тулгаж, зөрүүг засварлана.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Тохируулга</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Button onClick={previewChanges} disabled={busy} variant="outline">
            {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Preview
          </Button>
          <Button onClick={applyChanges} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Apply Reconcile
          </Button>
          <span className="text-sm text-muted-foreground">
            Өөрчлөгдсөн мөр: {changedEntries.length}
          </span>
        </CardContent>
      </Card>

      {preview.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Preview ({preview.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {preview.slice(0, 15).map((p) => (
              <div key={p.variantId} className="flex justify-between border-b py-1">
                <span className="font-mono text-xs">{p.variantId}</span>
                <span>
                  Δ ширхэг: {p.quantityDelta} | Δ жин: {p.weightDelta.toFixed(3)} гр
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Бодит тооллого оруулах</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="text-left px-2 py-2">Бараа</th>
                  <th className="text-right px-2 py-2">Онлайн</th>
                  <th className="text-right px-2 py-2">Reserved</th>
                  <th className="text-right px-2 py-2">Оффлайн</th>
                  <th className="text-right px-2 py-2">Жин</th>
                  <th className="text-right px-2 py-2">Тоолсон онлайн</th>
                  <th className="text-right px-2 py-2">Тоолсон оффлайн</th>
                  <th className="text-right px-2 py-2">Тоолсон жин</th>
                  <th className="text-left px-2 py-2">Тайлбар</th>
                </tr>
              </thead>
              <tbody>
                {variants.map((row) => {
                  const input = inputs[row.variant_id];
                  if (!input) return null;
                  return (
                    <tr key={row.variant_id} className="border-t">
                      <td className="px-2 py-2 min-w-[220px]">
                        <div className="font-medium">{row.product_name}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.size || "-"} / {row.purity_label || row.purity_value || "-"}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-right">{row.online_stock}</td>
                      <td className="px-2 py-2 text-right">{row.reserved_online_stock}</td>
                      <td className="px-2 py-2 text-right">{row.offline_stock}</td>
                      <td className="px-2 py-2 text-right">{formatWeight(row.total_weight_grams)}</td>
                      <td className="px-2 py-2 w-[120px]">
                        <Label className="sr-only">online</Label>
                        <Input
                          type="number"
                          min={0}
                          value={input.online}
                          onChange={(e) =>
                            setInputs((prev) => ({
                              ...prev,
                              [row.variant_id]: {
                                ...prev[row.variant_id],
                                online: e.target.value,
                              },
                            }))
                          }
                        />
                      </td>
                      <td className="px-2 py-2 w-[120px]">
                        <Label className="sr-only">offline</Label>
                        <Input
                          type="number"
                          min={0}
                          value={input.offline}
                          onChange={(e) =>
                            setInputs((prev) => ({
                              ...prev,
                              [row.variant_id]: {
                                ...prev[row.variant_id],
                                offline: e.target.value,
                              },
                            }))
                          }
                        />
                      </td>
                      <td className="px-2 py-2 w-[120px]">
                        <Label className="sr-only">weight</Label>
                        <Input
                          type="number"
                          min={0}
                          step="0.001"
                          value={input.weight}
                          onChange={(e) =>
                            setInputs((prev) => ({
                              ...prev,
                              [row.variant_id]: {
                                ...prev[row.variant_id],
                                weight: e.target.value,
                              },
                            }))
                          }
                        />
                      </td>
                      <td className="px-2 py-2 min-w-[200px]">
                        <Input
                          value={input.note}
                          placeholder="Жишээ: агуулах тооллого"
                          onChange={(e) =>
                            setInputs((prev) => ({
                              ...prev,
                              [row.variant_id]: {
                                ...prev[row.variant_id],
                                note: e.target.value,
                              },
                            }))
                          }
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
    </div>
  );
}
