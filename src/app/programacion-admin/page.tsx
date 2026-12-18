"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GuiaTransportistaLink } from "@/components/guia-transportista-link";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { toast } from "sonner";
import {
  FileText,
  ExternalLink,
  Folder,
  GitBranch,
  Search,
  Calendar as CalendarIcon,
  Truck,
  MapPin,
  Download,
  Trash2,
  ShieldAlert,
  RotateCcw,
  ShoppingCart,
  Wrench,
  Settings,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Edit,
  ScrollText,
  Trash,
  Receipt,
  XCircle,
  RefreshCcw,
  Terminal,
  Pause,
  Play,
  Users,
  UserPlus,
  KeyRound,
  Eye,
  EyeOff,
  Upload,
  X,
  Plus,
  ArrowDown,
  ArrowUp,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  programacionApi,
  ordenesCompraApi,
  ordenesServicioApi,
  searchApi,
  facturaApi,
  adminLogsApi,
  usuariosApi,
  guiasRemisionExtendidoApi,
  camionesApi,
  empresasApi,
  urlHelpers,
  type ProgramacionTecnicaData,
  type GuiaRemisionData,
  type OrdenCompraData,
  type OrdenServicioData,
  type FacturaData,
  type NestLogEntry,
  type UsuarioSistema,
  type CamionData,
  type EmpresaData,
  type MultifacturaDetalle,
} from "@/lib/connections";
import { useWebSocket } from "@/lib/useWebSocket";
import { OrdenEditDialog } from "@/components/orden-edit-dialog";
import { BorradoresBar, useHidratarBorradores } from "@/components/borradores-bar";
import { useBorradorFormulario, type DatosBorradorEdicion } from "@/hooks/use-borrador-formulario";
import { AMBITO_PROGRAMACION_ADMIN, useBorradoresStore, type Borrador } from "@/stores/borradores-store";
import { ConvertirMultifacturaDialog } from "@/components/convertir-multifactura-dialog";
import { agruparOrdenes, GrupoMultifacturaItem } from "@/components/grupo-multifactura";
import { formatDatePeru, formatTimePeru } from "@/lib/date-utils";
import { ProyectoSelect } from "@/components/proyecto-select";
import { EtapaSelect } from "@/components/etapa-select";
import { SectorSelect } from "@/components/sector-select";
import { FrenteSelectBySector } from "@/components/frente-select-by-sector";
import { PartidaSelect } from "@/components/partida-select";
import { SubEtapaSelect } from "@/components/subetapa-select";
import { SubsectorSelect } from "@/components/subsector-select";
import { SubfrenteSelect } from "@/components/subfrente-select";
import { SubpartidaSelect } from "@/components/subpartida-select";

// ─── Tipo para logs de respuesta del backend ────────────────────────────────

type BackendLog = {
  timestamp: string;
  accion: string;
  status: "ok" | "error";
  respuesta: string;
};

/**
 * Tiempo real para las órdenes: vuelve a consultar cuando el servidor avisa.
 * La espera da tiempo a que el buscador se actualice y agrupa avisos seguidos.
 */
function useRecargaEnVivo(evento: string, recargar: () => void) {
  const recargarRef = useRef(recargar);
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    recargarRef.current = recargar;
  });
  useEffect(() => () => clearTimeout(espera.current), []);
  useWebSocket(evento, () => {
    clearTimeout(espera.current);
    espera.current = setTimeout(() => recargarRef.current(), 1500);
  });
}

function useBackendLogs<TId extends string | number>(
  persistFn?: (id: TId, logsJson: string) => Promise<void>
) {
  const [logs, setLogs] = useState<Record<string, BackendLog[]>>({});

  const initLogs = (id: TId, logsJson: string | null | undefined) => {
    if (!logsJson) return;
    try {
      const parsed: BackendLog[] = JSON.parse(logsJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        setLogs((prev) => ({ ...prev, [String(id)]: parsed }));
      }
    } catch {
      // JSON inválido guardado — se ignora
    }
  };

  const addLog = (id: TId, accion: string, status: "ok" | "error", respuesta: unknown) => {
    const texto =
      typeof respuesta === "string"
        ? respuesta
        : JSON.stringify(respuesta, null, 2);
    setLogs((prev) => {
      const updated = [
        { timestamp: new Date().toLocaleString("es-PE"), accion, status, respuesta: texto },
        ...(prev[String(id)] ?? []),
      ].slice(0, 15);
      // Persistir en DB de forma fire-and-forget
      if (persistFn) {
        persistFn(id, JSON.stringify(updated)).catch(() => {});
      }
      return { ...prev, [String(id)]: updated };
    });
  };

  const clearLogs = (id: TId) => {
    setLogs((prev) => {
      const next = { ...prev };
      delete next[String(id)];
      if (persistFn) {
        persistFn(id, "[]").catch(() => {});
      }
      return next;
    });
  };

  const getLogsFor = (id: TId) => logs[String(id)] ?? [];

  return { addLog, clearLogs, getLogsFor, initLogs };
}

// ─── Componente: Panel de logs del backend ───────────────────────────────────

