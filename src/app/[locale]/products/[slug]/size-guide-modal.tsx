"use client";

import { Ruler, X } from "lucide-react";

type SizeGuideModalProps = {
  open: boolean;
  onClose: () => void;
  selectedSize?: string | null;
};

const SIZE_GUIDE = [
  { size: "45", use: "Нарийн бөгж", note: "Дотоод тойрог ойролцоогоор 45 мм" },
  { size: "48", use: "Жижиг бөгж", note: "Өдөр тутмын нимгэн загварт түгээмэл" },
  { size: "50", use: "Стандарт жижиг", note: "Эмэгтэй бөгжинд түгээмэл" },
  { size: "52", use: "Стандарт", note: "Хамгийн түгээмэл бөгжний хэмжээ" },
  { size: "54", use: "Стандарт том", note: "Чулуу, өргөн цагирагт ашиглагдана" },
  { size: "56", use: "Том", note: "Зузаан загварт илүү тохиромжтой" },
  { size: "58", use: "Илүү том", note: "Эрэгтэй бөгжинд түгээмэл" },
  { size: "60", use: "Эрэгтэй стандарт", note: "Өдөр тутмын эрэгтэй бөгж" },
  { size: "Чөлөөт", use: "Суналттай / тохируулгатай", note: "Бугуйвч, зүүлт, зарим ээмэгт" },
];

export function SizeGuideModal({ open, onClose, selectedSize }: SizeGuideModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/50 flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        className="bg-background rounded-t-2xl sm:rounded-2xl w-full sm:max-w-lg max-h-[80vh] overflow-y-auto p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold flex items-center gap-2">
            <Ruler className="h-5 w-5" />
            Хэмжээний заавар
          </h3>
          <button onClick={onClose} className="p-1 hover:bg-accent rounded-lg" aria-label="Хаах">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="text-left py-2 pr-4 font-semibold">Хэмжээ</th>
                <th className="text-left py-2 pr-4 font-semibold">Хэрэглээ</th>
                <th className="text-left py-2 font-semibold">Тайлбар</th>
              </tr>
            </thead>
            <tbody>
              {SIZE_GUIDE.map((row) => (
                <tr
                  key={row.size}
                  className={`border-b last:border-0 ${selectedSize === row.size ? "bg-primary/10 font-medium" : ""}`}
                >
                  <td className="py-2.5 pr-4">{row.size}</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">{row.use}</td>
                  <td className="py-2.5 text-muted-foreground">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground mt-4">
          * Бөгж, бугуйвч, зүүлтийн хэмжээ үйлдвэрлэгч болон загвараас шалтгаалан бага зэрэг зөрж болно.
        </p>
      </div>
    </div>
  );
}
