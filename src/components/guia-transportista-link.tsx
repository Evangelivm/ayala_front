import { FileText } from "lucide-react";

import { cn } from "@/lib/utils";

// Botón para ver la guía de remisión transportistas de una orden (gris si no existe)
export function GuiaTransportistaLink({
  url,
  size = "md",
}: {
  url?: string | null;
  size?: "sm" | "md";
}) {
  const base =
    size === "sm"
      ? "inline-flex items-center gap-1 px-2 py-1 text-xs rounded"
      : "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg transition-colors";
  const icono = size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5";

  if (!url) {
    return (
      <span className={cn(base, "bg-gray-100 text-gray-400 cursor-not-allowed")}>
        <FileText className={icono} />
        Guía Remisión Transportistas
      </span>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(base, "bg-teal-100 text-teal-700 hover:bg-teal-200")}
    >
      <FileText className={icono} />
      Guía Remisión Transportistas
    </a>
  );
}
