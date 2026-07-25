"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { compressImage } from "@/lib/compress-image";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, Plus, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { useParams } from "next/navigation";
import { useRouter } from "@/i18n/routing";
import Image from "next/image";

const SIZES = [
  "", "NB", "0-3M", "3-6M", "6-9M", "9-12M",
  "12-18M", "18-24M", "2T", "3T", "4T",
];

const PRESET_COLORS = [
  "Цагаан",
  "Улбар шар",
  "Хар",
  "Саарал",
  "Ягаан",
  "Цэнхэр",
  "Ногоон",
  "Шар",
  "Улаан",
  "Хөх",
];

const INVENTORY_TYPES = [
  { value: "gold", label: "Алт" },
  { value: "jewelry", label: "Гоёл" },
  { value: "coral", label: "Шүр" },
  { value: "other", label: "Бусад" },
];

interface Category { id: string; name: string; nameMn: string; }

export default function EditProductPage() {
  const router = useRouter();
  const params = useParams();
  const productId = params.id as string;

  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    name: "",
    nameMn: "",
    slug: "",
    description: "",
    descriptionMn: "",
    price: "",
    costPrice: "",
    compareAtPrice: "",
    material: "",
    materialMn: "",
    ageRange: "",
    featured: false,
    active: true,
    categoryId: "",
    isOnline: true,
    inventoryType: "jewelry",
    trackByWeight: false,
    hasColorCategory: false,
    colorOptions: [] as string[],
  });

  const [variants, setVariants] = useState<Array<{ id?: string; size: string; color: string; colorMn: string; stock: number; onlineStock: number; offlineStock: number; totalWeightGrams: number; purityValue: string; purityLabel: string; sku: string }>>([
    { size: "", color: "", colorMn: "", stock: 0, onlineStock: 0, offlineStock: 0, totalWeightGrams: 0, purityValue: "", purityLabel: "", sku: "" },
  ]);

  const [newColor, setNewColor] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const [categoriesRes, productRes] = await Promise.all([
          fetch("/api/admin/categories"),
          fetch(`/api/admin/products/${productId}`),
        ]);

        if (!categoriesRes.ok) {
          throw new Error("Ангиллын мэдээлэл татаж чадсангүй");
        }
        if (!productRes.ok) {
          const errorData = await productRes.json().catch(() => ({}));
          throw new Error(errorData.error || "Бүтээгдэхүүн олдсонгүй");
        }

        const [categoriesData, product] = await Promise.all([
          categoriesRes.json(),
          productRes.json(),
        ]);

        setCategories(categoriesData);
        setForm({
          name: product.name,
          nameMn: product.nameMn,
          slug: product.slug,
          description: product.description || "",
          descriptionMn: product.descriptionMn || "",
          price: product.price,
          costPrice: product.costPrice || "",
          compareAtPrice: product.compareAtPrice || "",
          material: product.material || "",
          materialMn: product.materialMn || "",
          ageRange: product.ageRange || "",
          featured: product.featured || false,
          active: product.active !== false,
          categoryId: product.categoryId || "",
          isOnline: product.isOnline !== false,
          inventoryType: product.inventoryType || "jewelry",
          trackByWeight: Boolean(product.trackByWeight),
          hasColorCategory: Boolean(product.hasColorCategory),
          colorOptions: Array.isArray(product.colorOptions)
            ? product.colorOptions.filter((c: unknown): c is string => typeof c === "string" && c.trim().length > 0)
            : [],
        });
        setImages(product.images || []);
        if (product.variants?.length) {
            const mappedVariants = product.variants.map((v: { id: string; size: string; color?: string; colorMn?: string; stock: number; onlineStock?: number; offlineStock?: number; totalWeightGrams?: string | number; purityValue?: number; purityLabel?: string; sku?: string }) => ({
              id: v.id,
              size: v.size || "",
              color: v.color || "",
              colorMn: v.colorMn || "",
              stock: Number(v.stock) || 0,
              onlineStock: Number(v.onlineStock ?? v.stock) || 0,
              offlineStock: Number(v.offlineStock) || 0,
              totalWeightGrams: Number(v.totalWeightGrams) || 0,
              purityValue: v.purityValue !== null && v.purityValue !== undefined ? String(v.purityValue) : "",
              purityLabel: v.purityLabel || "",
              sku: v.sku || "",
            }));
          setVariants(mappedVariants);

          const variantColors: string[] = Array.from(
            new Set(
              mappedVariants
                .map((v: { color?: string; colorMn?: string }) => v.colorMn || v.color)
                .filter((c: string | undefined): c is string => Boolean(c && c.trim()))
            )
          );
          if (variantColors.length > 0) {
            setForm((prev) => ({
              ...prev,
              hasColorCategory: true,
              colorOptions: Array.from(new Set<string>([...(prev.colorOptions || []), ...variantColors])),
            }));
          }
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Бүтээгдэхүүний мэдээллийг ачаалахад алдаа гарлаа. Та дахин оролдоно уу.");
      } finally {
        setFetching(false);
      }
    };

    void load();
  }, [productId]);

  const addVariant = () => {
    setVariants([
      ...variants,
      { size: "", color: "", colorMn: "", stock: 0, onlineStock: 0, offlineStock: 0, totalWeightGrams: 0, purityValue: "", purityLabel: "", sku: "" },
    ]);
  };

  const removeVariant = (index: number) => {
    setVariants(variants.filter((_, i) => i !== index));
  };

  const updateVariant = (index: number, field: string, value: string | number) => {
    setVariants(
      variants.map((v, i) => (i === index ? { ...v, [field]: value } : v))
    );
  };

  const addColorOption = (input?: string) => {
    const value = (input ?? newColor).trim();
    if (!value) return;
    if (form.colorOptions.includes(value)) {
      setNewColor("");
      return;
    }
    setForm({ ...form, hasColorCategory: true, colorOptions: [...form.colorOptions, value] });
    setNewColor("");
  };

  const removeColorOption = (color: string) => {
    const nextOptions = form.colorOptions.filter((c) => c !== color);
    setForm({ ...form, colorOptions: nextOptions, hasColorCategory: nextOptions.length > 0 ? form.hasColorCategory : false });
    if (nextOptions.length === 0) {
      setVariants((prev) => prev.map((v) => ({ ...v, color: "", colorMn: "" })));
      return;
    }
    setVariants((prev) =>
      prev.map((v) => (nextOptions.includes(v.colorMn || v.color) ? v : { ...v, color: "", colorMn: "" }))
    );
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files?.length) return;

    setUploading(true);
    const formData = new FormData();
    for (const file of Array.from(files)) {
      const compressed = await compressImage(file);
      formData.append("files", compressed);
    }

    try {
      const res = await fetch("/api/upload", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setImages([...images, ...data.urls]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Зураг оруулахад алдаа гарлаа");
    } finally {
      setUploading(false);
    }
  };

  const removeImage = (index: number) => {
    setImages(images.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    if (form.hasColorCategory && form.colorOptions.length === 0) {
      toast.error("Өнгөний ангилал сонгосон бол дор хаяж 1 өнгө нэмнэ үү");
      setLoading(false);
      return;
    }

    try {
      const payloadVariants = variants.map((v) => ({
        ...v,
        stock: Math.max(0, Math.floor(Number(v.onlineStock) || 0)),
        onlineStock: Math.max(0, Math.floor(Number(v.onlineStock) || 0)),
        offlineStock: Math.max(0, Math.floor(Number(v.offlineStock) || 0)),
        totalWeightGrams: Math.max(0, Number(v.totalWeightGrams) || 0),
        purityValue:
          String(v.purityValue || "").trim().length > 0
            ? Math.max(0, Math.floor(Number(v.purityValue) || 0))
            : undefined,
      }));

      const res = await fetch(`/api/admin/products/${productId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, images, variants: payloadVariants }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to update product");
      }

      toast.success("Бүтээгдэхүүн амжилттай шинэчлэгдлээ!");
      router.push("/admin/products");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Бүтээгдэхүүн шинэчлэхэд алдаа гарлаа");
    } finally {
      setLoading(false);
    }
  };

  if (fetching) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <Loader2 className="h-8 w-8 animate-spin mx-auto" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <h1 className="text-xl sm:text-2xl font-bold mb-6">Бүтээгдэхүүн засах</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Images */}
        <Card>
          <CardHeader>
            <CardTitle>Зураг</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-3 mb-4">
              {images.map((img, i) => (
                <div key={i} className="relative w-24 h-24 rounded-lg overflow-hidden border">
                  <Image src={img} alt="" fill className="object-cover" />
                  <button
                    type="button"
                    onClick={() => removeImage(i)}
                    className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-0.5"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <label className="w-24 h-24 border-2 border-dashed rounded-lg flex flex-col items-center justify-center cursor-pointer hover:bg-secondary">
                {uploading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <>
                    <Upload className="h-5 w-5 text-muted-foreground" />
                    <span className="text-xs text-muted-foreground mt-1">Оруулах</span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleImageUpload}
                  disabled={uploading}
                />
              </label>
            </div>
          </CardContent>
        </Card>

        {/* Basic Info */}
        <Card>
          <CardHeader><CardTitle>Үндсэн мэдээлэл</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label>Нэр</Label>
              <Input value={form.nameMn} onChange={(e) => setForm({ ...form, nameMn: e.target.value, name: e.target.value })} required />
            </div>
            <div>
              <Label>Slug</Label>
              <Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") })} required />
            </div>

            <div>
              <Label>Ангилал</Label>
              <Select value={form.categoryId || "__none__"} onValueChange={(v) => setForm({ ...form, categoryId: v === "__none__" ? "" : (v ?? "") })}>
                <SelectTrigger>
                  <SelectValue placeholder="Ангилал сонгох" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Ангилалгүй</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.nameMn}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>Тайлбар</Label>
              <Textarea value={form.descriptionMn} onChange={(e) => setForm({ ...form, descriptionMn: e.target.value, description: e.target.value })} rows={3} />
            </div>
          </CardContent>
        </Card>

        {/* Pricing */}
        <Card>
          <CardHeader><CardTitle>Үнийн мэдээлэл</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label>Үнэ (₮)</Label>
                <Input type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required />
              </div>
              <div>
                <Label>Авсан үнэ (₮)</Label>
                <Input type="number" value={form.costPrice} onChange={(e) => setForm({ ...form, costPrice: e.target.value })} />
              </div>
              <div>
                <Label>Харьцуулах үнэ (₮)</Label>
                <Input type="number" value={form.compareAtPrice} onChange={(e) => setForm({ ...form, compareAtPrice: e.target.value })} />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Details */}
        <Card>
          <CardHeader><CardTitle>Дэлгэрэнгүй</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label>Материал</Label>
              <Input value={form.materialMn} onChange={(e) => setForm({ ...form, materialMn: e.target.value, material: e.target.value })} />
            </div>
            <div>
              <Label>Насны ангилал</Label>
              <Input value={form.ageRange} onChange={(e) => setForm({ ...form, ageRange: e.target.value })} />
            </div>
            <div>
              <Label>Нөөцийн төрөл</Label>
              <Select value={form.inventoryType} onValueChange={(v) => setForm({ ...form, inventoryType: v || "jewelry" })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INVENTORY_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <input type="checkbox" id="featured" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} />
                <Label htmlFor="featured">Онцлох</Label>
              </div>
              <div className="flex items-center gap-2">
                <input type="checkbox" id="active" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
                <Label htmlFor="active">Идэвхтэй</Label>
              </div>
              <div className="flex items-center gap-2">
                <input type="checkbox" id="isOnline" checked={form.isOnline} onChange={(e) => setForm({ ...form, isOnline: e.target.checked })} />
                <Label htmlFor="isOnline">Онлайнаар зарах</Label>
              </div>
              <div className="flex items-center gap-2">
                <input type="checkbox" id="trackByWeight" checked={form.trackByWeight} onChange={(e) => setForm({ ...form, trackByWeight: e.target.checked })} />
                <Label htmlFor="trackByWeight">Грамаар хянах</Label>
              </div>
            </div>

            <div className="space-y-3 border rounded-lg p-3">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="hasColorCategory"
                  checked={form.hasColorCategory}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setForm({ ...form, hasColorCategory: checked, colorOptions: checked ? form.colorOptions : [] });
                    if (!checked) {
                      setVariants((prev) => prev.map((v) => ({ ...v, color: "", colorMn: "" })));
                    }
                  }}
                />
                <Label htmlFor="hasColorCategory">Өнгөний ангилалтай</Label>
              </div>

              {form.hasColorCategory && (
                <>
                  <div className="flex gap-2">
                    <Input
                      value={newColor}
                      onChange={(e) => setNewColor(e.target.value)}
                      placeholder="Жишээ: Цагаан, Улбар шар"
                    />
                    <Button type="button" variant="outline" onClick={() => addColorOption()}>Нэмэх</Button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {PRESET_COLORS.map((c) => (
                      <Button
                        key={c}
                        type="button"
                        variant={form.colorOptions.includes(c) ? "default" : "outline"}
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() => addColorOption(c)}
                        disabled={form.colorOptions.includes(c)}
                      >
                        {c}
                      </Button>
                    ))}
                  </div>

                  {form.colorOptions.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {form.colorOptions.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className="px-2 py-1 text-xs rounded bg-secondary hover:bg-secondary/80"
                          onClick={() => removeColorOption(c)}
                          title="Устгах"
                        >
                          {c} ×
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Variants */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Хэмжээний сонголт</CardTitle>
            <Button type="button" variant="outline" size="sm" onClick={addVariant}>
              <Plus className="h-4 w-4 mr-1" /> Хэмжээ нэмэх
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {variants.map((variant, i) => (
              <div key={i} className="grid grid-cols-2 md:grid-cols-8 gap-3 p-3 bg-secondary/50 rounded-lg">
                <div>
                  <Label className="text-xs">Хэмжээ</Label>
                  <Select value={variant.size || "__none__"} onValueChange={(v) => updateVariant(i, "size", v === "__none__" ? "" : (v ?? ""))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {SIZES.map((s) => (<SelectItem key={s || "__none__"} value={s || "__none__"}>{s || "Хэмжээгүй"}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Өнгө</Label>
                  {form.hasColorCategory ? (
                    <Select
                      value={(variant.colorMn || variant.color) || "__none__"}
                      onValueChange={(v) => {
                        const value = v && v !== "__none__" ? v : "";
                        updateVariant(i, "colorMn", value);
                        updateVariant(i, "color", value);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Өнгө сонгох" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Өнгөгүй</SelectItem>
                        {form.colorOptions.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input value={variant.colorMn} onChange={(e) => { updateVariant(i, "colorMn", e.target.value); updateVariant(i, "color", e.target.value); }} />
                  )}
                </div>
                <div>
                  <Label className="text-xs">Онлайн нөөц</Label>
                  <Input type="number" value={variant.onlineStock} onChange={(e) => updateVariant(i, "onlineStock", parseInt(e.target.value) || 0)} />
                </div>
                <div>
                  <Label className="text-xs">Оффлайн нөөц</Label>
                  <Input type="number" value={variant.offlineStock} onChange={(e) => updateVariant(i, "offlineStock", parseInt(e.target.value) || 0)} />
                </div>
                <div>
                  <Label className="text-xs">Жин (гр)</Label>
                  <Input type="number" step="0.001" value={variant.totalWeightGrams} onChange={(e) => updateVariant(i, "totalWeightGrams", Number(e.target.value) || 0)} />
                </div>
                <div>
                  <Label className="text-xs">Сорьц</Label>
                  <Input value={variant.purityValue} onChange={(e) => updateVariant(i, "purityValue", e.target.value)} placeholder="585" />
                </div>
                <div>
                  <Label className="text-xs">Сорьц нэр</Label>
                  <Input value={variant.purityLabel} onChange={(e) => updateVariant(i, "purityLabel", e.target.value)} placeholder="14K" />
                </div>
                <div className="flex items-end">
                  {variants.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" className="text-destructive" onClick={() => removeVariant(i)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Бүтээгдэхүүн шинэчлэх
        </Button>
      </form>
    </div>
  );
}
