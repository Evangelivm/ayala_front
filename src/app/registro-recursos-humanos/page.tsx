"use client";

import { useState, useEffect, useMemo, useCallback, Fragment } from "react";
import { decode } from "he";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Users, Search, Loader2, FileText, ExternalLink, CalendarIcon, X, ChevronRight, Download } from "lucide-react";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import {
  searchApi,
  camionesApi,
  type OrdenBaseData,
  type OrdenCompraData,
  type OrdenServicioData,
  urlHelpers,
} from "@/lib/connections";
import { useWebSocket } from "@/lib/useWebSocket";
import { exportarOrdenesExcel, unicos } from "./exportar-excel";

// Helper para parsear fechas DATE del backend sin conversión de zona horaria
const parseDateSafe = (dateString: string): Date => {
  if (dateString && !dateString.includes("T")) {
    return parseISO(dateString + "T12:00:00");
  }
  return parseISO(dateString);
};

// Helper para formatear fecha string YYYY-MM-DD a dd/MM/yyyy
const formatDateString = (dateString: string | null | undefined): string => {
  if (!dateString) return "-";
  const match = dateString.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const [, year, month, day] = match;
    return `${day}/${month}/${year}`;
  }
  try {
    return format(parseDateSafe(dateString), "dd/MM/yyyy", { locale: es });
  } catch {
    return dateString;
  }
};

function AutorizacionBadge({ value }: { value: boolean | null | undefined }) {
  if (value === true) {
    return <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Aprobado</Badge>;
  }
  if (value === false) {
    return <Badge className="bg-yellow-100 text-yellow-800 hover:bg-yellow-100">Pendiente</Badge>;
  }
  return <span className="text-slate-400 text-xs">-</span>;
}

