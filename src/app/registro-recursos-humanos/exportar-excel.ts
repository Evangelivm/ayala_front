import { decode } from "he";
import type { Cell, Workbook, Worksheet } from "exceljs";
import {
  searchApi,
  type FiltrosOrdenes,
  type OrdenBaseData,
  type SearchResult,
} from "@/lib/connections";

type FilaOrden = OrdenBaseData & { id: number };

// Valores sin vacíos ni repetidos
export const unicos = (valores: Array<string | null | undefined>): string[] => [
  ...new Set(valores.map((v) => v?.trim()).filter((v): v is string => !!v)),
];

const LOTE = 500;

// Recorre todas las páginas de la búsqueda
async function traerTodo<T>(
  pedir: (page: number) => Promise<SearchResult<T>>,
  idDe: (orden: T) => number
): Promise<T[]> {
  const porId = new Map<number, T>();
  let total = 0;
  for (let page = 1; ; page++) {
    const res = await pedir(page);
    total = res.total;
    res.data.forEach((o) => porId.set(idDe(o), o));
    if (res.data.length === 0 || page * LOTE >= total) break;
  }
  // El buscador limita a 10,000 resultados: mejor avisar que entregar un Excel incompleto
  if (porId.size < total) {
    throw new Error(`Solo se obtuvieron ${porId.size} de ${total} órdenes. Aplica un filtro e inténtalo de nuevo.`);
  }
  return [...porId.values()];
}

const relleno = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });

const borde = (() => {
  const lado = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
  return { top: lado, left: lado, bottom: lado, right: lado };
})();

// [fondo, texto], los mismos tonos que en pantalla
const COLORES = {
  verde: ["FFDCFCE7", "FF166534"],
  amarillo: ["FFFEF9C3", "FF854D0E"],
  azul: ["FFDBEAFE", "FF1E40AF"],
  gris: ["FFF1F5F9", "FF94A3B8"],
} as const;

function pintar(celda: Cell, color: keyof typeof COLORES) {
  const [fondo, texto] = COLORES[color];
  celda.fill = relleno(fondo);
  celda.font = { ...celda.font, color: { argb: texto } };
}

const COLUMNAS: Array<[titulo: string, ancho: number]> = [
  ["Número", 18],
  ["Fecha", 12],
  ["Proveedor", 42],
  ["Centro Costos", 18],
  ["Vehículo", 14],
  ["N° Factura", 18],
  ["Total", 16],
  ["Estado", 16],
  ["N° Serie", 16],
];

// Marco negro grueso alrededor de un registro (la orden y sus ítems)
function enmarcar(hoja: Worksheet, desde: number, hasta: number) {
  const negro = { style: "medium" as const, color: { argb: "FF000000" } };
  for (let n = desde; n <= hasta; n++) {
    for (let col = 1; col <= COLUMNAS.length; col++) {
      const c = hoja.getRow(n).getCell(col);
      // Se copia el estilo porque las celdas lo comparten entre sí
      c.style = {
        ...c.style,
        border: {
          ...c.style.border,
          ...(n === desde && { top: negro }),
          ...(n === hasta && { bottom: negro }),
          ...(col === 1 && { left: negro }),
          ...(col === COLUMNAS.length && { right: negro }),
        },
      };
    }
  }
}

