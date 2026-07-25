"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "@/i18n/routing";
import { useSearchParams } from "next/navigation";

type Preset = {
  name: string;
  query: string;
};

function makeStorageKey(userId: string): string {
  return `inventory-filter-presets:${userId}`;
}

export function FilterPresetsClient({ userId }: { userId: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [name, setName] = useState("");
  const storageKey = makeStorageKey(userId);
  const [presets, setPresets] = useState<Preset[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as Preset[];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((p) => typeof p?.name === "string" && typeof p?.query === "string");
    } catch {
      return [];
    }
  });

  const currentQuery = useMemo(() => searchParams.toString(), [searchParams]);

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(presets));
  }, [presets, storageKey]);

  const persist = (next: Preset[]) => {
    setPresets(next);
  };

  const savePreset = () => {
    const clean = name.trim();
    if (!clean) return;

    const withoutSameName = presets.filter((p) => p.name !== clean);
    const next = [{ name: clean, query: currentQuery }, ...withoutSameName].slice(0, 12);
    persist(next);
    setName("");
  };

  const applyPreset = (preset: Preset) => {
    const target = preset.query ? `${pathname}?${preset.query}` : pathname;
    window.location.assign(target);
  };

  const removePreset = (presetName: string) => {
    const next = presets.filter((p) => p.name !== presetName);
    persist(next);
  };

  return (
    <div className="rounded-md border p-3 space-y-2">
      <p className="text-sm font-medium">Хадгалсан шүүлтүүрүүд</p>
      <div className="flex flex-wrap gap-2 items-center">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Нэр өгөх (ж. Алт бага нөөц)"
          className="h-8 min-w-[220px] rounded-md border bg-background px-2 text-sm"
        />
        <button
          type="button"
          onClick={savePreset}
          className="h-8 rounded-md border px-3 text-sm hover:bg-muted"
        >
          Одоогийн шүүлтүүр хадгалах
        </button>
      </div>

      {presets.length === 0 ? (
        <p className="text-xs text-muted-foreground">Хадгалсан шүүлтүүр алга.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => (
            <div key={preset.name} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs">
              <button type="button" className="hover:underline" onClick={() => applyPreset(preset)}>
                {preset.name}
              </button>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => removePreset(preset.name)}
                aria-label={`${preset.name} устгах`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
