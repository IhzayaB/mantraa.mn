"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RefreshCw } from "lucide-react";

export function RefreshButton({ fetchedAt }: { fetchedAt: string }) {
  const router = useRouter();
  const [spinning, setSpinning] = useState(false);

  const handleRefresh = () => {
    setSpinning(true);
    router.refresh();
    // Reset after 1 s regardless of completion
    setTimeout(() => setSpinning(false), 1000);
  };

  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <span>Шинэчилсэн: {fetchedAt}</span>
      <button
        type="button"
        onClick={handleRefresh}
        title="Дахин ачаалах"
        className="inline-flex items-center gap-1 rounded border px-2 py-1 hover:bg-muted transition-colors"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${spinning ? "animate-spin" : ""}`} />
        Шинэчлэх
      </button>
    </div>
  );
}