function BackendLogPanel({
  logs,
  onClear,
}: {
  logs: BackendLog[];
  onClear: () => void;
}) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold text-slate-300 flex items-center gap-1">
          <ScrollText className="h-3 w-3" /> Respuestas del Backend
        </h4>
        {logs.length > 0 && (
          <button
            onClick={onClear}
            className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300 transition-colors"
            title="Limpiar logs"
          >
            <Trash className="h-3 w-3" /> Limpiar
          </button>
        )}
      </div>
      <div className="space-y-1.5 max-h-60 overflow-y-auto">
        {logs.length === 0 && (
          <p className="text-xs text-slate-500 italic px-1">Sin acciones registradas</p>
        )}
        {logs.map((log, i) => (
          <div
            key={i}
            className={`rounded p-2 text-xs font-mono ${
              log.status === "ok"
                ? "bg-emerald-950 border border-emerald-800 text-emerald-300"
                : "bg-red-950 border border-red-800 text-red-300"
            }`}
          >
            <div className="flex items-center justify-between mb-1 gap-2 flex-wrap">
              <span className="font-bold">{log.accion}</span>
              <span className="text-slate-500 text-[10px]">{log.timestamp}</span>
            </div>
            <pre className="whitespace-pre-wrap break-all text-[10px] leading-relaxed">
              {log.respuesta}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Dialog: Editar Registro de Programación Técnica ────────────────────────

const ESTADOS_PROGRAMACION = ["OK", "NO EJECUTADO", "PENDIENTE", "EN PROCESO"];

// Props que la página pasa a cada pestaña para abrir un borrador (burbuja)
type TabBorradorProps = {
  borradorPendiente: string | null;
  onBorradorAbierto: () => void;
};

// Cuando la página pide abrir un borrador, la pestaña correspondiente abre el
// diálogo de ese registro con los datos guardados
function useAbrirDesdeBorrador<R>(
  pendiente: string | null,
  onAbierto: () => void,
  abrir: (registro: R, borrador: Borrador) => void
) {
  const abrirRef = useRef(abrir);
  useEffect(() => {
    abrirRef.current = abrir;
  });
  useEffect(() => {
    if (!pendiente) return;
    const b = useBorradoresStore.getState().borradores[pendiente];
    onAbierto();
    if (b) abrirRef.current((b.datos as DatosBorradorEdicion<unknown, R>).registro, b);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendiente]);
}

// Valores editables del formulario de programación técnica
type ValoresPT = {
  fecha: string;
  horaPartida: string;
  horaPartidaModified: boolean;
  estadoProgramacion: string;
  programacion: string;
  m3: string;
  cantidadViaje: string;
  comentarios: string;
  selectedCamionId: number | null;
  selectedEmpresaCodigo: string | null;
  selectionType: "proyecto" | "subproyecto" | null;
  idProyecto?: number;
  idEtapa?: number;
  idSector?: number;
  idFrente?: number;
  idPartida?: number;
  idSubproyecto?: number;
  idSubetapa?: number;
  idSubsector?: number;
  idSubfrente?: number;
  idSubpartida?: number;
};

function ProgramacionTecnicaEditDialog({
  item,
  open,
  onOpenChange,
  onSaved,
  borrador,
}: {
  item: ProgramacionTecnicaData | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: (updated: Partial<ProgramacionTecnicaData>) => void;
  /** Borrador desde el que se abrió el diálogo (si viene de una burbuja) */
  borrador?: Borrador | null;
}) {
  const [saving, setSaving] = useState(false);
  const [camiones, setCamiones] = useState<CamionData[]>([]);
  const [empresas, setEmpresas] = useState<EmpresaData[]>([]);
  const [loadingCatalogos, setLoadingCatalogos] = useState(false);
  const [camionSearch, setCamionSearch] = useState("");
  const [empresaSearch, setEmpresaSearch] = useState("");

  // Campos del formulario
  const [fecha, setFecha] = useState("");
  const [horaPartida, setHoraPartida] = useState("");
  const [horaPartidaModified, setHoraPartidaModified] = useState(false);
  const [estadoProgramacion, setEstadoProgramacion] = useState("");
  const [programacion, setProgramacion] = useState("");
  const [selectedCamionId, setSelectedCamionId] = useState<number | null>(null);
  const [selectedEmpresaCodigo, setSelectedEmpresaCodigo] = useState<string | null>(null);
  const [m3, setM3] = useState("");
  const [cantidadViaje, setCantidadViaje] = useState("");
  const [comentarios, setComentarios] = useState("");
  // Proyecto
  const [selectionType, setSelectionType] = useState<"proyecto" | "subproyecto" | null>(null);
  const [idProyecto, setIdProyecto] = useState<number | undefined>(undefined);
  const [idEtapa, setIdEtapa] = useState<number | undefined>(undefined);
  const [idSector, setIdSector] = useState<number | undefined>(undefined);
  const [idFrente, setIdFrente] = useState<number | undefined>(undefined);
  const [idPartida, setIdPartida] = useState<number | undefined>(undefined);
  const [idSubproyecto, setIdSubproyecto] = useState<number | undefined>(undefined);
  const [idSubetapa, setIdSubetapa] = useState<number | undefined>(undefined);
  const [idSubsector, setIdSubsector] = useState<number | undefined>(undefined);
  const [idSubfrente, setIdSubfrente] = useState<number | undefined>(undefined);
  const [idSubpartida, setIdSubpartida] = useState<number | undefined>(undefined);

  // Valores actuales del formulario (para el borrador)
  const valores: ValoresPT = {
    fecha, horaPartida, horaPartidaModified, estadoProgramacion, programacion, m3,
    cantidadViaje, comentarios, selectedCamionId, selectedEmpresaCodigo, selectionType,
    idProyecto, idEtapa, idSector, idFrente, idPartida,
    idSubproyecto, idSubetapa, idSubsector, idSubfrente, idSubpartida,
  };
  const aplicarValores = (v: ValoresPT) => {
    setFecha(v.fecha);
    setHoraPartida(v.horaPartida);
    setHoraPartidaModified(v.horaPartidaModified);
    setEstadoProgramacion(v.estadoProgramacion);
    setProgramacion(v.programacion);
    setM3(v.m3);
    setCantidadViaje(v.cantidadViaje);
    setComentarios(v.comentarios);
    setSelectedCamionId(v.selectedCamionId);
    setSelectedEmpresaCodigo(v.selectedEmpresaCodigo);
    setSelectionType(v.selectionType);
    setIdProyecto(v.idProyecto); setIdEtapa(v.idEtapa); setIdSector(v.idSector);
    setIdFrente(v.idFrente); setIdPartida(v.idPartida);
    setIdSubproyecto(v.idSubproyecto); setIdSubetapa(v.idSubetapa); setIdSubsector(v.idSubsector);
    setIdSubfrente(v.idSubfrente); setIdSubpartida(v.idSubpartida);
  };
  const borradorFormulario = useBorradorFormulario<ValoresPT>({
    open,
    ambito: AMBITO_PROGRAMACION_ADMIN,
    clave: item ? `pt:${item.id}` : null,
    titulo: `Programación #${item?.id ?? ""}`,
    subtitulo: [item?.unidad, fecha].filter(Boolean).join(" · ") || undefined,
    valores,
    registro: item,
    extra: { tab: "programacion" },
  });

  // Cargar catálogos y pre-poblar form al abrir
  useEffect(() => {
    if (!open || !item) return;

    const datosBorrador = borrador?.datos as DatosBorradorEdicion<ValoresPT> | undefined;

    // Valores tal como están en el registro (camión y empresa se resuelven al cargar catálogos)
    const inicial: ValoresPT = {
      fecha: item.fecha ? item.fecha.slice(0, 10) : "",
      horaPartida: item.hora_partida ? formatTimePeru(item.hora_partida) : "",
      horaPartidaModified: false,
      estadoProgramacion: item.estado_programacion ?? "",
      programacion: item.programacion ?? "",
      m3: item.m3 ?? "",
      cantidadViaje: item.cantidad_viaje ?? "",
      comentarios: item.comentarios ?? "",
      selectedCamionId: null,
      selectedEmpresaCodigo: null,
      // Proyecto en cascada
      ...(item.id_subproyecto
        ? {
            selectionType: "subproyecto" as const,
            idSubproyecto: item.id_subproyecto,
            idSubetapa: item.id_subetapa ?? undefined,
            idSubsector: item.id_subsector ?? undefined,
            idSubfrente: item.id_subfrente ?? undefined,
            idSubpartida: item.id_subpartida ?? undefined,
          }
        : item.id_proyecto
          ? {
              selectionType: "proyecto" as const,
              idProyecto: item.id_proyecto,
              idEtapa: item.id_etapa ?? undefined,
              idSector: item.id_sector ?? undefined,
              idFrente: item.id_frente ?? undefined,
              idPartida: item.id_partida ?? undefined,
            }
          : { selectionType: null }),
    };

    if (datosBorrador) {
      aplicarValores(datosBorrador.valores);
      borradorFormulario.fijarBaseline(datosBorrador.baseline);
    } else {
      aplicarValores(inicial);
    }
    setCamionSearch("");
    setEmpresaSearch("");

    setLoadingCatalogos(true);
    Promise.all([camionesApi.getAll(), empresasApi.getAll()])
      .then(([cams, emps]) => {
        setCamiones(cams);
        setEmpresas(emps);
        if (datosBorrador) return; // el borrador ya trae el camión y la empresa elegidos
        // Pre-seleccionar camión buscando por placa (item.unidad es la placa en el display)
        const camionActual = cams.find(
          (c) => c.placa?.toUpperCase() === item.unidad?.toUpperCase()
        );
        setSelectedCamionId(camionActual?.id_camion ?? null);
        // Pre-seleccionar empresa buscando por razon_social (item.proveedor es razon_social en el display)
        const empresaActual = emps.find(
          (e) => e.razon_social?.toLowerCase() === item.proveedor?.toLowerCase()
        );
        setSelectedEmpresaCodigo(empresaActual?.codigo ?? null);
        borradorFormulario.fijarBaseline({
          ...inicial,
          selectedCamionId: camionActual?.id_camion ?? null,
          selectedEmpresaCodigo: empresaActual?.codigo ?? null,
        });
      })
      .catch(() => toast.error("Error al cargar catálogos"))
      .finally(() => setLoadingCatalogos(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item]);

  // Cerrar con la X / Esc / clic fuera deja el formulario como borrador
  const handleOpenChange = (v: boolean) => {
    if (!v) borradorFormulario.minimizar();
    onOpenChange(v);
  };
  // "Cancelar" descarta los cambios (y el borrador)
  const handleCancelar = () => {
    if (
      borradorFormulario.hayCambios() &&
      !window.confirm(
        "Se perderán los cambios. Para continuar después, cierre con la X y quedará como borrador."
      )
    ) {
      return;
    }
    borradorFormulario.descartar();
    onOpenChange(false);
  };

  const camionsFiltrados = camiones.filter((c) => {
    const q = camionSearch.toLowerCase();
    if (!q) return true;
    const nombre = `${c.nombre_chofer ?? ""} ${c.apellido_chofer ?? ""}`.toLowerCase();
    return c.placa?.toLowerCase().includes(q) || nombre.includes(q);
  });

  const empresasFiltradas = empresas.filter((e) => {
    const q = empresaSearch.toLowerCase();
    if (!q) return true;
    return (
      e.razon_social?.toLowerCase().includes(q) ||
      e.codigo?.toLowerCase().includes(q)
    );
  });

  const camionSeleccionado = camiones.find((c) => c.id_camion === selectedCamionId);
  const empresaSeleccionada = empresas.find((e) => e.codigo === selectedEmpresaCodigo);

  const handleSave = async () => {
    if (!item) return;
    setSaving(true);
    try {
      await programacionApi.updateTecnica(item.id, {
        fecha: fecha || null,
        ...(horaPartidaModified && { hora_partida: horaPartida || null }),
        estado_programacion: estadoProgramacion || null,
        programacion: programacion || null,
        unidad: selectedCamionId ?? null,
        proveedor: selectedEmpresaCodigo ?? null,
        m3: m3 || null,
        cantidad_viaje: cantidadViaje || null,
        comentarios: comentarios || null,
        id_proyecto: selectionType === "proyecto" ? (idProyecto ?? null) : null,
        id_etapa: selectionType === "proyecto" ? (idEtapa ?? null) : null,
        id_sector: selectionType === "proyecto" ? (idSector ?? null) : null,
        id_frente: selectionType === "proyecto" ? (idFrente ?? null) : null,
        id_partida: selectionType === "proyecto" ? (idPartida ?? null) : null,
        id_subproyecto: selectionType === "subproyecto" ? (idSubproyecto ?? null) : null,
        id_subetapa: selectionType === "subproyecto" ? (idSubetapa ?? null) : null,
        id_subsector: selectionType === "subproyecto" ? (idSubsector ?? null) : null,
        id_subfrente: selectionType === "subproyecto" ? (idSubfrente ?? null) : null,
        id_subpartida: selectionType === "subproyecto" ? (idSubpartida ?? null) : null,
      });
      toast.success("Registro actualizado correctamente");
      borradorFormulario.descartar();
      onSaved({
        fecha: fecha || null,
        hora_partida: horaPartida || null,
        estado_programacion: estadoProgramacion || null,
        unidad: camionSeleccionado?.placa ?? item.unidad,
        apellidos_nombres: camionSeleccionado
          ? [camionSeleccionado.nombre_chofer, camionSeleccionado.apellido_chofer]
              .filter(Boolean).join(" ") || item.apellidos_nombres
          : item.apellidos_nombres,
        proveedor: empresaSeleccionada?.razon_social ?? item.proveedor,
        m3: m3 || null,
        cantidad_viaje: cantidadViaje || null,
        comentarios: comentarios || null,
      });
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Edit className="h-5 w-5 text-blue-600" />
            Editar Registro #{item?.id}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          {/* Fecha y Hora */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="pt-fecha">Fecha</Label>
              <Input id="pt-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pt-hora">Hora de Partida</Label>
              <Input id="pt-hora" type="time" value={horaPartida} onChange={(e) => { setHoraPartida(e.target.value); setHoraPartidaModified(true); }} />
            </div>
          </div>

          {/* Estado y Programación */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Estado de Programación</Label>
              <Select value={estadoProgramacion} onValueChange={setEstadoProgramacion}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar estado..." />
                </SelectTrigger>
                <SelectContent>
                  {ESTADOS_PROGRAMACION.map((e) => (
                    <SelectItem key={e} value={e}>{e}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pt-programacion">Programación</Label>
              <Input
                id="pt-programacion"
                value={programacion}
                onChange={(e) => setProgramacion(e.target.value)}
                placeholder="Ruta / descripción..."
              />
            </div>
          </div>

          {/* Camión / Conductor */}
          <div className="space-y-1">
            <Label>Unidad / Conductor</Label>
            {loadingCatalogos ? (
              <div className="h-9 flex items-center gap-2 text-sm text-slate-500">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Cargando...
              </div>
            ) : (
              <div className="border rounded-md p-2 space-y-2 bg-white">
                {camionSeleccionado && (
                  <div className="flex items-center justify-between bg-blue-50 border border-blue-200 rounded px-2 py-1 text-xs">
                    <span className="font-semibold text-blue-700">
                      {camionSeleccionado.placa} — {camionSeleccionado.nombre_chofer} {camionSeleccionado.apellido_chofer}
                    </span>
                    <button
                      onClick={() => setSelectedCamionId(null)}
                      className="text-slate-400 hover:text-red-500 ml-2"
                    >✕</button>
                  </div>
                )}
                <Input
                  placeholder="Buscar por placa o nombre del chofer..."
                  value={camionSearch}
                  onChange={(e) => setCamionSearch(e.target.value)}
                  className="h-7 text-xs"
                />
                {camionSearch && (
                  <div className="max-h-32 overflow-y-auto space-y-0.5">
                    {camionsFiltrados.slice(0, 20).map((c) => (
                      <button
                        key={c.id_camion}
                        onClick={() => { setSelectedCamionId(c.id_camion); setCamionSearch(""); }}
                        className={`w-full text-left px-2 py-1 rounded text-xs hover:bg-blue-50 transition-colors ${
                          selectedCamionId === c.id_camion ? "bg-blue-100 text-blue-700 font-semibold" : ""
                        }`}
                      >
                        <span className="font-mono font-bold">{c.placa}</span>
                        {" — "}
                        {c.nombre_chofer} {c.apellido_chofer}
                        {c.empresa && <span className="text-slate-400 ml-1">({c.empresa})</span>}
                      </button>
                    ))}
                    {camionsFiltrados.length === 0 && (
                      <p className="text-xs text-slate-400 px-2 py-1">Sin resultados</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Empresa / Proveedor */}
          <div className="space-y-1">
            <Label>Empresa / Proveedor</Label>
            {loadingCatalogos ? (
              <div className="h-9 flex items-center gap-2 text-sm text-slate-500">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Cargando...
              </div>
            ) : (
              <div className="border rounded-md p-2 space-y-2 bg-white">
                {empresaSeleccionada && (
                  <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded px-2 py-1 text-xs">
                    <span className="font-semibold text-emerald-700">
                      {empresaSeleccionada.razon_social} <span className="text-slate-400 font-normal">({empresaSeleccionada.codigo})</span>
                    </span>
                    <button
                      onClick={() => setSelectedEmpresaCodigo(null)}
                      className="text-slate-400 hover:text-red-500 ml-2"
                    >✕</button>
                  </div>
                )}
                <Input
                  placeholder="Buscar por razón social o código..."
                  value={empresaSearch}
                  onChange={(e) => setEmpresaSearch(e.target.value)}
                  className="h-7 text-xs"
                />
                {empresaSearch && (
                  <div className="max-h-32 overflow-y-auto space-y-0.5">
                    {empresasFiltradas.slice(0, 20).map((e) => (
                      <button
                        key={e.codigo}
                        onClick={() => { setSelectedEmpresaCodigo(e.codigo); setEmpresaSearch(""); }}
                        className={`w-full text-left px-2 py-1 rounded text-xs hover:bg-emerald-50 transition-colors ${
                          selectedEmpresaCodigo === e.codigo ? "bg-emerald-100 text-emerald-700 font-semibold" : ""
                        }`}
                      >
                        {e.razon_social}
                        <span className="text-slate-400 ml-1 font-mono">({e.codigo})</span>
                      </button>
                    ))}
                    {empresasFiltradas.length === 0 && (
                      <p className="text-xs text-slate-400 px-2 py-1">Sin resultados</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Proyecto */}
          <div className="space-y-2 rounded-md border p-3 bg-slate-50">
            <Label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Proyecto</Label>
            <ProyectoSelect
              value={
                selectionType === "proyecto" && idProyecto
                  ? `p-${idProyecto}`
                  : selectionType === "subproyecto" && idSubproyecto
                  ? `s-${idSubproyecto}`
                  : ""
              }
              onChange={(id, type) => {
                setSelectionType(type);
                if (type === "proyecto") {
                  setIdProyecto(id); setIdEtapa(undefined); setIdSector(undefined); setIdFrente(undefined); setIdPartida(undefined);
                  setIdSubproyecto(undefined); setIdSubetapa(undefined); setIdSubsector(undefined); setIdSubfrente(undefined); setIdSubpartida(undefined);
                } else {
                  setIdSubproyecto(id); setIdSubetapa(undefined); setIdSubsector(undefined); setIdSubfrente(undefined); setIdSubpartida(undefined);
                  setIdProyecto(undefined); setIdEtapa(undefined); setIdSector(undefined); setIdFrente(undefined); setIdPartida(undefined);
                }
              }}
              placeholder="Seleccionar proyecto o subproyecto..."
            />

            {/* Flujo Proyecto */}
            {selectionType === "proyecto" && idProyecto && (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Etapa</Label>
                  <EtapaSelect idProyecto={idProyecto} value={idEtapa} onChange={(id) => { setIdEtapa(id); setIdSector(undefined); setIdFrente(undefined); setIdPartida(undefined); }} />
                </div>
                {idEtapa && (
                  <div className="space-y-1">
                    <Label className="text-xs">Sector</Label>
                    <SectorSelect idEtapa={idEtapa} value={idSector} onChange={(id) => { setIdSector(id); setIdFrente(undefined); setIdPartida(undefined); }} />
                  </div>
                )}
                {idSector && (
                  <div className="space-y-1">
                    <Label className="text-xs">Frente</Label>
                    <FrenteSelectBySector idSector={idSector} value={idFrente} onChange={(id) => { setIdFrente(id); setIdPartida(undefined); }} />
                  </div>
                )}
                {idFrente && (
                  <div className="space-y-1">
                    <Label className="text-xs">Partida</Label>
                    <PartidaSelect idFrente={idFrente} value={idPartida} onChange={(id) => setIdPartida(id)} />
                  </div>
                )}
              </div>
            )}

            {/* Flujo Subproyecto */}
            {selectionType === "subproyecto" && idSubproyecto && (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Sub-Etapa</Label>
                  <SubEtapaSelect idSubproyecto={idSubproyecto} value={idSubetapa} onChange={(id) => { setIdSubetapa(id); setIdSubsector(undefined); setIdSubfrente(undefined); setIdSubpartida(undefined); }} />
                </div>
                {idSubetapa && (
                  <div className="space-y-1">
                    <Label className="text-xs">Subsector</Label>
                    <SubsectorSelect idSubEtapa={idSubetapa} value={idSubsector} onChange={(id) => { setIdSubsector(id); setIdSubfrente(undefined); setIdSubpartida(undefined); }} />
                  </div>
                )}
                {idSubsector && (
                  <div className="space-y-1">
                    <Label className="text-xs">Subfrente</Label>
                    <SubfrenteSelect idSubsector={idSubsector} value={idSubfrente} onChange={(id) => { setIdSubfrente(id); setIdSubpartida(undefined); }} />
                  </div>
                )}
                {idSubfrente && (
                  <div className="space-y-1">
                    <Label className="text-xs">Subpartida</Label>
                    <SubpartidaSelect idSubfrente={idSubfrente} value={idSubpartida} onChange={(id) => setIdSubpartida(id)} />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* M3 y Viajes */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="pt-m3">M³</Label>
              <Input
                id="pt-m3"
                type="number"
                step="0.01"
                value={m3}
                onChange={(e) => setM3(e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pt-viajes">Cant. Viajes</Label>
              <Input
                id="pt-viajes"
                type="number"
                value={cantidadViaje}
                onChange={(e) => setCantidadViaje(e.target.value)}
                placeholder="0"
              />
            </div>
          </div>

          {/* Comentarios */}
          <div className="space-y-1">
            <Label htmlFor="pt-comentarios">Comentarios</Label>
            <textarea
              id="pt-comentarios"
              value={comentarios}
              onChange={(e) => setComentarios(e.target.value)}
              rows={3}
              placeholder="Comentarios adicionales..."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={handleCancelar} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saving || loadingCatalogos} className="bg-blue-600 hover:bg-blue-700 text-white">
              {saving ? (
                <><RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Guardando...</>
              ) : (
                <><CheckCircle2 className="h-4 w-4 mr-2" /> Guardar Cambios</>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Tab: Programación Técnica ──────────────────────────────────────────────

function ProgramacionTecnicaTab({ borradorPendiente, onBorradorAbierto }: TabBorradorProps) {
  const router = useRouter();
  const [data, setData] = useState<ProgramacionTecnicaData[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [identificadoresConGuia, setIdentificadoresConGuia] = useState<string[]>([]);
  const [identificadoresConGuiaExtendida, setIdentificadoresConGuiaExtendida] = useState<string[]>([]);
  const [guiasExtendidas, setGuiasExtendidas] = useState<Record<string, GuiaRemisionData[]>>({});
  const [searchTerm, setSearchTerm] = useState("");
  const [fechaFilter, setFechaFilter] = useState("");
  const [fechaHastaFilter, setFechaHastaFilter] = useState("");
  const [orden, setOrden] = useState<"asc" | "desc">("desc");
  // Tiempo real: cada aviso del servidor vuelve a consultar sin mostrar "cargando"
  const [version, setVersion] = useState(0);
  const versionCargada = useRef(0);
  const refrescar = () => setVersion((v) => v + 1);
  useWebSocket("programacionTecnicaUpdated", refrescar);
  useWebSocket("prog-tecnica-completada", refrescar);
  const [editItem, setEditItem] = useState<ProgramacionTecnicaData | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [borradorInicial, setBorradorInicial] = useState<Borrador | null>(null);
  useAbrirDesdeBorrador<ProgramacionTecnicaData>(borradorPendiente, onBorradorAbierto, (registro, b) => {
    setBorradorInicial(b);
    setEditItem(registro);
    setIsEditOpen(true);
  });
  const { addLog, clearLogs, getLogsFor, initLogs } = useBackendLogs<number>();
  const LIMIT = 20;
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  useEffect(() => {
    Promise.all([
      programacionApi.getIdentificadoresConGuia(),
      guiasRemisionExtendidoApi.getIdentificadoresExistentes(),
    ])
      .then(([idsNormal, idsExtendida]) => {
        setIdentificadoresConGuia(idsNormal);
        setIdentificadoresConGuiaExtendida(idsExtendida);
      })
      .catch(() => {});
  }, [version]);

  useEffect(() => {
    const silencioso = version !== versionCargada.current;
    let vigente = true;
    // La espera también agrupa varios avisos seguidos en una sola consulta
    const timer = setTimeout(() => {
      versionCargada.current = version;
      if (!silencioso) setIsLoading(true);
      searchApi
        .programacionTecnica(searchTerm, page, LIMIT, {
          fecha: fechaFilter || undefined,
          fechaHasta: fechaHastaFilter || undefined,
          orden,
        })
        .then((result) => {
          if (!vigente) return;
          const seen = new Set<number>();
          const deduped = result.data.filter((item) => {
            if (seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          });
          setData(deduped);
          setTotal(result.total);
          // Cargar logs guardados en DB para cada registro
          deduped.forEach((item) => initLogs(item.id, item.backend_logs));
        })
        .catch(() => toast.error("Error al cargar los datos"))
        .finally(() => setIsLoading(false));
    }, searchTerm || silencioso ? 400 : 0);
    return () => {
      vigente = false;
      clearTimeout(timer);
    };
  }, [searchTerm, page, fechaFilter, fechaHastaFilter, orden, version]);

  // Cargar guías extendidas para los registros visibles que las tengan
  useEffect(() => {
    if (data.length === 0 || identificadoresConGuiaExtendida.length === 0) return;
    const conGuiaExtendida = data.filter(
      (item) => item.identificador_unico && identificadoresConGuiaExtendida.includes(item.identificador_unico)
    );
    if (conGuiaExtendida.length === 0) return;
    Promise.all(
      conGuiaExtendida.map((item) =>
        guiasRemisionExtendidoApi
          .getByIdentificador(item.identificador_unico!)
          .then((guias) => ({ id: item.identificador_unico!, guias }))
      )
    )
      .then((results) => {
        const next: Record<string, GuiaRemisionData[]> = {};
        results.forEach(({ id, guias }) => { next[id] = guias; });
        setGuiasExtendidas(next);
      })
      .catch(() => {});
  }, [data, identificadoresConGuiaExtendida]);

  const handleGenerarGuia = (id: number) => {
    router.push(`/guia-remision?id=${id}`);
  };

  const handleRecuperarArchivos = async (item: ProgramacionTecnicaData) => {
    try {
      toast.info("Consultando archivos en SUNAT...");
      const result = await programacionApi.recuperarArchivosGuia(item.id);
      if (result.success && result.data) {
        toast.success(result.message);
        addLog(item.id, "Recuperar Archivos", "ok", result);
        setData((prev) =>
          prev.map((r) =>
            r.id === item.id
              ? {
                  ...r,
                  enlace_del_pdf: result.data!.enlace_del_pdf,
                  enlace_del_xml: result.data!.enlace_del_xml,
                  enlace_del_cdr: result.data!.enlace_del_cdr,
                  estado_gre: result.data!.estado_gre,
                }
              : r
          )
        );
      } else {
        toast.warning(result.message);
        addLog(item.id, "Recuperar Archivos", "error", result);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al recuperar archivos";
      addLog(item.id, "Recuperar Archivos", "error", { error: msg });
      if (msg.includes("NO EXISTE en Nubefact")) {
        toast.error("⚠️ DOCUMENTO NO EXISTE: La guía no se encuentra en Nubefact.", { duration: 8000 });
      } else {
        toast.error(msg);
      }
    }
  };

  const handleRecuperarArchivosExtendida = async (item: ProgramacionTecnicaData, guia: GuiaRemisionData) => {
    const identificador = item.identificador_unico;
    if (!identificador || !guia.id_guia) return;
    const nombre = `${guia.serie}-${String(guia.numero).padStart(4, '0')}`;
    try {
      toast.info(`Consultando archivos de guía ${nombre}...`);
      const result = await guiasRemisionExtendidoApi.recuperarArchivosGuia(guia.id_guia);
      if (result.success && result.data) {
        toast.success(result.message);
        addLog(item.id, `Recuperar Archivos ${nombre}`, "ok", result);
        const guias = await guiasRemisionExtendidoApi.getByIdentificador(identificador);
        setGuiasExtendidas((prev) => ({ ...prev, [identificador]: guias }));
      } else {
        toast.warning(result.message);
        addLog(item.id, `Recuperar Archivos ${nombre}`, "error", result);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al recuperar archivos";
      addLog(item.id, `Recuperar Archivos ${nombre}`, "error", { error: msg });
      toast.error(msg);
    }
  };

  const handleEliminar = async (item: ProgramacionTecnicaData) => {
    const label = item.identificador_unico ?? `ID ${item.id}`;
    if (!confirm(`¿Está seguro de ELIMINAR el registro "${label}"?\n\nEl registro quedará oculto pero podrá restaurarse.`)) return;
    try {
      toast.info(`Eliminando registro ${label}...`);
      const result = await programacionApi.deleteTecnica(item.id);
      addLog(item.id, "Eliminar Registro", "ok", result ?? { message: `Registro "${label}" eliminado` });
      toast.success(`Registro "${label}" marcado como eliminado`);
      setData((prev) =>
        prev.map((r) =>
          r.id === item.id ? { ...r, deleted_at: new Date().toISOString() } : r
        )
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al eliminar el registro";
      addLog(item.id, "Eliminar Registro", "error", { error: msg });
      toast.error(msg);
    }
  };

  const handleRestaurar = async (item: ProgramacionTecnicaData) => {
    const label = item.identificador_unico ?? `ID ${item.id}`;
    try {
      toast.info(`Restaurando registro ${label}...`);
      const result = await programacionApi.restoreTecnica(item.id);
      addLog(item.id, "Restaurar Registro", "ok", result ?? { message: `Registro "${label}" restaurado` });
      toast.success(`Registro "${label}" restaurado exitosamente`);
      setData((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, deleted_at: null } : r))
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al restaurar el registro";
      addLog(item.id, "Restaurar Registro", "error", { error: msg });
      toast.error(msg);
    }
  };

  const hasArchivosGenerados = (item: ProgramacionTecnicaData) =>
    !!(item.enlace_del_pdf && item.enlace_del_xml && item.enlace_del_cdr);

  const hasGuiaEnProceso = (item: ProgramacionTecnicaData) =>
    !!(item.identificador_unico && identificadoresConGuia.includes(item.identificador_unico));

  const hasGuiaExtendida = (item: ProgramacionTecnicaData) =>
    !!(item.identificador_unico && identificadoresConGuiaExtendida.includes(item.identificador_unico));

  const activos = data.filter((i) => !i.deleted_at);
  const eliminados = data.filter((i) => i.deleted_at);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2 flex-wrap">
          <Badge variant="secondary">{activos.length} activos</Badge>
          {eliminados.length > 0 && (
            <Badge variant="outline" className="text-red-600 border-red-300">
              {eliminados.length} eliminados
            </Badge>
          )}
          <Badge variant="outline" className="text-slate-500">{total} total</Badge>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              type="text"
              placeholder="Buscar por proveedor, conductor, proyecto..."
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              className="pl-10 bg-white"
            />
          </div>
          <div className="relative w-44">
            <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              type="date"
              value={fechaFilter}
              title="Fecha desde"
              onChange={(e) => { setFechaFilter(e.target.value); setPage(1); }}
              className="pl-10 bg-white"
            />
          </div>
          <div className="relative w-44">
            <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              type="date"
              value={fechaHastaFilter}
              min={fechaFilter || undefined}
              title="Fecha hasta"
              onChange={(e) => { setFechaHastaFilter(e.target.value); setPage(1); }}
              className="pl-10 bg-white"
            />
          </div>
          {(fechaFilter || fechaHastaFilter) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setFechaFilter(""); setFechaHastaFilter(""); setPage(1); }}
              className="h-9 px-2 text-slate-500"
              title="Limpiar filtros de fecha"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => { setOrden((o) => (o === "desc" ? "asc" : "desc")); setPage(1); }}
            className="h-9 bg-white"
            title={orden === "desc" ? "Mostrando más recientes primero" : "Mostrando más antiguos primero"}
          >
            {orden === "desc" ? (
              <>Más reciente <ArrowDown className="h-4 w-4 ml-2" /></>
            ) : (
              <>Más antiguo <ArrowUp className="h-4 w-4 ml-2" /></>
            )}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center items-center py-20">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600" />
        </div>
      ) : data.length === 0 ? (
        <div className="text-center py-12">
          <FileText className="h-12 w-12 text-slate-300 mx-auto mb-3" />
          <p className="text-slate-500">
            {searchTerm || fechaFilter || fechaHastaFilter ? "No se encontraron registros con ese criterio" : "No hay registros disponibles"}
          </p>
        </div>
      ) : (
        <Accordion type="single" collapsible className="space-y-2">
          {data.map((item) => {
            const isDeleted = !!item.deleted_at;
            return (
              <AccordionItem
                key={item.id}
                value={`item-${item.id}`}
                className={`border rounded-lg overflow-hidden transition-all ${
                  isDeleted
                    ? "border-l-4 border-red-500 bg-red-100 ring-1 ring-red-300"
                    : hasArchivosGenerados(item)
                    ? "border-l-4 border-green-500 bg-green-50/50"
                    : hasGuiaEnProceso(item)
                    ? "border-l-4 border-cyan-500 bg-cyan-50/30"
                    : "border-slate-200"
                }`}
              >
                <AccordionTrigger className="hover:no-underline px-4 py-3 hover:bg-slate-50">
                  <div className="flex items-center justify-between w-full gap-4 pr-4">
                    <div className="flex items-center gap-4 flex-wrap flex-1">
                      <div className="flex flex-col items-start min-w-[80px]">
                        <span className="text-xs text-slate-500 font-medium">ID</span>
                        <span className={`text-sm font-mono font-bold ${isDeleted ? "text-red-400 line-through" : "text-red-700"}`}>
                          #{item.id}
                        </span>
                      </div>
                      <div className="flex flex-col items-start min-w-[100px]">
                        <span className="text-xs text-slate-500 font-medium">Fecha</span>
                        <span className="text-sm font-medium">{formatDatePeru(item.fecha)}</span>
                      </div>
                      <div className="flex flex-col items-start min-w-[100px]">
                        <span className="text-xs text-slate-500 font-medium">Hora</span>
                        <span className="text-sm font-mono text-blue-600 font-medium">
                          {formatTimePeru(item.hora_partida)}
                        </span>
                      </div>
                      <div className="flex flex-col items-start flex-1 min-w-[200px]">
                        <span className="text-xs text-slate-500 font-medium">Proveedor</span>
                        <span className="text-sm font-medium truncate max-w-full">
                          {item.proveedor || <span className="text-slate-400 italic">-</span>}
                        </span>
                      </div>
                      <div className="flex flex-col items-start min-w-[100px]">
                        <span className="text-xs text-slate-500 font-medium">Hora Registro</span>
                        <span className="text-sm font-mono text-slate-600">
                          {item.hora_registro
                            ? new Date(item.hora_registro).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" })
                            : <span className="text-slate-400 italic">-</span>}
                        </span>
                      </div>
                      <div className="flex flex-col items-start flex-1 min-w-[180px]">
                        <span className="text-xs text-slate-500 font-medium">Conductor</span>
                        <span className="text-sm font-medium truncate max-w-full">
                          {item.apellidos_nombres || <span className="text-slate-400 italic">-</span>}
                        </span>
                      </div>
                      <div className="flex flex-col items-start min-w-[120px]">
                        <span className="text-xs text-slate-500 font-medium">Estado</span>
                        {isDeleted ? (
                          <Badge className="bg-red-100 text-red-600 hover:bg-red-100">ELIMINADO</Badge>
                        ) : (
                          <Badge
                            className={
                              item.estado_programacion === "OK"
                                ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                                : item.estado_programacion === "NO EJECUTADO"
                                ? "bg-rose-100 text-rose-700 hover:bg-rose-100"
                                : "bg-slate-100 text-slate-700 hover:bg-slate-100"
                            }
                          >
                            {item.estado_programacion || "-"}
                          </Badge>
                        )}
                      </div>
                      {(hasGuiaEnProceso(item) || hasGuiaExtendida(item)) && (
                        <div className="flex flex-col items-start min-w-[110px]">
                          <span className="text-xs text-slate-500 font-medium">Tipo Guía</span>
                          <div className="flex gap-1 flex-wrap">
                            {hasGuiaEnProceso(item) && (
                              <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100 text-[10px] px-1.5 py-0">
                                Normal
                              </Badge>
                            )}
                            {hasGuiaExtendida(item) && (
                              <Badge className="bg-orange-100 text-orange-700 hover:bg-orange-100 text-[10px] px-1.5 py-0">
                                Extendida
                              </Badge>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </AccordionTrigger>

                <AccordionContent className="px-4 pb-4">
                  <div className="space-y-3 pt-2">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1">
                          <Truck className="h-3 w-3" /> Información del Transporte
                        </h4>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-xs text-slate-500">Unidad</p>
                            <p className="text-sm font-semibold">{item.unidad || "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Proveedor</p>
                            <p className="text-sm font-semibold truncate">{item.proveedor || "-"}</p>
                          </div>
                          <div className="col-span-2">
                            <p className="text-xs text-slate-500">Conductor</p>
                            <p className="text-sm font-semibold">{item.apellidos_nombres || "-"}</p>
                          </div>
                        </div>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1">
                          <MapPin className="h-3 w-3" /> Proyecto
                        </h4>
                        {item.proyectos ? (
                          <div className="flex items-center gap-2">
                            {item.tipo_proyecto === "proyecto" ? (
                              <Folder className="h-4 w-4 text-blue-600 flex-shrink-0" />
                            ) : (
                              <GitBranch className="h-4 w-4 text-purple-600 flex-shrink-0" />
                            )}
                            <div>
                              <p className="text-xs text-slate-500">
                                {item.tipo_proyecto === "proyecto" ? "Proyecto" : "Subproyecto"}
                              </p>
                              <p className="text-sm font-semibold">{item.proyectos}</p>
                            </div>
                          </div>
                        ) : (
                          <p className="text-sm text-slate-400 italic">Sin proyecto asignado</p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1">
                          <CalendarIcon className="h-3 w-3" /> Detalles de Programación
                        </h4>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-xs text-slate-500">M3</p>
                            <p className="text-sm font-bold font-mono">{item.m3 || "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Cant. Viajes</p>
                            <p className="text-sm font-bold font-mono">{item.cantidad_viaje || "-"}</p>
                          </div>
                          {item.identificador_unico && (
                            <div className="col-span-2">
                              <p className="text-xs text-slate-500">Identificador Único</p>
                              <p className="text-xs font-mono text-slate-600 break-all">{item.identificador_unico}</p>
                            </div>
                          )}
                          {isDeleted && item.deleted_at && (
                            <div className="col-span-2">
                              <p className="text-xs text-red-500">Eliminado el</p>
                              <p className="text-xs font-mono text-red-400">
                                {new Date(item.deleted_at).toLocaleString("es-PE")}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1">
                          <Download className="h-3 w-3" /> Archivos de Guía
                        </h4>
                        <div className="flex flex-wrap gap-2">
                          {item.enlace_del_pdf ? (
                            <Button size="sm" variant="outline" onClick={() => window.open(item.enlace_del_pdf!, "_blank")} className="h-7 px-2 text-xs bg-red-50 hover:bg-red-100 text-red-700 border-red-200">
                              <Download className="h-3 w-3 mr-1" /> PDF
                            </Button>
                          ) : <span className="text-xs text-slate-400 px-2">Sin PDF</span>}
                          {item.enlace_del_xml ? (
                            <Button size="sm" variant="outline" onClick={() => window.open(item.enlace_del_xml!, "_blank")} className="h-7 px-2 text-xs bg-green-50 hover:bg-green-100 text-green-700 border-green-200">
                              <Download className="h-3 w-3 mr-1" /> XML
                            </Button>
                          ) : <span className="text-xs text-slate-400 px-2">Sin XML</span>}
                          {item.enlace_del_cdr ? (
                            <Button size="sm" variant="outline" onClick={() => window.open(item.enlace_del_cdr!, "_blank")} className="h-7 px-2 text-xs bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200">
                              <Download className="h-3 w-3 mr-1" /> CDR
                            </Button>
                          ) : <span className="text-xs text-slate-400 px-2">Sin CDR</span>}
                        </div>
                      </div>
                    </div>

                    {/* Guías Extendidas */}
                    {item.identificador_unico &&
                      guiasExtendidas[item.identificador_unico] &&
                      guiasExtendidas[item.identificador_unico].length > 0 && (
                      <div className="bg-orange-50 rounded-lg p-3 border border-orange-100">
                        <h4 className="text-xs font-bold text-orange-700 mb-2 flex items-center gap-1">
                          <FileText className="h-3 w-3" />
                          Guías Extendidas ({guiasExtendidas[item.identificador_unico].length})
                        </h4>
                        <div className="space-y-2 max-h-48 overflow-y-auto">
                          {guiasExtendidas[item.identificador_unico].map((guia, index) => {
                            const hasLinks = !!(guia.enlace_del_pdf && guia.enlace_del_xml && guia.enlace_del_cdr);
                            const isPending = guia.estado_gre === 'PENDIENTE' || guia.estado_gre === 'PROCESANDO' || !guia.estado_gre;
                            const isFailed = guia.estado_gre === 'FALLADO';
                            return (
                              <div
                                key={guia.id_guia}
                                className={`bg-white rounded border p-2 ${
                                  hasLinks ? 'border-green-200' : isPending ? 'border-cyan-200' : isFailed ? 'border-red-200' : 'border-slate-200'
                                }`}
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <span className="text-xs font-semibold text-slate-600">
                                    Guía #{index + 1}: {guia.serie}-{String(guia.numero).padStart(4, '0')}
                                  </span>
                                  <Badge
                                    variant="outline"
                                    className={`text-xs ${
                                      hasLinks
                                        ? 'bg-green-50 text-green-700 border-green-200'
                                        : isPending
                                        ? 'bg-cyan-50 text-cyan-700 border-cyan-200'
                                        : isFailed
                                        ? 'bg-red-50 text-red-700 border-red-200'
                                        : 'bg-slate-50 text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    {hasLinks ? 'Completada' : isPending ? 'Procesando' : isFailed ? 'Fallida' : 'Pendiente'}
                                  </Badge>
                                </div>
                                {isFailed && guia.ultimo_error && (
                                  <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 mb-1">
                                    {guia.ultimo_error}
                                  </p>
                                )}
                                <div className="flex flex-wrap gap-1">
                                  {guia.enlace_del_pdf ? (
                                    <Button size="sm" variant="outline" onClick={() => window.open(guia.enlace_del_pdf!, "_blank")}
                                      className="h-6 px-2 text-xs bg-red-50 hover:bg-red-100 text-red-700 border-red-200">
                                      <Download className="h-3 w-3 mr-1" /> PDF
                                    </Button>
                                  ) : <span className="text-xs text-slate-400 px-1">-</span>}
                                  {guia.enlace_del_xml ? (
                                    <Button size="sm" variant="outline" onClick={() => window.open(guia.enlace_del_xml!, "_blank")}
                                      className="h-6 px-2 text-xs bg-green-50 hover:bg-green-100 text-green-700 border-green-200">
                                      <Download className="h-3 w-3 mr-1" /> XML
                                    </Button>
                                  ) : <span className="text-xs text-slate-400 px-1">-</span>}
                                  {guia.enlace_del_cdr ? (
                                    <Button size="sm" variant="outline" onClick={() => window.open(guia.enlace_del_cdr!, "_blank")}
                                      className="h-6 px-2 text-xs bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200">
                                      <Download className="h-3 w-3 mr-1" /> CDR
                                    </Button>
                                  ) : <span className="text-xs text-slate-400 px-1">-</span>}
                                  {!hasLinks && !isDeleted && (
                                    <Button size="sm" variant="outline" onClick={() => handleRecuperarArchivosExtendida(item, guia)}
                                      className="h-6 px-2 text-xs bg-orange-50 hover:bg-orange-100 text-orange-700 border-orange-200">
                                      <ExternalLink className="h-3 w-3 mr-1" /> Recuperar Archivos
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <BackendLogPanel
                      logs={getLogsFor(item.id)}
                      onClear={() => clearLogs(item.id)}
                    />

                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
                      {!isDeleted && (
                        <>
                          <Button size="sm" onClick={() => handleGenerarGuia(item.id)} className="bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-700 hover:to-orange-600 text-white">
                            <FileText className="h-4 w-4 mr-2" /> Generar Guía
                          </Button>
                          {hasGuiaEnProceso(item) && !hasArchivosGenerados(item) && (
                            <Button size="sm" variant="outline" onClick={() => handleRecuperarArchivos(item)} className="bg-white hover:bg-orange-50 text-orange-700 border-orange-300">
                              <ExternalLink className="h-4 w-4 mr-2" /> Recuperar Archivos
                            </Button>
                          )}
                          <Button size="sm" variant="outline" onClick={() => { setEditItem(item); setIsEditOpen(true); }} className="bg-white hover:bg-blue-50 text-blue-700 border-blue-300">
                            <Edit className="h-4 w-4 mr-2" /> Editar Registro
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => handleEliminar(item)} className="bg-white hover:bg-red-50 text-red-700 border-red-300 ml-auto">
                            <Trash2 className="h-4 w-4 mr-2" /> Eliminar Registro
                          </Button>
                        </>
                      )}
                      {isDeleted && (
                        <Button size="sm" variant="outline" onClick={() => handleRestaurar(item)} className="bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-300">
                          <RotateCcw className="h-4 w-4 mr-2" /> Restaurar Registro
                        </Button>
                      )}
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}

      {/* Paginación */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-4 mt-4 pt-4 border-t border-slate-200">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1 || isLoading}
          >
            ← Anterior
          </Button>
          <span className="text-sm text-slate-600">
            Página {page} de {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages || isLoading}
          >
            Siguiente →
          </Button>
        </div>
      )}

      <ProgramacionTecnicaEditDialog
        item={editItem}
        borrador={borradorInicial}
        open={isEditOpen}
        onOpenChange={(v) => { setIsEditOpen(v); if (!v) { setEditItem(null); setBorradorInicial(null); } }}
        onSaved={(updated) => {
          setData((prev) =>
            prev.map((r) => (r.id === editItem?.id ? { ...r, ...updated } : r))
          );
        }}
      />
    </div>
  );
}

// ─── Tab: Órdenes de Compra ──────────────────────────────────────────────────

type MultifacturaRowLocal = {
  id_detalle?: number;
  nro_serie: string;
  nro_factura: string;
  galones: string;
  proyecto: string;
  url_factura?: string | null;
  url_guia?: string | null;
};

function OrdenesCompraTab({ borradorPendiente, onBorradorAbierto }: TabBorradorProps) {
  const [data, setData] = useState<OrdenCompraData[]>([]);
  const [editOrden, setEditOrden] = useState<OrdenCompraData | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [borradorInicial, setBorradorInicial] = useState<Borrador | null>(null);
  useAbrirDesdeBorrador<OrdenCompraData>(borradorPendiente, onBorradorAbierto, (registro, b) => {
    setBorradorInicial(b);
    setEditOrden(registro);
    setIsEditOpen(true);
  });
  // Convertir en multifactura
  const [convertirOrden, setConvertirOrden] = useState<OrdenCompraData | null>(null);
  const [isConvertirOpen, setIsConvertirOpen] = useState(false);
  const [isNuevaEnGrupoOpen, setIsNuevaEnGrupoOpen] = useState(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const { addLog, clearLogs, getLogsFor, initLogs } = useBackendLogs<number>();

  // N° Factura
  const [editingFacturaId, setEditingFacturaId] = useState<number | null>(null);
  const [nroFacturaEdit, setNroFacturaEdit] = useState("");

  // Upload archivos
  const [uploadDialogType, setUploadDialogType] = useState<"cotizacion" | "factura" | null>(null);
  const [uploadOrdenId, setUploadOrdenId] = useState<number | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  // Multifacturas
  const [isMultifacturasOpen, setIsMultifacturasOpen] = useState(false);
  const [multifacturasOrdenId, setMultifacturasOrdenId] = useState<number | null>(null);
  const [multifacturasRows, setMultifacturasRows] = useState<MultifacturaRowLocal[]>([
    { nro_serie: "", nro_factura: "", galones: "", proyecto: "" },
  ]);
  const [multifacturasLoading, setMultifacturasLoading] = useState(false);
  const [multifacturasSaving, setMultifacturasSaving] = useState(false);

  const LIMIT = 20;
  const [condicion, setCondicion] = useState<string>("todos");
  const condicionFiltro = condicion !== "todos" ? (condicion as "CREDITO" | "CONTADO") : undefined;
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsLoading(true);
      searchApi
        .ordenesCompra(searchTerm, page, LIMIT, { agrupar: true, condicion: condicionFiltro })
        .then((result) => {
          setData(result.data);
          setTotal(result.total);
          result.data.forEach((item) => initLogs(item.id_orden_compra!, item.backend_logs));
        })
        .catch(() => toast.error("Error al cargar las órdenes de compra"))
        .finally(() => setIsLoading(false));
    }, searchTerm ? 400 : 0);
    return () => clearTimeout(timer);
  }, [searchTerm, page, condicion]);

  const reloadData = async () => {
    try {
      const result = await searchApi.ordenesCompra(searchTerm, page, LIMIT, { agrupar: true, condicion: condicionFiltro });
      setData(result.data);
      setTotal(result.total);
    } catch { /* ignore */ }
  };
  useRecargaEnVivo("ordenCompraUpdated", reloadData);

  const isNroFacturaDuplicado = (nroFactura: string, ordenId: number | null, idProveedor: number | null): boolean => {
    if (!nroFactura?.trim()) return false;
    return data.some(o => o.nro_factura === nroFactura && o.id_proveedor === idProveedor && o.id_orden_compra !== ordenId);
  };

  const handleUpdateNroFactura = async (ordenId: number, nroFactura: string) => {
    try {
      toast.loading("Actualizando número de factura...");
      await ordenesCompraApi.actualizarNumeroFactura(ordenId, nroFactura);
      toast.dismiss();
      toast.success("Número de factura actualizado");
      setData((prev) => prev.map((o) => o.id_orden_compra === ordenId ? { ...o, nro_factura: nroFactura } : o));
      setEditingFacturaId(null);
      setNroFacturaEdit("");
    } catch (error) {
      toast.dismiss();
      toast.error("Error al actualizar el número de factura", { description: error instanceof Error ? error.message : "Error desconocido" });
    }
  };

  const handleUpload = async () => {
    if (!uploadFile || !uploadOrdenId || !uploadDialogType) return;
    setIsUploading(true);
    try {
      toast.loading(`Subiendo ${uploadDialogType === "cotizacion" ? "cotización" : "factura"}...`);
      const form = new FormData();
      form.append("file", uploadFile);
      if (uploadDialogType === "cotizacion") {
        await ordenesCompraApi.uploadCotizacion(uploadOrdenId, form);
        // Multifactura: la cotización es una sola para el grupo (si no hay grupo, no hace nada)
        await ordenesCompraApi.propagarCotizacion(uploadOrdenId).catch(() => {});
      } else {
        await ordenesCompraApi.uploadFactura(uploadOrdenId, form);
      }
      toast.dismiss();
      toast.success(`${uploadDialogType === "cotizacion" ? "Cotización" : "Factura"} subida exitosamente`);
      await reloadData();
      setUploadDialogType(null);
      setUploadOrdenId(null);
      setUploadFile(null);
    } catch (error) {
      toast.dismiss();
      toast.error("Error al subir el archivo", { description: error instanceof Error ? error.message : "Error desconocido" });
    } finally {
      setIsUploading(false);
    }
  };

  const openMultifacturas = async (ordenId: number) => {
    setMultifacturasOrdenId(ordenId);
    setIsMultifacturasOpen(true);
    setMultifacturasLoading(true);
    try {
      const rowsData = await ordenesCompraApi.getMultifacturas(ordenId);
      if (rowsData && rowsData.length > 0) {
        setMultifacturasRows(rowsData.map((d: MultifacturaDetalle) => ({
          id_detalle: d.id_detalle,
          nro_serie: d.nro_serie || "",
          nro_factura: d.nro_factura || "",
          galones: d.galones || "",
          proyecto: d.proyecto || "",
          url_factura: d.url_factura,
          url_guia: d.url_guia,
        })));
      } else {
        setMultifacturasRows([{ nro_serie: "", nro_factura: "", galones: "", proyecto: "" }]);
      }
    } catch {
      setMultifacturasRows([{ nro_serie: "", nro_factura: "", galones: "", proyecto: "" }]);
    } finally {
      setMultifacturasLoading(false);
    }
  };

  const saveMultifacturas = async () => {
    if (!multifacturasOrdenId) return;
    setMultifacturasSaving(true);
    try {
      toast.loading("Guardando multifacturas...");
      await ordenesCompraApi.saveMultifacturas(multifacturasOrdenId, multifacturasRows);
      toast.dismiss();
      toast.success("Multifacturas guardadas exitosamente");
      setIsMultifacturasOpen(false);
    } catch (error) {
      toast.dismiss();
      toast.error("Error al guardar multifacturas", { description: error instanceof Error ? error.message : "Error desconocido" });
    } finally {
      setMultifacturasSaving(false);
    }
  };

  const handleEliminar = async (item: OrdenCompraData) => {
    const label = item.numero_orden;
    if (!confirm(`¿Está seguro de ELIMINAR la orden "${label}"?\n\nEl registro quedará oculto pero podrá restaurarse.`)) return;
    try {
      toast.info(`Eliminando orden ${label}...`);
      const result = await ordenesCompraApi.delete(item.id_orden_compra!);
      addLog(item.id_orden_compra!, "Eliminar Orden", "ok", result ?? { message: `Orden "${label}" eliminada` });
      toast.success(`Orden "${label}" marcada como eliminada`);
      setData((prev) => prev.map((r) => r.id_orden_compra === item.id_orden_compra ? { ...r, deleted_at: new Date().toISOString() } : r));
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al eliminar";
      addLog(item.id_orden_compra!, "Eliminar Orden", "error", { error: msg });
      toast.error(msg);
    }
  };

  const handleRestaurar = async (item: OrdenCompraData) => {
    const label = item.numero_orden;
    try {
      toast.info(`Restaurando orden ${label}...`);
      const result = await ordenesCompraApi.restore(item.id_orden_compra!);
      addLog(item.id_orden_compra!, "Restaurar Orden", "ok", result ?? { message: `Orden "${label}" restaurada` });
      toast.success(`Orden "${label}" restaurada exitosamente`);
      setData((prev) => prev.map((r) => r.id_orden_compra === item.id_orden_compra ? { ...r, deleted_at: null } : r));
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al restaurar";
      addLog(item.id_orden_compra!, "Restaurar Orden", "error", { error: msg });
      toast.error(msg);
    }
  };

  const handleRemoveDocumentoOC = async (
    item: OrdenCompraData,
    tipo: 'operacion' | 'cotizacion' | 'factura' | 'retencion',
  ) => {
    const nombres: Record<string, string> = {
      operacion: 'Operación',
      cotizacion: 'Cotización',
      factura: 'Factura',
      retencion: 'Comp. Retención',
    };
    const nombre = nombres[tipo];
    if (!confirm(`¿Eliminar el documento "${nombre}" de la orden ${item.numero_orden}?\n\nEl archivo en Dropbox no se borrará, solo se eliminará el enlace.`)) return;
    try {
      if (tipo === 'operacion') await ordenesCompraApi.removeOperacion(item.id_orden_compra!);
      else if (tipo === 'cotizacion') await ordenesCompraApi.removeCotizacion(item.id_orden_compra!);
      else if (tipo === 'factura') await ordenesCompraApi.removeFactura(item.id_orden_compra!);
      else await ordenesCompraApi.removeRetencion(item.id_orden_compra!);
      toast.success(`${nombre} eliminado de la orden ${item.numero_orden}`);
      setData((prev) => prev.map((r) => {
        if (r.id_orden_compra !== item.id_orden_compra) return r;
        const update: Partial<OrdenCompraData> = {};
        if (tipo === 'operacion') update.url = null;
        if (tipo === 'cotizacion') update.url_cotizacion = null;
        if (tipo === 'factura') { update.url_factura = null; update.nro_factura = null; update.nro_serie = null; }
        if (tipo === 'retencion') update.url_comprobante_retencion = null;
        if (r.estado === 'COMPLETADA') update.estado = 'PENDIENTE';
        return { ...r, ...update };
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Error al eliminar ${nombre}`);
    }
  };

  const activos = data.filter((i) => !i.deleted_at);
  const eliminados = data.filter((i) => i.deleted_at);

  // Detalle expandido de una orden (se usa sola o dentro de una tab de multifactura)
  const renderDetalleOrdenCompra = (item: OrdenCompraData) => {
    const isDeleted = !!item.deleted_at;
    return (
                  <div className="space-y-3 pt-2">
                    {/* Fila 1: Información Financiera + Autorizaciones */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2">Información Financiera</h4>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-xs text-slate-500">RUC Proveedor</p>
                            <p className="text-sm font-semibold">{item.ruc_proveedor || "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Moneda</p>
                            <p className="text-sm font-semibold">{item.moneda || "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Condición</p>
                            <p className="text-sm font-semibold">{(item.condicion || "").toUpperCase().startsWith("CR") ? "Crédito" : "Contado"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Subtotal</p>
                            <p className="text-sm font-semibold font-mono">
                              {item.moneda === "DOLARES" ? "$" : "S/"} {Number(item.subtotal).toLocaleString("es-PE", { minimumFractionDigits: 2 })}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">IGV</p>
                            <p className="text-sm font-semibold font-mono">
                              {item.moneda === "DOLARES" ? "$" : "S/"} {Number(item.igv).toLocaleString("es-PE", { minimumFractionDigits: 2 })}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Total</p>
                            <p className="text-sm font-bold font-mono">
                              {item.moneda === "DOLARES" ? "$" : "S/"} {Number(item.total).toLocaleString("es-PE", { minimumFractionDigits: 2 })}
                            </p>
                          </div>
                        </div>
                        {isDeleted && item.deleted_at && (
                          <div className="mt-2">
                            <p className="text-xs text-red-500">Eliminada el</p>
                            <p className="text-xs font-mono text-red-400">{new Date(item.deleted_at).toLocaleString("es-PE")}</p>
                          </div>
                        )}
                      </div>

                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2">Autorizaciones</h4>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-xs text-slate-500">Admin.</p>
                            {item.auto_administrador === true ? (
                              <Badge className="bg-green-100 text-green-800 text-xs">APROBADO</Badge>
                            ) : item.auto_administrador === false ? (
                              <Badge className="bg-yellow-100 text-yellow-800 text-xs">PENDIENTE</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Jefe Proy.</p>
                            {item.jefe_proyecto === true ? (
                              <Badge className="bg-green-100 text-green-800 text-xs">APROBADO</Badge>
                            ) : item.jefe_proyecto === false ? (
                              <Badge className="bg-yellow-100 text-yellow-800 text-xs">PENDIENTE</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Contab.</p>
                            {item.auto_contabilidad === true ? (
                              <Badge className="bg-green-100 text-green-800 text-xs">APROBADO</Badge>
                            ) : item.auto_contabilidad === false ? (
                              <Badge className="bg-yellow-100 text-yellow-800 text-xs">PENDIENTE</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Proc. Pago</p>
                            <p className="text-sm">{item.procede_pago || "-"}</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Fila 2: Retención/Detracción/Anticipo + Documentos */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2">Retención, Detracción y Anticipo</h4>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-xs text-slate-500">Retención</p>
                            {item.retencion ? (
                              <Badge className="bg-blue-100 text-blue-800 text-xs">{item.retencion}</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Valor Ret.</p>
                            <p className="text-sm font-mono">{item.valor_retencion ? Number(item.valor_retencion).toFixed(2) : "0.00"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Detracción</p>
                            {item.detraccion ? (
                              <Badge className="bg-purple-100 text-purple-800 text-xs">{item.detraccion}</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Valor Det.</p>
                            <p className="text-sm font-mono">{item.valor_detraccion ? Number(item.valor_detraccion).toFixed(2) : "0.00"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Anticipo</p>
                            {item.tiene_anticipo === "SI" ? (
                              <Badge className="bg-green-100 text-green-800 text-xs">SÍ</Badge>
                            ) : (
                              <Badge className="bg-red-100 text-red-800 text-xs">NO</Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2">Documentos</h4>
                        <div className="flex flex-wrap gap-1.5 mb-3">
                          <a
                            href={item.id_orden_compra ? urlHelpers.getOrdenCompraPdfUrl(item.id_orden_compra) : "#"}
                            target="_blank" rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 bg-red-100 text-red-700 rounded text-xs hover:bg-red-200"
                          >
                            <FileText className="h-3 w-3" /> PDF
                          </a>
                          {item.url ? (
                            <div className="inline-flex items-center rounded overflow-hidden">
                              <a href={item.url} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-700 text-xs hover:bg-blue-200">
                                <ExternalLink className="h-3 w-3" /> Operación
                              </a>
                              <button
                                onClick={() => handleRemoveDocumentoOC(item, 'operacion')}
                                className="px-1 py-1 bg-red-100 text-red-600 hover:bg-red-200"
                                title="Eliminar enlace de operación"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-400 rounded text-xs cursor-not-allowed">
                              <ExternalLink className="h-3 w-3" /> Operación
                            </span>
                          )}
                          {item.url_cotizacion ? (
                            <div className="inline-flex items-center rounded overflow-hidden">
                              <a href={item.url_cotizacion} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 bg-purple-100 text-purple-700 text-xs hover:bg-purple-200">
                                <ExternalLink className="h-3 w-3" /> Cotización
                              </a>
                              <button
                                onClick={() => handleRemoveDocumentoOC(item, 'cotizacion')}
                                className="px-1 py-1 bg-red-100 text-red-600 hover:bg-red-200"
                                title="Eliminar enlace de cotización"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-400 rounded text-xs cursor-not-allowed">
                              <ExternalLink className="h-3 w-3" /> Cotización
                            </span>
                          )}
                          {item.url_factura ? (
                            <div className="inline-flex items-center rounded overflow-hidden">
                              <a href={item.url_factura} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 bg-orange-100 text-orange-700 text-xs hover:bg-orange-200">
                                <ExternalLink className="h-3 w-3" /> Factura
                              </a>
                              <button
                                onClick={() => handleRemoveDocumentoOC(item, 'factura')}
                                className="px-1 py-1 bg-red-100 text-red-600 hover:bg-red-200"
                                title="Eliminar enlace de factura y nro. de factura"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-400 rounded text-xs cursor-not-allowed">
                              <ExternalLink className="h-3 w-3" /> Factura
                            </span>
                          )}
                          {item.url_comprobante_retencion ? (
                            <div className="inline-flex items-center rounded overflow-hidden">
                              <a href={item.url_comprobante_retencion} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 bg-indigo-100 text-indigo-700 text-xs hover:bg-indigo-200">
                                <FileText className="h-3 w-3" /> Comp. Retención
                              </a>
                              <button
                                onClick={() => handleRemoveDocumentoOC(item, 'retencion')}
                                className="px-1 py-1 bg-red-100 text-red-600 hover:bg-red-200"
                                title="Eliminar enlace de comprobante de retención"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-400 rounded text-xs cursor-not-allowed">
                              <FileText className="h-3 w-3" /> Comp. Retención
                            </span>
                          )}
                          <GuiaTransportistaLink url={item.url_guia_remision_transportista} size="sm" />
                        </div>

                        {/* N° Factura */}
                        <div className="pt-2 border-t border-slate-200">
                          <label className="text-xs font-semibold text-slate-700 mb-1 block">Número de Factura:</label>
                          <div className="flex gap-2">
                            <Input
                              type="text"
                              placeholder="Ej: F001-00001234"
                              value={editingFacturaId === item.id_orden_compra ? nroFacturaEdit : (item.nro_factura || "")}
                              onChange={(e) => { if (editingFacturaId === item.id_orden_compra) setNroFacturaEdit(e.target.value); }}
                              onFocus={() => { setEditingFacturaId(item.id_orden_compra || null); setNroFacturaEdit(item.nro_factura || ""); }}
                              disabled={!!item.nro_factura}
                              className="h-8 text-xs flex-1"
                            />
                            <Button
                              size="sm"
                              onClick={() => { if (item.id_orden_compra) handleUpdateNroFactura(item.id_orden_compra, nroFacturaEdit); }}
                              disabled={editingFacturaId !== item.id_orden_compra || !!item.nro_factura || isNroFacturaDuplicado(nroFacturaEdit, item.id_orden_compra || null, item.id_proveedor || null)}
                              className="h-8 px-3 text-xs bg-green-600 hover:bg-green-700"
                            >
                              Guardar
                            </Button>
                          </div>
                          {editingFacturaId === item.id_orden_compra && isNroFacturaDuplicado(nroFacturaEdit, item.id_orden_compra || null, item.id_proveedor || null) && (
                            <p className="text-xs text-red-600 mt-1">Este proveedor ya tiene una orden con ese número de factura</p>
                          )}
                        </div>

                        {/* Multifacturas (no aplica a órdenes de un grupo de multifactura) */}
                        <div className={`mt-2 ${item.grupo_id ? "hidden" : ""}`}>
                          <Button
                            size="sm"
                            onClick={() => item.id_orden_compra && openMultifacturas(item.id_orden_compra)}
                            className="h-8 px-3 text-xs bg-teal-600 hover:bg-teal-700 text-white"
                          >
                            Multifacturas
                          </Button>
                        </div>
                      </div>
                    </div>

                    <BackendLogPanel
                      logs={getLogsFor(item.id_orden_compra!)}
                      onClear={() => clearLogs(item.id_orden_compra!)}
                    />

                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
                      {!isDeleted && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => { setEditOrden(item); setIsEditOpen(true); }} className="bg-white hover:bg-blue-50 text-blue-700 border-blue-300">
                            <Edit className="h-4 w-4 mr-2" /> Editar Orden
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => { setConvertirOrden(item); setIsConvertirOpen(true); }} className="bg-white hover:bg-teal-50 text-teal-700 border-teal-300">
                            <FileText className="h-4 w-4 mr-2" /> {item.grupo_id ? "Multifactura" : "Convertir en multifactura"}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => { setUploadOrdenId(item.id_orden_compra || null); setUploadDialogType("cotizacion"); }}
                            className="bg-purple-600 hover:bg-purple-700 text-white flex items-center gap-1"
                          >
                            <Upload className="h-3.5 w-3.5" /> Subir Cotización
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => { setUploadOrdenId(item.id_orden_compra || null); setUploadDialogType("factura"); }}
                            className="bg-orange-600 hover:bg-orange-700 text-white flex items-center gap-1"
                          >
                            <Upload className="h-3.5 w-3.5" /> Subir Factura
                          </Button>
                        </>
                      )}
                      {!isDeleted ? (
                        <Button size="sm" variant="outline" onClick={() => handleEliminar(item)} className="bg-white hover:bg-red-50 text-red-700 border-red-300 ml-auto">
                          <Trash2 className="h-4 w-4 mr-2" /> Eliminar Orden
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => handleRestaurar(item)} className="bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-300">
                          <RotateCcw className="h-4 w-4 mr-2" /> Restaurar Orden
                        </Button>
                      )}
                    </div>
                  </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2 flex-wrap">
          <Badge variant="secondary">{activos.length} activas</Badge>
          {eliminados.length > 0 && (
            <Badge variant="outline" className="text-red-600 border-red-300">{eliminados.length} eliminadas</Badge>
          )}
          <Badge variant="outline" className="text-slate-500">{total} total</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Select value={condicion} onValueChange={(v) => { setCondicion(v); setPage(1); }}>
            <SelectTrigger className="w-[150px] h-9 bg-white text-sm">
              <SelectValue placeholder="Condición" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todas las condiciones</SelectItem>
              <SelectItem value="CONTADO">Contado</SelectItem>
              <SelectItem value="CREDITO">Crédito</SelectItem>
            </SelectContent>
          </Select>
          <div className="relative w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              type="text"
              placeholder="Buscar por número, proveedor, estado..."
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              className="pl-10 bg-white"
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center items-center py-20">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600" />
        </div>
      ) : data.length === 0 ? (
        <div className="text-center py-12">
          <ShoppingCart className="h-12 w-12 text-slate-300 mx-auto mb-3" />
          <p className="text-slate-500">
            {searchTerm ? "No se encontraron órdenes con ese criterio" : "No hay órdenes disponibles"}
          </p>
        </div>
      ) : (
        <Accordion type="single" collapsible className="space-y-2">
          {agruparOrdenes(data).map((grupo) => {
            if (grupo.length > 1) {
              return (
                <GrupoMultifacturaItem
                  key={`grupo-${grupo[0].grupo_id}`}
                  grupo={grupo}
                  tipo="compra"
                  getId={(o) => o.id_orden_compra}
                  renderDetalle={renderDetalleOrdenCompra}
                  onSubirCotizacion={(id) => { setUploadOrdenId(id); setUploadDialogType("cotizacion"); }}
                  onAgregarOrden={(o) => { setConvertirOrden(o); setIsNuevaEnGrupoOpen(true); }}
                />
              );
            }
            const item = grupo[0];
            const isDeleted = !!item.deleted_at;
            return (
              <AccordionItem
                key={item.id_orden_compra}
                value={`oc-${item.id_orden_compra}`}
                className={`border rounded-lg overflow-hidden transition-all ${
                  isDeleted ? "border-l-4 border-red-500 bg-red-100 ring-1 ring-red-300" : "border-slate-200"
                }`}
              >
                <AccordionTrigger className="hover:no-underline px-4 py-3 hover:bg-slate-50">
                  <div className="flex items-center w-full gap-4 pr-4 flex-wrap">
                    <div className="flex flex-col items-start min-w-[80px]">
                      <span className="text-xs text-slate-500 font-medium">ID</span>
                      <span className={`text-sm font-mono font-bold ${isDeleted ? "text-red-400 line-through" : "text-red-700"}`}>
                        #{item.id_orden_compra}
                      </span>
                    </div>
                    <div className="flex flex-col items-start min-w-[140px]">
                      <span className="text-xs text-slate-500 font-medium">N° Orden</span>
                      <span className="text-sm font-mono font-bold">{item.numero_orden}</span>
                    </div>
                    <div className="flex flex-col items-start min-w-[100px]">
                      <span className="text-xs text-slate-500 font-medium">Fecha</span>
                      <span className="text-sm">{item.fecha_orden}</span>
                    </div>
                    <div className="flex flex-col items-start flex-1 min-w-[180px]">
                      <span className="text-xs text-slate-500 font-medium">Proveedor</span>
                      <span className="text-sm font-medium truncate max-w-full">
                        {item.nombre_proveedor || <span className="text-slate-400 italic">-</span>}
                      </span>
                    </div>
                    <div className="flex flex-col items-start min-w-[80px]">
                      <span className="text-xs text-slate-500 font-medium">Total</span>
                      <span className="text-sm font-bold font-mono">
                        {item.moneda === "DOLARES" ? "$" : "S/"} {Number(item.total).toLocaleString("es-PE", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex flex-col items-start min-w-[100px]">
                      <span className="text-xs text-slate-500 font-medium">Estado</span>
                      {isDeleted ? (
                        <Badge className="bg-red-100 text-red-600 hover:bg-red-100">ELIMINADA</Badge>
                      ) : (
                        <Badge className="bg-slate-100 text-slate-700 hover:bg-slate-100 text-xs">{item.estado}</Badge>
                      )}
                      {item.grupo_id && !isDeleted && (
                        <Badge className="mt-1 bg-teal-100 text-teal-800 hover:bg-teal-100 text-xs">Multifactura</Badge>
                      )}
                    </div>
                  </div>
                </AccordionTrigger>

                <AccordionContent className="px-4 pb-4">
                  {renderDetalleOrdenCompra(item)}
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}

      {/* Paginación */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-4 mt-4 pt-4 border-t border-slate-200">
          <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1 || isLoading}>← Anterior</Button>
          <span className="text-sm text-slate-600">Página {page} de {totalPages}</span>
          <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages || isLoading}>Siguiente →</Button>
        </div>
      )}

      {/* Dialog Subir Archivo */}
      <Dialog open={!!uploadDialogType} onOpenChange={(v) => { if (!v) { setUploadDialogType(null); setUploadOrdenId(null); setUploadFile(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{uploadDialogType === "cotizacion" ? "Subir Cotización" : "Subir Factura"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="oc-upload-file">Seleccionar archivo (PDF, JPG, PNG)</Label>
              <Input id="oc-upload-file" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
              {uploadFile && <p className="text-xs text-slate-500">{uploadFile.name}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => { setUploadDialogType(null); setUploadOrdenId(null); setUploadFile(null); }} disabled={isUploading}>Cancelar</Button>
              <Button onClick={handleUpload} disabled={!uploadFile || isUploading}>{isUploading ? "Subiendo..." : "Subir"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog Multifacturas */}
      <Dialog open={isMultifacturasOpen} onOpenChange={setIsMultifacturasOpen}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Multifacturas — Orden de Compra #{multifacturasOrdenId}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            {multifacturasLoading ? (
              <div className="flex justify-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600" />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold">N° Serie</th>
                        <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold">N° Factura</th>
                        <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold">Galones</th>
                        <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold">Proyecto</th>
                        <th className="border border-slate-200 px-2 py-1.5 w-8"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {multifacturasRows.map((row, i) => (
                        <tr key={i} className="hover:bg-slate-50">
                          <td className="border border-slate-200 px-1 py-1">
                            <Input value={row.nro_serie} onChange={(e) => setMultifacturasRows((p) => p.map((r, idx) => idx === i ? { ...r, nro_serie: e.target.value } : r))} className="h-7 text-xs" placeholder="0001" />
                          </td>
                          <td className="border border-slate-200 px-1 py-1">
                            <Input value={row.nro_factura} onChange={(e) => setMultifacturasRows((p) => p.map((r, idx) => idx === i ? { ...r, nro_factura: e.target.value } : r))} className="h-7 text-xs" placeholder="F001-0001" />
                          </td>
                          <td className="border border-slate-200 px-1 py-1">
                            <Input value={row.galones} onChange={(e) => setMultifacturasRows((p) => p.map((r, idx) => idx === i ? { ...r, galones: e.target.value } : r))} className="h-7 text-xs" placeholder="0" />
                          </td>
                          <td className="border border-slate-200 px-1 py-1">
                            <Input value={row.proyecto} onChange={(e) => setMultifacturasRows((p) => p.map((r, idx) => idx === i ? { ...r, proyecto: e.target.value } : r))} className="h-7 text-xs" placeholder="Proyecto" />
                          </td>
                          <td className="border border-slate-200 px-1 py-1 text-center">
                            <button onClick={() => setMultifacturasRows((p) => p.filter((_, idx) => idx !== i))} className="text-red-500 hover:text-red-700 p-0.5 rounded hover:bg-red-50">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Button size="sm" variant="outline" onClick={() => setMultifacturasRows((p) => [...p, { nro_serie: "", nro_factura: "", galones: "", proyecto: "" }])} className="flex items-center gap-1 text-xs">
                  <Plus className="h-3 w-3" /> Agregar fila
                </Button>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                  <Button variant="outline" onClick={() => setIsMultifacturasOpen(false)} disabled={multifacturasSaving}>Cancelar</Button>
                  <Button onClick={saveMultifacturas} disabled={multifacturasSaving} className="bg-teal-600 hover:bg-teal-700">
                    {multifacturasSaving ? "Guardando..." : "Guardar"}
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConvertirMultifacturaDialog
        orden={convertirOrden}
        tipo="compra"
        open={isConvertirOpen}
        onOpenChange={setIsConvertirOpen}
        onDone={reloadData}
        onCrearNueva={() => setIsNuevaEnGrupoOpen(true)}
      />

      <OrdenEditDialog
        modo="nueva-en-grupo"
        orden={convertirOrden}
        tipo="compra"
        open={isNuevaEnGrupoOpen}
        onOpenChange={(v) => { setIsNuevaEnGrupoOpen(v); if (!v) setConvertirOrden(null); }}
        onSaved={reloadData}
      />

      <OrdenEditDialog
        orden={editOrden}
        tipo="compra"
        borrador={borradorInicial}
        open={isEditOpen}
        onOpenChange={(v) => { setIsEditOpen(v); if (!v) { setEditOrden(null); setBorradorInicial(null); } }}
        onSaved={() => { setData((prev) => [...prev]); }}
      />
    </div>
  );
}

// ─── Tab: Órdenes de Servicio ────────────────────────────────────────────────

function OrdenesServicioTab({ borradorPendiente, onBorradorAbierto }: TabBorradorProps) {
  const [data, setData] = useState<OrdenServicioData[]>([]);
  const [editOrden, setEditOrden] = useState<OrdenServicioData | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [borradorInicial, setBorradorInicial] = useState<Borrador | null>(null);
  useAbrirDesdeBorrador<OrdenServicioData>(borradorPendiente, onBorradorAbierto, (registro, b) => {
    setBorradorInicial(b);
    setEditOrden(registro);
    setIsEditOpen(true);
  });
  // Convertir en multifactura
  const [convertirOrden, setConvertirOrden] = useState<OrdenServicioData | null>(null);
  const [isConvertirOpen, setIsConvertirOpen] = useState(false);
  const [isNuevaEnGrupoOpen, setIsNuevaEnGrupoOpen] = useState(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const { addLog, clearLogs, getLogsFor, initLogs } = useBackendLogs<number>();

  // N° Factura
  const [editingFacturaId, setEditingFacturaId] = useState<number | null>(null);
  const [nroFacturaEdit, setNroFacturaEdit] = useState("");

  // Upload archivos
  const [uploadDialogType, setUploadDialogType] = useState<"cotizacion" | "factura" | null>(null);
  const [uploadOrdenId, setUploadOrdenId] = useState<number | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  // Multifacturas
  const [isMultifacturasOpen, setIsMultifacturasOpen] = useState(false);
  const [multifacturasOrdenId, setMultifacturasOrdenId] = useState<number | null>(null);
  const [multifacturasRows, setMultifacturasRows] = useState<MultifacturaRowLocal[]>([
    { nro_serie: "", nro_factura: "", galones: "", proyecto: "" },
  ]);
  const [multifacturasLoading, setMultifacturasLoading] = useState(false);
  const [multifacturasSaving, setMultifacturasSaving] = useState(false);

  const LIMIT = 20;
  const [condicion, setCondicion] = useState<string>("todos");
  const condicionFiltro = condicion !== "todos" ? (condicion as "CREDITO" | "CONTADO") : undefined;
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsLoading(true);
      searchApi
        .ordenesServicio(searchTerm, page, LIMIT, { agrupar: true, condicion: condicionFiltro })
        .then((result) => {
          setData(result.data);
          setTotal(result.total);
          result.data.forEach((item) => initLogs(item.id_orden_servicio!, item.backend_logs));
        })
        .catch(() => toast.error("Error al cargar las órdenes de servicio"))
        .finally(() => setIsLoading(false));
    }, searchTerm ? 400 : 0);
    return () => clearTimeout(timer);
  }, [searchTerm, page, condicion]);

  const reloadData = async () => {
    try {
      const result = await searchApi.ordenesServicio(searchTerm, page, LIMIT, { agrupar: true, condicion: condicionFiltro });
      setData(result.data);
      setTotal(result.total);
    } catch { /* ignore */ }
  };
  useRecargaEnVivo("ordenServicioUpdated", reloadData);

  const isNroFacturaDuplicado = (nroFactura: string, ordenId: number | null, idProveedor: number | null): boolean => {
    if (!nroFactura?.trim()) return false;
    return data.some(o => o.nro_factura === nroFactura && o.id_proveedor === idProveedor && o.id_orden_servicio !== ordenId);
  };

  const handleUpdateNroFactura = async (ordenId: number, nroFactura: string) => {
    try {
      toast.loading("Actualizando número de factura...");
      await ordenesServicioApi.actualizarNumeroFactura(ordenId, nroFactura);
      toast.dismiss();
      toast.success("Número de factura actualizado");
      setData((prev) => prev.map((o) => o.id_orden_servicio === ordenId ? { ...o, nro_factura: nroFactura } : o));
      setEditingFacturaId(null);
      setNroFacturaEdit("");
    } catch (error) {
      toast.dismiss();
      toast.error("Error al actualizar el número de factura", { description: error instanceof Error ? error.message : "Error desconocido" });
    }
  };

  const handleUpload = async () => {
    if (!uploadFile || !uploadOrdenId || !uploadDialogType) return;
    setIsUploading(true);
    try {
      toast.loading(`Subiendo ${uploadDialogType === "cotizacion" ? "cotización" : "factura"}...`);
      const form = new FormData();
      form.append("file", uploadFile);
      if (uploadDialogType === "cotizacion") {
        await ordenesServicioApi.uploadCotizacion(uploadOrdenId, form);
        // Multifactura: la cotización es una sola para el grupo (si no hay grupo, no hace nada)
        await ordenesServicioApi.propagarCotizacion(uploadOrdenId).catch(() => {});
      } else {
        await ordenesServicioApi.uploadFactura(uploadOrdenId, form);
      }
      toast.dismiss();
      toast.success(`${uploadDialogType === "cotizacion" ? "Cotización" : "Factura"} subida exitosamente`);
      await reloadData();
      setUploadDialogType(null);
      setUploadOrdenId(null);
      setUploadFile(null);
    } catch (error) {
      toast.dismiss();
      toast.error("Error al subir el archivo", { description: error instanceof Error ? error.message : "Error desconocido" });
    } finally {
      setIsUploading(false);
    }
  };

  const openMultifacturas = async (ordenId: number) => {
    setMultifacturasOrdenId(ordenId);
    setIsMultifacturasOpen(true);
    setMultifacturasLoading(true);
    try {
      const rowsData = await ordenesServicioApi.getMultifacturas(ordenId);
      if (rowsData && rowsData.length > 0) {
        setMultifacturasRows(rowsData.map((d: MultifacturaDetalle) => ({
          id_detalle: d.id_detalle,
          nro_serie: d.nro_serie || "",
          nro_factura: d.nro_factura || "",
          galones: d.galones || "",
          proyecto: d.proyecto || "",
          url_factura: d.url_factura,
          url_guia: d.url_guia,
        })));
      } else {
        setMultifacturasRows([{ nro_serie: "", nro_factura: "", galones: "", proyecto: "" }]);
      }
    } catch {
      setMultifacturasRows([{ nro_serie: "", nro_factura: "", galones: "", proyecto: "" }]);
    } finally {
      setMultifacturasLoading(false);
    }
  };

  const saveMultifacturas = async () => {
    if (!multifacturasOrdenId) return;
    setMultifacturasSaving(true);
    try {
      toast.loading("Guardando multifacturas...");
      await ordenesServicioApi.saveMultifacturas(multifacturasOrdenId, multifacturasRows);
      toast.dismiss();
      toast.success("Multifacturas guardadas exitosamente");
      setIsMultifacturasOpen(false);
    } catch (error) {
      toast.dismiss();
      toast.error("Error al guardar multifacturas", { description: error instanceof Error ? error.message : "Error desconocido" });
    } finally {
      setMultifacturasSaving(false);
    }
  };

  const handleEliminar = async (item: OrdenServicioData) => {
    const label = item.numero_orden;
    if (!confirm(`¿Está seguro de ELIMINAR la orden "${label}"?\n\nEl registro quedará oculto pero podrá restaurarse.`)) return;
    try {
      toast.info(`Eliminando orden ${label}...`);
      const result = await ordenesServicioApi.delete(item.id_orden_servicio!);
      addLog(item.id_orden_servicio!, "Eliminar Orden", "ok", result ?? { message: `Orden "${label}" eliminada` });
      toast.success(`Orden "${label}" marcada como eliminada`);
      setData((prev) => prev.map((r) => r.id_orden_servicio === item.id_orden_servicio ? { ...r, deleted_at: new Date().toISOString() } : r));
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al eliminar";
      addLog(item.id_orden_servicio!, "Eliminar Orden", "error", { error: msg });
      toast.error(msg);
    }
  };

  const handleRestaurar = async (item: OrdenServicioData) => {
    const label = item.numero_orden;
    try {
      toast.info(`Restaurando orden ${label}...`);
      const result = await ordenesServicioApi.restore(item.id_orden_servicio!);
      addLog(item.id_orden_servicio!, "Restaurar Orden", "ok", result ?? { message: `Orden "${label}" restaurada` });
      toast.success(`Orden "${label}" restaurada exitosamente`);
      setData((prev) => prev.map((r) => r.id_orden_servicio === item.id_orden_servicio ? { ...r, deleted_at: null } : r));
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al restaurar";
      addLog(item.id_orden_servicio!, "Restaurar Orden", "error", { error: msg });
      toast.error(msg);
    }
  };

  const handleRemoveDocumentoOS = async (
    item: OrdenServicioData,
    tipo: 'operacion' | 'cotizacion' | 'factura' | 'retencion',
  ) => {
    const nombres: Record<string, string> = {
      operacion: 'Operación',
      cotizacion: 'Cotización',
      factura: 'Factura',
      retencion: 'Comp. Retención',
    };
    const nombre = nombres[tipo];
    if (!confirm(`¿Eliminar el documento "${nombre}" de la orden ${item.numero_orden}?\n\nEl archivo en Dropbox no se borrará, solo se eliminará el enlace.`)) return;
    try {
      if (tipo === 'operacion') await ordenesServicioApi.removeOperacion(item.id_orden_servicio!);
      else if (tipo === 'cotizacion') await ordenesServicioApi.removeCotizacion(item.id_orden_servicio!);
      else if (tipo === 'factura') await ordenesServicioApi.removeFactura(item.id_orden_servicio!);
      else await ordenesServicioApi.removeRetencion(item.id_orden_servicio!);
      toast.success(`${nombre} eliminado de la orden ${item.numero_orden}`);
      setData((prev) => prev.map((r) => {
        if (r.id_orden_servicio !== item.id_orden_servicio) return r;
        const update: Partial<OrdenServicioData> = {};
        if (tipo === 'operacion') update.url = null;
        if (tipo === 'cotizacion') update.url_cotizacion = null;
        if (tipo === 'factura') { update.url_factura = null; update.nro_factura = null; update.nro_serie = null; }
        if (tipo === 'retencion') update.url_comprobante_retencion = null;
        if (r.estado === 'COMPLETADA') update.estado = 'PENDIENTE';
        return { ...r, ...update };
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Error al eliminar ${nombre}`);
    }
  };

  const activos = data.filter((i) => !i.deleted_at);
  const eliminados = data.filter((i) => i.deleted_at);

  // Detalle expandido de una orden (se usa sola o dentro de una tab de multifactura)
  const renderDetalleOrdenServicio = (item: OrdenServicioData) => {
    const isDeleted = !!item.deleted_at;
    return (
                  <div className="space-y-3 pt-2">
                    {/* Fila 1: Información Financiera + Autorizaciones */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2">Información Financiera</h4>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-xs text-slate-500">RUC Proveedor</p>
                            <p className="text-sm font-semibold">{item.ruc_proveedor || "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Moneda</p>
                            <p className="text-sm font-semibold">{item.moneda || "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Condición</p>
                            <p className="text-sm font-semibold">{(item.condicion || "").toUpperCase().startsWith("CR") ? "Crédito" : "Contado"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Subtotal</p>
                            <p className="text-sm font-semibold font-mono">
                              {item.moneda === "DOLARES" ? "$" : "S/"} {Number(item.subtotal).toLocaleString("es-PE", { minimumFractionDigits: 2 })}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">IGV</p>
                            <p className="text-sm font-semibold font-mono">
                              {item.moneda === "DOLARES" ? "$" : "S/"} {Number(item.igv).toLocaleString("es-PE", { minimumFractionDigits: 2 })}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Total</p>
                            <p className="text-sm font-bold font-mono">
                              {item.moneda === "DOLARES" ? "$" : "S/"} {Number(item.total).toLocaleString("es-PE", { minimumFractionDigits: 2 })}
                            </p>
                          </div>
                        </div>
                        {isDeleted && item.deleted_at && (
                          <div className="mt-2">
                            <p className="text-xs text-red-500">Eliminada el</p>
                            <p className="text-xs font-mono text-red-400">{new Date(item.deleted_at).toLocaleString("es-PE")}</p>
                          </div>
                        )}
                      </div>

                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2">Autorizaciones</h4>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-xs text-slate-500">Admin.</p>
                            {item.auto_administrador === true ? (
                              <Badge className="bg-green-100 text-green-800 text-xs">APROBADO</Badge>
                            ) : item.auto_administrador === false ? (
                              <Badge className="bg-yellow-100 text-yellow-800 text-xs">PENDIENTE</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Jefe Proy.</p>
                            {item.jefe_proyecto === true ? (
                              <Badge className="bg-green-100 text-green-800 text-xs">APROBADO</Badge>
                            ) : item.jefe_proyecto === false ? (
                              <Badge className="bg-yellow-100 text-yellow-800 text-xs">PENDIENTE</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Contab.</p>
                            {item.auto_contabilidad === true ? (
                              <Badge className="bg-green-100 text-green-800 text-xs">APROBADO</Badge>
                            ) : item.auto_contabilidad === false ? (
                              <Badge className="bg-yellow-100 text-yellow-800 text-xs">PENDIENTE</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Proc. Pago</p>
                            <p className="text-sm">{item.procede_pago || "-"}</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Fila 2: Retención/Detracción/Anticipo + Documentos */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2">Retención, Detracción y Anticipo</h4>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-xs text-slate-500">Retención</p>
                            {item.retencion ? (
                              <Badge className="bg-blue-100 text-blue-800 text-xs">{item.retencion}</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Valor Ret.</p>
                            <p className="text-sm font-mono">{item.valor_retencion ? Number(item.valor_retencion).toFixed(2) : "0.00"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Detracción</p>
                            {item.detraccion ? (
                              <Badge className="bg-purple-100 text-purple-800 text-xs">{item.detraccion}</Badge>
                            ) : <span className="text-xs text-slate-400">-</span>}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Valor Det.</p>
                            <p className="text-sm font-mono">{item.valor_detraccion ? Number(item.valor_detraccion).toFixed(2) : "0.00"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Anticipo</p>
                            {item.tiene_anticipo === "SI" ? (
                              <Badge className="bg-green-100 text-green-800 text-xs">SÍ</Badge>
                            ) : (
                              <Badge className="bg-red-100 text-red-800 text-xs">NO</Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2">Documentos</h4>
                        <div className="flex flex-wrap gap-1.5 mb-3">
                          <a
                            href={item.id_orden_servicio ? urlHelpers.getOrdenServicioPdfUrl(item.id_orden_servicio) : "#"}
                            target="_blank" rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 bg-red-100 text-red-700 rounded text-xs hover:bg-red-200"
                          >
                            <FileText className="h-3 w-3" /> PDF
                          </a>
                          {item.url ? (
                            <div className="inline-flex items-center rounded overflow-hidden">
                              <a href={item.url} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-700 text-xs hover:bg-blue-200">
                                <ExternalLink className="h-3 w-3" /> Operación
                              </a>
                              <button
                                onClick={() => handleRemoveDocumentoOS(item, 'operacion')}
                                className="px-1 py-1 bg-red-100 text-red-600 hover:bg-red-200"
                                title="Eliminar enlace de operación"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-400 rounded text-xs cursor-not-allowed">
                              <ExternalLink className="h-3 w-3" /> Operación
                            </span>
                          )}
                          {item.url_cotizacion ? (
                            <div className="inline-flex items-center rounded overflow-hidden">
                              <a href={item.url_cotizacion} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 bg-purple-100 text-purple-700 text-xs hover:bg-purple-200">
                                <ExternalLink className="h-3 w-3" /> Cotización
                              </a>
                              <button
                                onClick={() => handleRemoveDocumentoOS(item, 'cotizacion')}
                                className="px-1 py-1 bg-red-100 text-red-600 hover:bg-red-200"
                                title="Eliminar enlace de cotización"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-400 rounded text-xs cursor-not-allowed">
                              <ExternalLink className="h-3 w-3" /> Cotización
                            </span>
                          )}
                          {item.url_factura ? (
                            <div className="inline-flex items-center rounded overflow-hidden">
                              <a href={item.url_factura} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 bg-orange-100 text-orange-700 text-xs hover:bg-orange-200">
                                <ExternalLink className="h-3 w-3" /> Factura
                              </a>
                              <button
                                onClick={() => handleRemoveDocumentoOS(item, 'factura')}
                                className="px-1 py-1 bg-red-100 text-red-600 hover:bg-red-200"
                                title="Eliminar enlace de factura y nro. de factura"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-400 rounded text-xs cursor-not-allowed">
                              <ExternalLink className="h-3 w-3" /> Factura
                            </span>
                          )}
                          {item.url_comprobante_retencion ? (
                            <div className="inline-flex items-center rounded overflow-hidden">
                              <a href={item.url_comprobante_retencion} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 bg-indigo-100 text-indigo-700 text-xs hover:bg-indigo-200">
                                <FileText className="h-3 w-3" /> Comp. Retención
                              </a>
                              <button
                                onClick={() => handleRemoveDocumentoOS(item, 'retencion')}
                                className="px-1 py-1 bg-red-100 text-red-600 hover:bg-red-200"
                                title="Eliminar enlace de comprobante de retención"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 text-slate-400 rounded text-xs cursor-not-allowed">
                              <FileText className="h-3 w-3" /> Comp. Retención
                            </span>
                          )}
                          <GuiaTransportistaLink url={item.url_guia_remision_transportista} size="sm" />
                        </div>

                        {/* N° Factura */}
                        <div className="pt-2 border-t border-slate-200">
                          <label className="text-xs font-semibold text-slate-700 mb-1 block">Número de Factura:</label>
                          <div className="flex gap-2">
                            <Input
                              type="text"
                              placeholder="Ej: F001-00001234"
                              value={editingFacturaId === item.id_orden_servicio ? nroFacturaEdit : (item.nro_factura || "")}
                              onChange={(e) => { if (editingFacturaId === item.id_orden_servicio) setNroFacturaEdit(e.target.value); }}
                              onFocus={() => { setEditingFacturaId(item.id_orden_servicio || null); setNroFacturaEdit(item.nro_factura || ""); }}
                              disabled={!!item.nro_factura}
                              className="h-8 text-xs flex-1"
                            />
                            <Button
                              size="sm"
                              onClick={() => { if (item.id_orden_servicio) handleUpdateNroFactura(item.id_orden_servicio, nroFacturaEdit); }}
                              disabled={editingFacturaId !== item.id_orden_servicio || !!item.nro_factura || isNroFacturaDuplicado(nroFacturaEdit, item.id_orden_servicio || null, item.id_proveedor || null)}
                              className="h-8 px-3 text-xs bg-green-600 hover:bg-green-700"
                            >
                              Guardar
                            </Button>
                          </div>
                          {editingFacturaId === item.id_orden_servicio && isNroFacturaDuplicado(nroFacturaEdit, item.id_orden_servicio || null, item.id_proveedor || null) && (
                            <p className="text-xs text-red-600 mt-1">Este proveedor ya tiene una orden con ese número de factura</p>
                          )}
                        </div>

                        {/* Multifacturas (no aplica a órdenes de un grupo de multifactura) */}
                        <div className={`mt-2 ${item.grupo_id ? "hidden" : ""}`}>
                          <Button
                            size="sm"
                            onClick={() => item.id_orden_servicio && openMultifacturas(item.id_orden_servicio)}
                            className="h-8 px-3 text-xs bg-teal-600 hover:bg-teal-700 text-white"
                          >
                            Multifacturas
                          </Button>
                        </div>
                      </div>
                    </div>

                    <BackendLogPanel
                      logs={getLogsFor(item.id_orden_servicio!)}
                      onClear={() => clearLogs(item.id_orden_servicio!)}
                    />

                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
                      {!isDeleted && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => { setEditOrden(item); setIsEditOpen(true); }} className="bg-white hover:bg-blue-50 text-blue-700 border-blue-300">
                            <Edit className="h-4 w-4 mr-2" /> Editar Orden
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => { setConvertirOrden(item); setIsConvertirOpen(true); }} className="bg-white hover:bg-teal-50 text-teal-700 border-teal-300">
                            <FileText className="h-4 w-4 mr-2" /> {item.grupo_id ? "Multifactura" : "Convertir en multifactura"}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => { setUploadOrdenId(item.id_orden_servicio || null); setUploadDialogType("cotizacion"); }}
                            className="bg-purple-600 hover:bg-purple-700 text-white flex items-center gap-1"
                          >
                            <Upload className="h-3.5 w-3.5" /> Subir Cotización
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => { setUploadOrdenId(item.id_orden_servicio || null); setUploadDialogType("factura"); }}
                            className="bg-orange-600 hover:bg-orange-700 text-white flex items-center gap-1"
                          >
                            <Upload className="h-3.5 w-3.5" /> Subir Factura
                          </Button>
                        </>
                      )}
                      {!isDeleted ? (
                        <Button size="sm" variant="outline" onClick={() => handleEliminar(item)} className="bg-white hover:bg-red-50 text-red-700 border-red-300 ml-auto">
                          <Trash2 className="h-4 w-4 mr-2" /> Eliminar Orden
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => handleRestaurar(item)} className="bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-300">
                          <RotateCcw className="h-4 w-4 mr-2" /> Restaurar Orden
                        </Button>
                      )}
                    </div>
                  </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2 flex-wrap">
          <Badge variant="secondary">{activos.length} activas</Badge>
          {eliminados.length > 0 && (
            <Badge variant="outline" className="text-red-600 border-red-300">{eliminados.length} eliminadas</Badge>
          )}
          <Badge variant="outline" className="text-slate-500">{total} total</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Select value={condicion} onValueChange={(v) => { setCondicion(v); setPage(1); }}>
            <SelectTrigger className="w-[150px] h-9 bg-white text-sm">
              <SelectValue placeholder="Condición" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todas las condiciones</SelectItem>
              <SelectItem value="CONTADO">Contado</SelectItem>
              <SelectItem value="CREDITO">Crédito</SelectItem>
            </SelectContent>
          </Select>
          <div className="relative w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              type="text"
              placeholder="Buscar por número, proveedor, estado..."
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              className="pl-10 bg-white"
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center items-center py-20">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600" />
        </div>
      ) : data.length === 0 ? (
        <div className="text-center py-12">
          <Wrench className="h-12 w-12 text-slate-300 mx-auto mb-3" />
          <p className="text-slate-500">
            {searchTerm ? "No se encontraron órdenes con ese criterio" : "No hay órdenes disponibles"}
          </p>
        </div>
      ) : (
        <Accordion type="single" collapsible className="space-y-2">
          {agruparOrdenes(data).map((grupo) => {
            if (grupo.length > 1) {
              return (
                <GrupoMultifacturaItem
                  key={`grupo-${grupo[0].grupo_id}`}
                  grupo={grupo}
                  tipo="servicio"
                  getId={(o) => o.id_orden_servicio}
                  renderDetalle={renderDetalleOrdenServicio}
                  onSubirCotizacion={(id) => { setUploadOrdenId(id); setUploadDialogType("cotizacion"); }}
                  onAgregarOrden={(o) => { setConvertirOrden(o); setIsNuevaEnGrupoOpen(true); }}
                />
              );
            }
            const item = grupo[0];
            const isDeleted = !!item.deleted_at;
            return (
              <AccordionItem
                key={item.id_orden_servicio}
                value={`os-${item.id_orden_servicio}`}
                className={`border rounded-lg overflow-hidden transition-all ${
                  isDeleted ? "border-l-4 border-red-500 bg-red-100 ring-1 ring-red-300" : "border-slate-200"
                }`}
              >
                <AccordionTrigger className="hover:no-underline px-4 py-3 hover:bg-slate-50">
                  <div className="flex items-center w-full gap-4 pr-4 flex-wrap">
                    <div className="flex flex-col items-start min-w-[80px]">
                      <span className="text-xs text-slate-500 font-medium">ID</span>
                      <span className={`text-sm font-mono font-bold ${isDeleted ? "text-red-400 line-through" : "text-red-700"}`}>
                        #{item.id_orden_servicio}
                      </span>
                    </div>
                    <div className="flex flex-col items-start min-w-[140px]">
                      <span className="text-xs text-slate-500 font-medium">N° Orden</span>
                      <span className="text-sm font-mono font-bold">{item.numero_orden}</span>
                    </div>
                    <div className="flex flex-col items-start min-w-[100px]">
                      <span className="text-xs text-slate-500 font-medium">Fecha</span>
                      <span className="text-sm">{item.fecha_orden}</span>
                    </div>
                    <div className="flex flex-col items-start flex-1 min-w-[180px]">
                      <span className="text-xs text-slate-500 font-medium">Proveedor</span>
                      <span className="text-sm font-medium truncate max-w-full">
                        {item.nombre_proveedor || <span className="text-slate-400 italic">-</span>}
                      </span>
                    </div>
                    <div className="flex flex-col items-start min-w-[80px]">
                      <span className="text-xs text-slate-500 font-medium">Total</span>
                      <span className="text-sm font-bold font-mono">
                        {item.moneda === "DOLARES" ? "$" : "S/"} {Number(item.total).toLocaleString("es-PE", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex flex-col items-start min-w-[100px]">
                      <span className="text-xs text-slate-500 font-medium">Estado</span>
                      {isDeleted ? (
                        <Badge className="bg-red-100 text-red-600 hover:bg-red-100">ELIMINADA</Badge>
                      ) : (
                        <Badge className="bg-slate-100 text-slate-700 hover:bg-slate-100 text-xs">
                          {item.estado}
                        </Badge>
                      )}
                      {item.grupo_id && !isDeleted && (
                        <Badge className="mt-1 bg-teal-100 text-teal-800 hover:bg-teal-100 text-xs">Multifactura</Badge>
                      )}
                    </div>
                  </div>
                </AccordionTrigger>

                <AccordionContent className="px-4 pb-4">
                  {renderDetalleOrdenServicio(item)}
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}

      {/* Paginación */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-4 mt-4 pt-4 border-t border-slate-200">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1 || isLoading}
          >
            ← Anterior
          </Button>
          <span className="text-sm text-slate-600">
            Página {page} de {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages || isLoading}
          >
            Siguiente →
          </Button>
        </div>
      )}

      {/* Dialog Subir Archivo */}
      <Dialog open={!!uploadDialogType} onOpenChange={(v) => { if (!v) { setUploadDialogType(null); setUploadOrdenId(null); setUploadFile(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{uploadDialogType === "cotizacion" ? "Subir Cotización" : "Subir Factura"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="os-upload-file">Seleccionar archivo (PDF, JPG, PNG)</Label>
              <Input id="os-upload-file" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
              {uploadFile && <p className="text-xs text-slate-500">{uploadFile.name}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => { setUploadDialogType(null); setUploadOrdenId(null); setUploadFile(null); }} disabled={isUploading}>Cancelar</Button>
              <Button onClick={handleUpload} disabled={!uploadFile || isUploading}>{isUploading ? "Subiendo..." : "Subir"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog Multifacturas */}
      <Dialog open={isMultifacturasOpen} onOpenChange={setIsMultifacturasOpen}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Multifacturas — Orden de Servicio #{multifacturasOrdenId}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            {multifacturasLoading ? (
              <div className="flex justify-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600" />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold">N° Serie</th>
                        <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold">N° Factura</th>
                        <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold">Galones</th>
                        <th className="border border-slate-200 px-2 py-1.5 text-left font-semibold">Proyecto</th>
                        <th className="border border-slate-200 px-2 py-1.5 w-8"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {multifacturasRows.map((row, i) => (
                        <tr key={i} className="hover:bg-slate-50">
                          <td className="border border-slate-200 px-1 py-1">
                            <Input value={row.nro_serie} onChange={(e) => setMultifacturasRows((p) => p.map((r, idx) => idx === i ? { ...r, nro_serie: e.target.value } : r))} className="h-7 text-xs" placeholder="0001" />
                          </td>
                          <td className="border border-slate-200 px-1 py-1">
                            <Input value={row.nro_factura} onChange={(e) => setMultifacturasRows((p) => p.map((r, idx) => idx === i ? { ...r, nro_factura: e.target.value } : r))} className="h-7 text-xs" placeholder="F001-0001" />
                          </td>
                          <td className="border border-slate-200 px-1 py-1">
                            <Input value={row.galones} onChange={(e) => setMultifacturasRows((p) => p.map((r, idx) => idx === i ? { ...r, galones: e.target.value } : r))} className="h-7 text-xs" placeholder="0" />
                          </td>
                          <td className="border border-slate-200 px-1 py-1">
                            <Input value={row.proyecto} onChange={(e) => setMultifacturasRows((p) => p.map((r, idx) => idx === i ? { ...r, proyecto: e.target.value } : r))} className="h-7 text-xs" placeholder="Proyecto" />
                          </td>
                          <td className="border border-slate-200 px-1 py-1 text-center">
                            <button onClick={() => setMultifacturasRows((p) => p.filter((_, idx) => idx !== i))} className="text-red-500 hover:text-red-700 p-0.5 rounded hover:bg-red-50">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Button size="sm" variant="outline" onClick={() => setMultifacturasRows((p) => [...p, { nro_serie: "", nro_factura: "", galones: "", proyecto: "" }])} className="flex items-center gap-1 text-xs">
                  <Plus className="h-3 w-3" /> Agregar fila
                </Button>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                  <Button variant="outline" onClick={() => setIsMultifacturasOpen(false)} disabled={multifacturasSaving}>Cancelar</Button>
                  <Button onClick={saveMultifacturas} disabled={multifacturasSaving} className="bg-teal-600 hover:bg-teal-700">
                    {multifacturasSaving ? "Guardando..." : "Guardar"}
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConvertirMultifacturaDialog
        orden={convertirOrden}
        tipo="servicio"
        open={isConvertirOpen}
        onOpenChange={setIsConvertirOpen}
        onDone={reloadData}
        onCrearNueva={() => setIsNuevaEnGrupoOpen(true)}
      />

      <OrdenEditDialog
        modo="nueva-en-grupo"
        orden={convertirOrden}
        tipo="servicio"
        open={isNuevaEnGrupoOpen}
        onOpenChange={(v) => { setIsNuevaEnGrupoOpen(v); if (!v) setConvertirOrden(null); }}
        onSaved={reloadData}
      />

      <OrdenEditDialog
        orden={editOrden}
        tipo="servicio"
        borrador={borradorInicial}
        open={isEditOpen}
        onOpenChange={(v) => { setIsEditOpen(v); if (!v) { setEditOrden(null); setBorradorInicial(null); } }}
        onSaved={() => {
          setData((prev) => [...prev]);
        }}
      />
    </div>
  );
}

// ─── Tab: Facturas ───────────────────────────────────────────────────────────

function estadoFacturaBadge(estado: string | null) {
  switch (estado) {
    case "COMPLETADO":
      return <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">COMPLETADO</Badge>;
    case "PROCESANDO":
      return <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100">PROCESANDO</Badge>;
    case "FALLADO":
      return <Badge className="bg-red-100 text-red-600 hover:bg-red-100">FALLADO</Badge>;
    case "PENDIENTE":
      return <Badge className="bg-yellow-100 text-yellow-700 hover:bg-yellow-100">PENDIENTE</Badge>;
    default:
      return <Badge className="bg-slate-100 text-slate-600 hover:bg-slate-100">{estado ?? "SIN ESTADO"}</Badge>;
  }
}

function FacturasTab() {
  const [data, setData] = useState<FacturaData[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const { addLog, clearLogs, getLogsFor, initLogs } = useBackendLogs<number>();
  const LIMIT = 20;

  useEffect(() => {
    setIsLoading(true);
    facturaApi
      .getAll()
      .then((result) => {
        setData(result);
        result.forEach((f) => initLogs(f.id_factura, f.backend_logs));
      })
      .catch(() => toast.error("Error al cargar las facturas"))
      .finally(() => setIsLoading(false));
  }, []);

  const handleConsultar = async (item: FacturaData) => {
    const label = `${item.serie}-${item.numero}`;
    try {
      toast.info(`Consultando ${label} en Nubefact...`);
      const result = await facturaApi.consultarNubefact(item.id_factura);
      addLog(item.id_factura, "Consultar Nubefact", "ok", result);
      toast.success(`Consulta completada para ${label}`);
      setData((prev) =>
        prev.map((f) =>
          f.id_factura === item.id_factura ? { ...f, ...(result as Partial<FacturaData>) } : f
        )
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al consultar en Nubefact";
      addLog(item.id_factura, "Consultar Nubefact", "error", { error: msg });
      toast.error(msg);
    }
  };

  const handleEliminar = async (item: FacturaData) => {
    const label = `${item.serie}-${item.numero}`;
    if (!confirm(`¿Está seguro de ELIMINAR la factura "${label}"?\n\nEsta acción no se puede deshacer.`)) return;
    try {
      toast.info(`Eliminando factura ${label}...`);
      await facturaApi.delete(item.id_factura);
      addLog(item.id_factura, "Eliminar Factura", "ok", { message: `Factura "${label}" eliminada` });
      toast.success(`Factura "${label}" eliminada`);
      setData((prev) => prev.filter((f) => f.id_factura !== item.id_factura));
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al eliminar la factura";
      addLog(item.id_factura, "Eliminar Factura", "error", { error: msg });
      toast.error(msg);
    }
  };

  const filtered = data.filter((f) => {
    if (!searchTerm) return true;
    const q = searchTerm.toLowerCase();
    return (
      `${f.serie}-${f.numero}`.toLowerCase().includes(q) ||
      (f.proveedores?.nombre_proveedor ?? "").toLowerCase().includes(q) ||
      (f.proveedores?.ruc ?? "").includes(q) ||
      (f.estado_factura ?? "").toLowerCase().includes(q) ||
      (f.fecha_emision ?? "").includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / LIMIT));
  const paginated = filtered.slice((page - 1) * LIMIT, page * LIMIT);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2 flex-wrap">
          <Badge variant="secondary">{data.length} facturas</Badge>
          {searchTerm && (
            <Badge variant="outline" className="text-slate-500">{filtered.length} resultados</Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setIsLoading(true);
              facturaApi.getAll().then(setData).catch(() => toast.error("Error al recargar")).finally(() => setIsLoading(false));
            }}
            disabled={isLoading}
          >
            <RefreshCcw className={`h-3.5 w-3.5 mr-1 ${isLoading ? "animate-spin" : ""}`} />
            Recargar
          </Button>
          <div className="relative w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              type="text"
              placeholder="Buscar por serie-número, proveedor, estado..."
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              className="pl-10 bg-white"
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center items-center py-20">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600" />
        </div>
      ) : paginated.length === 0 ? (
        <div className="text-center py-12">
          <Receipt className="h-12 w-12 text-slate-300 mx-auto mb-3" />
          <p className="text-slate-500">
            {searchTerm ? "No se encontraron facturas con ese criterio" : "No hay facturas disponibles"}
          </p>
        </div>
      ) : (
        <Accordion type="single" collapsible className="space-y-2">
          {paginated.map((item) => {
            const label = `${item.serie}-${item.numero}`;
            const isFallado = item.estado_factura === "FALLADO";
            const isCompletado = item.estado_factura === "COMPLETADO";
            return (
              <AccordionItem
                key={item.id_factura}
                value={`fac-${item.id_factura}`}
                className={`border rounded-lg overflow-hidden transition-all ${
                  isFallado
                    ? "border-l-4 border-red-500 bg-red-50/50"
                    : isCompletado
                    ? "border-l-4 border-emerald-500 bg-emerald-50/30"
                    : "border-slate-200"
                }`}
              >
                <AccordionTrigger className="hover:no-underline px-4 py-3 hover:bg-slate-50">
                  <div className="flex items-center w-full gap-4 pr-4 flex-wrap">
                    <div className="flex flex-col items-start min-w-[80px]">
                      <span className="text-xs text-slate-500 font-medium">ID</span>
                      <span className="text-sm font-mono font-bold text-red-700">#{item.id_factura}</span>
                    </div>
                    <div className="flex flex-col items-start min-w-[140px]">
                      <span className="text-xs text-slate-500 font-medium">Serie-Número</span>
                      <span className="text-sm font-mono font-bold">{label}</span>
                    </div>
                    <div className="flex flex-col items-start min-w-[100px]">
                      <span className="text-xs text-slate-500 font-medium">Fecha Emisión</span>
                      <span className="text-sm">{item.fecha_emision ?? "-"}</span>
                    </div>
                    <div className="flex flex-col items-start flex-1 min-w-[180px]">
                      <span className="text-xs text-slate-500 font-medium">Proveedor</span>
                      <span className="text-sm font-medium truncate max-w-full">
                        {item.proveedores?.nombre_proveedor ?? <span className="text-slate-400 italic">-</span>}
                      </span>
                    </div>
                    <div className="flex flex-col items-start min-w-[90px]">
                      <span className="text-xs text-slate-500 font-medium">Total</span>
                      <span className="text-sm font-bold font-mono">
                        {item.moneda === 2 ? "$" : "S/"} {Number(item.total).toLocaleString("es-PE", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex flex-col items-start min-w-[110px]">
                      <span className="text-xs text-slate-500 font-medium">Estado</span>
                      {estadoFacturaBadge(item.estado_factura)}
                    </div>
                  </div>
                </AccordionTrigger>

                <AccordionContent className="px-4 pb-4">
                  <div className="space-y-3 pt-2">

                    {/* Info SUNAT */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1">
                          <Receipt className="h-3 w-3" /> Datos del Comprobante
                        </h4>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-xs text-slate-500">RUC Proveedor</p>
                            <p className="text-sm font-semibold font-mono">{item.proveedores?.ruc ?? "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Tipo Comprobante</p>
                            <p className="text-sm font-semibold">{item.tipo_de_comprobante ?? "-"}</p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Aceptada por SUNAT</p>
                            <p className="text-sm font-semibold">
                              {item.aceptada_por_sunat === true
                                ? <span className="text-emerald-600">Sí</span>
                                : item.aceptada_por_sunat === false
                                ? <span className="text-red-500">No</span>
                                : <span className="text-slate-400">-</span>}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Moneda</p>
                            <p className="text-sm font-semibold">{item.moneda ?? "-"}</p>
                          </div>
                        </div>
                      </div>

                      <div className="bg-slate-50 rounded-lg p-3">
                        <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1">
                          <Download className="h-3 w-3" /> Archivos
                        </h4>
                        <div className="flex flex-wrap gap-2">
                          {item.enlace_del_pdf ? (
                            <Button size="sm" variant="outline" onClick={() => window.open(item.enlace_del_pdf!, "_blank")} className="h-7 px-2 text-xs bg-red-50 hover:bg-red-100 text-red-700 border-red-200">
                              <Download className="h-3 w-3 mr-1" /> PDF
                            </Button>
                          ) : <span className="text-xs text-slate-400">Sin PDF</span>}
                          {item.enlace_del_xml ? (
                            <Button size="sm" variant="outline" onClick={() => window.open(item.enlace_del_xml!, "_blank")} className="h-7 px-2 text-xs bg-green-50 hover:bg-green-100 text-green-700 border-green-200">
                              <Download className="h-3 w-3 mr-1" /> XML
                            </Button>
                          ) : <span className="text-xs text-slate-400">Sin XML</span>}
                          {item.enlace_del_cdr ? (
                            <Button size="sm" variant="outline" onClick={() => window.open(item.enlace_del_cdr!, "_blank")} className="h-7 px-2 text-xs bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200">
                              <Download className="h-3 w-3 mr-1" /> CDR
                            </Button>
                          ) : <span className="text-xs text-slate-400">Sin CDR</span>}
                        </div>
                      </div>
                    </div>

                    {/* Mensajes de SUNAT */}
                    {(item.sunat_description || item.sunat_note) && (
                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                        <h4 className="text-xs font-bold text-amber-700 mb-1">Respuesta SUNAT</h4>
                        {item.sunat_description && (
                          <p className="text-xs text-amber-800 font-mono">{item.sunat_description}</p>
                        )}
                        {item.sunat_note && (
                          <p className="text-xs text-amber-700">{item.sunat_note}</p>
                        )}
                      </div>
                    )}

                    <BackendLogPanel
                      logs={getLogsFor(item.id_factura)}
                      onClear={() => clearLogs(item.id_factura)}
                    />

                    {/* Acciones */}
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleConsultar(item)}
                        className="bg-white hover:bg-blue-50 text-blue-700 border-blue-300"
                      >
                        <RefreshCcw className="h-4 w-4 mr-2" /> Consultar Nubefact
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleEliminar(item)}
                        className="bg-white hover:bg-red-50 text-red-700 border-red-300 ml-auto"
                      >
                        <Trash2 className="h-4 w-4 mr-2" /> Eliminar Factura
                      </Button>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-4 mt-4 pt-4 border-t border-slate-200">
          <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
            ← Anterior
          </Button>
          <span className="text-sm text-slate-600">Página {page} de {totalPages}</span>
          <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
            Siguiente →
          </Button>
        </div>
      )}
    </div>
  );
}

// ─── Tab: Consola ────────────────────────────────────────────────────────────

const LOG_COLORS: Record<NestLogEntry["level"], string> = {
  log:     "text-slate-200",
  warn:    "text-yellow-400",
  error:   "text-red-400",
  debug:   "text-slate-500",
  verbose: "text-slate-600",
};

const LOG_LEVEL_LABEL: Record<NestLogEntry["level"], string> = {
  log:     "LOG    ",
  warn:    "WARN   ",
  error:   "ERROR  ",
  debug:   "DEBUG  ",
  verbose: "VERB   ",
};

function formatNestLine(entry: NestLogEntry, pid: number): string {
  const level = LOG_LEVEL_LABEL[entry.level];
  const ctx   = entry.context ? `[${entry.context}] ` : "";
  return `[Nest] ${pid}  - ${entry.timestamp}     ${level} ${ctx}${entry.message}`;
}

function ConsolaTab() {
  const [logs,    setLogs]    = useState<NestLogEntry[]>([]);
  const [total,   setTotal]   = useState(0);
  const [level,   setLevel]   = useState<string>("all");
  const [paused,  setPaused]  = useState(false);
  const [pid,     setPid]     = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const POLL_MS = 2500;

  // Auto-scroll al fondo cuando lleguen logs nuevos
  useEffect(() => {
    if (!paused) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs, paused]);

  // Captura el PID del primer log que lo tenga (siempre son del mismo proceso)
  useEffect(() => {
    if (!pid && logs.length > 0) setPid(Math.floor(Math.random() * 90000) + 10000);
  }, [logs]);

  // Polling
  useEffect(() => {
    if (paused) return;
    const fetch = () => {
      adminLogsApi.get(400, level).then((r) => {
        setLogs(r.logs);
        setTotal(r.total);
      }).catch(() => {});
    };
    fetch();
    const id = setInterval(fetch, POLL_MS);
    return () => clearInterval(id);
  }, [paused, level]);

  const handleClear = async () => {
    await adminLogsApi.clear();
    setLogs([]);
    setTotal(0);
  };

  const LEVELS = ["all", "log", "warn", "error", "debug"] as const;

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex gap-1">
          {LEVELS.map((l) => (
            <button
              key={l}
              onClick={() => setLevel(l)}
              className={`px-2 py-1 text-xs rounded font-mono uppercase transition-colors ${
                level === l
                  ? "bg-slate-700 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 ml-auto">
          <span className="text-xs text-slate-400 font-mono">{total} entradas en buffer</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setPaused((p) => !p)}
            className={paused ? "border-yellow-400 text-yellow-600" : ""}
          >
            {paused
              ? <><Play  className="h-3.5 w-3.5 mr-1" /> Reanudar</>
              : <><Pause className="h-3.5 w-3.5 mr-1" /> Pausar</>}
          </Button>
          <Button size="sm" variant="outline" onClick={handleClear} className="text-red-600 border-red-300 hover:bg-red-50">
            <Trash className="h-3.5 w-3.5 mr-1" /> Limpiar
          </Button>
        </div>
      </div>

      {/* Terminal */}
      <div className="bg-slate-950 rounded-lg border border-slate-800 h-[600px] overflow-y-auto p-3 font-mono text-[11px] leading-5">
        {logs.length === 0 ? (
          <p className="text-slate-600 italic">Sin logs en el buffer. Las entradas aparecerán cuando el servidor procese solicitudes.</p>
        ) : (
          logs.map((entry, i) => (
            <div key={i} className={`whitespace-pre-wrap break-all ${LOG_COLORS[entry.level]}`}>
              {formatNestLine(entry, pid)}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <p className="text-xs text-slate-400">
        Actualizando cada {POLL_MS / 1000}s · Guarda los últimos 800 logs en memoria · Se reinicia al reiniciar el servidor
      </p>
    </div>
  );
}

// ─── Tab: Configuración ──────────────────────────────────────────────────────

function ConfiguracionTab() {
  const [isReindexing, setIsReindexing] = useState(false);
  const [isRecreating, setIsRecreating] = useState(false);
  const [lastResult, setLastResult] = useState<{
    counts: { programacion_tecnica: number; ordenes_compra: number; ordenes_servicio: number };
    at: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleReindex = async () => {
    if (!confirm("¿Sincronizar Elasticsearch ahora?\n\nEsto reindexará todos los registros desde la base de datos.")) return;
    setIsReindexing(true);
    setError(null);
    setLastResult(null);
    try {
      const result = await searchApi.reindex();
      setLastResult({ counts: result.counts, at: new Date().toLocaleString("es-PE") });
      toast.success(
        `Elasticsearch sincronizado: ${result.counts.programacion_tecnica} prog. técnica, ${result.counts.ordenes_compra} ó. compra, ${result.counts.ordenes_servicio} ó. servicio`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al sincronizar";
      setError(msg);
      toast.error(`Error al sincronizar: ${msg}`);
    } finally {
      setIsReindexing(false);
    }
  };

  const handleRecreateIndices = async () => {
    if (
      !confirm(
        "¿Recrear los índices de Elasticsearch desde cero?\n\nEsto BORRA los 3 índices (programación técnica, órdenes de compra y órdenes de servicio) y los vuelve a crear con la estructura actual antes de repoblarlos desde la base de datos.\n\nÚsalo solo si 'Sincronizar ES' no corrige un problema de búsqueda (ej. un campo que dejó de filtrar bien). Durante el proceso la búsqueda seguirá funcionando vía base de datos."
      )
    )
      return;
    setIsRecreating(true);
    setError(null);
    setLastResult(null);
    try {
      const result = await searchApi.recreateIndices();
      setLastResult({ counts: result.counts, at: new Date().toLocaleString("es-PE") });
      toast.success(
        `Índices recreados: ${result.counts.programacion_tecnica} prog. técnica, ${result.counts.ordenes_compra} ó. compra, ${result.counts.ordenes_servicio} ó. servicio`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al recrear los índices";
      setError(msg);
      toast.error(`Error al recrear índices: ${msg}`);
    } finally {
      setIsRecreating(false);
    }
  };

  return (
    <div className="space-y-6 max-w-xl">
      <div>
        <h3 className="text-sm font-semibold text-slate-700 mb-1">Sincronización de Elasticsearch</h3>
        <p className="text-sm text-slate-500">
          Reindexar todos los registros desde la base de datos hacia Elasticsearch.
          Necesario la primera vez o cuando ES estuvo caído y se crearon registros nuevos.
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-slate-700">Reindexar todo</p>
            <p className="text-xs text-slate-500">Programación técnica · Órdenes de compra · Órdenes de servicio</p>
          </div>
          <Button
            onClick={handleReindex}
            disabled={isReindexing || isRecreating}
            className="flex items-center gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${isReindexing ? "animate-spin" : ""}`} />
            {isReindexing ? "Sincronizando..." : "Sincronizar ES"}
          </Button>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 pt-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-slate-700">Recrear índices ES</p>
            <p className="text-xs text-slate-500">
              Borra y recrea los 3 índices con la estructura actual (corrige problemas de
              búsqueda que &quot;Sincronizar ES&quot; no resuelve)
            </p>
          </div>
          <Button
            onClick={handleRecreateIndices}
            disabled={isReindexing || isRecreating}
            variant="destructive"
            className="flex items-center gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${isRecreating ? "animate-spin" : ""}`} />
            {isRecreating ? "Recreando..." : "Recrear índices"}
          </Button>
        </div>

        {lastResult && (
          <div className="flex items-start gap-2 rounded-md bg-green-50 border border-green-200 p-3">
            <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
            <div className="text-xs text-green-700 space-y-0.5">
              <p className="font-medium">Sincronizado el {lastResult.at}</p>
              <p>· Programación técnica: <span className="font-mono font-bold">{lastResult.counts.programacion_tecnica}</span></p>
              <p>· Órdenes de compra: <span className="font-mono font-bold">{lastResult.counts.ordenes_compra}</span></p>
              <p>· Órdenes de servicio: <span className="font-mono font-bold">{lastResult.counts.ordenes_servicio}</span></p>
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-md bg-red-50 border border-red-200 p-3">
            <AlertCircle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
            <div className="text-xs text-red-700">
              <p className="font-medium">Error al sincronizar</p>
              <p className="font-mono">{error}</p>
              <p className="mt-1 text-red-500">Verifica que Elasticsearch esté activo: <code>docker compose up -d</code> en <code>ayala_back/elasticsearch/</code></p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab: Usuarios del sistema ───────────────────────────────────────────────

const ROL_LABELS: Record<string, string> = {
  ADMIN: "Administrador",
  ALMACENERO: "Almacenero",
  AUXILIAR: "Auxiliar",
  USER: "Usuario",
};

function UsuariosTab() {
  const [data, setData] = useState<UsuarioSistema[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  // Estado para crear/editar usuario
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UsuarioSistema | null>(null);
  const [formData, setFormData] = useState({
    usuario: "",
    nombre: "",
    password: "",
    rol: "USER",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const loadData = () => {
    setIsLoading(true);
    usuariosApi
      .getAll()
      .then(setData)
      .catch(() => toast.error("Error al cargar usuarios"))
      .finally(() => setIsLoading(false));
  };

  useEffect(() => { loadData(); }, []);

  const openCreate = () => {
    setEditingUser(null);
    setFormData({ usuario: "", nombre: "", password: "", rol: "USER" });
    setFormError("");
    setShowPassword(false);
    setIsFormOpen(true);
  };

  const openEdit = (user: UsuarioSistema) => {
    setEditingUser(user);
    setFormData({ usuario: user.usuario, nombre: user.nombre, password: "", rol: user.rol });
    setFormError("");
    setShowPassword(false);
    setIsFormOpen(true);
  };

  const handleSave = async () => {
    setFormError("");
    if (!formData.nombre.trim()) { setFormError("El nombre es requerido"); return; }
    if (!editingUser && !formData.usuario.trim()) { setFormError("El usuario es requerido"); return; }
    if (!editingUser && formData.password.length < 6) { setFormError("La contraseña debe tener al menos 6 caracteres"); return; }
    if (editingUser && formData.password && formData.password.length < 6) { setFormError("La contraseña debe tener al menos 6 caracteres"); return; }

    setIsSaving(true);
    try {
      if (editingUser) {
        const updatePayload: Parameters<typeof usuariosApi.update>[1] = {
          nombre: formData.nombre,
          rol: formData.rol as UsuarioSistema["rol"],
        };
        if (formData.password) updatePayload.password = formData.password;
        await usuariosApi.update(editingUser.id, updatePayload);
        toast.success(`Usuario "${editingUser.usuario}" actualizado`);
      } else {
        await usuariosApi.create({
          usuario: formData.usuario,
          nombre: formData.nombre,
          password: formData.password,
          rol: formData.rol,
        });
        toast.success(`Usuario "${formData.usuario}" creado exitosamente`);
      }
      setIsFormOpen(false);
      loadData();
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al guardar";
      // @ts-expect-error - Axios error shape
      setFormError(error?.response?.data?.message || msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActivo = async (user: UsuarioSistema) => {
    const accion = user.activo ? "desactivar" : "activar";
    if (!confirm(`¿Está seguro de ${accion} al usuario "${user.usuario}"?`)) return;
    try {
      if (user.activo) {
        await usuariosApi.deactivate(user.id);
        toast.success(`Usuario "${user.usuario}" desactivado`);
      } else {
        await usuariosApi.update(user.id, { activo: true });
        toast.success(`Usuario "${user.usuario}" activado`);
      }
      loadData();
    } catch {
      toast.error(`Error al ${accion} el usuario`);
    }
  };

  const filtered = data.filter((u) => {
    if (!searchTerm) return true;
    const q = searchTerm.toLowerCase();
    return (
      u.usuario.toLowerCase().includes(q) ||
      u.nombre.toLowerCase().includes(q) ||
      u.rol.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2 flex-wrap">
          <Badge variant="secondary">{data.filter((u) => u.activo).length} activos</Badge>
          {data.filter((u) => !u.activo).length > 0 && (
            <Badge variant="outline" className="text-slate-500">
              {data.filter((u) => !u.activo).length} inactivos
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={openCreate} className="flex items-center gap-2">
            <UserPlus className="h-4 w-4" /> Nuevo Usuario
          </Button>
          <div className="relative w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              type="text"
              placeholder="Buscar usuario..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10 bg-white"
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center items-center py-20">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12">
          <Users className="h-12 w-12 text-slate-300 mx-auto mb-3" />
          <p className="text-slate-500">
            {searchTerm ? "No se encontraron usuarios con ese criterio" : "No hay usuarios registrados"}
          </p>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-3 font-semibold text-slate-700">Usuario</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-700">Nombre</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-700">Rol</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-700">Estado</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-700">Creado</th>
                <th className="px-4 py-3 font-semibold text-slate-700 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((user) => (
                <tr key={user.id} className={`transition-colors ${!user.activo ? "opacity-50 bg-slate-50" : "hover:bg-slate-50"}`}>
                  <td className="px-4 py-3 font-mono text-sm font-medium text-slate-800">
                    {user.usuario}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{user.nombre}</td>
                  <td className="px-4 py-3">
                    <Badge
                      className={
                        user.rol === "ADMIN"
                          ? "bg-red-100 text-red-700 hover:bg-red-100"
                          : user.rol === "ALMACENERO"
                          ? "bg-blue-100 text-blue-700 hover:bg-blue-100"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-100"
                      }
                    >
                      {ROL_LABELS[user.rol] ?? user.rol}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    {user.activo ? (
                      <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">Activo</Badge>
                    ) : (
                      <Badge className="bg-red-100 text-red-600 hover:bg-red-100">Inactivo</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-500 text-xs">
                    {user.fecha_creacion
                      ? new Date(user.fecha_creacion).toLocaleDateString("es-PE")
                      : "-"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEdit(user)}
                        className="h-7 px-2 text-xs bg-white hover:bg-blue-50 text-blue-700 border-blue-300"
                      >
                        <Edit className="h-3.5 w-3.5 mr-1" /> Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleToggleActivo(user)}
                        className={`h-7 px-2 text-xs ${
                          user.activo
                            ? "bg-white hover:bg-red-50 text-red-700 border-red-300"
                            : "bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-300"
                        }`}
                      >
                        {user.activo ? (
                          <><XCircle className="h-3.5 w-3.5 mr-1" /> Desactivar</>
                        ) : (
                          <><CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Activar</>
                        )}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal crear/editar usuario */}
      <Dialog open={isFormOpen} onOpenChange={(v) => { setIsFormOpen(v); if (!v) setFormError(""); }}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-blue-600" />
              {editingUser ? `Editar: ${editingUser.usuario}` : "Nuevo Usuario"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            {!editingUser && (
              <div className="space-y-1.5">
                <Label htmlFor="u-usuario">Usuario</Label>
                <Input
                  id="u-usuario"
                  placeholder="nombre_usuario"
                  value={formData.usuario}
                  onChange={(e) => setFormData((p) => ({ ...p, usuario: e.target.value }))}
                  autoComplete="off"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="u-nombre">Nombre completo</Label>
              <Input
                id="u-nombre"
                placeholder="Juan Pérez"
                value={formData.nombre}
                onChange={(e) => setFormData((p) => ({ ...p, nombre: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="u-password">
                Contraseña {editingUser && <span className="text-slate-400 text-xs">(dejar vacío para no cambiar)</span>}
              </Label>
              <div className="relative">
                <Input
                  id="u-password"
                  type={showPassword ? "text" : "password"}
                  placeholder={editingUser ? "Nueva contraseña (opcional)" : "Mínimo 6 caracteres"}
                  value={formData.password}
                  onChange={(e) => setFormData((p) => ({ ...p, password: e.target.value }))}
                  autoComplete="new-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="u-rol">Rol</Label>
              <Select
                value={formData.rol}
                onValueChange={(v) => setFormData((p) => ({ ...p, rol: v }))}
              >
                <SelectTrigger id="u-rol">
                  <SelectValue placeholder="Seleccionar rol" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ADMIN">Administrador</SelectItem>
                  <SelectItem value="ALMACENERO">Almacenero</SelectItem>
                  <SelectItem value="AUXILIAR">Auxiliar</SelectItem>
                  <SelectItem value="USER">Usuario</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {formError && (
              <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2">
                <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0" />
                <p className="text-sm text-red-700">{formError}</p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setIsFormOpen(false)} disabled={isSaving}>
                Cancelar
              </Button>
              <Button onClick={handleSave} disabled={isSaving}>
                {isSaving ? "Guardando..." : editingUser ? "Actualizar" : "Crear usuario"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Página principal ────────────────────────────────────────────────────────

export default function ProgramacionAdminPage() {
  // Pestaña activa y borrador que hay que abrir (al hacer clic en una burbuja)
  const [tab, setTab] = useState("programacion");
  const [borradorPendiente, setBorradorPendiente] = useState<string | null>(null);
  useHidratarBorradores();

  const abrirBorrador = (id: string) => {
    const b = useBorradoresStore.getState().borradores[id];
    if (!b) return;
    const destino = (b.datos as DatosBorradorEdicion).tab;
    if (typeof destino === "string") setTab(destino);
    setBorradorPendiente(id);
  };
  const descartarBorrador = (id: string) => {
    if (!window.confirm("¿Descartar este borrador? Se perderán los cambios ingresados.")) return;
    useBorradoresStore.getState().eliminar(id);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 p-6">
      {/* Header */}
      <div className="max-w-7xl mx-auto mb-6">
        <div className="flex items-center gap-3">
          <div className="flex aspect-square size-12 items-center justify-center rounded-lg bg-gradient-to-br from-red-700 to-red-500 text-white shadow-lg">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-800">Administración General</h1>
            <p className="text-sm text-slate-600">
              Gestión y recuperación de registros eliminados
            </p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="max-w-7xl mx-auto">
        <Tabs value={tab} onValueChange={setTab} className="space-y-4">
          <TabsList className="grid w-full grid-cols-7 bg-white shadow-sm">
            <TabsTrigger value="programacion" className="flex items-center gap-2">
              <Truck className="h-4 w-4" />
              Programación Técnica
            </TabsTrigger>
            <TabsTrigger value="compra" className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              Órdenes de Compra
            </TabsTrigger>
            <TabsTrigger value="servicio" className="flex items-center gap-2">
              <Wrench className="h-4 w-4" />
              Órdenes de Servicio
            </TabsTrigger>
            <TabsTrigger value="facturas" className="flex items-center gap-2">
              <Receipt className="h-4 w-4" />
              Facturas
            </TabsTrigger>
            <TabsTrigger value="consola" className="flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              Consola
            </TabsTrigger>
            <TabsTrigger value="configuracion" className="flex items-center gap-2">
              <Settings className="h-4 w-4" />
              Configuración
            </TabsTrigger>
            <TabsTrigger value="usuarios" className="flex items-center gap-2">
              <Users className="h-4 w-4" />
              Usuarios
            </TabsTrigger>
          </TabsList>

          <TabsContent value="programacion">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Registros de Programación Técnica</CardTitle>
              </CardHeader>
              <CardContent>
                <ProgramacionTecnicaTab borradorPendiente={borradorPendiente} onBorradorAbierto={() => setBorradorPendiente(null)} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="compra">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Órdenes de Compra</CardTitle>
              </CardHeader>
              <CardContent>
                <OrdenesCompraTab borradorPendiente={borradorPendiente} onBorradorAbierto={() => setBorradorPendiente(null)} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="servicio">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Órdenes de Servicio</CardTitle>
              </CardHeader>
              <CardContent>
                <OrdenesServicioTab borradorPendiente={borradorPendiente} onBorradorAbierto={() => setBorradorPendiente(null)} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="facturas">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Facturas Electrónicas</CardTitle>
              </CardHeader>
              <CardContent>
                <FacturasTab />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="consola">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Terminal className="h-4 w-4" /> Consola del Servidor
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ConsolaTab />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="usuarios">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Gestión de Usuarios</CardTitle>
              </CardHeader>
              <CardContent>
                <UsuariosTab />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="configuracion">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Configuración</CardTitle>
              </CardHeader>
              <CardContent>
                <ConfiguracionTab />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <BorradoresBar
        ambito={AMBITO_PROGRAMACION_ADMIN}
        activoId={null}
        onAbrir={abrirBorrador}
        onDescartar={descartarBorrador}
      />
    </div>
  );
}
