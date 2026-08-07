"use client";

import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Activity, Loader2, Plus, Pencil, Trash2 } from "lucide-react";

const activityDateTimeFormatter = new Intl.DateTimeFormat("mn-MN", {
  timeZone: "Asia/Ulaanbaatar",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

interface AuditLog {
  id: string;
  userName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string | null;
  createdAt: string;
}

const ENTITY_LABELS: Record<string, string> = {
  product: "Бүтээгдэхүүн",
  order: "Захиалга",
  category: "Ангилал",
  coupon: "Купон",
  stock: "Нөөц",
  settings: "Тохиргоо",
  user: "Хэрэглэгч",
};

const ACTION_STYLE: Record<string, { label: string; color: string; Icon: typeof Plus }> = {
  create: { label: "Үүсгэв", color: "bg-green-100 text-green-700", Icon: Plus },
  update: { label: "Засвар", color: "bg-blue-100 text-blue-700", Icon: Pencil },
  delete: { label: "Устгав", color: "bg-red-100 text-red-700", Icon: Trash2 },
};

export default function ActivityClient({
  initialLogs,
  initialHasMore,
}: {
  initialLogs: AuditLog[];
  initialHasMore: boolean;
}) {
  const [logs, setLogs] = useState<AuditLog[]>(initialLogs);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [entity, setEntity] = useState("all");
  const [hasMore, setHasMore] = useState(initialHasMore);

  const load = async (reset: boolean, entityValue = entity) => {
    const before = reset || logs.length === 0 ? "" : logs[logs.length - 1].createdAt;
    const params = new URLSearchParams();
    if (entityValue !== "all") params.set("entity", entityValue);
    if (before) params.set("before", before);
    const res = await fetch(`/api/admin/activity?${params}`);
    const data: AuditLog[] = res.ok ? await res.json() : [];
    setHasMore(data.length === 50);
    setLogs((prev) => (reset ? data : [...prev, ...data]));
  };

  const handleEntityChange = async (nextEntity: string) => {
    setEntity(nextEntity);
    setLoading(true);
    setLogs([]);
    try {
      await load(true, nextEntity);
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      await load(false);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-lg sm:text-2xl font-bold flex items-center gap-2">
          <Activity className="h-5 w-5 sm:h-6 sm:w-6" /> Үйл ажиллагааны бүртгэл
        </h1>
        <Select value={entity} onValueChange={(v) => { if (v) void handleEntityChange(v); }}>
          <SelectTrigger className="w-[160px] h-10 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Бүгд</SelectItem>
            {Object.entries(ENTITY_LABELS).map(([k, v]) => (
              <SelectItem key={k} value={k}>{v}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="py-16 text-center"><Loader2 className="h-8 w-8 animate-spin mx-auto" /></div>
      ) : logs.length === 0 ? (
        <Card>
          <CardContent className="text-center py-12 text-muted-foreground">
            Бүртгэл байхгүй
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {logs.map((log) => {
            const a = ACTION_STYLE[log.action] || { label: log.action, color: "bg-gray-100 text-gray-700", Icon: Pencil };
            const Icon = a.Icon;
            return (
              <Card key={log.id}>
                <CardContent className="p-3 sm:p-4 flex items-start gap-3">
                  <span className={`shrink-0 rounded-full p-1.5 ${a.color}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                        {ENTITY_LABELS[log.entity] || log.entity}
                      </Badge>
                      <span className="text-sm font-medium truncate">{log.summary || a.label}</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {log.userName || "Тодорхойгүй"} •{" "}
                      {activityDateTimeFormatter.format(new Date(log.createdAt))}
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
          {hasMore && (
            <div className="text-center pt-2">
              <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Цааш
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