function agregarHoja(libro: Workbook, nombre: string, ordenes: FilaOrden[], colorTema: string) {
  const hoja: Worksheet = libro.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: 1 }] });
  // El botón para plegar los ítems queda en la fila de la orden
  hoja.properties.outlineProperties = { summaryBelow: false, summaryRight: false };
  hoja.columns = COLUMNAS.map(([, width]) => ({ width }));

  const cabecera = hoja.addRow(COLUMNAS.map(([titulo]) => titulo));
  cabecera.height = 22;
  cabecera.eachCell((c) => {
    c.fill = relleno(colorTema);
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.alignment = { vertical: "middle", horizontal: "center" };
    c.border = borde;
  });

  for (const orden of ordenes) {
    const simbolo = orden.moneda === "SOLES" ? "S/." : "$";
    const moneda = `"${simbolo}" #,##0.00`;
    const items = orden.items || [];
    const estado = orden.estado
      ? orden.estado.charAt(0) + orden.estado.slice(1).toLowerCase().replace(/_/g, " ")
      : "-";
    const fecha = orden.fecha_orden?.slice(0, 10);

    const fila = hoja.addRow([
      orden.numero_orden,
      fecha ? new Date(`${fecha}T00:00:00Z`) : "-",
      orden.nombre_proveedor ? decode(orden.nombre_proveedor) : "Sin proveedor",
      unicos(items.map((i) => i.centro_costo)).join("\n") || "-",
      unicos([orden.placa_unidad, ...items.map((i) => i.placa_vehiculo)]).join("\n") || "-",
      orden.nro_factura || orden.multifacturas_nros || "-",
      Number(orden.total),
      estado,
    ]);
    fila.font = { bold: true };
    for (let col = 1; col <= COLUMNAS.length; col++) {
      const c = fila.getCell(col);
      c.border = borde;
      c.fill = relleno("FFF8FAFC");
      c.alignment = { vertical: "top", wrapText: true };
    }
    fila.getCell(2).numFmt = "dd/mm/yyyy";
    fila.getCell(7).numFmt = moneda;

    pintar(
      fila.getCell(8),
      orden.estado === "PENDIENTE" ? "amarillo"
        : orden.estado === "APROBADA" ? "verde"
        : orden.estado === "COMPLETADA" ? "azul"
        : "gris"
    );
    fila.getCell(9).value = (orden.url_comprobante_retencion && orden.nro_serie) || "-";

    if (items.length === 0) {
      enmarcar(hoja, fila.number, fila.number);
      continue;
    }

    // Detalle de ítems, agrupado bajo su orden. La descripción ocupa las columnas B y C
    const filaDetalle = (valores: Array<string | number>) => {
      const [descripcion, ...resto] = valores;
      const r = hoja.addRow(["", descripcion, "", ...resto]);
      r.outlineLevel = 1;
      hoja.mergeCells(r.number, 2, r.number, 3);
      for (let col = 2; col <= 7; col++) {
        const c = r.getCell(col);
        c.border = borde;
        c.alignment = { vertical: "top", wrapText: true };
        c.font = { size: 10 };
      }
      return r;
    };

    const sub = filaDetalle(["Descripción", "Centro Costo", "Cantidad", "Valor Unitario", "Sub Total"]);
    for (let col = 2; col <= 7; col++) {
      sub.getCell(col).fill = relleno("FFE2E8F0");
      sub.getCell(col).font = { size: 10, bold: true, color: { argb: "FF334155" } };
    }

    for (const item of items) {
      const descripcion = item.descripcion_item ? decode(item.descripcion_item) : "-";
      const r = filaDetalle([
        descripcion,
        item.centro_costo || "-",
        Number(item.cantidad_solicitada),
        Number(item.precio_unitario),
        Number(item.subtotal),
      ]);
      r.getCell(6).numFmt = moneda;
      r.getCell(7).numFmt = moneda;
      // Excel no ajusta solo el alto de las celdas combinadas
      r.height = 15 * Math.max(1, Math.ceil(descripcion.length / 50));
    }

    enmarcar(hoja, fila.number, hoja.rowCount);
  }
}

/** Descarga todas las órdenes de compra y servicio que cumplen la búsqueda y los filtros actuales */
export async function exportarOrdenesExcel(busqueda: string, filtros: FiltrosOrdenes) {
  // Una consulta después de la otra, para no cargar de golpe el servidor
  const compras = await traerTodo(
    (page) => searchApi.ordenesCompra(busqueda, page, LOTE, filtros),
    (o) => o.id_orden_compra!
  );
  const servicios = await traerTodo(
    (page) => searchApi.ordenesServicio(busqueda, page, LOTE, filtros),
    (o) => o.id_orden_servicio!
  );

  const { default: ExcelJS } = await import("exceljs");
  const libro = new ExcelJS.Workbook();

  agregarHoja(
    libro,
    "Órdenes de Compra",
    compras.map((o) => ({ ...o, id: o.id_orden_compra! })),
    "FF1D4ED8"
  );
  agregarHoja(
    libro,
    "Órdenes de Servicio",
    servicios.map((o) => ({ ...o, id: o.id_orden_servicio! })),
    "FF15803D"
  );

  const buffer = await libro.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  );
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = `ordenes-rrhh-${new Date().toLocaleDateString("en-CA")}.xlsx`;
  enlace.click();
  URL.revokeObjectURL(url);
}