// Select de documentos: cada opción abre su archivo; las que no existen salen en gris y deshabilitadas
function DocumentosLinks({
  pdfUrl,
  url,
  urlCotizacion,
  urlFactura,
  urlComprobanteRetencion,
  urlGuiaTransportista,
  nroSerie,
}: {
  pdfUrl: string;
  url: string | null | undefined;
  urlCotizacion: string | null | undefined;
  urlFactura: string | null | undefined;
  urlComprobanteRetencion: string | null | undefined;
  urlGuiaTransportista: string | null | undefined;
  nroSerie: string | null | undefined;
}) {
  const documentos = [
    { label: "PDF", href: pdfUrl, Icon: FileText, className: "bg-red-100 text-red-700 focus:bg-red-200 focus:text-red-700" },
    { label: "Operación", href: url, Icon: ExternalLink, className: "bg-blue-100 text-blue-700 focus:bg-blue-200 focus:text-blue-700" },
    { label: "Cotización", href: urlCotizacion, Icon: ExternalLink, className: "bg-purple-100 text-purple-700 focus:bg-purple-200 focus:text-purple-700" },
    { label: "Factura", href: urlFactura, Icon: ExternalLink, className: "bg-orange-100 text-orange-700 focus:bg-orange-200 focus:text-orange-700" },
    { label: "Comp. Ret.", href: urlComprobanteRetencion, Icon: FileText, className: "bg-indigo-100 text-indigo-700 focus:bg-indigo-200 focus:text-indigo-700" },
    { label: "Guía Rem. Transp.", href: urlGuiaTransportista, Icon: FileText, className: "bg-teal-100 text-teal-700 focus:bg-teal-200 focus:text-teal-700" },
  ];
  const disponibles = documentos.filter((d) => d.href).length;

  const abrir = (label: string) => {
    const href = documentos.find((d) => d.label === label)?.href;
    if (href) window.open(href, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="flex flex-col gap-1">
      {/* value fijo en "" para poder abrir el mismo documento varias veces */}
      <Select value="" onValueChange={abrir}>
        <SelectTrigger aria-label="Documentos" className="h-8 w-[170px] text-xs">
          <SelectValue placeholder={`Documentos (${disponibles}/${documentos.length})`} />
        </SelectTrigger>
        <SelectContent>
          {documentos.map(({ label, href, Icon, className }) => (
            <SelectItem
              key={label}
              value={label}
              disabled={!href}
              className={`mb-1 text-xs font-medium ${href ? `cursor-pointer ${className}` : "bg-gray-100 text-gray-400"}`}
            >
              <span className="flex items-center gap-2">
                <Icon className="h-3 w-3 text-current" />
                {label}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {urlComprobanteRetencion && nroSerie && (
        <span className="text-[11px] text-slate-500">
          N° Serie: <span className="font-mono text-indigo-700">{nroSerie}</span>
        </span>
      )}
    </div>
  );
}

// Selector de uno de los extremos del intervalo de fechas
function SelectorFecha({
  etiqueta,
  fecha,
  onChange,
  deshabilitar,
}: {
  etiqueta: string;
  fecha: Date | undefined;
  onChange: (fecha: Date | undefined) => void;
  deshabilitar: (dia: Date) => boolean;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="justify-start text-left font-normal">
          <CalendarIcon className="mr-2 h-4 w-4" />
          {fecha ? `${etiqueta}: ${format(fecha, "dd/MM/yyyy")}` : etiqueta}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={fecha}
          defaultMonth={fecha}
          onSelect={onChange}
          disabled={deshabilitar}
          locale={es}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}

function EstadoBadge({ estado }: { estado: string | null | undefined }) {
  const clase =
    estado === "PENDIENTE"
      ? "bg-yellow-100 text-yellow-800"
      : estado === "APROBADA"
        ? "bg-green-100 text-green-800"
        : estado === "COMPLETADA"
          ? "bg-blue-100 text-blue-800"
          : "bg-slate-100 text-slate-800";
  // El valor llega en mayúsculas (p. ej. PARCIALMENTE_RECEPCIONADA): solo cambia cómo se muestra
  const texto = estado
    ? estado.charAt(0) + estado.slice(1).toLowerCase().replace(/_/g, " ")
    : "-";
  return <span className={`px-2 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${clase}`}>{texto}</span>;
}

function ListaCodigos({ valores }: { valores: string[] }) {
  if (valores.length === 0) return <span className="text-slate-400">-</span>;
  return (
    <div className="flex flex-col gap-0.5 font-mono text-xs">
      {valores.map((v) => (
        <span key={v} className="whitespace-nowrap">{v}</span>
      ))}
    </div>
  );
}

function DetalleItems({ items, simbolo }: { items: OrdenBaseData["items"]; simbolo: string }) {
  if (!items || items.length === 0) {
    return <p className="py-2 text-sm text-muted-foreground">Esta orden no tiene ítems registrados</p>;
  }
  return (
    <div className="rounded-md border bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Descripción</TableHead>
            <TableHead>Centro Costo</TableHead>
            <TableHead className="text-right">Cantidad</TableHead>
            <TableHead className="text-right">Valor Unitario</TableHead>
            <TableHead className="text-right">Sub Total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item, i) => (
            <TableRow key={i}>
              <TableCell className="whitespace-normal">
                {item.descripcion_item ? decode(item.descripcion_item) : "-"}
              </TableCell>
              <TableCell className="font-mono text-xs">{item.centro_costo || "-"}</TableCell>
              <TableCell className="text-right font-mono">{Number(item.cantidad_solicitada)}</TableCell>
              <TableCell className="text-right font-mono">
                {simbolo} {Number(item.precio_unitario).toFixed(2)}
              </TableCell>
              <TableCell className="text-right font-mono">
                {simbolo} {Number(item.subtotal).toFixed(2)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

type FilaOrden = OrdenBaseData & { id: number; pdfUrl: string };

function TablaOrdenes({ ordenes, claseNumero }: { ordenes: FilaOrden[]; claseNumero: string }) {
  const [abiertas, setAbiertas] = useState<Set<number>>(new Set());

  const alternar = (id: number) =>
    setAbiertas((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="rounded-md border overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Número</TableHead>
            <TableHead>Fecha</TableHead>
            <TableHead className="min-w-[180px]">Proveedor</TableHead>
            <TableHead>Centro Costos</TableHead>
            <TableHead>Vehículo</TableHead>
            <TableHead>N° Factura</TableHead>
            <TableHead className="text-right">Total</TableHead>
            <TableHead className="w-px whitespace-nowrap text-center">Estado</TableHead>
            <TableHead className="w-px whitespace-nowrap text-center">Admin.</TableHead>
            <TableHead className="w-px whitespace-nowrap text-center">Jefe Proy.</TableHead>
            <TableHead className="w-px whitespace-nowrap text-center">Contab.</TableHead>
            <TableHead>Documentos</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ordenes.map((orden) => {
            const abierta = abiertas.has(orden.id);
            const simbolo = orden.moneda === "SOLES" ? "S/." : "$";
            return (
              <Fragment key={orden.id}>
                <TableRow className="cursor-pointer" onClick={() => alternar(orden.id)}>
                  <TableCell className={`font-mono font-semibold ${claseNumero}`}>
                    <button type="button" aria-expanded={abierta} className="inline-flex items-center gap-1">
                      <ChevronRight className={`h-4 w-4 text-slate-400 transition-transform ${abierta ? "rotate-90" : ""}`} />
                      {orden.numero_orden}
                    </button>
                  </TableCell>
                  <TableCell>{formatDateString(orden.fecha_orden)}</TableCell>
                  <TableCell className="max-w-[220px] truncate">
                    {orden.nombre_proveedor || <span className="text-slate-400 italic">Sin proveedor</span>}
                  </TableCell>
                  <TableCell>
                    <ListaCodigos valores={unicos((orden.items || []).map((i) => i.centro_costo))} />
                  </TableCell>
                  <TableCell>
                    {/* Placa de la cabecera (formato antiguo) y de cada ítem */}
                    <ListaCodigos
                      valores={unicos([orden.placa_unidad, ...(orden.items || []).map((i) => i.placa_vehiculo)])}
                    />
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {orden.nro_factura || orden.multifacturas_nros || "-"}
                  </TableCell>
                  <TableCell className="text-right font-mono font-semibold text-green-700">
                    {simbolo} {Number(orden.total).toFixed(2)}
                  </TableCell>
                  <TableCell className="w-px whitespace-nowrap text-center">
                    <EstadoBadge estado={orden.estado} />
                  </TableCell>
                  <TableCell className="w-px whitespace-nowrap text-center">
                    <AutorizacionBadge value={orden.auto_administrador} />
                  </TableCell>
                  <TableCell className="w-px whitespace-nowrap text-center">
                    <AutorizacionBadge value={orden.jefe_proyecto} />
                  </TableCell>
                  <TableCell className="w-px whitespace-nowrap text-center">
                    <AutorizacionBadge value={orden.auto_contabilidad} />
                  </TableCell>
                  {/* Abrir un documento no debe desplegar la fila */}
                  <TableCell onClick={(e) => e.stopPropagation()} className="cursor-default">
                    <DocumentosLinks
                      pdfUrl={orden.pdfUrl}
                      url={orden.url}
                      urlCotizacion={orden.url_cotizacion}
                      urlFactura={orden.url_factura}
                      urlComprobanteRetencion={orden.url_comprobante_retencion}
                      urlGuiaTransportista={orden.url_guia_remision_transportista}
                      nroSerie={orden.nro_serie}
                    />
                  </TableCell>
                </TableRow>
                {abierta && (
                  <TableRow className="bg-slate-50 hover:bg-slate-50">
                    <TableCell colSpan={12} className="p-3">
                      <DetalleItems items={orden.items} simbolo={simbolo} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

const PAGE_SIZE = 20;

export default function RegistroRecursosHumanosPage() {
  const [tab, setTab] = useState<"compra" | "servicio">("compra");

  // ---- Búsqueda y filtros (compartidos entre ambas pestañas) ----
  const [searchTerm, setSearchTerm] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<string>("TODOS");
  const [fechaDesde, setFechaDesde] = useState<Date | undefined>(undefined);
  const [fechaHasta, setFechaHasta] = useState<Date | undefined>(undefined);
  const [vehiculo, setVehiculo] = useState("TODOS");
  const [placas, setPlacas] = useState<string[]>([]);

  useEffect(() => {
    camionesApi.getAll().then((camiones) => setPlacas(unicos(camiones.map((c) => c.placa)).sort()));
  }, []);

  const filtros = useMemo(
    () => ({
      estado: filtroEstado !== "TODOS" ? filtroEstado : undefined,
      fechaDesde: fechaDesde ? format(fechaDesde, "yyyy-MM-dd") : undefined,
      fechaHasta: fechaHasta ? format(fechaHasta, "yyyy-MM-dd") : undefined,
      vehiculo: vehiculo !== "TODOS" ? vehiculo : undefined,
    }),
    [filtroEstado, fechaDesde, fechaHasta, vehiculo]
  );

  // ---- Exportación a Excel ----
  const [exportando, setExportando] = useState(false);
  const [errorExportar, setErrorExportar] = useState("");

  const exportar = async () => {
    setExportando(true);
    setErrorExportar("");
    try {
      await exportarOrdenesExcel(searchTerm, filtros);
    } catch (error) {
      console.error("Error al exportar a Excel:", error);
      setErrorExportar(error instanceof Error ? error.message : "No se pudo generar el Excel");
    } finally {
      setExportando(false);
    }
  };

  // ---- Órdenes de Compra ----
  const [ordenesCompra, setOrdenesCompra] = useState<OrdenCompraData[]>([]);
  const [totalCompra, setTotalCompra] = useState(0);
  const [pageCompra, setPageCompra] = useState(1);
  const [isLoadingCompra, setIsLoadingCompra] = useState(false);
  const totalPagesCompra = Math.max(1, Math.ceil(totalCompra / PAGE_SIZE));

  const fetchOrdenesCompra = useCallback(async () => {
    setIsLoadingCompra(true);
    try {
      const result = await searchApi.ordenesCompra(searchTerm, pageCompra, PAGE_SIZE, filtros);
      setOrdenesCompra(result.data);
      setTotalCompra(result.total);
    } catch (error) {
      console.error("Error al cargar órdenes de compra:", error);
      setOrdenesCompra([]);
    } finally {
      setIsLoadingCompra(false);
    }
  }, [searchTerm, pageCompra, filtros]);

  // ---- Órdenes de Servicio ----
  const [ordenesServicio, setOrdenesServicio] = useState<OrdenServicioData[]>([]);
  const [totalServicio, setTotalServicio] = useState(0);
  const [pageServicio, setPageServicio] = useState(1);
  const [isLoadingServicio, setIsLoadingServicio] = useState(false);
  const totalPagesServicio = Math.max(1, Math.ceil(totalServicio / PAGE_SIZE));

  const fetchOrdenesServicio = useCallback(async () => {
    setIsLoadingServicio(true);
    try {
      const result = await searchApi.ordenesServicio(searchTerm, pageServicio, PAGE_SIZE, filtros);
      setOrdenesServicio(result.data);
      setTotalServicio(result.total);
    } catch (error) {
      console.error("Error al cargar órdenes de servicio:", error);
      setOrdenesServicio([]);
    } finally {
      setIsLoadingServicio(false);
    }
  }, [searchTerm, pageServicio, filtros]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchOrdenesCompra();
      fetchOrdenesServicio();
    }, searchTerm ? 400 : 0);
    return () => clearTimeout(timer);
  }, [searchTerm, pageCompra, pageServicio, filtros, fetchOrdenesCompra, fetchOrdenesServicio]);

  // WebSocket: refrescar automáticamente ante cambios (vista de solo lectura)
  useWebSocket("ordenCompraUpdated", fetchOrdenesCompra);
  useWebSocket("ordenServicioUpdated", fetchOrdenesServicio);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50">
      {/* Header */}
      <div className="bg-white shadow-md border-b border-slate-200 mb-6">
        <div className="max-w-[1800px] mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between py-4">
            <div className="flex items-center gap-4">
              <div className="flex aspect-square size-10 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-indigo-700">
                  Recursos Humanos
                </h1>
                <p className="text-sm text-slate-600">
                  Consulta de órdenes de compra y servicio (solo lectura)
                </p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Button onClick={exportar} disabled={exportando} className="bg-green-600 text-white hover:bg-green-700">
                {exportando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                {exportando ? "Generando..." : "Exportar a Excel"}
              </Button>
              {errorExportar && (
                <span role="alert" className="text-xs text-red-600">{errorExportar}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto px-4 sm:px-6 pb-8 space-y-6 max-w-[1800px]">
        <Tabs value={tab} onValueChange={(v) => setTab(v as "compra" | "servicio")} className="w-full">
          <TabsList className="grid w-full max-w-md grid-cols-2">
            <TabsTrigger value="compra">Órdenes de Compra</TabsTrigger>
            <TabsTrigger value="servicio">Órdenes de Servicio</TabsTrigger>
          </TabsList>

          {/* Filtros comunes */}
          <Card className="mt-4">
            <CardContent className="pt-6 flex flex-wrap items-end gap-4">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  type="text"
                  placeholder="Buscar por orden, proveedor, placa o centro de costo..."
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setPageCompra(1);
                    setPageServicio(1);
                  }}
                  className="pl-10 bg-white"
                />
              </div>

              <div className="min-w-[180px]">
                <Select
                  value={filtroEstado}
                  onValueChange={(v) => {
                    setFiltroEstado(v);
                    setPageCompra(1);
                    setPageServicio(1);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Estado" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TODOS">Todos los estados</SelectItem>
                    <SelectItem value="PENDIENTE">Pendiente</SelectItem>
                    <SelectItem value="APROBADA">Aprobada</SelectItem>
                    <SelectItem value="COMPLETADA">Completada</SelectItem>
                    <SelectItem value="CANCELADA">Cancelada</SelectItem>
                    <SelectItem value="FIRMADA">Firmada</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <SelectorFecha
                etiqueta="Fecha inicio"
                fecha={fechaDesde}
                onChange={(d) => {
                  setFechaDesde(d);
                  setPageCompra(1);
                  setPageServicio(1);
                }}
                deshabilitar={(dia) => !!fechaHasta && dia > fechaHasta}
              />
              <SelectorFecha
                etiqueta="Fecha final"
                fecha={fechaHasta}
                onChange={(d) => {
                  setFechaHasta(d);
                  setPageCompra(1);
                  setPageServicio(1);
                }}
                deshabilitar={(dia) => !!fechaDesde && dia < fechaDesde}
              />

              {(fechaDesde || fechaHasta) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFechaDesde(undefined);
                    setFechaHasta(undefined);
                    setPageCompra(1);
                    setPageServicio(1);
                  }}
                >
                  <X className="h-4 w-4 mr-1" />
                  Limpiar fechas
                </Button>
              )}
            </CardContent>
          </Card>

          {/* ─────────────── TAB ÓRDENES DE COMPRA ─────────────── */}
          <TabsContent value="compra" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <span>Órdenes de Compra</span>
                  {totalCompra > 0 && (
                    <span className="text-sm font-normal text-muted-foreground">{totalCompra} total</span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {isLoadingCompra ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
                  </div>
                ) : ordenesCompra.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    {searchTerm ? "No se encontraron órdenes con ese criterio" : "No hay órdenes de compra registradas"}
                  </div>
                ) : (
                  <TablaOrdenes
                    claseNumero="text-blue-600"
                    ordenes={ordenesCompra.map((o) => ({
                      ...o,
                      id: o.id_orden_compra!,
                      pdfUrl: urlHelpers.getOrdenCompraPdfUrl(o.id_orden_compra!),
                    }))}
                  />
                )}

                {totalPagesCompra > 1 && (
                  <div className="flex items-center justify-center gap-4 mt-4 pt-4 border-t border-slate-200">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPageCompra((p) => Math.max(1, p - 1))}
                      disabled={pageCompra <= 1 || isLoadingCompra}
                    >
                      ← Anterior
                    </Button>
                    <span className="text-sm text-slate-600">
                      Página {pageCompra} de {totalPagesCompra}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPageCompra((p) => Math.min(totalPagesCompra, p + 1))}
                      disabled={pageCompra >= totalPagesCompra || isLoadingCompra}
                    >
                      Siguiente →
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* ─────────────── TAB ÓRDENES DE SERVICIO ─────────────── */}
          <TabsContent value="servicio" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <span>Órdenes de Servicio</span>
                  {totalServicio > 0 && (
                    <span className="text-sm font-normal text-muted-foreground">{totalServicio} total</span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {isLoadingServicio ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
                  </div>
                ) : ordenesServicio.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    {searchTerm ? "No se encontraron órdenes con ese criterio" : "No hay órdenes de servicio registradas"}
                  </div>
                ) : (
                  <TablaOrdenes
                    claseNumero="text-green-600"
                    ordenes={ordenesServicio.map((o) => ({
                      ...o,
                      id: o.id_orden_servicio!,
                      pdfUrl: urlHelpers.getOrdenServicioPdfUrl(o.id_orden_servicio!),
                    }))}
                  />
                )}

                {totalPagesServicio > 1 && (
                  <div className="flex items-center justify-center gap-4 mt-4 pt-4 border-t border-slate-200">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPageServicio((p) => Math.max(1, p - 1))}
                      disabled={pageServicio <= 1 || isLoadingServicio}
                    >
                      ← Anterior
                    </Button>
                    <span className="text-sm text-slate-600">
                      Página {pageServicio} de {totalPagesServicio}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPageServicio((p) => Math.min(totalPagesServicio, p + 1))}
                      disabled={pageServicio >= totalPagesServicio || isLoadingServicio}
                    >
                      Siguiente →
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
