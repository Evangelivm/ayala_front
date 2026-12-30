"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  proveedoresApi,
  type ProveedorData,
  itemsApi,
  type ItemData,
  centrosCostoApi,
  type CentroCostoData,
  centroProyectoApi,
  type CentroProyectoData,
  faseControlApi,
  type FaseControlData,
  rubroApi,
  type RubroData,
  camionesApi,
  type CamionData,
  ordenesCompraApi,
  type OrdenCompraData,
  ordenesServicioApi,
  type OrdenServicioData,
  numeracionOrdenApi,
  type NumeroOrdenRenovado,
  type MultifacturaDetalle,
  urlHelpers,
  searchApi,
} from "@/lib/connections";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CantidadInput } from "@/components/ui/cantidad-input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ClipboardList, Plus, Trash2, FileText, X, ExternalLink, Edit, Upload, Search, RefreshCw } from "lucide-react";
import { CamionSelectDialog } from "@/components/camion-select-dialog";
import { LoginConfirmDialog } from "@/components/login-confirm-dialog";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { DetraccionSelectDialog } from "@/components/detraccion-select-dialog";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { CalendarIcon } from "lucide-react";
import OrdenPdfFirma from "@/components/OrdenPdfFirma";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWebSocket } from "@/lib/useWebSocket";
import { BorradoresBar, useHidratarBorradores } from "@/components/borradores-bar";
import { useBorradoresStore } from "@/stores/borradores-store";

// Helper para parsear fechas DATE del backend sin conversión de zona horaria
const parseDateSafe = (dateString: string): Date => {
  // Si la fecha viene sin hora (DATE en SQL), agregamos T12:00:00 para evitar problemas de zona horaria
  if (dateString && !dateString.includes('T')) {
    return parseISO(dateString + 'T12:00:00');
  }
  return parseISO(dateString);
};

// Helper para formatear fecha string YYYY-MM-DD a dd/MM/yyyy sin usar Date
const formatDateString = (dateString: string | null | undefined): string => {
  if (!dateString) return '';

  // Si la fecha ya está en formato YYYY-MM-DD, convertir a dd/MM/yyyy
  const match = dateString.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const [, year, month, day] = match;
    return `${day}/${month}/${year}`;
  }

  // Si no coincide, intentar parsear normalmente
  try {
    return format(parseDateSafe(dateString), "dd/MM/yyyy", { locale: es });
  } catch {
    return dateString;
  }
};

// Condición de pago de la orden (texto que se imprime en el PDF)
const CONDICION_CONTADO: string = "CONTADO";
const CONDICION_CREDITO_50_50: string =
  "CRÉDITO 50/50 (50% ADELANTO Y 50% LUEGO DE LA ENTREGA)";

type MultifacturaRow = {
  id_detalle?: number;
  nro_serie: string;
  nro_factura: string;
  galones: string;
  proyecto: string;
  url_factura?: string | null;
  url_guia?: string | null;
  // Archivos pendientes de subir (solo en estado local)
  file_factura?: File | null;
  file_guia?: File | null;
  // Estado visual drag
  dragging_factura?: boolean;
  dragging_guia?: boolean;
};

// Formulario de una orden (una por tab en multifactura)
const ordenVacia = () => ({
  // Campos para el backend
  id_proveedor: 0,
  // Campos visuales
  nroCliente: "",
  razonSocial: "",
  retencionProveedor: "",
  almacenCentral: false, // Checkbox Almacén Central
  condicion: CONDICION_CONTADO, // Condición de pago (se imprime en el PDF)
  anticipo: false, // Checkbox Anticipo
  tipoComprobante: "FACTURA" as "FACTURA" | "RH", // Emitirá Factura / Emitir Recibo por Honorarios
  serie: "0001",
  nroDoc: "",
  fechaEmision: new Date(),
  moneda: "SOLES",
  tipoCambio: 0, // Tipo de cambio de SUNAT
  fechaServicio: new Date(),
  estado: "PENDIENTE",
  centroCostoNivel1Codigo: "", // Código de centroproyecto
  centroCostoNivel2Codigo: "", // Código de fasecontrol
  centroCostoNivel3Codigo: "", // Código de rubro
  unidad: "", // Placa del camión
  unidad_id: 0, // ID del camión
  igvPorcentaje: 18,
  aplicarRetencion: false, // Si/No para aplicar retención
  retencion: {
    porcentaje: 3,
    monto: 0,
  },
  aplicarDetraccion: false, // Si/No para aplicar detracción
  detraccion: {
    porcentaje: 3,
    monto: 0,
    tipo_detraccion: "", // Código del tipo de detracción
  },
  items: [] as Array<{
    codigo_item: string;
    descripcion_item: string;
    cantidad_solicitada: number;
    unidadMed: string;
    precio_unitario: number;
    subtotal: number;
    centro_costo: string;
    prorrateo: number | null;
    unidad: string;
    unidad_id: number;
  }>,
  subtotal: 0,
  igv: 0,
  total: 0,
  netoAPagar: 0,
  observacion: "",
});
type NuevaOrdenForm = ReturnType<typeof ordenVacia>;

// Lo que se guarda en IndexedDB de un formulario a medio llenar
type DatosBorradorOrden = {
  tipoOrden: "compra" | "servicio";
  ordenEditandoId: number | null;
  form: NuevaOrdenForm;
  modoMulti: boolean;
  tabsOrden: NuevaOrdenForm[];
  tabActiva: number;
  // Al editar: formulario tal como se cargó (para saber si hubo cambios)
  baseline: string | null;
};
const AMBITO_BORRADORES = "ordenes";
const formTieneDatos = (t: NuevaOrdenForm) =>
  t.id_proveedor > 0 ||
  t.items.length > 0 ||
  t.observacion.trim() !== "" ||
  t.centroCostoNivel1Codigo !== "" ||
  t.unidad_id > 0;

// Clave aleatoria para identificar las reservas de un dialog. crypto.randomUUID
// solo existe en contextos seguros (HTTPS/localhost); si la página se abre por
// http://<ip> hay que usar getRandomValues, que sí está disponible.
const generarClaveReserva = (): string => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch {
    // cae al respaldo de abajo
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.padEnd(16, "0");
};

// Campos mínimos que usa el listado para mostrar un grupo de multifactura
type OrdenGrupable = {
  grupo_id?: string | null;
  grupo_codigo?: string | null; // MF-000045
  numero_orden: string;
  fecha_orden: string;
  nombre_proveedor?: string | null;
  moneda: string;
  total: number | string;
  estado: string;
  url_cotizacion?: string | null;
};

// Agrupa las órdenes que comparten grupo_id (multifactura) en el lugar de la
// primera que aparece; las demás quedan como grupos de una sola orden.
function agruparOrdenes<T extends OrdenGrupable>(ordenes: T[]): T[][] {
  const resultado: T[][] = [];
  const porGrupo = new Map<string, T[]>();
  for (const orden of ordenes) {
    if (!orden.grupo_id) {
      resultado.push([orden]);
      continue;
    }
    let grupo = porGrupo.get(orden.grupo_id);
    if (!grupo) {
      grupo = [];
      porGrupo.set(orden.grupo_id, grupo);
      resultado.push(grupo);
    }
    grupo.push(orden);
  }
  resultado.forEach((g) => g.sort((a, b) => a.numero_orden.localeCompare(b.numero_orden)));
  return resultado;
}

const estadoOrdenClase = (estado: string) =>
  estado === "PENDIENTE"
    ? "bg-yellow-100 text-yellow-800"
    : estado === "APROBADA"
      ? "bg-green-100 text-green-800"
      : estado === "COMPLETADA"
        ? "bg-blue-100 text-blue-800"
        : "bg-gray-100 text-gray-800";

export default function OrdenCompraPage() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCentroCostoModalOpen, setIsCentroCostoModalOpen] = useState(false);
  const [isNuevaOrdenModalOpen, setIsNuevaOrdenModalOpen] = useState(false);
  const [tipoOrden, setTipoOrden] = useState<"compra" | "servicio">("compra"); // Controla qué tipo de orden se está creando
  const [ordenEditandoId, setOrdenEditandoId] = useState<number | null>(null); // ID de la orden que se está editando
  const [isNuevoCentroCostoModalOpen, setIsNuevoCentroCostoModalOpen] = useState(false);
  const [isCentroCostoListModalOpen, setIsCentroCostoListModalOpen] = useState(false);
  const [isProveedoresModalOpen, setIsProveedoresModalOpen] = useState(false);
  const [isItemsModalOpen, setIsItemsModalOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const [selectedCentroCosto, setSelectedCentroCosto] = useState<string | null>(null);
  const [selectedProveedor, setSelectedProveedor] = useState<number | null>(null);
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [replacingItemIndex, setReplacingItemIndex] = useState<number | null>(null); // Índice del item que se está reemplazando
  const [proveedores, setProveedores] = useState<ProveedorData[]>([]);
  const [items, setItems] = useState<ItemData[]>([]);
  const [itemSearchQuery, setItemSearchQuery] = useState("");
  const [proveedorSearchQuery, setProveedorSearchQuery] = useState("");
  const [centrosCosto, setCentrosCosto] = useState<CentroCostoData[]>([]);
  const [centrosProyecto, setCentrosProyecto] = useState<CentroProyectoData[]>([]);
  const [fases, setFases] = useState<FaseControlData[]>([]);
  const [rubros, setRubros] = useState<RubroData[]>([]);
  const [camiones, setCamiones] = useState<CamionData[]>([]);
  // Copia completa (capada a 300 por el backend) usada SOLO para validaciones
  // (duplicado de número de orden / factura) y para poblar los selects de
  // placa/chofer/tipo. El listado visible en pantalla usa búsqueda paginada
  // por Elasticsearch (ver listadoCompra/listadoServicio más abajo).
  const [ordenesCompra, setOrdenesCompra] = useState<OrdenCompraData[]>([]);
  const [ordenesServicio, setOrdenesServicio] = useState<OrdenServicioData[]>([]);
  const [fechaFiltro, setFechaFiltro] = useState<Date | undefined>(undefined);
  const [searchTerm, setSearchTerm] = useState("");
  const [filtroPlaca, setFiltroPlaca] = useState<string>("todos");
  const [filtroChofer, setFiltroChofer] = useState<string>("todos");
  const [filtroTipo, setFiltroTipo] = useState<string>("todos");
  const [filtroCondicion, setFiltroCondicion] = useState<string>("todos");

  // Listado visible (búsqueda + paginación vía Elasticsearch)
  // Años disponibles en el selector; abre en el año actual
  const ANIOS_ORDENES = [2026, 2027];
  const [filtroAnio, setFiltroAnio] = useState<number>(() =>
    Math.min(Math.max(new Date().getFullYear(), 2026), 2027)
  );
  // La página se pre-renderiza al compilar: los botones se pintan ya en el
  // navegador para que el año marcado sea el del día en que se entra
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  const PAGE_SIZE_ORDENES = 20;
  const [listadoCompra, setListadoCompra] = useState<OrdenCompraData[]>([]);
  const [listadoServicio, setListadoServicio] = useState<OrdenServicioData[]>([]);
  const [totalListadoCompra, setTotalListadoCompra] = useState(0);
  const [totalListadoServicio, setTotalListadoServicio] = useState(0);
  const [pageListadoCompra, setPageListadoCompra] = useState(1);
  const [pageListadoServicio, setPageListadoServicio] = useState(1);
  const totalPagesListadoCompra = Math.max(1, Math.ceil(totalListadoCompra / PAGE_SIZE_ORDENES));
  const totalPagesListadoServicio = Math.max(1, Math.ceil(totalListadoServicio / PAGE_SIZE_ORDENES));

  // Estados para subida de archivos (Cotización y Factura)
  const [isUploadCotizacionDialogOpen, setIsUploadCotizacionDialogOpen] = useState(false);
  const [isUploadFacturaDialogOpen, setIsUploadFacturaDialogOpen] = useState(false);
  const [selectedFileCotizacion, setSelectedFileCotizacion] = useState<File | null>(null);
  const [selectedFileFactura, setSelectedFileFactura] = useState<File | null>(null);
  const [isUploadGuiaTransDialogOpen, setIsUploadGuiaTransDialogOpen] = useState(false);
  const [selectedFileGuiaTrans, setSelectedFileGuiaTrans] = useState<File | null>(null);
  const [isUploadingGuiaTrans, setIsUploadingGuiaTrans] = useState(false);
  const [currentOrdenIdForUpload, setCurrentOrdenIdForUpload] = useState<number | null>(null);
  const [currentOrdenTypeForUpload, setCurrentOrdenTypeForUpload] = useState<"compra" | "servicio" | null>(null);

  // Estado para bloquear el botón de guardar mientras se está guardando
  const [isSavingOrden, setIsSavingOrden] = useState(false);

  // Estado para el diálogo de confirmación de identidad antes de guardar
  const [isLoginConfirmOpen, setIsLoginConfirmOpen] = useState(false);

  // Estados para edición de número de factura
  const [editingFacturaOrdenId, setEditingFacturaOrdenId] = useState<number | null>(null);
  const [editingFacturaTipo, setEditingFacturaTipo] = useState<"compra" | "servicio" | null>(null);
  const [nroFacturaEdit, setNroFacturaEdit] = useState("");
  const [editingRHOrdenId, setEditingRHOrdenId] = useState<number | null>(null);
  const [editingRHTipo, setEditingRHTipo] = useState<"compra" | "servicio" | null>(null);
  const [nroRHEdit, setNroRHEdit] = useState("");

  // Estados para modal Multifacturas
  const [isMultifacturasOpen, setIsMultifacturasOpen] = useState(false);
  const [multifacturasOrdenId, setMultifacturasOrdenId] = useState<number | null>(null);
  const [multifacturasOrdenTipo, setMultifacturasOrdenTipo] = useState<"compra" | "servicio" | null>(null);
  const [multifacturasRows, setMultifacturasRows] = useState<MultifacturaRow[]>([
    { nro_serie: "", nro_factura: "", galones: "", proyecto: "" },
  ]);
  const [multifacturasLoading, setMultifacturasLoading] = useState(false);
  const [multifacturasSaving, setMultifacturasSaving] = useState(false);

  // Estado para Nueva Orden
  const [nuevaOrdenData, setNuevaOrdenData] = useState<NuevaOrdenForm>(ordenVacia);

  // ── Multifactura: varias órdenes (tabs) creadas juntas ──────────────────────
  // El formulario de la tab activa vive en nuevaOrdenData (así todo el dialog
  // sigue funcionando igual); las demás tabs se guardan aquí como copias.
  const [modoMulti, setModoMulti] = useState(false);
  const [tabsOrden, setTabsOrden] = useState<NuevaOrdenForm[]>([]);
  const [tabActiva, setTabActiva] = useState(0);
  const [cambiandoModoMulti, setCambiandoModoMulti] = useState(false);
  // Clave de reserva de números del dialog abierto (una por apertura)
  const reservaRef = useRef<{ owner: string; tipo: "compra" | "servicio" } | null>(null);
  const numerosActualesRef = useRef<string[]>([]);
  // Últimos valores del formulario/tabs, para las acciones que esperan al servidor
  const nuevaOrdenDataRef = useRef(nuevaOrdenData);
  const tabsOrdenRef = useRef(tabsOrden);
  const tabActivaRef = useRef(tabActiva);
  useEffect(() => {
    nuevaOrdenDataRef.current = nuevaOrdenData;
    tabsOrdenRef.current = tabsOrden;
    tabActivaRef.current = tabActiva;
  });

  // Todas las órdenes del dialog (la tab activa se toma del formulario vivo)
  const ordenesDelDialog: NuevaOrdenForm[] = modoMulti
    ? tabsOrden.map((t, i) => (i === tabActiva ? nuevaOrdenData : t))
    : [nuevaOrdenData];
  // El latido de las reservas lee los números vigentes desde este ref
  useEffect(() => {
    numerosActualesRef.current = ordenesDelDialog
      .filter((t) => t.nroDoc)
      .map((t) => `${t.serie}-${t.nroDoc}`);
  });

  const [formData, setFormData] = useState({
    numero: "25OT010034",
    descripcion:
      "RELLENO COMPACTADO/MANUAL - TORRE 1, CASA C., EST., CISTERNA, PORT",
    entidadCodigo: "C0003",
    entidadNombre: "BESCO S.A.C.",
    fechaRegistro: "21/01/2025",
    fechaPeriodo: new Date(),
    observacion: "",
    centroCosto: {
      codigo: "0801",
      nombre: "NUEVA INDEPENDENCIA -MOVIMIENTO DE TIERRAS",
    },
    moneda: "SOLES S/",
    tipoCambio: "3.700",
    venta: "603,968.74",
    compra: "422,778.12",
    margen: "181,190.62",
    porcentajeMargen: "30.00",
    compraTolerancia: ".00",
    ventaFact: "148,336.68",
    compraFact: "174,818.16",
    margenFact: ".00",
  });

  // Hook de debounce para optimizar cálculos
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const debounce = useCallback((fn: () => void, delay: number = 300) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(fn, delay);
  }, []);


  // Cargar camiones y órdenes al montar el componente
  useEffect(() => {
    loadCamiones();
    loadOrdenesCompra();
    loadOrdenesServicio();

    // Limpiar timer de debounce al desmontar
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // ── Reserva de números de orden ───────────────────────────────────────────
  // Al abrir el dialog de una orden NUEVA el servidor reserva un número para
  // este formulario (nadie más lo verá). Se renueva con un latido y se libera
  // al cerrar el dialog. En multifactura cada tab reserva su propio número.
  useEffect(() => {
    if (!isNuevaOrdenModalOpen) {
      // Al cerrar (por cualquier vía): liberar reservas y salir de multifactura
      const reserva = reservaRef.current;
      if (reserva) {
        reservaRef.current = null;
        numeracionOrdenApi.liberar(reserva.tipo, reserva.owner).catch(() => {});
      }
      return;
    }
    if (ordenEditandoId !== null || reservaRef.current) return;

    const reserva = { owner: generarClaveReserva(), tipo: tipoOrden };
    reservaRef.current = reserva;
    numeracionOrdenApi
      .reservar(reserva.tipo, reserva.owner)
      .then((n) => {
        if (reservaRef.current?.owner !== reserva.owner) {
          // El dialog se cerró mientras llegaba la respuesta: devolver el número
          numeracionOrdenApi.liberar(reserva.tipo, reserva.owner).catch(() => {});
          return;
        }
        setNuevaOrdenData((prev) => ({ ...prev, serie: n.serie, nroDoc: n.nroDoc }));
      })
      .catch((error) => {
        console.error("Error reservando número de orden:", error);
        if (reservaRef.current?.owner === reserva.owner) reservaRef.current = null;
        toast.error("Error al reservar el número de orden");
      });
  }, [isNuevaOrdenModalOpen, ordenEditandoId]);

  // Si se cierra la pestaña/navegador, liberar la reserva sin esperar al vencimiento
  useEffect(() => {
    const alSalir = () => {
      const reserva = reservaRef.current;
      if (reserva) numeracionOrdenApi.liberarAlSalir(reserva.tipo, reserva.owner);
    };
    window.addEventListener("pagehide", alSalir);
    return () => window.removeEventListener("pagehide", alSalir);
  }, []);

  // Cambia el número mostrado cuando el servidor tuvo que reasignarlo
  const aplicarCambiosNumero = useCallback((cambios: NumeroOrdenRenovado[]) => {
    const mapa = new Map(cambios.map((c) => [c.anterior, c]));
    const remap = (t: NuevaOrdenForm): NuevaOrdenForm => {
      const c = mapa.get(`${t.serie}-${t.nroDoc}`);
      return c ? { ...t, serie: c.serie, nroDoc: c.nroDoc } : t;
    };
    setNuevaOrdenData((prev) => remap(prev));
    setTabsOrden((prev) => prev.map(remap));
    toast.info("Se actualizó el número de orden", {
      description: cambios
        .map((c) => `${c.anterior} → ${c.numero_orden_completo}`)
        .join(", "),
    });
  }, []);

  // Latido cada 60 s: mantiene vigentes las reservas y recupera las perdidas
  useEffect(() => {
    if (!isNuevaOrdenModalOpen || ordenEditandoId !== null) return;
    const id = setInterval(async () => {
      const reserva = reservaRef.current;
      const numeros = numerosActualesRef.current;
      if (!reserva || numeros.length === 0) return;
      try {
        const res = await numeracionOrdenApi.renovar(reserva.tipo, reserva.owner, numeros);
        const cambios = res.filter((r) => r.cambiado);
        if (cambios.length > 0) aplicarCambiosNumero(cambios);
      } catch {
        // Sin red: se reintenta en el próximo latido (la reserva dura 3 min)
      }
    }, 60_000);
    return () => clearInterval(id);
  }, [isNuevaOrdenModalOpen, ordenEditandoId, aplicarCambiosNumero]);

  // Escuchar actualizaciones de órdenes de compra por WebSocket
  useWebSocket('ordenCompraUpdated', () => {
    console.log('📡 Orden de compra actualizada - Recargando lista...');
    loadOrdenesCompra();
  });

  // Escuchar actualizaciones de órdenes de servicio por WebSocket
  useWebSocket('ordenServicioUpdated', () => {
    console.log('📡 Orden de servicio actualizada - Recargando lista...');
    loadOrdenesServicio();
  });


  const centrosCostoMock = [
    { codigo: "0801", nombre: "NUEVA INDEPENDENCIA -MOVIMIENTO DE TIERRAS" },
    { codigo: "0802", nombre: "PROYECTO ALTO LIMA - ESTRUCTURAS" },
    { codigo: "0803", nombre: "VILLA EL SALVADOR - ACABADOS" },
  ];

  const centrosCostoList = [
    { cecoCod: "01", centroCosto: "01 - ADMINISTRACIÓN", selected: false },
    { cecoCod: "0101", centroCosto: "0101 - SOPORTE TÉCNICO", selected: false },
    { cecoCod: "0102", centroCosto: "0102 - ÚTILES DE OFICINA", selected: false },
    { cecoCod: "0103", centroCosto: "0103 - SERVICIOS COMUNICACIONES", selected: false },
  ];

  const [nuevoCentroCostoData, setNuevoCentroCostoData] = useState({
    codigo: "0202",
    nombre: "CENTRIOQ CONDOMINIO ECOAMIGABLE",
    año: "2025"
  });

  const ordenesTrabajos = [
    {
      proyNum: "25OT12C385",
      descripcion: "ABASTECIMIENTO DE COMBUSTIBLE",
      fecha: "01/12/2025",
      entCod: "C0002",
      razonSocial: "MAQUINARIAS AYALA S.A.C.",
      cecoCod: "060101",
      cecoNombre: "MC-001 PPNC",
      pptoVentas: "1.00",
      pptoCompras: "99",
      margen: "1.00",
      ventasVal: ".00",
      compraReal: ".00",
      margenFinal: ".00"
    },
    {
      proyNum: "25OT12C386",
      descripcion: "ABASTECIMIENTO DE COMBUSTIBLE",
      fecha: "01/12/2025",
      entCod: "C0002",
      razonSocial: "MAQUINARIAS AYALA S.A.C.",
      cecoCod: "060102",
      cecoNombre: "MC-002 PPNC",
      pptoVentas: "1.00",
      pptoCompras: "99",
      margen: "1.00",
      ventasVal: ".00",
      compraReal: ".00",
      margenFinal: ".00"
    },
    {
      proyNum: "25OT12C387",
      descripcion: "ABASTECIMIENTO DE COMBUSTIBLE",
      fecha: "01/12/2025",
      entCod: "C0002",
      razonSocial: "MAQUINARIAS AYALA S.A.C.",
      cecoCod: "060103",
      cecoNombre: "PE-003 RETRI",
      pptoVentas: "1.00",
      pptoCompras: "99",
      margen: "1.00",
      ventasVal: ".00",
      compraReal: ".00",
      margenFinal: ".00"
    },
    {
      proyNum: "25OT12C388",
      descripcion: "ABASTECIMIENTO DE COMBUSTIBLE",
      fecha: "01/12/2025",
      entCod: "C0002",
      razonSocial: "MAQUINARIAS AYALA S.A.C.",
      cecoCod: "060104",
      cecoNombre: "PE-003 RETRI",
      pptoVentas: "1.00",
      pptoCompras: "99",
      margen: "1.00",
      ventasVal: ".00",
      compraReal: ".00",
      margenFinal: ".00"
    },
    {
      proyNum: "25OT12C389",
      descripcion: "ABASTECIMIENTO DE COMBUSTIBLE",
      fecha: "01/12/2025",
      entCod: "C0002",
      razonSocial: "MAQUINARIAS AYALA S.A.C.",
      cecoCod: "060105",
      cecoNombre: "RE-004 SETRI",
      pptoVentas: "1.00",
      pptoCompras: "99",
      margen: "1.00",
      ventasVal: ".00",
      compraReal: ".00",
      margenFinal: ".00"
    }
  ];

  const handleInputChange = (
    field: string,
    value: string | Date | { codigo: string; nombre: string }
  ) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = () => {
    console.log("Datos del formulario:", formData);
    setIsModalOpen(false);
  };

  const handleCancel = () => {
    setFormData({
      numero: "25OT010034",
      descripcion:
        "RELLENO COMPACTADO/MANUAL - TORRE 1, CASA C., EST., CISTERNA, PORT",
      entidadCodigo: "C0003",
      entidadNombre: "BESCO S.A.C.",
      fechaRegistro: "21/01/2025",
      fechaPeriodo: new Date(),
      observacion: "",
      centroCosto: {
        codigo: "0801",
        nombre: "NUEVA INDEPENDENCIA -MOVIMIENTO DE TIERRAS",
      },
      moneda: "SOLES S/",
      tipoCambio: "3.700",
      venta: "603,968.74",
      compra: "422,778.12",
      margen: "181,190.62",
      porcentajeMargen: "30.00",
      compraTolerancia: ".00",
      ventaFact: "148,336.68",
      compraFact: "174,818.16",
      margenFact: ".00",
    });
    setIsModalOpen(false);
  };

  const selectCentroCosto = (centro: { codigo: string; nombre: string }) => {
    setFormData((prev) => ({ ...prev, centroCosto: centro }));
    setIsCentroCostoModalOpen(false);
  };

  const handleRowClick = (proyNum: string) => {
    setSelectedOrder(proyNum);
  };

  const handleSelectOrder = () => {
    if (selectedOrder) {
      const orden = ordenesTrabajos.find(o => o.proyNum === selectedOrder);
      if (orden) {
        // Actualizar formData con los datos de la orden seleccionada
        setFormData((prev) => ({ 
          ...prev, 
          numero: orden.proyNum,
          descripcion: orden.descripcion,
          centroCosto: {
            codigo: orden.cecoCod,
            nombre: orden.cecoNombre
          }
        }));
        setIsCentroCostoModalOpen(false);
        setSelectedOrder(null);
      }
    }
  };

  const handleNuevoCentroCostoInputChange = (field: string, value: string) => {
    setNuevoCentroCostoData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveNuevoCentroCosto = () => {
    console.log("Nuevo centro de costo:", nuevoCentroCostoData);
    setIsNuevoCentroCostoModalOpen(false);
  };

  const handleCancelNuevoCentroCosto = () => {
    setNuevoCentroCostoData({
      codigo: "0202",
      nombre: "CENTRIOQ CONDOMINIO ECOAMIGABLE",
      año: "2025"
    });
    setIsNuevoCentroCostoModalOpen(false);
  };

  // Función para cargar proveedores
  const fetchProveedores = async () => {
    try {
      const data = await proveedoresApi.getAll();
      setProveedores(data);
    } catch (error) {
      console.error("Error fetching proveedores:", error);
      setProveedores([]);
    }
  };

  // Función para cargar items
  const fetchItems = async () => {
    try {
      const data = await itemsApi.getAll();
      setItems(data);
    } catch (error) {
      console.error("Error fetching items:", error);
      setItems([]);
    }
  };

  // Función para buscar items
  const searchItems = async (query: string) => {
    setItemSearchQuery(query);
    if (query.trim() === "") {
      fetchItems();
      return;
    }
    try {
      const data = await itemsApi.search(query);
      setItems(data);
    } catch (error) {
      console.error("Error searching items:", error);
      setItems([]);
    }
  };

  // Funciones para cargar datos de Centro de Costos
  const loadCentrosProyecto = async () => {
    try {
      const data = await centroProyectoApi.getAll();
      setCentrosProyecto(data);
    } catch (error) {
      console.error("Error loading centros proyecto:", error);
      setCentrosProyecto([]);
    }
  };

  const loadFases = async () => {
    try {
      const data = await faseControlApi.getAll();
      setFases(data);
    } catch (error) {
      console.error("Error loading fases:", error);
      setFases([]);
    }
  };

  const loadRubros = async () => {
    try {
      const data = await rubroApi.getAll();
      setRubros(data);
    } catch (error) {
      console.error("Error loading rubros:", error);
      setRubros([]);
    }
  };

  const loadCamiones = async () => {
    try {
      const data = await camionesApi.getAll();
      setCamiones(data);
    } catch (error) {
      console.error("Error loading camiones:", error);
      setCamiones([]);
    }
  };

  const loadOrdenesCompra = async () => {
    try {
      const data = await ordenesCompraApi.getAll();
      setOrdenesCompra(data);
    } catch (error) {
      console.error("Error loading ordenes compra:", error);
      setOrdenesCompra([]);
    }
  };

  const loadOrdenesServicio = async () => {
    try {
      const data = await ordenesServicioApi.getAll();
      setOrdenesServicio(data);
    } catch (error) {
      console.error("Error loading ordenes servicio:", error);
      setOrdenesServicio([]);
    }
  };

  const filtrosListado = useCallback(() => ({
    anio: filtroAnio,
    fecha: fechaFiltro ? format(fechaFiltro, "yyyy-MM-dd") : undefined,
    placa: filtroPlaca !== "todos" ? filtroPlaca : undefined,
    chofer: filtroChofer !== "todos" ? filtroChofer : undefined,
    tipo: filtroTipo !== "todos" ? filtroTipo : undefined,
    condicion: filtroCondicion !== "todos" ? (filtroCondicion as "CREDITO" | "CONTADO") : undefined,
    agrupar: true, // este listado muestra cada multifactura como un solo grupo
  }), [filtroAnio, fechaFiltro, filtroPlaca, filtroChofer, filtroTipo, filtroCondicion]);

  const fetchListadoCompra = useCallback(async () => {
    try {
      const result = await searchApi.ordenesCompra(searchTerm, pageListadoCompra, PAGE_SIZE_ORDENES, filtrosListado());
      setListadoCompra(result.data);
      setTotalListadoCompra(result.total);
    } catch (error) {
      console.error("Error loading listado de ordenes de compra:", error);
    }
  }, [searchTerm, pageListadoCompra, filtrosListado]);

  const fetchListadoServicio = useCallback(async () => {
    try {
      const result = await searchApi.ordenesServicio(searchTerm, pageListadoServicio, PAGE_SIZE_ORDENES, filtrosListado());
      setListadoServicio(result.data);
      setTotalListadoServicio(result.total);
    } catch (error) {
      console.error("Error loading listado de ordenes de servicio:", error);
    }
  }, [searchTerm, pageListadoServicio, filtrosListado]);

  // Refresca el listado visible cada vez que se recarga la copia completa
  // (tras crear/editar/aprobar una orden, eventos de WebSocket, etc.)
  // Solo depende de ordenesCompra/ordenesServicio a propósito: no queremos
  // que esto dispare un fetch inmediato (sin debounce) al tipear en el buscador.
  useEffect(() => {
    fetchListadoCompra();
     
  }, [ordenesCompra]);
  useEffect(() => {
    fetchListadoServicio();
     
  }, [ordenesServicio]);

  // Búsqueda/filtros con debounce en el texto libre
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchListadoCompra();
      fetchListadoServicio();
    }, searchTerm ? 400 : 0);
    return () => clearTimeout(timer);
     
  }, [searchTerm, filtrosListado, pageListadoCompra, pageListadoServicio]);

  // Volver a página 1 cuando cambian búsqueda o filtros
  useEffect(() => {
    setPageListadoCompra(1);
    setPageListadoServicio(1);
     
  }, [searchTerm, filtroAnio, fechaFiltro, filtroPlaca, filtroChofer, filtroTipo, filtroCondicion]);

  // Funciones para centros de costo - Selects independientes (deprecado, se usará las nuevas)
  const loadCentrosCosto = async () => {
    try {
      const data = await centrosCostoApi.getAll();
      setCentrosCosto(data);
    } catch (error) {
      console.error("Error loading centros costo:", error);
      setCentrosCosto([]);
    }
  };

  const handleCentroCostoNivel1Change = (codigo: string) => {
    setNuevaOrdenData((prev) => ({
      ...prev,
      centroCostoNivel1Codigo: codigo,
    }));
  };

  const handleCentroCostoNivel2Change = (codigo: string) => {
    setNuevaOrdenData((prev) => ({
      ...prev,
      centroCostoNivel2Codigo: codigo,
    }));
  };

  const handleCentroCostoNivel3Change = (codigo: string) => {
    setNuevaOrdenData((prev) => ({
      ...prev,
      centroCostoNivel3Codigo: codigo,
    }));
  };

  // Handler para seleccionar camión
  const handleCamionSelect = (camion: CamionData) => {
    setNuevaOrdenData((prev) => ({
      ...prev,
      unidad: camion.placa,
      unidad_id: camion.id_camion,
    }));
  };

  // Handler para seleccionar camión por ítem (cuando el centro de costo está habilitado por ítem)
  const handleItemCamionSelect = useCallback((index: number, camion: CamionData) => {
    setNuevaOrdenData((prev) => {
      const updatedItems = [...prev.items];
      updatedItems[index] = {
        ...updatedItems[index],
        unidad: camion.placa,
        unidad_id: camion.id_camion,
      };
      return { ...prev, items: updatedItems };
    });
  }, []);

  // Handler para abrir modal de proveedores
  const handleOpenProveedoresModal = () => {
    setIsProveedoresModalOpen(true);
    fetchProveedores();
  };

  // Handler para seleccionar fila de proveedor
  const handleProveedorRowClick = (id: number) => {
    setSelectedProveedor(id);
  };

  // Handler para confirmar selección de proveedor
  const handleSelectProveedor = () => {
    if (selectedProveedor) {
      const proveedor = proveedores.find(p => p.id_proveedor === selectedProveedor);
      if (proveedor) {
        setNuevaOrdenData((prev) => ({
          ...prev,
          id_proveedor: proveedor.id_proveedor,
          nroCliente: proveedor.ruc || "",
          razonSocial: proveedor.nombre_proveedor || "",
          retencionProveedor: proveedor.retencion || "",
          aplicarRetencion: proveedor.retencion === "Si",
        }));
        // Recalcular totales si cambia la retención
        setTimeout(() => calcularTotales(nuevaOrdenData.items), 0);
        setIsProveedoresModalOpen(false);
        setSelectedProveedor(null);
        setProveedorSearchQuery("");
      }
    }
  };

  const handleCentroCostoRowClick = (cecoCod: string) => {
    setSelectedCentroCosto(cecoCod);
  };

  const handleSelectCentroCosto = () => {
    if (selectedCentroCosto) {
      const centro = centrosCostoList.find(c => c.cecoCod === selectedCentroCosto);
      if (centro) {
        // Actualizar formData principal
        setFormData((prev) => ({ 
          ...prev, 
          centroCosto: {
            codigo: centro.cecoCod,
            nombre: centro.centroCosto
          }
        }));
        
        // Actualizar también el estado del nuevo centro de costo
        setNuevoCentroCostoData((prev) => ({
          ...prev,
          codigo: centro.cecoCod,
          nombre: centro.centroCosto.split(' - ')[1] || centro.centroCosto
        }));
        
        setIsCentroCostoListModalOpen(false);
        setSelectedCentroCosto(null);
      }
    }
  };

  // Función para obtener el tipo de cambio de SUNAT
  const obtenerTipoCambio = async () => {
    try {
      const api = tipoOrden === "compra" ? ordenesCompraApi : ordenesServicioApi;
      const response = await api.getTipoCambio();
      if (response.success && response.tipo_cambio > 0) {
        setNuevaOrdenData((prev) => ({
          ...prev,
          tipoCambio: response.tipo_cambio,
        }));
        toast.success(`Tipo de cambio actualizado: S/. ${response.tipo_cambio.toFixed(3)}`);
      }
    } catch (error) {
      console.error("Error obteniendo tipo de cambio:", error);
      toast.error("No se pudo obtener el tipo de cambio de SUNAT");
    }
  };

  // Funciones para Nueva Orden (optimizada con useCallback)
  const handleNuevaOrdenInputChange = useCallback((
    field: string,
    value: string | Date | number | boolean | { porcentaje: number; monto: number; tipo_detraccion?: string }
  ) => {
    setNuevaOrdenData((prev) => {
      // Si se marca Almacén Central, limpiar los campos de centro de costo
      if (field === "almacenCentral" && value === true) {
        return {
          ...prev,
          [field]: value,
          centroCostoNivel1Codigo: "",
          centroCostoNivel2Codigo: "",
          centroCostoNivel3Codigo: "",
          items: prev.items.map((item) => ({ ...item, centro_costo: "" })),
        };
      }
      return { ...prev, [field]: value };
    });

    // Si cambia a moneda DOLARES, obtener el tipo de cambio automáticamente
    if (field === "moneda" && value === "DOLARES") {
      obtenerTipoCambio();
    }
  }, []);

  // Función optimizada para calcular totales (memoizada) - DEBE estar antes de handleItemChange
  const calcularTotales = useCallback((
    items: Array<{ subtotal: number }>,
    nuevoPorcentajeRetencion?: number,
    nuevoPorcentajeDetraccion?: number
  ) => {
    const subtotalCalculado = items.reduce((acc, item) => acc + (item.subtotal || 0), 0);
    const igvCalculado = subtotalCalculado * (nuevaOrdenData.igvPorcentaje / 100);
    const totalCalculado = subtotalCalculado + igvCalculado;

    // Calcular retención
    const porcentajeRetencionAUsar = nuevoPorcentajeRetencion !== undefined
      ? nuevoPorcentajeRetencion
      : nuevaOrdenData.retencion.porcentaje;
    const retencionMonto = nuevaOrdenData.aplicarRetencion
      ? totalCalculado * (porcentajeRetencionAUsar / 100)
      : 0;

    // Calcular detracción
    const porcentajeDetraccionAUsar = nuevoPorcentajeDetraccion !== undefined
      ? nuevoPorcentajeDetraccion
      : nuevaOrdenData.detraccion.porcentaje;
    const detraccionMonto = nuevaOrdenData.aplicarDetraccion
      ? totalCalculado * (porcentajeDetraccionAUsar / 100)
      : 0;

    // Neto a pagar resta tanto retención como detracción
    const netoAPagarCalculado = totalCalculado - retencionMonto - detraccionMonto;

    setNuevaOrdenData((prev) => ({
      ...prev,
      subtotal: subtotalCalculado,
      igv: igvCalculado,
      total: totalCalculado,
      retencion: {
        ...prev.retencion,
        monto: retencionMonto,
      },
      detraccion: {
        ...prev.detraccion,
        monto: detraccionMonto,
      },
      netoAPagar: netoAPagarCalculado,
    }));
  }, [
    nuevaOrdenData.igvPorcentaje,
    nuevaOrdenData.aplicarRetencion,
    nuevaOrdenData.retencion.porcentaje,
    nuevaOrdenData.aplicarDetraccion,
    nuevaOrdenData.detraccion.porcentaje
  ]);

  // Optimizado con debouncing para evitar cálculos excesivos
  const handleItemChange = useCallback((
    index: number,
    field: string,
    value: string | number | null
  ) => {
    const updatedItems = [...nuevaOrdenData.items];
    updatedItems[index] = { ...updatedItems[index], [field]: value };

    // Si cambia la cantidad, recalcular subtotal basado en precio unitario
    // (deshabilitado: el subtotal solo se actualiza al presionar el botón →)
    // if (field === "cantidad_solicitada") {
    //   const cantidad = Number(value);
    //   const precio = Number(updatedItems[index].precio_unitario);
    //   updatedItems[index].subtotal = cantidad * precio;
    // }

    // Si cambia el subtotal, recalcular precio unitario basado en cantidad
    if (field === "subtotal") {
      const subtotal = Number(value);
      const cantidad = Number(updatedItems[index].cantidad_solicitada);
      if (cantidad > 0) {
        updatedItems[index].precio_unitario = subtotal / cantidad;
      }
    }

    // Actualizar estado inmediatamente para UI responsiva
    setNuevaOrdenData((prev) => ({ ...prev, items: updatedItems }));

    // Calcular totales con debounce (solo después de que el usuario deje de escribir)
    debounce(() => calcularTotales(updatedItems), 300);
  }, [nuevaOrdenData.items, debounce, calcularTotales]);

  // Handler para abrir modal de items
  const handleOpenItemsModal = () => {
    setIsItemsModalOpen(true);
    fetchItems();
  };

  // Handler para seleccionar fila de item
  const handleItemRowClick = (codigo: string) => {
    setSelectedItem(codigo);
  };

  // Handler para confirmar selección de item
  const handleSelectItem = () => {
    if (selectedItem) {
      const item = items.find((i) => i.codigo === selectedItem);
      if (item) {
        const newItem = {
          codigo_item: item.codigo,
          descripcion_item: item.descripcion,
          cantidad_solicitada: 1,
          unidadMed: item.u_m || "UNIDAD",
          precio_unitario: Number(item.precio_unitario) || 0,
          subtotal: Number(item.precio_unitario) || 0,
          centro_costo: "",
          prorrateo: null,
          unidad: "",
          unidad_id: 0,
        };

        // Si estamos reemplazando un item existente
        if (replacingItemIndex !== null) {
          const updatedItems = [...nuevaOrdenData.items];
          updatedItems[replacingItemIndex] = newItem;
          setNuevaOrdenData((prev) => ({
            ...prev,
            items: updatedItems,
          }));
          calcularTotales(updatedItems);
          setReplacingItemIndex(null); // Resetear índice de reemplazo
        } else {
          // Si estamos agregando un nuevo item
          setNuevaOrdenData((prev) => ({
            ...prev,
            items: [...prev.items, newItem],
          }));
          calcularTotales([...nuevaOrdenData.items, newItem]);
        }

        setIsItemsModalOpen(false);
        setSelectedItem(null);
      }
    }
  };

  const addItem = () => {
    handleOpenItemsModal();
  };

  const removeItem = (index: number) => {
    const updatedItems = nuevaOrdenData.items.filter((_, i) => i !== index);
    setNuevaOrdenData((prev) => ({ ...prev, items: updatedItems }));
    calcularTotales(updatedItems);
  };

  const replaceItem = (index: number) => {
    setReplacingItemIndex(index);
    handleOpenItemsModal();
  };

  // ── Multifactura: acciones sobre las tabs ───────────────────────────────────
  // Las acciones leen los refs (no el estado del render) porque hay un viaje al
  // servidor de por medio y el usuario puede seguir escribiendo mientras tanto.
  const nombreTab = (t: NuevaOrdenForm) => `${t.serie}-${t.nroDoc || "…"}`;
  const tieneDatos = (t: NuevaOrdenForm) => t.id_proveedor > 0 || t.items.length > 0;

  // Copia de todas las tabs con la activa tomada del formulario vivo
  const tabsConActiva = () =>
    tabsOrdenRef.current.map((t, i) =>
      i === tabActivaRef.current ? nuevaOrdenDataRef.current : t
    );

  const cambiarTab = (indice: number) => {
    const tabs = tabsConActiva();
    if (indice === tabActivaRef.current || indice < 0 || indice >= tabs.length) return;
    setTabsOrden(tabs);
    setTabActiva(indice);
    setNuevaOrdenData(tabs[indice]);
  };

  // Reserva un número nuevo en el servidor y devuelve un formulario vacío con él
  const crearTabNueva = async (): Promise<NuevaOrdenForm | null> => {
    const reserva = reservaRef.current;
    if (!reserva) return null;
    try {
      const n = await numeracionOrdenApi.reservar(reserva.tipo, reserva.owner);
      return { ...ordenVacia(), serie: n.serie, nroDoc: n.nroDoc };
    } catch (error) {
      console.error("Error reservando número para la nueva tab:", error);
      toast.error("No se pudo reservar un número para la nueva orden");
      return null;
    }
  };

  const agregarTab = async () => {
    if (cambiandoModoMulti || tabsOrdenRef.current.length >= 20) return;
    setCambiandoModoMulti(true);
    const nueva = await crearTabNueva();
    setCambiandoModoMulti(false);
    if (!nueva) return;
    const tabs = tabsConActiva();
    setTabsOrden([...tabs, nueva]);
    setTabActiva(tabs.length);
    setNuevaOrdenData(nueva);
  };

  const quitarTab = (indice: number) => {
    const tabs = tabsConActiva();
    if (tabs.length <= 2) return; // mínimo 2; para una sola orden se apaga Multifactura
    const quitada = tabs[indice];
    if (
      tieneDatos(quitada) &&
      !window.confirm(`La orden ${nombreTab(quitada)} tiene datos. ¿Descartarla?`)
    ) {
      return;
    }
    const reserva = reservaRef.current;
    if (reserva && quitada.nroDoc) {
      numeracionOrdenApi
        .liberar(reserva.tipo, reserva.owner, [nombreTab(quitada)])
        .catch(() => {});
    }
    const restantes = tabs.filter((_, i) => i !== indice);
    const activa = tabActivaRef.current;
    const nuevaActiva =
      indice === activa ? Math.max(0, indice - 1) : indice < activa ? activa - 1 : activa;
    setTabsOrden(restantes);
    setTabActiva(nuevaActiva);
    setNuevaOrdenData(restantes[nuevaActiva]);
  };

  const toggleMultifactura = async (activar: boolean) => {
    if (cambiandoModoMulti || ordenEditandoId !== null) return;
    if (activar) {
      // La orden actual pasa a ser la tab 1 (conserva su número) y la tab 2
      // reserva el siguiente número libre
      setCambiandoModoMulti(true);
      const nueva = await crearTabNueva();
      setCambiandoModoMulti(false);
      if (!nueva) return;
      setTabsOrden([nuevaOrdenDataRef.current, nueva]);
      setTabActiva(0);
      setModoMulti(true);
      return;
    }
    // Volver a una sola orden: se queda la tab activa y se descartan las demás
    const tabs = tabsConActiva();
    const otras = tabs.filter((_, i) => i !== tabActivaRef.current);
    if (
      otras.some(tieneDatos) &&
      !window.confirm(`Se descartarán ${otras.length} orden(es) de la multifactura. ¿Continuar?`)
    ) {
      return;
    }
    const reserva = reservaRef.current;
    if (reserva && otras.length > 0) {
      numeracionOrdenApi
        .liberar(reserva.tipo, reserva.owner, otras.map(nombreTab))
        .catch(() => {});
    }
    setModoMulti(false);
    setTabsOrden([]);
    setTabActiva(0);
  };

  // Suma de totales de todas las órdenes del dialog, separada por moneda
  const sumaTotalesPorMoneda = ordenesDelDialog.reduce<Record<string, number>>(
    (acc, t) => {
      acc[t.moneda] = (acc[t.moneda] || 0) + (t.total || 0);
      return acc;
    },
    {}
  );

  // Valida un formulario de orden; devuelve el mensaje de error o null si está bien
  const validarOrdenForm = (data: NuevaOrdenForm): string | null => {
    if (!data.id_proveedor) return "Debe seleccionar un proveedor";
    if (!data.serie || !data.nroDoc) return "Debe ingresar la serie y número de documento";
    if (data.items.length === 0) return "Debe agregar al menos un item a la orden";
    if (!data.almacenCentral) {
      const itemSinCentroCosto = data.items.some(
        (item) => !item.centro_costo || !item.centro_costo.trim()
      );
      if (itemSinCentroCosto) return "Debe ingresar el centro de costo en todos los items";
    }
    return null;
  };

  // Valida campos (de todas las tabs) y abre el diálogo de confirmación de identidad
  const handleNuevaOrdenSave = () => {
    const ordenes = modoMulti ? tabsConActiva() : [nuevaOrdenData];
    for (let i = 0; i < ordenes.length; i++) {
      const error = validarOrdenForm(ordenes[i]);
      if (error) {
        if (modoMulti) {
          cambiarTab(i);
          toast.error(`Orden ${nombreTab(ordenes[i])}: ${error}`);
        } else {
          toast.error(error);
        }
        return;
      }
    }
    if (isSavingOrden) return;

    setIsLoginConfirmOpen(true);
  };

  // Arma el payload del backend a partir del formulario de una orden
  const construirOrdenParaEnviar = (
    data: NuevaOrdenForm,
    usuarioAuth: { id: number }
  ) => ({
    id_proveedor: data.id_proveedor,
    numero_orden: `${data.serie}-${data.nroDoc}`,
    fecha_orden: format(data.fechaEmision, "yyyy-MM-dd"),
    moneda: data.moneda,
    fecha_registro: data.fechaServicio.toISOString(),
    estado: data.estado || "PENDIENTE",
    centro_costo_nivel1: data.centroCostoNivel1Codigo,
    centro_costo_nivel2: data.centroCostoNivel2Codigo,
    centro_costo_nivel3: data.centroCostoNivel3Codigo,
    unidad_id: data.unidad_id > 0 ? data.unidad_id : null,
    retencion: data.aplicarRetencion ? "SI" : "NO",
    porcentaje_valor_retencion: data.retencion.porcentaje.toString(),
    valor_retencion: data.retencion.monto,
    detraccion: data.aplicarDetraccion ? "SI" : "NO",
    porcentaje_valor_detraccion: data.detraccion.porcentaje.toString(),
    tipo_detraccion: data.detraccion.tipo_detraccion,
    valor_detraccion: data.detraccion.monto,
    almacen_central: data.almacenCentral ? "SI" : "NO",
    condicion: data.condicion,
    has_anticipo: data.anticipo ? 1 : 0,
    tiene_anticipo: data.anticipo ? "SI" : "NO",
    tipo_comprobante: data.tipoComprobante,
    items: data.items.map((item) => ({
      codigo_item: item.codigo_item,
      descripcion_item: item.descripcion_item,
      cantidad_solicitada: item.cantidad_solicitada,
      precio_unitario: item.precio_unitario,
      subtotal: item.subtotal,
      centro_costo: item.centro_costo || undefined,
      prorrateo: item.prorrateo ?? undefined,
      unidad_id: item.unidad_id > 0 ? item.unidad_id : undefined,
    })),
    subtotal: data.subtotal,
    igv: data.igv,
    total: data.total,
    observaciones: data.observacion,
    registrado_por: usuarioAuth.id,
  });

  // Ejecuta el guardado real después de que el usuario se autentique
  const executeOrdenSave = async (usuarioAuth: { id: number; nombre: string; rol: string }) => {
    setIsSavingOrden(true);

    try {
      const numero_orden = `${nuevaOrdenData.serie}-${nuevaOrdenData.nroDoc}`;
      const esEdicion = ordenEditandoId !== null;

      // Validar duplicados (solo al editar: en una orden nueva el número lo
      // reserva y valida el servidor)
      if (esEdicion) {
        const ordenesExistentes = tipoOrden === "compra" ? ordenesCompra : ordenesServicio;
        const ordenDuplicada = ordenesExistentes.find(
          (orden) => orden.numero_orden === numero_orden
        );
        if (ordenDuplicada) {
          const idOrdenDuplicada = tipoOrden === "compra"
            ? (ordenDuplicada as OrdenCompraData).id_orden_compra
            : (ordenDuplicada as OrdenServicioData).id_orden_servicio;
          const esLaMismaOrden = Number(idOrdenDuplicada) === Number(ordenEditandoId);
          if (!esLaMismaOrden) {
            toast.error("Este número de orden ya existe", {
              description: `El número ${numero_orden} ya está registrado en el sistema. Por favor, use otro número.`,
            });
            return;
          }
        }
      }

      const api = tipoOrden === "compra" ? ordenesCompraApi : ordenesServicioApi;
      const tipoTexto = tipoOrden === "compra" ? "compra" : "servicio";
      const reservaOwner = reservaRef.current?.owner;

      // ── Multifactura: varias órdenes en un solo guardado (todo o nada) ──
      if (modoMulti && !esEdicion && reservaOwner) {
        const ordenesParaEnviar = tabsConActiva().map((t) =>
          construirOrdenParaEnviar(t, usuarioAuth)
        );
        console.log("Datos multifactura para enviar al backend:", ordenesParaEnviar);

        toast.loading(`Creando ${ordenesParaEnviar.length} órdenes de ${tipoTexto}...`);
        const resultado = await api.createBatch(ordenesParaEnviar, reservaOwner);
        toast.dismiss();
        console.log("Respuesta del servidor (multifactura):", resultado);

        toast.success(`${resultado.ordenes.length} órdenes de ${tipoTexto} creadas exitosamente`, {
          description: `Números: ${resultado.ordenes.map((o) => o.numero_orden).join(", ")} — Registrado por: ${usuarioAuth.nombre}`,
        });
        const reasignadas = resultado.ordenes.filter((o) => o.numero_reasignado);
        if (reasignadas.length > 0) {
          toast.info("Algunos números cambiaron al guardar", {
            description: reasignadas
              .map((o) => `${o.numero_solicitado} → ${o.numero_orden}`)
              .join(", "),
            duration: 10000,
          });
        }

        loadOrdenesCompra();
        loadOrdenesServicio();
        setIsNuevaOrdenModalOpen(false);
        handleNuevaOrdenCancel();
        return;
      }

      const ordenParaEnviar = {
        ...construirOrdenParaEnviar(nuevaOrdenData, usuarioAuth),
        ...(!esEdicion && reservaOwner ? { reserva_owner: reservaOwner } : {}),
      };

      console.log("Datos para enviar al backend:", ordenParaEnviar);

      toast.loading(`${esEdicion ? 'Actualizando' : 'Creando'} orden de ${tipoTexto}...`);

      const result = esEdicion
        ? await api.update(ordenEditandoId, ordenParaEnviar)
        : await api.create(ordenParaEnviar);

      toast.dismiss();
      console.log("Respuesta del servidor:", result);

      // El servidor puede haber reasignado el número (si ya no era válido)
      const numeroFinal = (!esEdicion && result?.numero_orden) || numero_orden;
      toast.success(`Orden de ${tipoTexto} ${esEdicion ? 'actualizada' : 'creada'} exitosamente`, {
        description: `Número de orden: ${numeroFinal} — Registrado por: ${usuarioAuth.nombre}`,
      });
      if (numeroFinal !== numero_orden) {
        toast.info("El número de la orden cambió al guardar", {
          description: `${numero_orden} → ${numeroFinal}`,
          duration: 10000,
        });
      }

      loadOrdenesCompra();
      loadOrdenesServicio();
      setIsNuevaOrdenModalOpen(false);
      handleNuevaOrdenCancel();
    } catch (error) {
      const tipoTexto = tipoOrden === "compra" ? "compra" : "servicio";
      const esEdicion = ordenEditandoId !== null;
      console.error(`Error al ${esEdicion ? 'actualizar' : 'guardar'} orden de ${tipoTexto}:`, error);
      toast.dismiss();

      let errorMessage = "Error desconocido";
      if (error && typeof error === 'object') {
        // @ts-expect-error - Acceder a la respuesta de error de Axios
        const responseData = error.response?.data;
        if (responseData) {
          console.error("Detalle del error del servidor:", JSON.stringify(responseData, null, 2));
          if (responseData.errors?.length > 0) {
            errorMessage = responseData.errors.map((e: { path: string; message: string }) => `${e.path}: ${e.message}`).join(", ");
          } else if (responseData.message) {
            errorMessage = responseData.message;
          }
        } else if (error instanceof Error) {
          errorMessage = error.message;
        }
      }

      toast.error(`Error al ${esEdicion ? 'actualizar' : 'crear'} la orden de ${tipoTexto}`, {
        description: errorMessage,
        duration: 7000,
      });
    } finally {
      setIsSavingOrden(false);
    }
  };

  // ── Borradores (IndexedDB): formularios a medio llenar ──────────────────────
  // El dialog sigue siendo uno solo; cada borrador es una copia de su estado.
  // Cerrar con la X lo deja como burbuja abajo a la derecha; "Cancelar" lo
  // descarta; guardar la orden lo elimina.
  useHidratarBorradores();
  const guardarBorrador = useBorradoresStore((s) => s.guardar);
  const eliminarBorrador = useBorradoresStore((s) => s.eliminar);
  const [borradorActivoId, setBorradorActivoId] = useState<string | null>(null);
  const borradorActivoIdRef = useRef<string | null>(null);
  const baselineEdicionRef = useRef<string | null>(null);
  const modalAbiertoRef = useRef(false);
  const tipoOrdenRef = useRef(tipoOrden);
  const ordenEditandoIdRef = useRef(ordenEditandoId);
  const modoMultiRef = useRef(modoMulti);
  useEffect(() => {
    modalAbiertoRef.current = isNuevaOrdenModalOpen;
    tipoOrdenRef.current = tipoOrden;
    ordenEditandoIdRef.current = ordenEditandoId;
    modoMultiRef.current = modoMulti;
  });

  // Al editar, recordar cómo se cargó la orden para detectar cambios reales
  useEffect(() => {
    if (isNuevaOrdenModalOpen && ordenEditandoId !== null && !borradorActivoIdRef.current) {
      baselineEdicionRef.current = JSON.stringify(nuevaOrdenDataRef.current);
    }
  }, [isNuevaOrdenModalOpen, ordenEditandoId]);

  const hayCambiosSinGuardar = () => {
    if (ordenEditandoIdRef.current !== null) {
      return JSON.stringify(nuevaOrdenDataRef.current) !== baselineEdicionRef.current;
    }
    const forms = modoMultiRef.current ? tabsConActiva() : [nuevaOrdenDataRef.current];
    return forms.some(formTieneDatos);
  };

  const quitarBorradorActivo = () => {
    const id = borradorActivoIdRef.current;
    if (id) eliminarBorrador(id);
    borradorActivoIdRef.current = null;
    setBorradorActivoId(null);
  };

  // Copia el estado vivo del dialog al borrador (lo crea la primera vez)
  const sincronizarBorrador = () => {
    if (!modalAbiertoRef.current) return;
    if (!hayCambiosSinGuardar()) {
      quitarBorradorActivo();
      return;
    }
    let id = borradorActivoIdRef.current;
    if (!id) {
      id = generarClaveReserva();
      borradorActivoIdRef.current = id;
      setBorradorActivoId(id);
    }
    const esEdicion = ordenEditandoIdRef.current !== null;
    const multi = modoMultiRef.current;
    const tabs = multi ? tabsConActiva() : [];
    const form = nuevaOrdenDataRef.current;
    const datos: DatosBorradorOrden = {
      tipoOrden: tipoOrdenRef.current,
      ordenEditandoId: ordenEditandoIdRef.current,
      form,
      modoMulti: multi,
      tabsOrden: tabs,
      tabActiva: tabActivaRef.current,
      baseline: baselineEdicionRef.current,
    };
    guardarBorrador({
      id,
      ambito: AMBITO_BORRADORES,
      titulo: `${esEdicion ? "Editar" : "Nueva"} ${tipoOrdenRef.current === "compra" ? "OC" : "OS"}${
        esEdicion ? ` ${form.serie}-${form.nroDoc}` : ""
      }`,
      subtitulo: multi ? `Multifactura · ${tabs.length} órdenes` : form.razonSocial || undefined,
      datos,
      actualizado: Date.now(),
    });
  };
  const sincronizarBorradorRef = useRef(sincronizarBorrador);
  useEffect(() => {
    sincronizarBorradorRef.current = sincronizarBorrador;
  });

  // Autoguardado (con espera corta para no escribir en cada tecla)
  useEffect(() => {
    if (!isNuevaOrdenModalOpen) return;
    const t = setTimeout(() => sincronizarBorradorRef.current(), 600);
    return () => clearTimeout(t);
  });

  // Si se cierra o se oculta la pestaña, guardar sin esperar al autoguardado
  useEffect(() => {
    const guardar = () => sincronizarBorradorRef.current();
    const alCambiarVisibilidad = () => {
      if (document.visibilityState === "hidden") guardar();
    };
    window.addEventListener("pagehide", guardar);
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => {
      window.removeEventListener("pagehide", guardar);
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
  }, []);

  const abrirBorrador = async (id: string) => {
    const b = useBorradoresStore.getState().borradores[id];
    if (!b || isNuevaOrdenModalOpen) return;
    const d = b.datos as DatosBorradorOrden;
    borradorActivoIdRef.current = id;
    setBorradorActivoId(id);
    baselineEdicionRef.current = d.baseline;
    setTipoOrden(d.tipoOrden);
    setOrdenEditandoId(d.ordenEditandoId);
    setNuevaOrdenData(d.form);
    setModoMulti(d.modoMulti);
    setTabsOrden(d.tabsOrden);
    setTabActiva(d.tabActiva);

    // Los números de una orden nueva se liberaron al minimizar: se vuelven a
    // reservar con un propietario nuevo (el servidor devuelve el mismo número o,
    // si ya lo tomaron, uno nuevo)
    let numeros: string[] = [];
    if (d.ordenEditandoId === null) {
      const formularios = d.modoMulti
        ? d.tabsOrden.map((t, i) => (i === d.tabActiva ? d.form : t))
        : [d.form];
      numeros = formularios.filter((t) => t.nroDoc).map((t) => `${t.serie}-${t.nroDoc}`);
      if (numeros.length > 0) {
        reservaRef.current = { owner: generarClaveReserva(), tipo: d.tipoOrden };
      }
    }
    setIsNuevaOrdenModalOpen(true);

    const reserva = reservaRef.current;
    if (reserva && numeros.length > 0) {
      try {
        const res = await numeracionOrdenApi.renovar(reserva.tipo, reserva.owner, numeros);
        const cambios = res.filter((r) => r.cambiado);
        if (cambios.length > 0) aplicarCambiosNumero(cambios);
      } catch {
        // Sin red: el latido de 60 s lo reintenta
      }
    }
  };

  const descartarBorrador = (id: string) => {
    if (!window.confirm("¿Descartar este borrador? Se perderán los datos ingresados.")) return;
    eliminarBorrador(id);
  };

  const limpiarFormularioOrden = () => {
    borradorActivoIdRef.current = null;
    setBorradorActivoId(null);
    setNuevaOrdenData(ordenVacia());
    setModoMulti(false);
    setTabsOrden([]);
    setTabActiva(0);
    setOrdenEditandoId(null);
  };

  const handleNuevaOrdenCancel = () => {
    quitarBorradorActivo();
    limpiarFormularioOrden();
    setIsNuevaOrdenModalOpen(false);
    setIsSavingOrden(false); // Resetear el estado de guardando al cancelar
  };

  // Función para editar una orden de compra
  const handleEditOrdenCompra = async (orden: OrdenCompraData) => {
    try {
      // Extraer serie y número del documento
      const [serie, nroDoc] = orden.numero_orden.split("-");

      // Cargar datos de centros de costo ANTES de setear el formulario
      await Promise.all([
        loadCentrosProyecto(),
        loadFases(),
        loadRubros(),
      ]);

      // Buscar la placa del camión si existe unidad_id
      const camionSeleccionado = camiones.find(c => c.id_camion === orden.unidad_id);

      // Cargar los datos en el formulario
      setNuevaOrdenData({
        id_proveedor: orden.id_proveedor,
        nroCliente: orden.ruc_proveedor || "",
        razonSocial: orden.nombre_proveedor || "",
        retencionProveedor: orden.retencion || "",
        almacenCentral: orden.almacen_central === "SI",
        condicion: orden.condicion || CONDICION_CONTADO,
        anticipo: orden.tiene_anticipo === "SI" || orden.tiene_anticipo === 1,
        tipoComprobante: orden.tipo_comprobante === "RH" ? "RH" : "FACTURA",
        serie: serie || "0001",
        nroDoc: nroDoc || "",
        fechaEmision: parseDateSafe(orden.fecha_orden),
        moneda: orden.moneda,
        tipoCambio: Number(orden.tipo_cambio) || 0,
        fechaServicio: parseDateSafe(orden.fecha_registro),
        estado: orden.estado,
        centroCostoNivel1Codigo: orden.centro_costo_nivel1 || "",
        centroCostoNivel2Codigo: orden.centro_costo_nivel2 || "",
        centroCostoNivel3Codigo: orden.centro_costo_nivel3 || "",
        unidad: camionSeleccionado?.placa || "",
        unidad_id: orden.unidad_id || 0,
        igvPorcentaje: 18, // Calcular desde IGV y subtotal si es necesario
        aplicarRetencion: orden.retencion === "SI",
        retencion: {
          porcentaje: orden.porcentaje_valor_retencion ? Number(orden.porcentaje_valor_retencion) : 3,
          monto: Number(orden.valor_retencion) || 0,
        },
        aplicarDetraccion: orden.detraccion === "SI",
        detraccion: {
          porcentaje: orden.porcentaje_valor_detraccion ? Number(orden.porcentaje_valor_detraccion) : 3,
          monto: Number(orden.valor_detraccion) || 0,
          tipo_detraccion: orden.tipo_detraccion || "",
        },
        items: (orden.items || []).map(item => ({
          codigo_item: item.codigo_item,
          descripcion_item: item.descripcion_item,
          cantidad_solicitada: Number(item.cantidad_solicitada) || 0,
          unidadMed: "UNIDAD",
          precio_unitario: Number(item.precio_unitario) || 0,
          subtotal: Number(item.subtotal) || 0,
          centro_costo: item.centro_costo || "",
          prorrateo: item.prorrateo != null ? Number(item.prorrateo) : null,
          unidad: item.placa_vehiculo || "",
          unidad_id: item.id_camion || 0,
        })),
        subtotal: Number(orden.subtotal) || 0,
        igv: Number(orden.igv) || 0,
        total: Number(orden.total) || 0,
        netoAPagar: Number(orden.total) || 0,
        observacion: orden.observaciones || "",
      });

      // Cargar datos del proveedor si es necesario
      if (orden.id_proveedor) {
        await fetchProveedores();
      }

      setOrdenEditandoId(orden.id_orden_compra || null);
      setTipoOrden("compra");
      setIsNuevaOrdenModalOpen(true);
    } catch (error) {
      console.error("Error al cargar datos de la orden de compra:", error);
      toast.error("Error al cargar los datos de la orden");
    }
  };

  // Función para editar una orden de servicio
  const handleEditOrdenServicio = async (orden: OrdenServicioData) => {
    try {
      // Extraer serie y número del documento
      const [serie, nroDoc] = orden.numero_orden.split("-");

      // Cargar datos de centros de costo ANTES de setear el formulario
      await Promise.all([
        loadCentrosProyecto(),
        loadFases(),
        loadRubros(),
      ]);

      // Buscar la placa del camión si existe unidad_id
      const camionSeleccionado = camiones.find(c => c.id_camion === orden.unidad_id);

      // Cargar los datos en el formulario
      setNuevaOrdenData({
        id_proveedor: orden.id_proveedor,
        nroCliente: orden.ruc_proveedor || "",
        razonSocial: orden.nombre_proveedor || "",
        retencionProveedor: orden.detraccion || "",
        almacenCentral: orden.almacen_central === "SI",
        condicion: orden.condicion || CONDICION_CONTADO,
        anticipo: orden.tiene_anticipo === "SI" || orden.tiene_anticipo === 1,
        tipoComprobante: orden.tipo_comprobante === "RH" ? "RH" : "FACTURA",
        serie: serie || "0001",
        nroDoc: nroDoc || "",
        fechaEmision: parseDateSafe(orden.fecha_orden),
        moneda: orden.moneda,
        tipoCambio: Number(orden.tipo_cambio) || 0,
        fechaServicio: parseDateSafe(orden.fecha_registro),
        estado: orden.estado,
        centroCostoNivel1Codigo: orden.centro_costo_nivel1 || "",
        centroCostoNivel2Codigo: orden.centro_costo_nivel2 || "",
        centroCostoNivel3Codigo: orden.centro_costo_nivel3 || "",
        unidad: camionSeleccionado?.placa || "",
        unidad_id: orden.unidad_id || 0,
        igvPorcentaje: 18,
        aplicarRetencion: orden.retencion === "SI",
        retencion: {
          porcentaje: orden.porcentaje_valor_retencion ? Number(orden.porcentaje_valor_retencion) : 3,
          monto: Number(orden.valor_retencion) || 0,
        },
        aplicarDetraccion: orden.detraccion === "SI",
        detraccion: {
          porcentaje: orden.porcentaje_valor_detraccion ? Number(orden.porcentaje_valor_detraccion) : 3,
          monto: Number(orden.valor_detraccion) || 0,
          tipo_detraccion: orden.tipo_detraccion || "",
        },
        items: (orden.items || []).map(item => ({
          codigo_item: item.codigo_item,
          descripcion_item: item.descripcion_item,
          cantidad_solicitada: Number(item.cantidad_solicitada) || 0,
          unidadMed: "UNIDAD",
          precio_unitario: Number(item.precio_unitario) || 0,
          subtotal: Number(item.subtotal) || 0,
          centro_costo: item.centro_costo || "",
          prorrateo: item.prorrateo != null ? Number(item.prorrateo) : null,
          unidad: item.placa_vehiculo || "",
          unidad_id: item.id_camion || 0,
        })),
        subtotal: Number(orden.subtotal) || 0,
        igv: Number(orden.igv) || 0,
        total: Number(orden.total) || 0,
        netoAPagar: Number(orden.total) || 0,
        observacion: orden.observaciones || "",
      });

      if (orden.id_proveedor) {
        await fetchProveedores();
      }

      setOrdenEditandoId(orden.id_orden_servicio || null);
      setTipoOrden("servicio");
      setIsNuevaOrdenModalOpen(true);
    } catch (error) {
      console.error("Error al cargar datos de la orden de servicio:", error);
      toast.error("Error al cargar los datos de la orden");
    }
  };

  // Función para eliminar orden de compra
  const handleDeleteOrdenCompra = async (id: number) => {
    if (!confirm("¿Está seguro de que desea eliminar esta orden de compra?")) {
      return;
    }

    try {
      toast.loading("Eliminando orden de compra...");
      await ordenesCompraApi.delete(id);
      toast.dismiss();
      toast.success("Orden de compra eliminada exitosamente");
      loadOrdenesCompra();
    } catch (error) {
      console.error("Error al eliminar orden de compra:", error);
      toast.dismiss();
      toast.error("Error al eliminar la orden de compra", {
        description: error instanceof Error ? error.message : "Error desconocido",
      });
    }
  };

  // Función para eliminar orden de servicio
  const handleDeleteOrdenServicio = async (id: number) => {
    if (!confirm("¿Está seguro de que desea eliminar esta orden de servicio?")) {
      return;
    }

    try {
      toast.loading("Eliminando orden de servicio...");
      await ordenesServicioApi.delete(id);
      toast.dismiss();
      toast.success("Orden de servicio eliminada exitosamente");
      loadOrdenesServicio();
    } catch (error) {
      console.error("Error al eliminar orden de servicio:", error);
      toast.dismiss();
      toast.error("Error al eliminar la orden de servicio", {
        description: error instanceof Error ? error.message : "Error desconocido",
      });
    }
  };

  const formatNroDocumento = (raw: string) => {
    const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const serie = clean.slice(0, 4);
    const numero = clean.slice(4).replace(/[^0-9]/g, "").slice(0, 10);
    return numero ? `${serie}-${numero}` : serie;
  };

  // ===== HANDLER PARA ACTUALIZAR NÚMERO DE FACTURA =====
  const handleUpdateNroFactura = async (ordenId: number, tipo: "compra" | "servicio", nroFactura: string) => {
    try {
      toast.loading("Actualizando número de factura...");

      const api = tipo === "compra" ? ordenesCompraApi : ordenesServicioApi;
      await api.actualizarNumeroFactura(ordenId, nroFactura);

      toast.dismiss();
      toast.success("Número de factura actualizado exitosamente");

      // Recargar las órdenes
      if (tipo === "compra") {
        loadOrdenesCompra();
      } else {
        loadOrdenesServicio();
      }

      // Limpiar estados de edición
      setEditingFacturaOrdenId(null);
      setEditingFacturaTipo(null);
      setNroFacturaEdit("");
    } catch (error) {
      console.error("Error al actualizar número de factura:", error);
      toast.dismiss();
      toast.error("Error al actualizar el número de factura", {
        description: error instanceof Error ? error.message : "Error desconocido",
      });
    }
  };

  // ===== HANDLER PARA ACTUALIZAR NÚMERO DE RH =====
  const handleUpdateNroRH = async (ordenId: number, tipo: "compra" | "servicio", nroRH: string) => {
    try {
      toast.loading("Actualizando número de RH...");

      const api = tipo === "compra" ? ordenesCompraApi : ordenesServicioApi;
      await api.actualizarNumeroRH(ordenId, nroRH);

      toast.dismiss();
      toast.success("Número de RH actualizado exitosamente");

      // Recargar las órdenes
      if (tipo === "compra") {
        loadOrdenesCompra();
      } else {
        loadOrdenesServicio();
      }

      // Limpiar estados de edición
      setEditingRHOrdenId(null);
      setEditingRHTipo(null);
      setNroRHEdit("");
    } catch (error) {
      console.error("Error al actualizar número de RH:", error);
      toast.dismiss();
      toast.error("Error al actualizar el número de RH", {
        description: error instanceof Error ? error.message : "Error desconocido",
      });
    }
  };

  // Verificar si un número de factura ya existe en otra orden del mismo proveedor (compra o servicio)
  const isNroFacturaDuplicado = useCallback((nroFactura: string, ordenId: number | null, tipo: "compra" | "servicio", idProveedor: number | null): boolean => {
    if (!nroFactura || !nroFactura.trim()) return false;
    return ordenesCompra.some(o =>
      o.nro_factura === nroFactura &&
      o.id_proveedor === idProveedor &&
      !(tipo === "compra" && o.id_orden_compra === ordenId)
    ) || ordenesServicio.some(o =>
      o.nro_factura === nroFactura &&
      o.id_proveedor === idProveedor &&
      !(tipo === "servicio" && o.id_orden_servicio === ordenId)
    );
  }, [ordenesCompra, ordenesServicio]);

  // ===== HANDLERS PARA SUBIDA DE COTIZACIÓN Y FACTURA =====

  // Función para abrir el diálogo de subida de cotización
  const handleOpenUploadCotizacionDialog = (ordenId: number, type: "compra" | "servicio") => {
    setCurrentOrdenIdForUpload(ordenId);
    setCurrentOrdenTypeForUpload(type);
    setIsUploadCotizacionDialogOpen(true);
  };

  // Función para cerrar el diálogo de subida de cotización
  const handleCloseUploadCotizacionDialog = () => {
    setIsUploadCotizacionDialogOpen(false);
    setSelectedFileCotizacion(null);
    setCurrentOrdenIdForUpload(null);
    setCurrentOrdenTypeForUpload(null);
  };

  // Función para manejar la selección de archivo de cotización
  const handleFileCotizacionSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setSelectedFileCotizacion(file);
    }
  };

  // Función para confirmar la subida de cotización
  const handleConfirmUploadCotizacion = async () => {
    if (!selectedFileCotizacion || !currentOrdenIdForUpload || !currentOrdenTypeForUpload) {
      toast.error("No se ha seleccionado un archivo");
      return;
    }

    try {
      toast.loading("Subiendo cotización...");

      const formData = new FormData();
      formData.append('file', selectedFileCotizacion);

      if (currentOrdenTypeForUpload === "compra") {
        await ordenesCompraApi.uploadCotizacion(currentOrdenIdForUpload, formData);
      } else {
        await ordenesServicioApi.uploadCotizacion(currentOrdenIdForUpload, formData);
      }

      // Multifactura: la cotización es una sola para todo el grupo. Si la orden
      // no pertenece a un grupo, el servidor no hace nada.
      let ordenesDelGrupo = 0;
      try {
        const propagada =
          currentOrdenTypeForUpload === "compra"
            ? await ordenesCompraApi.propagarCotizacion(currentOrdenIdForUpload)
            : await ordenesServicioApi.propagarCotizacion(currentOrdenIdForUpload);
        ordenesDelGrupo = propagada.actualizadas;
      } catch (error) {
        console.error("Error al copiar la cotización al grupo:", error);
        toast.warning("La cotización se subió, pero no se pudo copiar a las demás órdenes del grupo");
      }

      toast.dismiss();
      toast.success(
        ordenesDelGrupo > 0
          ? `Cotización subida y compartida con ${ordenesDelGrupo} orden(es) más del grupo`
          : "Cotización subida exitosamente"
      );
      handleCloseUploadCotizacionDialog();

      // Recargar las órdenes para actualizar los links
      loadOrdenesCompra();
      loadOrdenesServicio();
    } catch (error) {
      console.error("Error al subir cotización:", error);
      toast.dismiss();
      toast.error("Error al subir la cotización", {
        description: error instanceof Error ? error.message : "Error desconocido",
      });
    }
  };

  // Función para abrir el diálogo de subida de factura
  const handleOpenUploadFacturaDialog = (ordenId: number, type: "compra" | "servicio") => {
    setCurrentOrdenIdForUpload(ordenId);
    setCurrentOrdenTypeForUpload(type);
    setIsUploadFacturaDialogOpen(true);
  };

  // Función para cerrar el diálogo de subida de factura
  const handleCloseUploadFacturaDialog = () => {
    setIsUploadFacturaDialogOpen(false);
    setSelectedFileFactura(null);
    setCurrentOrdenIdForUpload(null);
    setCurrentOrdenTypeForUpload(null);
  };

  // Función para manejar la selección de archivo de factura
  const handleFileFacturaSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setSelectedFileFactura(file);
    }
  };

  // Función para confirmar la subida de factura
  const handleConfirmUploadFactura = async () => {
    if (!selectedFileFactura || !currentOrdenIdForUpload || !currentOrdenTypeForUpload) {
      toast.error("No se ha seleccionado un archivo");
      return;
    }

    try {
      toast.loading("Subiendo factura...");

      const formData = new FormData();
      formData.append('file', selectedFileFactura);

      if (currentOrdenTypeForUpload === "compra") {
        await ordenesCompraApi.uploadFactura(currentOrdenIdForUpload, formData);
      } else {
        await ordenesServicioApi.uploadFactura(currentOrdenIdForUpload, formData);
      }

      toast.dismiss();
      toast.success("Factura subida exitosamente");
      handleCloseUploadFacturaDialog();

      // Recargar las órdenes para actualizar los links
      loadOrdenesCompra();
      loadOrdenesServicio();
    } catch (error) {
      console.error("Error al subir factura:", error);
      toast.dismiss();
      toast.error("Error al subir la factura", {
        description: error instanceof Error ? error.message : "Error desconocido",
      });
    }
  };

  // Guía de remisión transportistas (documento a nivel de orden)
  const handleOpenUploadGuiaTransDialog = (ordenId: number, type: "compra" | "servicio") => {
    setCurrentOrdenIdForUpload(ordenId);
    setCurrentOrdenTypeForUpload(type);
    setIsUploadGuiaTransDialogOpen(true);
  };

  const handleCloseUploadGuiaTransDialog = () => {
    setIsUploadGuiaTransDialogOpen(false);
    setSelectedFileGuiaTrans(null);
    setCurrentOrdenIdForUpload(null);
    setCurrentOrdenTypeForUpload(null);
  };

  const handleFileGuiaTransSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setSelectedFileGuiaTrans(file);
    }
  };

  const handleConfirmUploadGuiaTrans = async () => {
    if (!selectedFileGuiaTrans || !currentOrdenIdForUpload || !currentOrdenTypeForUpload) {
      toast.error("No se ha seleccionado un archivo");
      return;
    }

    setIsUploadingGuiaTrans(true);
    const toastId = toast.loading("Subiendo guía de remisión transportistas...");
    try {
      const formData = new FormData();
      formData.append("file", selectedFileGuiaTrans);

      if (currentOrdenTypeForUpload === "compra") {
        await ordenesCompraApi.uploadGuiaRemisionTransportista(currentOrdenIdForUpload, formData);
      } else {
        await ordenesServicioApi.uploadGuiaRemisionTransportista(currentOrdenIdForUpload, formData);
      }

      toast.dismiss(toastId);
      toast.success("Guía de remisión transportistas subida exitosamente");
      handleCloseUploadGuiaTransDialog();

      loadOrdenesCompra();
      loadOrdenesServicio();
    } catch (error) {
      console.error("Error al subir guía de remisión transportistas:", error);
      toast.dismiss(toastId);
      toast.error("Error al subir la guía de remisión transportistas", {
        description: error instanceof Error ? error.message : "Error desconocido",
      });
    } finally {
      setIsUploadingGuiaTrans(false);
    }
  };

  // Búsqueda, filtros y paginación ya resueltos en el servidor vía
  // Elasticsearch (ver fetchListadoCompra/fetchListadoServicio más arriba).
  const ordenesFiltradas = listadoCompra;
  const ordenesServicioFiltradas = listadoServicio;

  // Fila del listado para un grupo de multifactura: un solo desplegable con una
  // tab por orden (cada una con su detalle y su propio botón de factura) y la
  // cotización compartida arriba.
  const renderItemGrupo = <T extends OrdenGrupable>(
    grupo: T[],
    tipo: "compra" | "servicio",
    getId: (orden: T) => number | undefined,
    renderDetalle: (orden: T) => React.ReactNode
  ) => {
    const grupoId = grupo[0].grupo_id as string;
    const colorNumero = tipo === "compra" ? "text-blue-600" : "text-green-600";
    const totales = grupo.reduce<Record<string, number>>((acc, o) => {
      acc[o.moneda] = (acc[o.moneda] || 0) + Number(o.total || 0);
      return acc;
    }, {});
    const proveedores = [...new Set(grupo.map((o) => o.nombre_proveedor).filter(Boolean))];
    const estados = [...new Set(grupo.map((o) => o.estado))];
    const urlCotizacion = grupo.find((o) => o.url_cotizacion)?.url_cotizacion;
    const primeraId = getId(grupo[0]);

    return (
      <AccordionItem
        key={`grupo-${grupoId}`}
        value={`grupo-${grupoId}`}
        className="border rounded-lg overflow-hidden"
      >
        <AccordionTrigger className="hover:no-underline px-4 py-3">
          <div className="flex items-center justify-between w-full gap-4 pr-4">
            <div className="flex items-center gap-4 flex-wrap flex-1">
              <div className="flex flex-col items-start min-w-[120px]">
                <span className="text-xs text-gray-500 font-medium">
                  Multifactura{grupo[0].grupo_codigo ? ` ${grupo[0].grupo_codigo}` : ""} · {grupo.length} órdenes
                </span>
                <span className={`text-sm font-mono font-bold ${colorNumero}`}>
                  {grupo.map((o) => o.numero_orden).join(", ")}
                </span>
              </div>

              <div className="flex flex-col items-start min-w-[100px]">
                <span className="text-xs text-gray-500 font-medium">Fecha</span>
                <span className="text-sm font-medium">{formatDateString(grupo[0].fecha_orden)}</span>
              </div>

              <div className="flex flex-col items-start flex-1 min-w-[200px]">
                <span className="text-xs text-gray-500 font-medium">Proveedor</span>
                <span className="text-sm font-medium truncate max-w-full">
                  {proveedores.length > 0 ? (
                    proveedores.join(", ")
                  ) : (
                    <span className="text-gray-400 italic">Sin proveedor</span>
                  )}
                </span>
              </div>

              <div className="flex flex-col items-start min-w-[120px]">
                <span className="text-xs text-gray-500 font-medium">Total</span>
                <span className="text-sm font-bold font-mono text-green-700">
                  {Object.entries(totales)
                    .map(([m, v]) => `${m === "SOLES" ? "S/." : "$"} ${v.toFixed(2)}`)
                    .join(" + ")}
                </span>
              </div>

              <div className="flex flex-col items-start min-w-[100px]">
                <span className="text-xs text-gray-500 font-medium">Estado</span>
                <span className="flex gap-1 flex-wrap">
                  {estados.map((e) => (
                    <span
                      key={e}
                      className={`px-2 py-1 rounded-full text-xs font-semibold ${estadoOrdenClase(e)}`}
                    >
                      {e}
                    </span>
                  ))}
                </span>
              </div>
            </div>
          </div>
        </AccordionTrigger>
        <AccordionContent className="px-4 pb-4">
          <div className="space-y-3 pt-2">
            {/* Cotización: una sola para todo el grupo */}
            <div className="flex items-center gap-3 bg-purple-50 rounded-lg p-3">
              <h4 className="text-xs font-bold text-gray-700">Cotización del grupo</h4>
              {urlCotizacion ? (
                <a
                  href={urlCotizacion}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-xs text-blue-600 hover:underline"
                >
                  <ExternalLink className="h-3 w-3" />
                  Ver cotización
                </a>
              ) : (
                <span className="text-xs text-gray-500">Sin cotización</span>
              )}
              <Button
                size="sm"
                onClick={() => primeraId && handleOpenUploadCotizacionDialog(primeraId, tipo)}
                disabled={!primeraId}
                className="ml-auto flex items-center gap-1 bg-purple-600 hover:bg-purple-700"
              >
                <Upload className="h-3 w-3" />
                {urlCotizacion ? "Reemplazar cotización" : "Subir cotización"}
              </Button>
            </div>

            <Tabs defaultValue={`orden-${primeraId}`}>
              <TabsList className="flex flex-wrap h-auto justify-start">
                {grupo.map((o) => (
                  <TabsTrigger
                    key={getId(o)}
                    value={`orden-${getId(o)}`}
                    className="font-mono text-xs"
                  >
                    {o.numero_orden}
                  </TabsTrigger>
                ))}
              </TabsList>
              {grupo.map((o) => (
                <TabsContent key={getId(o)} value={`orden-${getId(o)}`}>
                  {renderDetalle(o)}
                </TabsContent>
              ))}
            </Tabs>
          </div>
        </AccordionContent>
      </AccordionItem>
    );
  };

  // Detalle expandido de una orden (se usa solo o dentro de una tab de multifactura)
  const renderDetalleOrdenCompra =(orden: OrdenCompraData) => (
                            <div className="space-y-3 pt-2">
                              {/* Primera Fila: Información Financiera + Autorizaciones */}
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                {/* Información Financiera */}
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Información Financiera
                                  </h4>
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <p className="text-xs text-gray-500">Moneda</p>
                                      <p className="text-sm font-semibold">{orden.moneda}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Condición</p>
                                      <p className="text-sm font-semibold">{(orden.condicion || "").toUpperCase().startsWith("CR") ? "Crédito" : "Contado"}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Subtotal</p>
                                      <p className="text-sm font-mono">{orden.subtotal}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">IGV</p>
                                      <p className="text-sm font-mono">{orden.igv}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Total</p>
                                      <p className="text-sm font-bold font-mono">{orden.total}</p>
                                    </div>
                                  </div>
                                </div>

                                {/* Autorizaciones */}
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Autorizaciones
                                  </h4>
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <p className="text-xs text-gray-500">Admin.</p>
                                      {orden.auto_administrador === true ? (
                                        <Badge className="bg-green-100 text-green-800 text-xs">
                                          APROBADO
                                        </Badge>
                                      ) : orden.auto_administrador === false ? (
                                        <Badge className="bg-yellow-100 text-yellow-800 text-xs">
                                          PENDIENTE
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Jefe Proy.</p>
                                      {orden.jefe_proyecto === true ? (
                                        <Badge className="bg-green-100 text-green-800 text-xs">
                                          APROBADO
                                        </Badge>
                                      ) : orden.jefe_proyecto === false ? (
                                        <Badge className="bg-yellow-100 text-yellow-800 text-xs">
                                          PENDIENTE
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Contab.</p>
                                      {orden.auto_contabilidad === true ? (
                                        <Badge className="bg-green-100 text-green-800 text-xs">
                                          APROBADO
                                        </Badge>
                                      ) : orden.auto_contabilidad === false ? (
                                        <Badge className="bg-yellow-100 text-yellow-800 text-xs">
                                          PENDIENTE
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Proc. Pago</p>
                                      <p className="text-sm">{orden.procede_pago || "-"}</p>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Segunda Fila: Retención/Detracción/Anticipo + Documentos */}
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                {/* Retención, Detracción y Anticipo */}
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Retención, Detracción y Anticipo
                                  </h4>
                                  <div className="grid grid-cols-2 gap-3">
                                    {/* Primera fila: Retención y Detracción */}
                                    <div>
                                      <p className="text-xs text-gray-500">Retención</p>
                                      {orden.retencion ? (
                                        <Badge className="bg-blue-100 text-blue-800 text-xs">
                                          {orden.retencion}
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Valor Ret.</p>
                                      <p className="text-sm font-mono">
                                        {orden.valor_retencion
                                          ? Number(orden.valor_retencion).toFixed(2)
                                          : "0.00"}
                                      </p>
                                    </div>
                                    {/* Segunda fila: Detracción */}
                                    <div>
                                      <p className="text-xs text-gray-500">Detracción</p>
                                      {orden.detraccion ? (
                                        <Badge className="bg-purple-100 text-purple-800 text-xs">
                                          {orden.detraccion}
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Valor Det.</p>
                                      <p className="text-sm font-mono">
                                        {orden.valor_detraccion
                                          ? Number(orden.valor_detraccion).toFixed(2)
                                          : "0.00"}
                                      </p>
                                    </div>
                                    {/* Tercera fila: Anticipo */}
                                    <div>
                                      <p className="text-xs text-gray-500">Anticipo</p>
                                      {orden.tiene_anticipo === "SI" ? (
                                        <Badge className="bg-green-100 text-green-800 text-xs">
                                          SÍ
                                        </Badge>
                                      ) : (
                                        <Badge className="bg-red-100 text-red-800 text-xs">
                                          NO
                                        </Badge>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Documentos */}
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Documentos
                                  </h4>
                                  <div className="flex flex-wrap gap-2">
                                    <OrdenPdfFirma
                                      tipo="compra"
                                      idOrden={orden.id_orden_compra}
                                      firmaGuardada={orden.firma_genera}
                                      href={
                                        orden.id_orden_compra
                                          ? urlHelpers.getOrdenCompraPdfUrl(orden.id_orden_compra)
                                          : "#"
                                      }
                                    />
                                    {orden.url ? (
                                      <a
                                        href={orden.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-700 rounded text-xs hover:bg-blue-200"
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                        Operación
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <ExternalLink className="h-3 w-3" />
                                        Operación
                                      </span>
                                    )}
                                    {orden.url_cotizacion ? (
                                      <a
                                        href={orden.url_cotizacion}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-purple-100 text-purple-700 rounded text-xs hover:bg-purple-200"
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                        Cotización
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <ExternalLink className="h-3 w-3" />
                                        Cotización
                                      </span>
                                    )}
                                    {orden.url_factura ? (
                                      <a
                                        href={orden.url_factura}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-orange-100 text-orange-700 rounded text-xs hover:bg-orange-200"
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                        Factura
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <ExternalLink className="h-3 w-3" />
                                        Factura
                                      </span>
                                    )}
                                    {orden.url_comprobante_retencion ? (
                                      <a
                                        href={orden.url_comprobante_retencion}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-indigo-100 text-indigo-700 rounded text-xs hover:bg-indigo-200"
                                      >
                                        <FileText className="h-3 w-3" />
                                        Comp. Retención
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <FileText className="h-3 w-3" />
                                        Comp. Retención
                                      </span>
                                    )}
                                    {orden.url_guia_remision_transportista ? (
                                      <a
                                        href={orden.url_guia_remision_transportista}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-teal-100 text-teal-700 rounded text-xs hover:bg-teal-200"
                                      >
                                        <FileText className="h-3 w-3" />
                                        Guía Remisión Transportistas
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <FileText className="h-3 w-3" />
                                        Guía Remisión Transportistas
                                      </span>
                                    )}
                                  </div>

                                  {/* Mostrar número de serie si existe */}
                                  {orden.url_comprobante_retencion && orden.nro_serie && (
                                    <div className="mt-2">
                                      <span className="text-xs text-gray-600">
                                        <span className="font-semibold">N° Serie:</span>{" "}
                                        <span className="font-mono text-indigo-700">{orden.nro_serie}</span>
                                      </span>
                                    </div>
                                  )}

                                  {/* Campo de Número de Factura / Número de RH */}
                                  {orden.tipo_comprobante === "RH" ? (
                                    <div className="mt-3 pt-3 border-t border-gray-200">
                                      <label className="text-xs font-semibold text-gray-700 mb-1 block">
                                        Número de RH:
                                      </label>
                                      <div className="flex gap-2">
                                        <Input
                                          type="text"
                                          placeholder="Ej: E001-0000001234"
                                          maxLength={15}
                                          value={
                                            editingRHOrdenId === orden.id_orden_compra && editingRHTipo === "compra"
                                              ? nroRHEdit
                                              : orden.nro_rh || ""
                                          }
                                          onChange={(e) => {
                                            if (editingRHOrdenId === orden.id_orden_compra) {
                                              setNroRHEdit(formatNroDocumento(e.target.value));
                                            }
                                          }}
                                          onFocus={() => {
                                            setEditingRHOrdenId(orden.id_orden_compra || null);
                                            setEditingRHTipo("compra");
                                            setNroRHEdit(orden.nro_rh || "");
                                          }}
                                          disabled={!!orden.nro_rh}
                                          className="h-8 text-xs flex-1"
                                        />
                                        <Button
                                          size="sm"
                                          onClick={() => {
                                            if (orden.id_orden_compra) {
                                              handleUpdateNroRH(orden.id_orden_compra, "compra", nroRHEdit);
                                            }
                                          }}
                                          disabled={editingRHOrdenId !== orden.id_orden_compra || !!orden.nro_rh}
                                          className="h-8 px-3 text-xs bg-green-600 hover:bg-green-700"
                                        >
                                          Guardar
                                        </Button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="mt-3 pt-3 border-t border-gray-200">
                                      <label className="text-xs font-semibold text-gray-700 mb-1 block">
                                        Número de Factura:
                                      </label>
                                      <div className="flex gap-2">
                                        <Input
                                          type="text"
                                          placeholder="Ej: F001-0000001234"
                                          maxLength={15}
                                          value={
                                            editingFacturaOrdenId === orden.id_orden_compra && editingFacturaTipo === "compra"
                                              ? nroFacturaEdit
                                              : orden.nro_factura || ""
                                          }
                                          onChange={(e) => {
                                            if (editingFacturaOrdenId === orden.id_orden_compra) {
                                              setNroFacturaEdit(formatNroDocumento(e.target.value));
                                            }
                                          }}
                                          onFocus={() => {
                                            setEditingFacturaOrdenId(orden.id_orden_compra || null);
                                            setEditingFacturaTipo("compra");
                                            setNroFacturaEdit(orden.nro_factura || "");
                                          }}
                                          disabled={!!orden.nro_factura}
                                          className="h-8 text-xs flex-1"
                                        />
                                        <Button
                                          size="sm"
                                          onClick={() => {
                                            if (orden.id_orden_compra) {
                                              handleUpdateNroFactura(orden.id_orden_compra, "compra", nroFacturaEdit);
                                            }
                                          }}
                                          disabled={editingFacturaOrdenId !== orden.id_orden_compra || !!orden.nro_factura || isNroFacturaDuplicado(nroFacturaEdit, orden.id_orden_compra || null, "compra", orden.id_proveedor || null)}
                                          className="h-8 px-3 text-xs bg-green-600 hover:bg-green-700"
                                        >
                                          Guardar
                                        </Button>
                                      </div>
                                      {editingFacturaOrdenId === orden.id_orden_compra && editingFacturaTipo === "compra" && isNroFacturaDuplicado(nroFacturaEdit, orden.id_orden_compra || null, "compra", orden.id_proveedor || null) && (
                                        <p className="text-xs text-red-600 mt-1">Este proveedor ya tiene una orden con ese número de factura, evite pagos duplicados</p>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Unidad */}
                              {orden.placa_unidad && (
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Unidad
                                  </h4>
                                  <div className="grid grid-cols-3 gap-2">
                                    <div>
                                      <p className="text-xs text-gray-500">Placa</p>
                                      <p className="text-sm font-mono font-bold">{orden.placa_unidad}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Tipo</p>
                                      <p className="text-sm font-medium">{orden.tipo_unidad || "-"}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Chofer</p>
                                      <p className="text-sm font-medium">
                                        {[orden.nombre_chofer, orden.apellido_chofer].filter(Boolean).join(" ") || "-"}
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {/* Observaciones */}
                              {orden.observaciones && (
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-1">
                                    Observaciones
                                  </h4>
                                  <p className="text-sm text-gray-700">{orden.observaciones}</p>
                                </div>
                              )}

                              {/* Acciones */}
                              <div className="flex gap-2 pt-2 border-t">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleEditOrdenCompra(orden)}
                                  disabled={!orden.id_orden_compra}
                                  className="flex items-center gap-1 bg-white hover:bg-blue-50 text-blue-700 border-blue-300"
                                >
                                  <Edit className="h-3 w-3" />
                                  Editar
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  onClick={() =>
                                    orden.id_orden_compra &&
                                    handleDeleteOrdenCompra(orden.id_orden_compra)
                                  }
                                  disabled={
                                    !orden.id_orden_compra ||
                                    orden.auto_administrador === true ||
                                    orden.jefe_proyecto === true ||
                                    orden.auto_contabilidad === true
                                  }
                                  className="flex items-center gap-1"
                                  title={
                                    orden.auto_administrador === true ||
                                    orden.jefe_proyecto === true ||
                                    orden.auto_contabilidad === true
                                      ? "No se puede eliminar: tiene aprobaciones"
                                      : "Eliminar"
                                  }
                                >
                                  <X className="h-3 w-3" />
                                  Eliminar
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    orden.id_orden_compra &&
                                    handleOpenUploadCotizacionDialog(orden.id_orden_compra, "compra")
                                  }
                                  disabled={!orden.id_orden_compra}
                                  className="flex items-center gap-1 bg-purple-600 hover:bg-purple-700"
                                >
                                  <Upload className="h-3 w-3" />
                                  Subir Cotización
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    orden.id_orden_compra &&
                                    handleOpenUploadFacturaDialog(orden.id_orden_compra, "compra")
                                  }
                                  disabled={!orden.id_orden_compra}
                                  className="flex items-center gap-1 bg-orange-600 hover:bg-orange-700"
                                >
                                  <Upload className="h-3 w-3" />
                                  Subir Factura
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    orden.id_orden_compra &&
                                    handleOpenUploadGuiaTransDialog(orden.id_orden_compra, "compra")
                                  }
                                  disabled={!orden.id_orden_compra}
                                  className="flex items-center gap-1 bg-teal-600 hover:bg-teal-700"
                                >
                                  <Upload className="h-3 w-3" />
                                  Subir Guía Rem. Transportistas
                                </Button>
                              </div>
                            </div>
  );

  // Detalle expandido de una orden (se usa solo o dentro de una tab de multifactura)
  const renderDetalleOrdenServicio = (orden: OrdenServicioData) => (
                            <div className="space-y-3 pt-2">
                              {/* Primera Fila: Información Financiera + Autorizaciones */}
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                {/* Información Financiera */}
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Información Financiera
                                  </h4>
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <p className="text-xs text-gray-500">Moneda</p>
                                      <p className="text-sm font-semibold">{orden.moneda}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Condición</p>
                                      <p className="text-sm font-semibold">{(orden.condicion || "").toUpperCase().startsWith("CR") ? "Crédito" : "Contado"}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Subtotal</p>
                                      <p className="text-sm font-mono">{orden.subtotal}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">IGV</p>
                                      <p className="text-sm font-mono">{orden.igv}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Total</p>
                                      <p className="text-sm font-bold font-mono">{orden.total}</p>
                                    </div>
                                  </div>
                                </div>

                                {/* Autorizaciones */}
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Autorizaciones
                                  </h4>
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <p className="text-xs text-gray-500">Admin.</p>
                                      {orden.auto_administrador === true ? (
                                        <Badge className="bg-green-100 text-green-800 text-xs">
                                          APROBADO
                                        </Badge>
                                      ) : orden.auto_administrador === false ? (
                                        <Badge className="bg-yellow-100 text-yellow-800 text-xs">
                                          PENDIENTE
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Jefe Proy.</p>
                                      {orden.jefe_proyecto === true ? (
                                        <Badge className="bg-green-100 text-green-800 text-xs">
                                          APROBADO
                                        </Badge>
                                      ) : orden.jefe_proyecto === false ? (
                                        <Badge className="bg-yellow-100 text-yellow-800 text-xs">
                                          PENDIENTE
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Contab.</p>
                                      {orden.auto_contabilidad === true ? (
                                        <Badge className="bg-green-100 text-green-800 text-xs">
                                          APROBADO
                                        </Badge>
                                      ) : orden.auto_contabilidad === false ? (
                                        <Badge className="bg-yellow-100 text-yellow-800 text-xs">
                                          PENDIENTE
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Proc. Pago</p>
                                      <p className="text-sm">{orden.procede_pago || "-"}</p>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Segunda Fila: Retención/Detracción/Anticipo + Documentos */}
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                {/* Retención, Detracción y Anticipo */}
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Retención, Detracción y Anticipo
                                  </h4>
                                  <div className="grid grid-cols-2 gap-3">
                                    {/* Primera fila: Retención */}
                                    <div>
                                      <p className="text-xs text-gray-500">Retención</p>
                                      {orden.retencion ? (
                                        <Badge className="bg-blue-100 text-blue-800 text-xs">
                                          {orden.retencion}
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Valor Ret.</p>
                                      <p className="text-sm font-mono">
                                        {orden.valor_retencion
                                          ? Number(orden.valor_retencion).toFixed(2)
                                          : "0.00"}
                                      </p>
                                    </div>
                                    {/* Segunda fila: Detracción */}
                                    <div>
                                      <p className="text-xs text-gray-500">Detracción</p>
                                      {orden.detraccion ? (
                                        <Badge className="bg-purple-100 text-purple-800 text-xs">
                                          {orden.detraccion}
                                        </Badge>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Valor Det.</p>
                                      <p className="text-sm font-mono">
                                        {orden.valor_detraccion
                                          ? Number(orden.valor_detraccion).toFixed(2)
                                          : "0.00"}
                                      </p>
                                    </div>
                                    {/* Tercera fila: Anticipo */}
                                    <div>
                                      <p className="text-xs text-gray-500">Anticipo</p>
                                      {orden.tiene_anticipo === "SI" ? (
                                        <Badge className="bg-green-100 text-green-800 text-xs">
                                          SÍ
                                        </Badge>
                                      ) : (
                                        <Badge className="bg-red-100 text-red-800 text-xs">
                                          NO
                                        </Badge>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Documentos */}
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Documentos
                                  </h4>
                                  <div className="flex flex-wrap gap-2">
                                    <OrdenPdfFirma
                                      tipo="servicio"
                                      idOrden={orden.id_orden_servicio}
                                      firmaGuardada={orden.firma_genera}
                                      href={
                                        orden.id_orden_servicio
                                          ? urlHelpers.getOrdenServicioPdfUrl(orden.id_orden_servicio)
                                          : "#"
                                      }
                                    />
                                    {orden.url ? (
                                      <a
                                        href={orden.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-700 rounded text-xs hover:bg-blue-200"
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                        Operación
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <ExternalLink className="h-3 w-3" />
                                        Operación
                                      </span>
                                    )}
                                    {orden.url_cotizacion ? (
                                      <a
                                        href={orden.url_cotizacion}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-purple-100 text-purple-700 rounded text-xs hover:bg-purple-200"
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                        Cotización
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <ExternalLink className="h-3 w-3" />
                                        Cotización
                                      </span>
                                    )}
                                    {orden.url_factura ? (
                                      <a
                                        href={orden.url_factura}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-orange-100 text-orange-700 rounded text-xs hover:bg-orange-200"
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                        Factura
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <ExternalLink className="h-3 w-3" />
                                        Factura
                                      </span>
                                    )}
                                    {orden.url_comprobante_retencion ? (
                                      <a
                                        href={orden.url_comprobante_retencion}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-indigo-100 text-indigo-700 rounded text-xs hover:bg-indigo-200"
                                      >
                                        <FileText className="h-3 w-3" />
                                        Comp. Retención
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <FileText className="h-3 w-3" />
                                        Comp. Retención
                                      </span>
                                    )}
                                    {orden.url_guia_remision_transportista ? (
                                      <a
                                        href={orden.url_guia_remision_transportista}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-teal-100 text-teal-700 rounded text-xs hover:bg-teal-200"
                                      >
                                        <FileText className="h-3 w-3" />
                                        Guía Remisión Transportistas
                                      </a>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 text-gray-400 rounded text-xs cursor-not-allowed">
                                        <FileText className="h-3 w-3" />
                                        Guía Remisión Transportistas
                                      </span>
                                    )}
                                  </div>

                                  {/* Mostrar número de serie si existe */}
                                  {orden.url_comprobante_retencion && orden.nro_serie && (
                                    <div className="mt-2">
                                      <span className="text-xs text-gray-600">
                                        <span className="font-semibold">N° Serie:</span>{" "}
                                        <span className="font-mono text-indigo-700">{orden.nro_serie}</span>
                                      </span>
                                    </div>
                                  )}

                                  {/* Campo de Número de Factura / Número de RH */}
                                  {orden.tipo_comprobante === "RH" ? (
                                    <div className="mt-3 pt-3 border-t border-gray-200">
                                      <label className="text-xs font-semibold text-gray-700 mb-1 block">
                                        Número de RH:
                                      </label>
                                      <div className="flex gap-2">
                                        <Input
                                          type="text"
                                          placeholder="Ej: E001-0000001234"
                                          maxLength={15}
                                          value={
                                            editingRHOrdenId === orden.id_orden_servicio && editingRHTipo === "servicio"
                                              ? nroRHEdit
                                              : orden.nro_rh || ""
                                          }
                                          onChange={(e) => {
                                            if (editingRHOrdenId === orden.id_orden_servicio) {
                                              setNroRHEdit(formatNroDocumento(e.target.value));
                                            }
                                          }}
                                          onFocus={() => {
                                            setEditingRHOrdenId(orden.id_orden_servicio || null);
                                            setEditingRHTipo("servicio");
                                            setNroRHEdit(orden.nro_rh || "");
                                          }}
                                          disabled={!!orden.nro_rh}
                                          className="h-8 text-xs flex-1"
                                        />
                                        <Button
                                          size="sm"
                                          onClick={() => {
                                            if (orden.id_orden_servicio) {
                                              handleUpdateNroRH(orden.id_orden_servicio, "servicio", nroRHEdit);
                                            }
                                          }}
                                          disabled={editingRHOrdenId !== orden.id_orden_servicio || !!orden.nro_rh}
                                          className="h-8 px-3 text-xs bg-green-600 hover:bg-green-700"
                                        >
                                          Guardar
                                        </Button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="mt-3 pt-3 border-t border-gray-200">
                                      <label className="text-xs font-semibold text-gray-700 mb-1 block">
                                        Número de Factura:
                                      </label>
                                      <div className="flex gap-2">
                                        <Input
                                          type="text"
                                          placeholder="Ej: F001-0000001234"
                                          maxLength={15}
                                          value={
                                            editingFacturaOrdenId === orden.id_orden_servicio && editingFacturaTipo === "servicio"
                                              ? nroFacturaEdit
                                              : orden.nro_factura || ""
                                          }
                                          onChange={(e) => {
                                            if (editingFacturaOrdenId === orden.id_orden_servicio) {
                                              setNroFacturaEdit(formatNroDocumento(e.target.value));
                                            }
                                          }}
                                          onFocus={() => {
                                            setEditingFacturaOrdenId(orden.id_orden_servicio || null);
                                            setEditingFacturaTipo("servicio");
                                            setNroFacturaEdit(orden.nro_factura || "");
                                          }}
                                          disabled={!!orden.nro_factura}
                                          className="h-8 text-xs flex-1"
                                        />
                                        <Button
                                          size="sm"
                                          onClick={() => {
                                            if (orden.id_orden_servicio) {
                                              handleUpdateNroFactura(orden.id_orden_servicio, "servicio", nroFacturaEdit);
                                            }
                                          }}
                                          disabled={editingFacturaOrdenId !== orden.id_orden_servicio || !!orden.nro_factura || isNroFacturaDuplicado(nroFacturaEdit, orden.id_orden_servicio || null, "servicio", orden.id_proveedor || null)}
                                          className="h-8 px-3 text-xs bg-green-600 hover:bg-green-700"
                                        >
                                          Guardar
                                        </Button>
                                      </div>
                                      {editingFacturaOrdenId === orden.id_orden_servicio && editingFacturaTipo === "servicio" && isNroFacturaDuplicado(nroFacturaEdit, orden.id_orden_servicio || null, "servicio", orden.id_proveedor || null) && (
                                        <p className="text-xs text-red-600 mt-1">Este proveedor ya tiene una orden con ese número de factura, evite pagos duplicados</p>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Unidad */}
                              {orden.placa_unidad && (
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-2">
                                    Unidad
                                  </h4>
                                  <div className="grid grid-cols-3 gap-2">
                                    <div>
                                      <p className="text-xs text-gray-500">Placa</p>
                                      <p className="text-sm font-mono font-bold">{orden.placa_unidad}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Tipo</p>
                                      <p className="text-sm font-medium">{orden.tipo_unidad || "-"}</p>
                                    </div>
                                    <div>
                                      <p className="text-xs text-gray-500">Chofer</p>
                                      <p className="text-sm font-medium">
                                        {[orden.nombre_chofer, orden.apellido_chofer].filter(Boolean).join(" ") || "-"}
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {/* Observaciones */}
                              {orden.observaciones && (
                                <div className="bg-gray-50 rounded-lg p-3">
                                  <h4 className="text-xs font-bold text-gray-700 mb-1">
                                    Observaciones
                                  </h4>
                                  <p className="text-sm text-gray-700">{orden.observaciones}</p>
                                </div>
                              )}

                              {/* Acciones */}
                              <div className="flex gap-2 pt-2 border-t">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleEditOrdenServicio(orden)}
                                  disabled={!orden.id_orden_servicio}
                                  className="flex items-center gap-1 bg-white hover:bg-blue-50 text-blue-700 border-blue-300"
                                >
                                  <Edit className="h-3 w-3" />
                                  Editar
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  onClick={() =>
                                    orden.id_orden_servicio &&
                                    handleDeleteOrdenServicio(orden.id_orden_servicio)
                                  }
                                  disabled={
                                    !orden.id_orden_servicio ||
                                    orden.auto_administrador === true ||
                                    orden.jefe_proyecto === true ||
                                    orden.auto_contabilidad === true
                                  }
                                  className="flex items-center gap-1"
                                  title={
                                    orden.auto_administrador === true ||
                                    orden.jefe_proyecto === true ||
                                    orden.auto_contabilidad === true
                                      ? "No se puede eliminar: tiene aprobaciones"
                                      : "Eliminar"
                                  }
                                >
                                  <X className="h-3 w-3" />
                                  Eliminar
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    orden.id_orden_servicio &&
                                    handleOpenUploadCotizacionDialog(orden.id_orden_servicio, "servicio")
                                  }
                                  disabled={!orden.id_orden_servicio}
                                  className="flex items-center gap-1 bg-purple-600 hover:bg-purple-700"
                                >
                                  <Upload className="h-3 w-3" />
                                  Subir Cotización
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    orden.id_orden_servicio &&
                                    handleOpenUploadFacturaDialog(orden.id_orden_servicio, "servicio")
                                  }
                                  disabled={!orden.id_orden_servicio}
                                  className="flex items-center gap-1 bg-orange-600 hover:bg-orange-700"
                                >
                                  <Upload className="h-3 w-3" />
                                  Subir Factura
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    orden.id_orden_servicio &&
                                    handleOpenUploadGuiaTransDialog(orden.id_orden_servicio, "servicio")
                                  }
                                  disabled={!orden.id_orden_servicio}
                                  className="flex items-center gap-1 bg-teal-600 hover:bg-teal-700"
                                >
                                  <Upload className="h-3 w-3" />
                                  Subir Guía Rem. Transportistas
                                </Button>
                              </div>
                            </div>
  );

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <div className="min-h-[100vh] flex-1 rounded-xl bg-muted/50 md:min-h-min p-6">
        <div className="mx-auto w-full">
          <div className="mb-6">
            <h1 className="text-3xl font-bold tracking-tight">
              Orden de Compra y Servicio
            </h1>
            <p className="text-muted-foreground">
              Gestión de órdenes de compra y servicio
            </p>
          </div>

          {/* Botones de acción */}
          <div className="flex gap-4 mb-6">
            <Button
              className="flex items-center gap-2"
              onClick={() => {
                limpiarFormularioOrden(); // Limpiar formulario
                setTipoOrden("servicio");
                setIsNuevaOrdenModalOpen(true);
              }}
            >
              <ClipboardList className="h-4 w-4" />
              Nueva orden de servicio
            </Button>

            <Button
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700"
              onClick={() => {
                limpiarFormularioOrden(); // Limpiar formulario
                setTipoOrden("compra");
                setIsNuevaOrdenModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Nueva orden de compra
            </Button>

            <Dialog
              open={isNuevoCentroCostoModalOpen}
              onOpenChange={setIsNuevoCentroCostoModalOpen}
            >
              <DialogTrigger asChild>
                <Button className="flex items-center gap-2 bg-green-600 hover:bg-green-700">
                  <Plus className="h-4 w-4" />
                  Centro de costo
                </Button>
              </DialogTrigger>
            </Dialog>
          </div>

          {/* Filtros de fecha y búsqueda */}
          <div className="mb-4 flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-4">
              <Label htmlFor="fecha-filtro" className="text-sm font-medium">
                Filtrar por Fecha:
              </Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    id="fecha-filtro"
                    variant="outline"
                    className="w-[240px] justify-start text-left font-normal"
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {fechaFiltro ? (
                      format(fechaFiltro, "PPP", { locale: es })
                    ) : (
                      <span>Seleccionar fecha</span>
                    )}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={fechaFiltro}
                    onSelect={setFechaFiltro}
                    locale={es}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
              {fechaFiltro && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setFechaFiltro(undefined)}
                  className="h-8 px-2"
                >
                  <X className="h-4 w-4 mr-1" />
                  Limpiar filtro
                </Button>
              )}
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-1" role="group" aria-label="Año de las órdenes">
                <span className="text-sm font-medium mr-1">Año:</span>
                {montado && ANIOS_ORDENES.map((anio) => (
                  <Button
                    key={anio}
                    type="button"
                    size="sm"
                    variant={filtroAnio === anio ? "default" : "outline"}
                    aria-pressed={filtroAnio === anio}
                    onClick={() => setFiltroAnio(anio)}
                  >
                    {anio}
                  </Button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <Label htmlFor="search-term" className="text-sm font-medium whitespace-nowrap">
                  Buscar:
                </Label>
                <div className="relative w-[280px]">
                  <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="search-term"
                    type="text"
                    placeholder="Buscar por N° orden, proveedor, factura, ítem, centro de costo, placa, chofer, observaciones..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-8"
                  />
                </div>
                {searchTerm && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSearchTerm("")}
                    className="h-8 px-2"
                  >
                    <X className="h-4 w-4 mr-1" />
                    Limpiar
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Label className="text-sm font-medium whitespace-nowrap">Placa:</Label>
                <Select value={filtroPlaca} onValueChange={setFiltroPlaca}>
                  <SelectTrigger className="w-[140px] h-9">
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todas</SelectItem>
                    {Array.from(new Set(
                      [...ordenesCompra, ...ordenesServicio]
                        .map((o) => o.placa_unidad)
                        .filter(Boolean)
                    )).sort().map((placa) => (
                      <SelectItem key={placa} value={placa!}>{placa}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {filtroPlaca !== "todos" && (
                  <Button variant="ghost" size="sm" onClick={() => setFiltroPlaca("todos")} className="h-8 px-2">
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Label className="text-sm font-medium whitespace-nowrap">Chofer:</Label>
                <Select value={filtroChofer} onValueChange={setFiltroChofer}>
                  <SelectTrigger className="w-[180px] h-9">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    {Array.from(new Set(
                      [...ordenesCompra, ...ordenesServicio]
                        .map((o) => [o.nombre_chofer, o.apellido_chofer].filter(Boolean).join(" "))
                        .filter(Boolean)
                    )).sort().map((chofer) => (
                      <SelectItem key={chofer} value={chofer}>{chofer}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {filtroChofer !== "todos" && (
                  <Button variant="ghost" size="sm" onClick={() => setFiltroChofer("todos")} className="h-8 px-2">
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Label className="text-sm font-medium whitespace-nowrap">Tipo:</Label>
                <Select value={filtroTipo} onValueChange={setFiltroTipo}>
                  <SelectTrigger className="w-[160px] h-9">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    {Array.from(new Set(
                      [...ordenesCompra, ...ordenesServicio]
                        .map((o) => o.tipo_unidad)
                        .filter(Boolean)
                    )).sort().map((tipo) => (
                      <SelectItem key={tipo} value={tipo!}>{tipo}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {filtroTipo !== "todos" && (
                  <Button variant="ghost" size="sm" onClick={() => setFiltroTipo("todos")} className="h-8 px-2">
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Label className="text-sm font-medium whitespace-nowrap">Condición:</Label>
                <Select value={filtroCondicion} onValueChange={setFiltroCondicion}>
                  <SelectTrigger className="w-[140px] h-9">
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todas</SelectItem>
                    <SelectItem value="CONTADO">Contado</SelectItem>
                    <SelectItem value="CREDITO">Crédito</SelectItem>
                  </SelectContent>
                </Select>
                {filtroCondicion !== "todos" && (
                  <Button variant="ghost" size="sm" onClick={() => setFiltroCondicion("todos")} className="h-8 px-2">
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Tabs para Órdenes de Compra y Servicio */}
          <Tabs defaultValue="compra" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="compra">Órdenes de Compra</TabsTrigger>
              <TabsTrigger value="servicio">Órdenes de Servicio</TabsTrigger>
            </TabsList>

            <TabsContent value="compra" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Órdenes de Compra Registradas</CardTitle>
                </CardHeader>
                <CardContent>
                  {ordenesFiltradas.length === 0 ? (
                    <div className="text-center py-8 text-gray-400">
                      <div className="flex flex-col items-center gap-2">
                        <ClipboardList className="h-8 w-8 opacity-50" />
                        <p className="text-sm">
                          {fechaFiltro || searchTerm
                            ? "No hay órdenes de compra que coincidan con los filtros"
                            : "No hay órdenes de compra registradas"
                          }
                        </p>
                      </div>
                    </div>
                  ) : (
                    <Accordion type="single" collapsible className="space-y-2">
                      {agruparOrdenes(ordenesFiltradas).map((grupo) => {
                        const orden = grupo[0];
                        if (grupo.length > 1) {
                          return renderItemGrupo(
                            grupo,
                            "compra",
                            (o) => o.id_orden_compra,
                            renderDetalleOrdenCompra
                          );
                        }
                        return (
                        <AccordionItem
                          key={orden.id_orden_compra}
                          value={`orden-${orden.id_orden_compra}`}
                          className="border rounded-lg overflow-hidden"
                        >
                          <AccordionTrigger className="hover:no-underline px-4 py-3">
                            <div className="flex items-center justify-between w-full gap-4 pr-4">
                              {/* Información principal - visible cuando está cerrado */}
                              <div className="flex items-center gap-4 flex-wrap flex-1">
                                <div className="flex flex-col items-start min-w-[120px]">
                                  <span className="text-xs text-gray-500 font-medium">Número</span>
                                  <span className="text-sm font-mono font-bold text-blue-600">
                                    {orden.numero_orden}
                                  </span>
                                </div>

                                <div className="flex flex-col items-start min-w-[100px]">
                                  <span className="text-xs text-gray-500 font-medium">Fecha</span>
                                  <span className="text-sm font-medium">
                                    {formatDateString(orden.fecha_orden)}
                                  </span>
                                </div>

                                <div className="flex flex-col items-start flex-1 min-w-[200px]">
                                  <span className="text-xs text-gray-500 font-medium">Proveedor</span>
                                  <span className="text-sm font-medium truncate max-w-full">
                                    {orden.nombre_proveedor || <span className="text-gray-400 italic">Sin proveedor</span>}
                                  </span>
                                </div>

                                <div className="flex flex-col items-start min-w-[120px]">
                                  <span className="text-xs text-gray-500 font-medium">Total</span>
                                  <span className="text-sm font-bold font-mono text-green-700">
                                    {orden.moneda === "SOLES" ? "S/." : "$"} {Number(orden.total).toFixed(2)}
                                  </span>
                                </div>

                                <div className="flex flex-col items-start min-w-[100px]">
                                  <span className="text-xs text-gray-500 font-medium">Estado</span>
                                  <span
                                    className={`px-2 py-1 rounded-full text-xs font-semibold ${
                                      orden.estado === "PENDIENTE"
                                        ? "bg-yellow-100 text-yellow-800"
                                        : orden.estado === "APROBADA"
                                          ? "bg-green-100 text-green-800"
                                          : orden.estado === "COMPLETADA"
                                            ? "bg-blue-100 text-blue-800"
                                            : "bg-gray-100 text-gray-800"
                                    }`}
                                  >
                                    {orden.estado}
                                  </span>
                                </div>

                              </div>
                            </div>
                          </AccordionTrigger>
                          <AccordionContent className="px-4 pb-4">
                            {renderDetalleOrdenCompra(orden)}
                          </AccordionContent>
                        </AccordionItem>
                        );
                      })}
                    </Accordion>
                  )}
                  {totalPagesListadoCompra > 1 && (
                    <div className="flex items-center justify-center gap-4 mt-4 pt-4 border-t border-slate-200">
                      <Button variant="outline" size="sm" onClick={() => setPageListadoCompra((p) => Math.max(1, p - 1))} disabled={pageListadoCompra <= 1}>← Anterior</Button>
                      <span className="text-sm text-slate-600">Página {pageListadoCompra} de {totalPagesListadoCompra}</span>
                      <Button variant="outline" size="sm" onClick={() => setPageListadoCompra((p) => Math.min(totalPagesListadoCompra, p + 1))} disabled={pageListadoCompra >= totalPagesListadoCompra}>Siguiente →</Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="servicio" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Órdenes de Servicio Registradas</CardTitle>
                </CardHeader>
                <CardContent>
                  {ordenesServicioFiltradas.length === 0 ? (
                    <div className="text-center py-8 text-gray-400">
                      <div className="flex flex-col items-center gap-2">
                        <ClipboardList className="h-8 w-8 opacity-50" />
                        <p className="text-sm">
                          {fechaFiltro || searchTerm
                            ? "No hay órdenes de servicio que coincidan con los filtros"
                            : "No hay órdenes de servicio registradas"
                          }
                        </p>
                      </div>
                    </div>
                  ) : (
                    <Accordion type="single" collapsible className="space-y-2">
                      {agruparOrdenes(ordenesServicioFiltradas).map((grupo) => {
                        const orden = grupo[0];
                        if (grupo.length > 1) {
                          return renderItemGrupo(
                            grupo,
                            "servicio",
                            (o) => o.id_orden_servicio,
                            renderDetalleOrdenServicio
                          );
                        }
                        return (
                        <AccordionItem
                          key={orden.id_orden_servicio}
                          value={`orden-${orden.id_orden_servicio}`}
                          className="border rounded-lg overflow-hidden"
                        >
                          <AccordionTrigger className="hover:no-underline px-4 py-3">
                            <div className="flex items-center justify-between w-full gap-4 pr-4">
                              {/* Información principal - visible cuando está cerrado */}
                              <div className="flex items-center gap-4 flex-wrap flex-1">
                                <div className="flex flex-col items-start min-w-[120px]">
                                  <span className="text-xs text-gray-500 font-medium">Número</span>
                                  <span className="text-sm font-mono font-bold text-green-600">
                                    {orden.numero_orden}
                                  </span>
                                </div>

                                <div className="flex flex-col items-start min-w-[100px]">
                                  <span className="text-xs text-gray-500 font-medium">Fecha</span>
                                  <span className="text-sm font-medium">
                                    {formatDateString(orden.fecha_orden)}
                                  </span>
                                </div>

                                <div className="flex flex-col items-start flex-1 min-w-[200px]">
                                  <span className="text-xs text-gray-500 font-medium">Proveedor</span>
                                  <span className="text-sm font-medium truncate max-w-full">
                                    {orden.nombre_proveedor || <span className="text-gray-400 italic">Sin proveedor</span>}
                                  </span>
                                </div>

                                <div className="flex flex-col items-start min-w-[120px]">
                                  <span className="text-xs text-gray-500 font-medium">Total</span>
                                  <span className="text-sm font-bold font-mono text-green-700">
                                    {orden.moneda === "SOLES" ? "S/." : "$"} {Number(orden.total).toFixed(2)}
                                  </span>
                                </div>

                                <div className="flex flex-col items-start min-w-[100px]">
                                  <span className="text-xs text-gray-500 font-medium">Estado</span>
                                  <span
                                    className={`px-2 py-1 rounded-full text-xs font-semibold ${
                                      orden.estado === "PENDIENTE"
                                        ? "bg-yellow-100 text-yellow-800"
                                        : orden.estado === "APROBADA"
                                          ? "bg-green-100 text-green-800"
                                          : orden.estado === "COMPLETADA"
                                            ? "bg-blue-100 text-blue-800"
                                            : "bg-gray-100 text-gray-800"
                                    }`}
                                  >
                                    {orden.estado}
                                  </span>
                                </div>

                              </div>
                            </div>
                          </AccordionTrigger>
                          <AccordionContent className="px-4 pb-4">
                            {renderDetalleOrdenServicio(orden)}
                          </AccordionContent>
                        </AccordionItem>
                        );
                      })}
                    </Accordion>
                  )}
                  {totalPagesListadoServicio > 1 && (
                    <div className="flex items-center justify-center gap-4 mt-4 pt-4 border-t border-slate-200">
                      <Button variant="outline" size="sm" onClick={() => setPageListadoServicio((p) => Math.max(1, p - 1))} disabled={pageListadoServicio <= 1}>← Anterior</Button>
                      <span className="text-sm text-slate-600">Página {pageListadoServicio} de {totalPagesListadoServicio}</span>
                      <Button variant="outline" size="sm" onClick={() => setPageListadoServicio((p) => Math.min(totalPagesListadoServicio, p + 1))} disabled={pageListadoServicio >= totalPagesListadoServicio}>Siguiente →</Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>

          {/* Modales */}
          <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
                <DialogContent className="max-w-[95vw] max-h-[90vh] w-full overflow-hidden">
                  <DialogHeader>
                    <DialogTitle>Nueva Orden de Trabajo</DialogTitle>
                  </DialogHeader>

                  <div className="p-4 space-y-2 text-sm">
                    {/* Fila 1: Número, Automático, Descripción */}
                    <div className="grid grid-cols-12 gap-4 items-end">
                      <div className="col-span-2">
                        <Label htmlFor="numero">Número</Label>
                        <Input
                          id="numero"
                          value={formData.numero}
                          onChange={(e) =>
                            handleInputChange("numero", e.target.value)
                          }
                          className="bg-orange-100 font-semibold"
                        />
                      </div>
                      <div className="col-span-2">
                        <span className="text-sm font-medium">Automático</span>
                      </div>
                      <div className="col-span-8">
                        <Label htmlFor="descripcion">Descripción</Label>
                        <Input
                          id="descripcion"
                          value={formData.descripcion}
                          onChange={(e) =>
                            handleInputChange("descripcion", e.target.value)
                          }
                          className="w-full"
                        />
                      </div>
                    </div>

                    {/* Fila 2: Entidad, Fecha Período, F. Registro */}
                    <div className="grid grid-cols-12 gap-4">
                      <div className="col-span-4">
                        <Label htmlFor="entidad">Entidad</Label>
                        <div className="flex items-center gap-2">
                          <Input
                            id="entidad"
                            value={formData.entidadCodigo}
                            onChange={(e) =>
                              handleInputChange("entidadCodigo", e.target.value)
                            }
                            className="w-20"
                          />
                          <span className="text-sm font-medium">
                            {formData.entidadNombre}
                          </span>
                        </div>
                      </div>
                      <div className="col-span-4">
                        <Label htmlFor="fecha-periodo">Fecha (período)</Label>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              className="w-full justify-start text-left font-normal"
                            >
                              <CalendarIcon className="mr-2 h-4 w-4" />
                              {formData.fechaPeriodo
                                ? format(formData.fechaPeriodo, "dd/MM/yyyy", {
                                    locale: es,
                                  })
                                : "Seleccionar fecha"}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                              mode="single"
                              selected={formData.fechaPeriodo}
                              onSelect={(date) =>
                                handleInputChange(
                                  "fechaPeriodo",
                                  date ?? new Date()
                                )
                              }
                              locale={es}
                              initialFocus
                            />
                          </PopoverContent>
                        </Popover>
                      </div>
                      <div className="col-span-4">
                        <Label htmlFor="fecha-registro">F. Registro</Label>
                        <Input
                          id="fecha-registro"
                          value={formData.fechaRegistro}
                          readOnly
                          className="bg-gray-50"
                        />
                      </div>
                    </div>

                    {/* Fila 3: Observación */}
                    <div>
                      <Label htmlFor="observacion">Observación</Label>
                      <Textarea
                        id="observacion"
                        value={formData.observacion}
                        onChange={(e) =>
                          handleInputChange("observacion", e.target.value)
                        }
                        className="min-h-[50px] resize-none"
                      />
                    </div>

                    {/* Fila 4: Centro de costo */}
                    <div>
                      <Label htmlFor="centro-costo">Centro de costo</Label>
                      <Button
                        variant="outline"
                        onClick={() => setIsCentroCostoModalOpen(true)}
                        className="w-full justify-start text-left h-9"
                      >
                        {formData.centroCosto.codigo} -{" "}
                        {formData.centroCosto.nombre}
                      </Button>
                    </div>

                    {/* Fila 5: Presupuesto y Facturación lado a lado */}
                    <div className="grid grid-cols-2 gap-6">
                      {/* Presupuesto */}
                      <div className="border rounded-lg p-3 bg-gray-50">
                        <h3 className="font-semibold mb-2 text-sm">
                          Presupuesto
                        </h3>
                        <div className="space-y-2">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <Label htmlFor="moneda">Moneda</Label>
                              <Select
                                value={formData.moneda}
                                onValueChange={(value) =>
                                  handleInputChange("moneda", value)
                                }
                              >
                                <SelectTrigger>
                                  <SelectValue placeholder="SOLES S/" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="SOLES S/">
                                    SOLES S/
                                  </SelectItem>
                                  <SelectItem value="DOLARES $">
                                    DOLARES $
                                  </SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label htmlFor="tipo-cambio">
                                Tipo de cambio:
                              </Label>
                              <Input
                                id="tipo-cambio"
                                value={formData.tipoCambio}
                                onChange={(e) =>
                                  handleInputChange(
                                    "tipoCambio",
                                    e.target.value
                                  )
                                }
                                className="text-right"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <Label htmlFor="venta">Venta:</Label>
                              <Input
                                id="venta"
                                value={formData.venta}
                                onChange={(e) =>
                                  handleInputChange("venta", e.target.value)
                                }
                                className="text-right"
                              />
                            </div>
                            <div>
                              <Label htmlFor="compra">Compra:</Label>
                              <Input
                                id="compra"
                                value={formData.compra}
                                onChange={(e) =>
                                  handleInputChange("compra", e.target.value)
                                }
                                className="text-right"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <Label htmlFor="margen">Margen:</Label>
                              <Input
                                id="margen"
                                value={formData.margen}
                                onChange={(e) =>
                                  handleInputChange("margen", e.target.value)
                                }
                                className="text-right"
                              />
                            </div>
                            <div>
                              <Label htmlFor="porcentaje-margen">
                                % Margen
                              </Label>
                              <Input
                                id="porcentaje-margen"
                                value={formData.porcentajeMargen}
                                onChange={(e) =>
                                  handleInputChange(
                                    "porcentajeMargen",
                                    e.target.value
                                  )
                                }
                                className="text-right"
                              />
                            </div>
                          </div>

                          <div>
                            <Label htmlFor="compra-tolerancia">
                              Compra tolerancia %
                            </Label>
                            <Input
                              id="compra-tolerancia"
                              value={formData.compraTolerancia}
                              onChange={(e) =>
                                handleInputChange(
                                  "compraTolerancia",
                                  e.target.value
                                )
                              }
                              className="text-right w-32"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Facturación */}
                      <div className="border rounded-lg p-3 bg-gray-50">
                        <h3 className="font-semibold mb-2 text-sm">
                          Facturación
                        </h3>
                        <div className="space-y-2">
                          <div>
                            <Label htmlFor="venta-fact">Venta:</Label>
                            <Input
                              id="venta-fact"
                              value={formData.ventaFact}
                              onChange={(e) =>
                                handleInputChange("ventaFact", e.target.value)
                              }
                              className="text-right"
                            />
                          </div>
                          <div>
                            <Label htmlFor="compra-fact">Compra:</Label>
                            <Input
                              id="compra-fact"
                              value={formData.compraFact}
                              onChange={(e) =>
                                handleInputChange("compraFact", e.target.value)
                              }
                              className="text-right"
                            />
                          </div>
                          <div>
                            <Label htmlFor="margen-fact">Margen %:</Label>
                            <Input
                              id="margen-fact"
                              value={formData.margenFact}
                              onChange={(e) =>
                                handleInputChange("margenFact", e.target.value)
                              }
                              className="text-right"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-4 px-4 pb-3 border-t pt-3">
                    <Button
                      variant="outline"
                      className="px-6 h-9"
                      onClick={handleCancel}
                    >
                      Cancelar
                    </Button>
                    <Button
                      className="px-6 h-9 bg-orange-500 hover:bg-orange-600"
                      onClick={handleSave}
                    >
                      Guardar
                    </Button>
                  </div>

                  {/* Modal para Centro de Costo */}
                  <Dialog
                    open={isCentroCostoModalOpen}
                    onOpenChange={setIsCentroCostoModalOpen}
                  >
                    <DialogContent className="max-w-[90vw] max-h-[90vh] w-full flex flex-col">
                      <DialogHeader className="flex-shrink-0">
                        <DialogTitle>Lista de Órdenes de trabajo</DialogTitle>
                      </DialogHeader>
                      
                      <div className="flex-1 overflow-y-auto px-4 space-y-4">
                        {/* Filtro */}
                        <div className="flex gap-2 items-center">
                          <span className="text-sm font-semibold">Filtrar:</span>
                          <Input 
                            className="max-w-xs h-8 text-sm"
                            placeholder="Buscar..."
                          />
                          <Button size="sm" className="h-8 px-3 text-xs">
                            🔍
                          </Button>
                        </div>

                        {/* Tabla de órdenes */}
                        <div className="border rounded-lg overflow-x-auto flex-shrink-0">
                          <Table>
                            <TableHeader>
                              <TableRow className="bg-blue-100">
                                <TableHead className="text-xs font-bold text-center w-24">Proy Nume</TableHead>
                                <TableHead className="text-xs font-bold min-w-[200px]">Descripción</TableHead>
                                <TableHead className="text-xs font-bold text-center w-20">Fecha</TableHead>
                                <TableHead className="text-xs font-bold text-center w-20">Ent cod</TableHead>
                                <TableHead className="text-xs font-bold text-center w-40">Razón social</TableHead>
                                <TableHead className="text-xs font-bold text-center w-20">Ceco Cod</TableHead>
                                <TableHead className="text-xs font-bold text-center w-32">Ceco Nombre</TableHead>
                                <TableHead className="text-xs font-bold text-center w-20">PPTO Ventas</TableHead>
                                <TableHead className="text-xs font-bold text-center w-20">PPTO Compras</TableHead>
                                <TableHead className="text-xs font-bold text-center w-20">Margen</TableHead>
                                <TableHead className="text-xs font-bold text-center w-20">Ventas val</TableHead>
                                <TableHead className="text-xs font-bold text-center w-20">Compra real</TableHead>
                                <TableHead className="text-xs font-bold text-center w-20">Margen final</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {ordenesTrabajos.map((orden, index) => (
                                <TableRow 
                                  key={orden.proyNum}
                                  className={`cursor-pointer transition-colors ${
                                    selectedOrder === orden.proyNum 
                                      ? 'bg-blue-200 hover:bg-blue-300' 
                                      : index === 0 
                                        ? 'hover:bg-orange-50 bg-orange-100' 
                                        : 'hover:bg-gray-50'
                                  }`}
                                  onClick={() => handleRowClick(orden.proyNum)}
                                >
                                  <TableCell className="text-xs text-center">{orden.proyNum}</TableCell>
                                  <TableCell className="text-xs">{orden.descripcion}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.fecha}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.entCod}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.razonSocial}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.cecoCod}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.cecoNombre}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.pptoVentas}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.pptoCompras}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.margen}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.ventasVal}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.compraReal}</TableCell>
                                  <TableCell className="text-xs text-center">{orden.margenFinal}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>

                      </div>

                      {/* Botones fijos en la parte inferior */}
                      <div className="flex gap-2 justify-start p-4 border-t bg-white flex-shrink-0">
                        <Button 
                          className="h-8 px-4 text-xs bg-yellow-500 hover:bg-yellow-600"
                          onClick={handleSelectOrder}
                          disabled={!selectedOrder}
                        >
                          Seleccionar
                        </Button>
                        <Button variant="outline" className="h-8 px-4 text-xs">
                          Registrar nuevo
                        </Button>
                        <Button variant="outline" className="h-8 px-4 text-xs" onClick={() => setIsCentroCostoModalOpen(false)}>
                          Cancelar
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                </DialogContent>
              </Dialog>

              {/* Modal Nuevo Centro de Costo */}
              <Dialog
                open={isNuevoCentroCostoModalOpen}
                onOpenChange={setIsNuevoCentroCostoModalOpen}
              >
                <DialogContent className="max-w-md">
                  <DialogHeader>
                    <DialogTitle>Centro de costo (consultar)</DialogTitle>
                  </DialogHeader>
                  
                  <div className="p-4 space-y-4">
                    <div className="space-y-3">
                      <div>
                        <Label htmlFor="codigo-cc" className="text-sm font-semibold">
                          Código:
                        </Label>
                        <Button
                          variant="outline"
                          onClick={() => setIsCentroCostoListModalOpen(true)}
                          className="w-full h-8 text-sm bg-orange-100 hover:bg-orange-200 justify-start font-normal border-gray-300"
                        >
                          {nuevoCentroCostoData.codigo}
                        </Button>
                      </div>
                      
                      <div>
                        <Label htmlFor="nombre-cc" className="text-sm font-semibold">
                          Nombre:
                        </Label>
                        <Input
                          id="nombre-cc"
                          value={nuevoCentroCostoData.nombre}
                          onChange={(e) =>
                            handleNuevoCentroCostoInputChange("nombre", e.target.value)
                          }
                          className="h-8 text-sm bg-orange-100"
                        />
                      </div>
                      
                      <div>
                        <Label htmlFor="año-cc" className="text-sm font-semibold">
                          Año:
                        </Label>
                        <Input
                          id="año-cc"
                          value={nuevoCentroCostoData.año}
                          onChange={(e) =>
                            handleNuevoCentroCostoInputChange("año", e.target.value)
                          }
                          className="h-8 text-sm"
                        />
                      </div>
                    </div>

                    <div className="flex gap-2 pt-4">
                      <Button
                        className="h-8 px-4 text-xs bg-yellow-500 hover:bg-yellow-600"
                        onClick={handleSaveNuevoCentroCosto}
                      >
                        Guardar
                      </Button>
                      <Button
                        variant="outline"
                        className="h-8 px-4 text-xs"
                        onClick={handleCancelNuevoCentroCosto}
                      >
                        Cancelar
                      </Button>
                    </div>

                  </div>
                </DialogContent>
              </Dialog>

              {/* Modal Lista de Centro de Costo */}
              <Dialog
                open={isCentroCostoListModalOpen}
                onOpenChange={setIsCentroCostoListModalOpen}
              >
                <DialogContent className="max-w-2xl max-h-[80vh] flex flex-col">
                  <DialogHeader className="flex-shrink-0">
                    <DialogTitle>Lista de Centro de costo</DialogTitle>
                  </DialogHeader>
                  
                  <div className="flex-1 overflow-y-auto px-4 space-y-4">
                    {/* Filtro */}
                    <div className="flex gap-2 items-center">
                      <span className="text-sm font-semibold">Filtrar:</span>
                      <Input 
                        className="max-w-xs h-8 text-sm bg-yellow-100"
                        placeholder="Buscar..."
                      />
                    </div>

                    {/* Tabla de centros de costo */}
                    <div className="border rounded-lg overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-blue-100">
                            <TableHead className="text-xs font-bold text-center w-24">Ceco Cod</TableHead>
                            <TableHead className="text-xs font-bold">Centro de costo</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {centrosCostoList.map((centro, index) => (
                            <TableRow 
                              key={centro.cecoCod}
                              className={`cursor-pointer transition-colors ${
                                selectedCentroCosto === centro.cecoCod 
                                  ? 'bg-blue-200 hover:bg-blue-300' 
                                  : index === 0 
                                    ? 'hover:bg-yellow-50 bg-yellow-100' 
                                    : 'hover:bg-gray-50'
                              }`}
                              onClick={() => handleCentroCostoRowClick(centro.cecoCod)}
                            >
                              <TableCell className="text-xs text-center">{centro.cecoCod}</TableCell>
                              <TableCell className="text-xs">{centro.centroCosto}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>

                  {/* Botones fijos en la parte inferior */}
                  <div className="flex gap-2 justify-start p-4 border-t bg-white flex-shrink-0">
                    <Button 
                      className="h-8 px-4 text-xs bg-yellow-500 hover:bg-yellow-600"
                      onClick={handleSelectCentroCosto}
                      disabled={!selectedCentroCosto}
                    >
                      Seleccionar
                    </Button>
                    <Button 
                      variant="outline" 
                      className="h-8 px-4 text-xs"
                      onClick={() => setIsCentroCostoListModalOpen(false)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              <BorradoresBar
                ambito={AMBITO_BORRADORES}
                activoId={borradorActivoId}
                onAbrir={abrirBorrador}
                onDescartar={descartarBorrador}
              />

              {/* Modal Nueva Orden */}
              <Dialog
                open={isNuevaOrdenModalOpen}
                onOpenChange={(open) => {
                  // Cerrar con la X / Esc / clic fuera: el formulario queda como
                  // borrador (burbuja abajo a la derecha) y también sale de multifactura
                  if (!open) {
                    sincronizarBorrador();
                    borradorActivoIdRef.current = null;
                    setBorradorActivoId(null);
                    setModoMulti(false);
                    setTabsOrden([]);
                    setTabActiva(0);
                  }
                  setIsNuevaOrdenModalOpen(open);
                }}
              >
                <DialogContent className="max-w-[95vw] max-h-[90vh] w-full overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>
                      {ordenEditandoId
                        ? `Editar Orden de ${tipoOrden === "compra" ? "Compra" : "Servicio"}`
                        : `Nueva Orden de ${tipoOrden === "compra" ? "Compra" : "Servicio"}`
                      }
                    </DialogTitle>
                    <DialogDescription>
                      {ordenEditandoId
                        ? `Edite los datos de la orden de ${tipoOrden === "compra" ? "compra" : "servicio"}`
                        : `Complete los datos para crear una nueva orden de ${tipoOrden === "compra" ? "compra" : "servicio"}`
                      }
                    </DialogDescription>
                  </DialogHeader>

                  {/* Factura / Multifactura (solo al crear) */}
                  {ordenEditandoId === null && (
                    <div className="flex flex-col items-center gap-3 px-4">
                      <div className="flex items-center space-x-2">
                        <span
                          className="text-xs font-medium text-blue-700 cursor-pointer"
                          onClick={() => modoMulti && toggleMultifactura(false)}
                        >
                          Factura
                        </span>
                        <Switch
                          id="multifactura-switch"
                          checked={modoMulti}
                          disabled={cambiandoModoMulti}
                          onCheckedChange={toggleMultifactura}
                          className="data-[state=unchecked]:bg-blue-600 data-[state=checked]:bg-green-600"
                        />
                        <span
                          className="text-xs font-medium text-green-700 cursor-pointer"
                          onClick={() => !modoMulti && toggleMultifactura(true)}
                        >
                          Multifactura
                        </span>
                      </div>

                      {modoMulti && (
                        <div className="flex flex-wrap items-center justify-center gap-2 w-full border-b pb-3">
                          {ordenesDelDialog.map((t, i) => (
                            <div
                              key={`${t.serie}-${t.nroDoc}`}
                              className={`flex items-center rounded-md border text-xs ${
                                i === tabActiva
                                  ? "bg-orange-500 text-white border-orange-500"
                                  : "bg-white hover:bg-gray-100"
                              }`}
                            >
                              <button
                                type="button"
                                className="px-3 py-1.5 font-mono"
                                onClick={() => cambiarTab(i)}
                              >
                                {nombreTab(t)}
                              </button>
                              {ordenesDelDialog.length > 2 && (
                                <button
                                  type="button"
                                  aria-label={`Quitar orden ${nombreTab(t)}`}
                                  className="pr-2"
                                  onClick={() => quitarTab(i)}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          ))}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2"
                            title="Agregar otra orden a la multifactura"
                            onClick={agregarTab}
                            disabled={cambiandoModoMulti}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="p-4 space-y-4 text-sm">
                    {/* Header con información del cliente y documento */}
                    <div className="grid grid-cols-12 gap-4 p-4 bg-gray-50 border rounded-lg">
                      {/* Primera fila */}
                      <div className="col-span-2">
                        <Label
                          htmlFor="nro-cliente"
                          className="text-xs font-semibold"
                        >
                          Nro cliente:
                        </Label>
                        <Button
                          variant="outline"
                          onClick={handleOpenProveedoresModal}
                          className="w-full h-8 text-xs justify-start bg-orange-100 hover:bg-orange-200 font-normal border-gray-300"
                        >
                          {nuevaOrdenData.nroCliente || "Seleccionar..."}
                        </Button>
                      </div>
                      <div className="col-span-4">
                        <Label
                          htmlFor="razon-social"
                          className="text-xs font-semibold"
                        >
                          Razón social:
                        </Label>
                        <Input
                          id="razon-social"
                          value={nuevaOrdenData.razonSocial}
                          readOnly
                          className="h-8 text-xs bg-gray-100"
                          required
                        />
                      </div>
                      <div className="col-span-2">
                        <Label
                          htmlFor="retencion"
                          className="text-xs font-semibold"
                        >
                          Retención:
                        </Label>
                        <Select
                          value={nuevaOrdenData.aplicarRetencion ? "SI" : "NO"}
                          onValueChange={(value) => {
                            const aplicar = value === "SI";
                            setNuevaOrdenData((prev) => {
                              const newData = {
                                ...prev,
                                aplicarRetencion: aplicar,
                                retencion: aplicar
                                  ? { porcentaje: 3, monto: 0 }
                                  : prev.retencion,
                              };
                              // Recalcular totales con los nuevos datos
                              const subtotalCalculado = newData.items.reduce((acc, item) => acc + (item.subtotal || 0), 0);
                              const igvCalculado = subtotalCalculado * (newData.igvPorcentaje / 100);
                              const totalCalculado = subtotalCalculado + igvCalculado;
                              const retencionMonto = newData.aplicarRetencion
                                ? totalCalculado * (newData.retencion.porcentaje / 100)
                                : 0;
                              const detraccionMonto = newData.aplicarDetraccion
                                ? totalCalculado * (newData.detraccion.porcentaje / 100)
                                : 0;
                              const netoAPagarCalculado = totalCalculado - retencionMonto - detraccionMonto;

                              return {
                                ...newData,
                                subtotal: subtotalCalculado,
                                igv: igvCalculado,
                                total: totalCalculado,
                                retencion: {
                                  ...newData.retencion,
                                  monto: retencionMonto,
                                },
                                detraccion: {
                                  ...newData.detraccion,
                                  monto: detraccionMonto,
                                },
                                netoAPagar: netoAPagarCalculado,
                              };
                            });
                          }}
                        >
                          <SelectTrigger className={`h-8 text-xs ${tipoOrden === "compra" && nuevaOrdenData.total > 700 && !nuevaOrdenData.aplicarRetencion ? 'border-red-500 border-2' : ''}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="NO">NO</SelectItem>
                            <SelectItem value="SI">SÍ</SelectItem>
                          </SelectContent>
                        </Select>
                        {tipoOrden === "compra" && nuevaOrdenData.total > 700 && !nuevaOrdenData.aplicarRetencion && (
                          <div className="mt-1 text-xs text-red-700 bg-red-50 px-2 py-1 rounded border border-red-300 animate-pulse">
                            ⚠️ Verifique si es agente de retención
                          </div>
                        )}
                      </div>
                      <div className="col-span-2">
                        <Label
                          htmlFor="detraccion"
                          className="text-xs font-semibold"
                        >
                          Detracción:
                        </Label>
                        <Select
                          value={nuevaOrdenData.aplicarDetraccion ? "SI" : "NO"}
                          onValueChange={(value) => {
                            const aplicar = value === "SI";
                            setNuevaOrdenData((prev) => {
                              const newData = {
                                ...prev,
                                aplicarDetraccion: aplicar,
                                detraccion: aplicar
                                  ? { porcentaje: 3, monto: 0, tipo_detraccion: prev.detraccion.tipo_detraccion }
                                  : prev.detraccion,
                              };
                              // Recalcular totales con los nuevos datos
                              const subtotalCalculado = newData.items.reduce((acc, item) => acc + (item.subtotal || 0), 0);
                              const igvCalculado = subtotalCalculado * (newData.igvPorcentaje / 100);
                              const totalCalculado = subtotalCalculado + igvCalculado;
                              const retencionMonto = newData.aplicarRetencion
                                ? totalCalculado * (newData.retencion.porcentaje / 100)
                                : 0;
                              const detraccionMonto = newData.aplicarDetraccion
                                ? totalCalculado * (newData.detraccion.porcentaje / 100)
                                : 0;
                              const netoAPagarCalculado = totalCalculado - retencionMonto - detraccionMonto;

                              return {
                                ...newData,
                                subtotal: subtotalCalculado,
                                igv: igvCalculado,
                                total: totalCalculado,
                                retencion: {
                                  ...newData.retencion,
                                  monto: retencionMonto,
                                },
                                detraccion: {
                                  ...newData.detraccion,
                                  monto: detraccionMonto,
                                },
                                netoAPagar: netoAPagarCalculado,
                              };
                            });
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="NO">NO</SelectItem>
                            <SelectItem value="SI">SÍ</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="col-span-2">
                        <Label
                          htmlFor="fecha-emision"
                          className="text-xs font-semibold"
                        >
                          F. emisión:
                        </Label>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              className="w-full h-8 text-xs justify-start text-left font-normal"
                            >
                              <CalendarIcon className="mr-2 h-3 w-3" />
                              {nuevaOrdenData.fechaEmision
                                ? format(
                                    nuevaOrdenData.fechaEmision,
                                    "dd/MM/yyyy",
                                    { locale: es }
                                  )
                                : "Fecha"}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                              mode="single"
                              selected={nuevaOrdenData.fechaEmision}
                              onSelect={(date) =>
                                handleNuevaOrdenInputChange(
                                  "fechaEmision",
                                  date || new Date()
                                )
                              }
                              locale={es}
                              initialFocus
                            />
                          </PopoverContent>
                        </Popover>
                      </div>
                      <div className="col-span-2">
                        <Label
                          htmlFor="moneda"
                          className="text-xs font-semibold"
                        >
                          Moneda:
                        </Label>
                        <Select
                          value={nuevaOrdenData.moneda}
                          onValueChange={(value) =>
                            handleNuevaOrdenInputChange("moneda", value)
                          }
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="SOLES">SOLES</SelectItem>
                            <SelectItem value="DOLARES">DÓLARES</SelectItem>
                          </SelectContent>
                        </Select>
                        {nuevaOrdenData.moneda === "DOLARES" && nuevaOrdenData.tipoCambio > 0 && (
                          <div className="mt-1 text-xs text-gray-600 bg-yellow-50 px-2 py-1 rounded border border-yellow-200">
                            T/C: S/. {nuevaOrdenData.tipoCambio.toFixed(3)}
                          </div>
                        )}
                      </div>
                      <div className="col-span-2">
                        <Label
                          htmlFor="fecha-servicio"
                          className="text-xs font-semibold"
                        >
                          {tipoOrden === "compra" ? "Fecha Compra:" : "Fecha Servicio:"}
                        </Label>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              className="w-full h-8 text-xs justify-start text-left font-normal"
                            >
                              <CalendarIcon className="mr-2 h-3 w-3" />
                              {nuevaOrdenData.fechaServicio
                                ? format(
                                    nuevaOrdenData.fechaServicio,
                                    "dd/MM/yyyy HH:mm",
                                    { locale: es }
                                  )
                                : "Fecha y hora"}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <div className="p-3">
                              <Calendar
                                mode="single"
                                selected={nuevaOrdenData.fechaServicio}
                                onSelect={(date) => {
                                  if (date) {
                                    const currentTime =
                                      nuevaOrdenData.fechaServicio;
                                    date.setHours(currentTime.getHours());
                                    date.setMinutes(currentTime.getMinutes());
                                  }
                                  handleNuevaOrdenInputChange(
                                    "fechaServicio",
                                    date || new Date()
                                  );
                                }}
                                locale={es}
                                initialFocus
                              />
                              <div className="flex gap-2 mt-2">
                                <div className="flex items-center gap-1">
                                  <label className="text-xs">Hora:</label>
                                  <input
                                    type="time"
                                    className="h-7 text-xs border rounded px-2"
                                    value={format(
                                      nuevaOrdenData.fechaServicio,
                                      "HH:mm"
                                    )}
                                    onChange={(e) => {
                                      const [hours, minutes] =
                                        e.target.value.split(":");
                                      const newDate = new Date(
                                        nuevaOrdenData.fechaServicio
                                      );
                                      newDate.setHours(parseInt(hours));
                                      newDate.setMinutes(parseInt(minutes));
                                      handleNuevaOrdenInputChange(
                                        "fechaServicio",
                                        newDate
                                      );
                                    }}
                                  />
                                </div>
                              </div>
                            </div>
                          </PopoverContent>
                        </Popover>
                      </div>

                      {/* Campo de Unidad (oculto: ahora se selecciona un vehículo por ítem) */}
                      <div className="col-span-2 hidden">
                        <Label
                          htmlFor="unidad"
                          className="text-xs font-semibold"
                        >
                          Unidad:
                        </Label>
                        <div className="scale-90 origin-left">
                          <CamionSelectDialog
                            camiones={camiones}
                            onSelect={handleCamionSelect}
                            currentPlaca={nuevaOrdenData.unidad}
                            buttonText="Seleccionar"
                          />
                        </div>
                      </div>

                      {/* Segunda fila */}
                      <div className="col-span-4">
                        <Label className="text-xs font-semibold mb-2 block">
                          Opciones
                        </Label>
                        <div className="flex flex-row gap-4">
                          <div className="flex flex-col space-y-2">
                            <div className="flex items-center space-x-2">
                              <input
                                type="checkbox"
                                id="almacen-central"
                                checked={nuevaOrdenData.almacenCentral}
                                onChange={(e) =>
                                  handleNuevaOrdenInputChange(
                                    "almacenCentral",
                                    e.target.checked
                                  )
                                }
                                className="w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500"
                              />
                              <label
                                htmlFor="almacen-central"
                                className="text-xs font-medium text-gray-700 cursor-pointer"
                              >
                                Almacén Central
                              </label>
                            </div>
                            <div className="flex items-center space-x-2">
                              <input
                                type="checkbox"
                                id="anticipo"
                                checked={nuevaOrdenData.anticipo}
                                onChange={(e) =>
                                  handleNuevaOrdenInputChange(
                                    "anticipo",
                                    e.target.checked
                                  )
                                }
                                className="w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500"
                              />
                              <label
                                htmlFor="anticipo"
                                className="text-xs font-medium text-gray-700 cursor-pointer"
                              >
                                Anticipo
                              </label>
                            </div>
                          </div>
                          <div className="flex flex-col space-y-2 pl-4 border-l border-gray-200">
                            <Label className="text-xs font-semibold text-gray-700">
                              Emitirá
                            </Label>
                            <div className="flex items-center space-x-2">
                              <span
                                className="text-xs font-medium text-blue-700 cursor-pointer"
                                onClick={() =>
                                  handleNuevaOrdenInputChange("tipoComprobante", "FACTURA")
                                }
                              >
                                Factura
                              </span>
                              <Switch
                                id="comprobante-switch"
                                checked={nuevaOrdenData.tipoComprobante === "RH"}
                                onCheckedChange={(checked) =>
                                  handleNuevaOrdenInputChange(
                                    "tipoComprobante",
                                    checked ? "RH" : "FACTURA"
                                  )
                                }
                                className="data-[state=unchecked]:bg-blue-600 data-[state=checked]:bg-green-600"
                              />
                              <span
                                className="text-xs font-medium text-green-700 cursor-pointer"
                                onClick={() =>
                                  handleNuevaOrdenInputChange("tipoComprobante", "RH")
                                }
                              >
                                Recibo por Honorarios
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-col space-y-2 pl-4 border-l border-gray-200">
                            <Label className="text-xs font-semibold text-gray-700">
                              Condición de pago
                            </Label>
                            <Select
                              value={nuevaOrdenData.condicion}
                              onValueChange={(v) =>
                                handleNuevaOrdenInputChange("condicion", v)
                              }
                            >
                              <SelectTrigger className="h-8 text-xs w-[170px]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={CONDICION_CONTADO}>
                                  Contado
                                </SelectItem>
                                <SelectItem value={CONDICION_CREDITO_50_50}>
                                  Crédito 50/50
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      </div>
                      <div className="col-span-2">
                        <Label
                          htmlFor="serie"
                          className="text-xs font-semibold"
                        >
                          Serie + Nro doc:
                        </Label>
                        <div className="flex gap-1">
                          <Input
                            id="serie"
                            value={nuevaOrdenData.serie}
                            onChange={(e) =>
                              handleNuevaOrdenInputChange(
                                "serie",
                                e.target.value
                              )
                            }
                            readOnly={ordenEditandoId === null}
                            className={`h-8 text-xs w-16 ${ordenEditandoId === null ? "bg-gray-100" : ""}`}
                          />
                          <Input
                            value={nuevaOrdenData.nroDoc}
                            onChange={(e) =>
                              handleNuevaOrdenInputChange(
                                "nroDoc",
                                e.target.value
                              )
                            }
                            // En una orden nueva el número lo asigna y reserva el servidor
                            readOnly={ordenEditandoId === null}
                            className={`h-8 text-xs flex-1 ${ordenEditandoId === null ? "bg-gray-100" : ""}`}
                            required
                          />
                        </div>
                      </div>
                      <div className="col-span-2">
                        <Label className="text-xs font-semibold">
                          Contacto:
                        </Label>
                        <Input className="h-8 text-xs bg-gray-100" disabled />
                      </div>
                      <div className="col-span-2 hidden">
                        <Label
                          htmlFor="estado"
                          className="text-xs font-semibold"
                        >
                          Estado:
                        </Label>
                        <Input
                          id="estado"
                          value="PENDIENTE"
                          readOnly
                          className="h-8 text-xs bg-gray-100"
                        />
                      </div>
                    </div>

                    {/* Centro de Costos - 3 Niveles (oculto: movido a columnas de ítem) */}
                    <div className="hidden grid grid-cols-12 gap-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                      <div className="col-span-12">
                        <h3 className="text-sm font-bold text-blue-800 mb-2">
                          Centro de Costos
                        </h3>
                      </div>
                      <div className="col-span-4">
                        <Label
                          htmlFor="centro-costo-nivel1"
                          className="text-xs font-semibold"
                        >
                          Nivel 1 (Proyecto):
                        </Label>
                        <div className="flex gap-1">
                          <Select
                            value={nuevaOrdenData.centroCostoNivel1Codigo}
                            onValueChange={handleCentroCostoNivel1Change}
                            onOpenChange={(open) => {
                              if (open && centrosProyecto.length === 0) {
                                loadCentrosProyecto();
                              }
                            }}
                            disabled={nuevaOrdenData.almacenCentral}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Seleccionar proyecto..." />
                            </SelectTrigger>
                            <SelectContent>
                              {centrosProyecto.map((centro) => (
                                <SelectItem
                                  key={centro.id}
                                  value={centro.codigo}
                                >
                                  {centro.proyecto}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {nuevaOrdenData.centroCostoNivel1Codigo && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-red-600 hover:text-red-800 hover:bg-red-50"
                              onClick={() => handleCentroCostoNivel1Change("")}
                              title="Limpiar selección"
                              disabled={nuevaOrdenData.almacenCentral}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="col-span-4">
                        <Label
                          htmlFor="centro-costo-nivel2"
                          className="text-xs font-semibold"
                        >
                          Nivel 2 (Fase):
                        </Label>
                        <div className="flex gap-1">
                          <Select
                            value={nuevaOrdenData.centroCostoNivel2Codigo}
                            onValueChange={handleCentroCostoNivel2Change}
                            onOpenChange={(open) => {
                              if (open && fases.length === 0) {
                                loadFases();
                              }
                            }}
                            disabled={nuevaOrdenData.almacenCentral}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Seleccionar fase..." />
                            </SelectTrigger>
                            <SelectContent>
                              {fases.map((fase) => (
                                <SelectItem
                                  key={fase.id}
                                  value={fase.codigo || ""}
                                >
                                  {fase.descripcion}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {nuevaOrdenData.centroCostoNivel2Codigo && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-red-600 hover:text-red-800 hover:bg-red-50"
                              onClick={() => handleCentroCostoNivel2Change("")}
                              title="Limpiar selección"
                              disabled={nuevaOrdenData.almacenCentral}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="col-span-4">
                        <Label
                          htmlFor="centro-costo-nivel3"
                          className="text-xs font-semibold"
                        >
                          Nivel 3 (Rubro):
                        </Label>
                        <div className="flex gap-1">
                          <Select
                            value={nuevaOrdenData.centroCostoNivel3Codigo}
                            onValueChange={handleCentroCostoNivel3Change}
                            onOpenChange={(open) => {
                              if (open && rubros.length === 0) {
                                loadRubros();
                              }
                            }}
                            disabled={nuevaOrdenData.almacenCentral}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Seleccionar rubro..." />
                            </SelectTrigger>
                            <SelectContent>
                              {rubros.map((rubro) => (
                                <SelectItem
                                  key={rubro.id}
                                  value={rubro.codigo}
                                >
                                  {rubro.descripcion}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {nuevaOrdenData.centroCostoNivel3Codigo && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-red-600 hover:text-red-800 hover:bg-red-50"
                              onClick={() => handleCentroCostoNivel3Change("")}
                              title="Limpiar selección"
                              disabled={nuevaOrdenData.almacenCentral}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Tabla de Items */}
                    <div className="border rounded-lg">
                      <div className="flex justify-between items-center p-3 bg-gray-100 border-b">
                        <h3 className="text-sm font-semibold">Detalle</h3>
                        <Button
                          onClick={addItem}
                          size="sm"
                          className="h-7 px-2 text-xs bg-green-600 hover:bg-green-700"
                        >
                          <Plus className="h-3 w-3 mr-1" />
                          Agregar ítem
                        </Button>
                      </div>

                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-blue-50">
                              <TableHead className="w-12 text-xs font-bold text-center">
                                Ítem
                              </TableHead>
                              <TableHead className="w-32 text-xs font-bold text-center">
                                Código
                              </TableHead>
                              <TableHead className="min-w-[200px] text-xs font-bold">
                                Nombre
                              </TableHead>
                              <TableHead className="w-36 text-xs font-bold">
                                Centro Costo{" "}
                                {!nuevaOrdenData.almacenCentral && (
                                  <span className="text-red-500">*</span>
                                )}
                              </TableHead>
                              <TableHead className="w-32 text-xs font-bold">
                                Vehículo
                              </TableHead>
                              <TableHead className="w-24 text-xs font-bold text-center">
                                Prorrateo (%)
                              </TableHead>
                              <TableHead className="w-24 text-xs font-bold text-center">
                                U.M.
                              </TableHead>
                              <TableHead className="w-24 text-xs font-bold text-center">
                                Cantidad
                              </TableHead>
                              <TableHead className="w-36 text-xs font-bold text-right">
                                Precio Unitario
                              </TableHead>
                              <TableHead className="w-48 text-xs font-bold text-right">
                                Cantidad x Precio Unitario (Sin IGV)
                              </TableHead>
                              <TableHead className="w-48 text-xs font-bold text-right">
                                Cantidad x Precio Unitario (Con IGV)
                              </TableHead>
                              <TableHead className="w-40 text-xs font-bold text-right">
                                Subtotal
                              </TableHead>
                              <TableHead className="w-12"></TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {nuevaOrdenData.items.map((item, index) => (
                              <TableRow
                                key={index}
                                className="hover:bg-gray-50"
                              >
                                <TableCell className="text-center text-xs font-semibold">
                                  {index + 1}
                                </TableCell>
                                <TableCell className="text-xs text-center bg-gray-50 p-2 font-mono">
                                  {item.codigo_item || (
                                    <span className="text-gray-400 italic">
                                      -
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell className="text-xs bg-gray-50 p-2">
                                  {item.descripcion_item || (
                                    <span className="text-gray-400 italic">
                                      Sin seleccionar
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell className="p-1">
                                  <Input
                                    type="text"
                                    value={item.centro_costo || ""}
                                    onChange={(e) =>
                                      handleItemChange(index, "centro_costo", e.target.value)
                                    }
                                    className={`h-8 text-xs border p-2 rounded ${
                                      nuevaOrdenData.almacenCentral
                                        ? "border-gray-200 bg-gray-100 cursor-not-allowed"
                                        : !item.centro_costo || !item.centro_costo.trim()
                                        ? "border-red-400"
                                        : "border-gray-300"
                                    }`}
                                    placeholder={
                                      nuevaOrdenData.almacenCentral
                                        ? "Centro costo"
                                        : "Centro costo *"
                                    }
                                    required={!nuevaOrdenData.almacenCentral}
                                    disabled={nuevaOrdenData.almacenCentral}
                                  />
                                </TableCell>
                                <TableCell className="p-1">
                                  <div className="scale-90 origin-left">
                                    <CamionSelectDialog
                                      camiones={camiones}
                                      onSelect={(camion) =>
                                        handleItemCamionSelect(index, camion)
                                      }
                                      currentPlaca={item.unidad}
                                      buttonText="Seleccionar"
                                    />
                                  </div>
                                </TableCell>
                                <TableCell className="p-1">
                                  <Input
                                    type="number"
                                    value={item.prorrateo ?? ""}
                                    onChange={(e) =>
                                      handleItemChange(
                                        index,
                                        "prorrateo",
                                        e.target.value === "" ? null : parseFloat(e.target.value)
                                      )
                                    }
                                    className="h-8 text-xs border border-gray-300 p-2 text-center rounded"
                                    placeholder="0"
                                    min="0"
                                    max="100"
                                    step="0.01"
                                  />
                                </TableCell>
                                <TableCell className="text-xs text-center bg-gray-50 p-2">
                                  {item.unidadMed}
                                </TableCell>
                                <TableCell>
                                  <CantidadInput
                                    value={item.cantidad_solicitada}
                                    onValueChange={(cantidad) =>
                                      handleItemChange(index, "cantidad_solicitada", cantidad)
                                    }
                                    className="h-8 text-xs border border-gray-300 p-2 text-center rounded"
                                    required
                                  />
                                </TableCell>
                                <TableCell>
                                  <Input
                                    type="number"
                                    value={item.precio_unitario}
                                    onChange={(e) =>
                                      handleItemChange(
                                        index,
                                        "precio_unitario",
                                        parseFloat(e.target.value) || 0
                                      )
                                    }
                                    className="h-8 text-xs border border-gray-300 p-2 text-right rounded font-mono"
                                    min="0"
                                    step="0.01"
                                  />
                                </TableCell>
                                <TableCell>
                                  <div className="flex gap-1 items-center">
                                    <Input
                                      type="number"
                                      value={Number((item.precio_unitario * (Number(item.cantidad_solicitada) || 1)).toFixed(2))}
                                      onChange={(e) => {
                                        const valorTotal = parseFloat(e.target.value) || 0;
                                        const cantidad = Number(item.cantidad_solicitada) || 1;
                                        const nuevoPrecio = cantidad > 0 ? valorTotal / cantidad : 0;
                                        const updatedItems = [...nuevaOrdenData.items];
                                        updatedItems[index] = {
                                          ...updatedItems[index],
                                          precio_unitario: nuevoPrecio,
                                        };
                                        setNuevaOrdenData((prev) => ({ ...prev, items: updatedItems }));
                                      }}
                                      className="h-8 text-xs border border-gray-300 p-2 text-right rounded font-mono bg-gray-50 flex-1"
                                      min="0"
                                      step="0.01"
                                    />
                                    <Button
                                      type="button"
                                      size="sm"
                                      onClick={() => {
                                        const precioSinIgv = item.precio_unitario;
                                        const cantidad = Number(item.cantidad_solicitada) || 1;
                                        const nuevoSubtotal = Math.round(cantidad * precioSinIgv * 100) / 100;
                                        const updatedItems = [...nuevaOrdenData.items];
                                        updatedItems[index] = { ...updatedItems[index], subtotal: nuevoSubtotal };
                                        setNuevaOrdenData((prev) => ({ ...prev, items: updatedItems }));
                                        debounce(() => calcularTotales(updatedItems), 300);
                                      }}
                                      className="h-8 w-8 p-0 bg-gray-600 hover:bg-gray-700"
                                      title="Usar este precio en el subtotal"
                                    >
                                      →
                                    </Button>
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <div className="flex gap-1 items-center">
                                    <Input
                                      type="number"
                                      value={Number((item.precio_unitario * 1.18 * (Number(item.cantidad_solicitada) || 1)).toFixed(2))}
                                      onChange={(e) => {
                                        const valorTotalConIgv = parseFloat(e.target.value) || 0;
                                        const cantidad = Number(item.cantidad_solicitada) || 1;
                                        const precioUnitarioConIgv = cantidad > 0 ? valorTotalConIgv / cantidad : 0;
                                        const precioSinIgv = precioUnitarioConIgv / 1.18;
                                        const updatedItems = [...nuevaOrdenData.items];
                                        updatedItems[index] = {
                                          ...updatedItems[index],
                                          precio_unitario: precioSinIgv,
                                        };
                                        setNuevaOrdenData((prev) => ({ ...prev, items: updatedItems }));
                                      }}
                                      className="h-8 text-xs border border-blue-300 p-2 text-right rounded font-mono bg-blue-50 flex-1"
                                      min="0"
                                      step="0.01"
                                    />
                                    <Button
                                      type="button"
                                      size="sm"
                                      onClick={() => {
                                        const precioConIgv = item.precio_unitario * 1.18;
                                        const cantidad = Number(item.cantidad_solicitada) || 1;
                                        const nuevoSubtotal = Math.round(cantidad * precioConIgv * 100) / 100;
                                        const updatedItems = [...nuevaOrdenData.items];
                                        updatedItems[index] = { ...updatedItems[index], subtotal: nuevoSubtotal };
                                        setNuevaOrdenData((prev) => ({ ...prev, items: updatedItems }));
                                        debounce(() => calcularTotales(updatedItems), 300);
                                      }}
                                      className="h-8 w-8 p-0 bg-blue-600 hover:bg-blue-700"
                                      title="Usar este precio en el subtotal"
                                    >
                                      →
                                    </Button>
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <Input
                                    type="number"
                                    value={item.subtotal}
                                    onChange={(e) =>
                                      handleItemChange(
                                        index,
                                        "subtotal",
                                        parseFloat(e.target.value) || 0
                                      )
                                    }
                                    className="h-8 text-xs border border-gray-300 p-2 text-right rounded font-mono"
                                    min="0"
                                    step="0.01"
                                    required
                                  />
                                </TableCell>
                                <TableCell>
                                  <div className="flex gap-1">
                                    <Button
                                      onClick={() => replaceItem(index)}
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 w-7 p-0 text-blue-600 hover:text-blue-800 hover:bg-blue-50"
                                      title="Reemplazar item"
                                    >
                                      <RefreshCw className="h-3 w-3" />
                                    </Button>
                                    <Button
                                      onClick={() => removeItem(index)}
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 w-7 p-0 text-red-600 hover:text-red-800 hover:bg-red-50"
                                      title="Eliminar item"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                            {nuevaOrdenData.items.length === 0 && (
                              <TableRow>
                                <TableCell
                                  colSpan={8}
                                  className="text-center py-8 text-gray-400"
                                >
                                  <div className="flex flex-col items-center gap-2">
                                    <ClipboardList className="h-8 w-8 opacity-50" />
                                    <p className="text-sm">
                                      No hay items agregados
                                    </p>
                                    <p className="text-xs">
                                      Haz clic en &quot;Agregar ítem&quot; para comenzar
                                    </p>
                                  </div>
                                </TableCell>
                              </TableRow>
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </div>

                    {/* Sección de Totales */}
                    <div className="grid grid-cols-12 gap-4">
                      <div className="col-span-8">
                        <div>
                          <Label
                            htmlFor="observacion-nueva"
                            className="text-xs font-semibold"
                          >
                            Observación:
                          </Label>
                          <Textarea
                            id="observacion-nueva"
                            value={nuevaOrdenData.observacion}
                            onChange={(e) =>
                              handleNuevaOrdenInputChange(
                                "observacion",
                                e.target.value
                              )
                            }
                            className="min-h-[180px] resize-none text-xs mt-1"
                            placeholder="Observaciones adicionales..."
                          />
                        </div>
                      </div>

                      <div className="col-span-4">
                        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 space-y-3">
                          <h3 className="text-sm font-bold text-gray-700 mb-3">
                            Resumen de Totales
                          </h3>

                          {/* Subtotal */}
                          <div className="flex justify-between text-sm">
                            <span className="font-semibold">Subtotal:</span>
                            <span className="font-mono">
                              {nuevaOrdenData.subtotal.toFixed(2)}
                            </span>
                          </div>

                          {/* IGV */}
                          <div className="flex justify-between items-center text-sm border-t pt-2">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold">IGV:</span>
                              <Select
                                value={nuevaOrdenData.igvPorcentaje.toString()}
                                onValueChange={(value) => {
                                  handleNuevaOrdenInputChange(
                                    "igvPorcentaje",
                                    parseFloat(value)
                                  );
                                  calcularTotales(nuevaOrdenData.items);
                                }}
                              >
                                <SelectTrigger className="h-7 w-20 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="18">18%</SelectItem>
                                  <SelectItem value="10.5">10.5%</SelectItem>
                                  <SelectItem value="10">10%</SelectItem>
                                  <SelectItem value="0">0%</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <span className="font-mono">
                              {nuevaOrdenData.igv.toFixed(2)}
                            </span>
                          </div>

                          {/* Total */}
                          <div className={`flex justify-between text-sm font-bold border-t pt-2 ${nuevaOrdenData.total > 700 && !nuevaOrdenData.aplicarRetencion ? 'bg-red-50 border-red-300 -mx-4 px-4 py-2 rounded' : ''}`}>
                            <span>Total:</span>
                            <span className="font-mono">
                              {nuevaOrdenData.total.toFixed(2)}
                            </span>
                          </div>

                          {/* Alerta de retención */}
                          {nuevaOrdenData.total > 700 && !nuevaOrdenData.aplicarRetencion && (
                            <div className="text-xs text-red-700 bg-red-100 px-3 py-2 rounded border border-red-400 animate-pulse font-semibold text-center">
                              ⚠️ Verifique si es agente de retención
                            </div>
                          )}

                          {/* Retención - Se muestra si está activada */}
                          {nuevaOrdenData.aplicarRetencion && (
                            <div className="border-t pt-2">
                              <div className="flex justify-between items-start text-sm mb-2">
                                <span className="font-semibold">Retención:</span>
                                <span className="font-mono text-red-600">
                                  -{nuevaOrdenData.retencion.monto.toFixed(2)}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-gray-600">Porcentaje:</span>
                                <Select
                                  value={nuevaOrdenData.retencion.porcentaje.toString()}
                                  onValueChange={(value) => {
                                    const nuevoPorcentaje = parseInt(value);
                                    handleNuevaOrdenInputChange("retencion", {
                                      ...nuevaOrdenData.retencion,
                                      porcentaje: nuevoPorcentaje,
                                    });
                                    // Pasar el nuevo porcentaje directamente a calcularTotales
                                    calcularTotales(nuevaOrdenData.items, nuevoPorcentaje, undefined);
                                  }}
                                >
                                  <SelectTrigger className="h-7 w-20 text-xs">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="0">0%</SelectItem>
                                    <SelectItem value="3">3%</SelectItem>
                                    <SelectItem value="8">8%</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                            </div>
                          )}

                          {/* Detracción - Se muestra si está activada */}
                          {nuevaOrdenData.aplicarDetraccion && (
                            <div className="border-t pt-2">
                              <div className="flex justify-between items-start text-sm mb-2">
                                <span className="font-semibold">Detracción:</span>
                                <span className="font-mono text-red-600">
                                  -{nuevaOrdenData.detraccion.monto.toFixed(2)}
                                </span>
                              </div>
                              <div className="scale-95 origin-left">
                                <DetraccionSelectDialog
                                  currentPorcentaje={nuevaOrdenData.detraccion.porcentaje}
                                  currentCodigo={nuevaOrdenData.detraccion.tipo_detraccion}
                                  onSelect={(porcentaje, codigo, descripcion) => {
                                    handleNuevaOrdenInputChange("detraccion", {
                                      ...nuevaOrdenData.detraccion,
                                      porcentaje: porcentaje,
                                      tipo_detraccion: codigo,
                                    });
                                    // Pasar el nuevo porcentaje directamente a calcularTotales
                                    calcularTotales(nuevaOrdenData.items, undefined, porcentaje);
                                  }}
                                  buttonText="Seleccionar tipo de detracción"
                                  buttonClassName="h-7 text-xs bg-purple-50 hover:bg-purple-100 border-purple-300"
                                />
                              </div>
                            </div>
                          )}

                          {/* Neto a Pagar */}
                          <div className="flex justify-between text-base font-bold border-t-2 pt-3 bg-blue-100 -mx-4 px-4 py-3 rounded-b-lg">
                            <span>Neto a Pagar:</span>
                            <span className="font-mono text-blue-700">
                              {nuevaOrdenData.netoAPagar.toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Botones del modal */}
                  <div className="flex items-center justify-end gap-4 px-4 pb-3 border-t pt-3">
                    {modoMulti && (
                      <div className="mr-auto text-sm">
                        <span className="text-gray-600">
                          Total de {ordenesDelDialog.length} órdenes:{" "}
                        </span>
                        <span className="font-mono font-bold text-blue-700">
                          {Object.entries(sumaTotalesPorMoneda)
                            .map(([m, v]) => `${m === "DOLARES" ? "US$" : "S/"} ${v.toFixed(2)}`)
                            .join(" + ")}
                        </span>
                      </div>
                    )}
                    <Button
                      variant="outline"
                      className="px-6 h-9"
                      onClick={() => {
                        if (
                          hayCambiosSinGuardar() &&
                          !window.confirm(
                            "Se perderán los datos ingresados. Para continuar después, cierre con la X y quedará como borrador."
                          )
                        ) {
                          return;
                        }
                        handleNuevaOrdenCancel();
                      }}
                      disabled={isSavingOrden}
                    >
                      Cancelar
                    </Button>
                    <Button
                      className="px-6 h-9 bg-orange-500 hover:bg-orange-600"
                      onClick={handleNuevaOrdenSave}
                      disabled={isSavingOrden}
                    >
                      {isSavingOrden ? "Guardando..." : "Guardar"}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              {/* Modal de Selección de Proveedores */}
              <Dialog
                open={isProveedoresModalOpen}
                onOpenChange={setIsProveedoresModalOpen}
              >
                <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
                  <DialogHeader className="flex-shrink-0">
                    <DialogTitle>Seleccionar Proveedor</DialogTitle>
                    <DialogDescription>
                      Seleccione un proveedor de la lista
                    </DialogDescription>
                  </DialogHeader>

                  {/* Filtro - fijo en la parte superior */}
                  <div className="flex gap-2 items-center px-4 pt-4 flex-shrink-0">
                    <span className="text-sm font-semibold">Filtrar:</span>
                    <Input
                      className="max-w-xs h-8 text-sm bg-yellow-100"
                      placeholder="Buscar por documento o razón social..."
                      value={proveedorSearchQuery}
                      onChange={(e) => setProveedorSearchQuery(e.target.value)}
                    />
                  </div>

                  {/* Tabla de proveedores - con scroll */}
                  <div className="flex-1 overflow-y-auto px-4 py-4">
                    <div className="border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-blue-100">
                            <TableHead className="text-xs font-bold text-center w-32">
                              Nro Documento
                            </TableHead>
                            <TableHead className="text-xs font-bold">
                              Razón Social
                            </TableHead>
                            <TableHead className="text-xs font-bold">
                              Dirección
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {proveedores
                            .filter((proveedor) => {
                              if (!proveedorSearchQuery.trim()) return true;
                              const query = proveedorSearchQuery.toLowerCase();
                              return (
                                proveedor.ruc?.toLowerCase().includes(query) ||
                                proveedor.nombre_proveedor?.toLowerCase().includes(query)
                              );
                            })
                            .map((proveedor) => (
                              <TableRow
                                key={proveedor.id_proveedor}
                                className={`cursor-pointer transition-colors ${
                                  selectedProveedor === proveedor.id_proveedor
                                    ? "bg-blue-200 hover:bg-blue-300"
                                    : "hover:bg-gray-50"
                                }`}
                                onClick={() => handleProveedorRowClick(proveedor.id_proveedor)}
                              >
                                <TableCell className="text-xs text-center">
                                  {proveedor.ruc}
                                </TableCell>
                                <TableCell className="text-xs">
                                  {proveedor.nombre_proveedor}
                                </TableCell>
                                <TableCell className="text-xs">
                                  {proveedor.direccion}
                                </TableCell>
                              </TableRow>
                            ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>

                  {/* Botones fijos en la parte inferior */}
                  <div className="flex gap-2 justify-start p-4 border-t bg-white flex-shrink-0">
                    <Button
                      className="h-8 px-4 text-xs bg-yellow-500 hover:bg-yellow-600"
                      onClick={handleSelectProveedor}
                      disabled={!selectedProveedor}
                    >
                      Seleccionar
                    </Button>
                    <Button
                      variant="outline"
                      className="h-8 px-4 text-xs"
                      onClick={() => {
                        setIsProveedoresModalOpen(false);
                        setSelectedProveedor(null);
                        setProveedorSearchQuery("");
                      }}
                    >
                      Cancelar
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              {/* Modal de Selección de Items */}
              <Dialog
                open={isItemsModalOpen}
                onOpenChange={setIsItemsModalOpen}
              >
                <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col">
                  <DialogHeader className="flex-shrink-0">
                    <DialogTitle>Seleccionar Item</DialogTitle>
                    <DialogDescription>
                      Busque y seleccione un item para agregar a la orden
                    </DialogDescription>
                  </DialogHeader>

                  {/* Filtro - fijo en la parte superior */}
                  <div className="flex gap-2 items-center px-4 pt-4 flex-shrink-0">
                    <span className="text-sm font-semibold">Buscar:</span>
                    <Input
                      className="max-w-md h-8 text-sm bg-yellow-100"
                      placeholder="Buscar por código o descripción..."
                      value={itemSearchQuery}
                      onChange={(e) => searchItems(e.target.value)}
                    />
                  </div>

                  {/* Tabla de items - con scroll */}
                  <div className="flex-1 overflow-y-auto px-4 py-4">
                    <div className="border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-blue-100">
                            <TableHead className="text-xs font-bold text-center w-32">
                              Código
                            </TableHead>
                            <TableHead className="text-xs font-bold min-w-[300px]">
                              Descripción
                            </TableHead>
                            <TableHead className="text-xs font-bold text-center w-24">
                              U.M.
                            </TableHead>
                            <TableHead className="text-xs font-bold text-right w-32">
                              Precio Unitario
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {items.map((item) => (
                            <TableRow
                              key={item.codigo}
                              className={`cursor-pointer transition-colors ${
                                selectedItem === item.codigo
                                  ? "bg-blue-200 hover:bg-blue-300"
                                  : "hover:bg-gray-50"
                              }`}
                              onClick={() => handleItemRowClick(item.codigo)}
                            >
                              <TableCell className="text-xs text-center">
                                {item.codigo}
                              </TableCell>
                              <TableCell className="text-xs">
                                {item.descripcion}
                              </TableCell>
                              <TableCell className="text-xs text-center">
                                {item.u_m}
                              </TableCell>
                              <TableCell className="text-xs text-right">
                                {item.precio_unitario
                                  ? Number(item.precio_unitario).toFixed(2)
                                  : "0.00"}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>

                  {/* Botones fijos en la parte inferior */}
                  <div className="flex gap-2 justify-start p-4 border-t bg-white flex-shrink-0">
                    <Button
                      className="h-8 px-4 text-xs bg-yellow-500 hover:bg-yellow-600"
                      onClick={handleSelectItem}
                      disabled={!selectedItem}
                    >
                      Seleccionar
                    </Button>
                    <Button
                      variant="outline"
                      className="h-8 px-4 text-xs"
                      onClick={() => {
                        setIsItemsModalOpen(false);
                        setSelectedItem(null);
                        setItemSearchQuery("");
                      }}
                    >
                      Cancelar
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              {/* Diálogo para subir Cotización */}
              <Dialog open={isUploadCotizacionDialogOpen} onOpenChange={setIsUploadCotizacionDialogOpen}>
                <DialogContent className="sm:max-w-[500px]">
                  <DialogHeader>
                    <DialogTitle>Subir Cotización</DialogTitle>
                    <DialogDescription>
                      Seleccione un archivo de cotización para la orden {currentOrdenTypeForUpload === "compra" ? "de compra" : "de servicio"} #{currentOrdenIdForUpload}
                    </DialogDescription>
                  </DialogHeader>

                  <div className="space-y-4 py-4">
                    {/* Input de archivo */}
                    <div className="border-2 border-dashed border-purple-300 rounded-lg p-6 text-center hover:border-purple-400 transition-colors">
                      <input
                        type="file"
                        id="file-upload-cotizacion"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                        onChange={handleFileCotizacionSelect}
                        className="hidden"
                      />
                      <label
                        htmlFor="file-upload-cotizacion"
                        className="cursor-pointer flex flex-col items-center"
                      >
                        <Upload className="h-12 w-12 text-purple-400 mb-3" />
                        <p className="text-sm font-semibold text-gray-700 mb-1">
                          Haz clic para seleccionar una cotización
                        </p>
                        <p className="text-xs text-gray-500">
                          PDF, Word, Excel, o Imágenes
                        </p>
                      </label>
                    </div>

                    {/* Vista previa del archivo seleccionado */}
                    {selectedFileCotizacion && (
                      <div className="bg-purple-50 border border-purple-200 rounded-lg p-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <FileText className="h-8 w-8 text-purple-600" />
                            <div>
                              <p className="text-sm font-semibold text-gray-900">
                                {selectedFileCotizacion.name}
                              </p>
                              <p className="text-xs text-gray-500">
                                {(selectedFileCotizacion.size / 1024).toFixed(2)} KB
                              </p>
                            </div>
                          </div>
                          <button
                            onClick={() => setSelectedFileCotizacion(null)}
                            className="text-gray-400 hover:text-red-600 transition-colors"
                            title="Eliminar archivo"
                          >
                            <X className="h-5 w-5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onClick={handleCloseUploadCotizacionDialog}
                    >
                      Cancelar
                    </Button>
                    <Button
                      onClick={handleConfirmUploadCotizacion}
                      disabled={!selectedFileCotizacion}
                      className="bg-purple-600 hover:bg-purple-700"
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      Confirmar Subida
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              {/* Diálogo Multifacturas */}
              <Dialog open={isMultifacturasOpen} onOpenChange={setIsMultifacturasOpen}>
                <DialogContent className="sm:max-w-[900px] max-h-[90vh] flex flex-col">
                  <DialogHeader>
                    <DialogTitle>Multifacturas</DialogTitle>
                    <DialogDescription>
                      Orden {multifacturasOrdenTipo === "compra" ? "de Compra" : "de Servicio"} #{multifacturasOrdenId}
                    </DialogDescription>
                  </DialogHeader>

                  {multifacturasLoading ? (
                    <div className="flex items-center justify-center py-10 text-sm text-gray-500">
                      Cargando registros...
                    </div>
                  ) : (
                    <div className="overflow-x-auto overflow-y-auto flex-1">
                      <table className="w-full border-collapse text-xs">
                        <thead className="sticky top-0 z-10">
                          <tr className="bg-gray-100">
                            <th className="border border-gray-300 px-2 py-2 text-left font-semibold whitespace-nowrap">Nro serie</th>
                            <th className="border border-gray-300 px-2 py-2 text-left font-semibold whitespace-nowrap">Nro factura</th>
                            <th className="border border-gray-300 px-2 py-2 text-left font-semibold whitespace-nowrap">Galones</th>
                            <th className="border border-gray-300 px-2 py-2 text-left font-semibold whitespace-nowrap">Proyecto</th>
                            <th className="border border-gray-300 px-2 py-2 text-left font-semibold whitespace-nowrap min-w-[150px]">Factura</th>
                            <th className="border border-gray-300 px-2 py-2 text-left font-semibold whitespace-nowrap min-w-[150px]">Guía</th>
                            <th className="border border-gray-300 px-2 py-2 w-8"></th>
                          </tr>
                        </thead>
                        <tbody>
                          {multifacturasRows.map((row, idx) => (
                            <tr key={idx} className="hover:bg-gray-50">
                              {(["nro_serie", "nro_factura", "galones", "proyecto"] as const).map((field) => (
                                <td key={field} className="border border-gray-300 p-1">
                                  <input
                                    type="text"
                                    value={row[field]}
                                    onChange={(e) => setMultifacturasRows(prev => prev.map((r, i) =>
                                      i === idx ? { ...r, [field]: e.target.value } : r
                                    ))}
                                    className="w-full h-7 px-1 border border-gray-200 rounded text-xs focus:outline-none focus:border-teal-400"
                                  />
                                </td>
                              ))}

                              {/* Columna Factura */}
                              <td className="border border-gray-300 p-1">
                                {row.url_factura && !row.file_factura ? (
                                  <div className="flex items-center gap-1">
                                    <a
                                      href={row.url_factura}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2 py-1 bg-orange-100 text-orange-700 rounded text-xs hover:bg-orange-200 truncate"
                                    >
                                      <ExternalLink className="h-3 w-3 shrink-0" />
                                      Ver factura
                                    </a>
                                    <button
                                      title="Reemplazar archivo"
                                      onClick={() => {
                                        const input = document.createElement("input");
                                        input.type = "file";
                                        input.accept = ".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx";
                                        input.onchange = (e) => {
                                          const file = (e.target as HTMLInputElement).files?.[0];
                                          if (file) setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, file_factura: file } : r));
                                        };
                                        input.click();
                                      }}
                                      className="text-blue-400 hover:text-blue-600 shrink-0 text-xs px-1 border border-blue-200 rounded"
                                    >
                                      ↺
                                    </button>
                                  </div>
                                ) : row.url_factura && row.file_factura ? (
                                  // Pendiente de reemplazo
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-1">
                                      <span className="text-gray-400 line-through truncate text-xs flex-1">actual</span>
                                      <button
                                        onClick={() => setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, file_factura: null } : r))}
                                        className="text-gray-300 hover:text-red-400 shrink-0 text-xs"
                                        title="Cancelar reemplazo"
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </div>
                                    <span className="inline-flex items-center gap-1 px-1 py-0.5 bg-amber-100 text-amber-700 rounded text-xs truncate w-full">
                                      <FileText className="h-3 w-3 shrink-0" />
                                      {row.file_factura.name}
                                    </span>
                                  </div>
                                ) : row.file_factura ? (
                                  <div className="flex items-center gap-1">
                                    <span className="inline-flex items-center gap-1 px-2 py-1 bg-green-100 text-green-700 rounded text-xs flex-1 truncate">
                                      <FileText className="h-3 w-3 shrink-0" />
                                      {row.file_factura.name}
                                    </span>
                                    <button
                                      onClick={() => setMultifacturasRows(prev => prev.map((r, i) =>
                                        i === idx ? { ...r, file_factura: null } : r
                                      ))}
                                      className="text-gray-400 hover:text-red-500 shrink-0"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <div
                                    className={`h-10 border-2 border-dashed rounded flex items-center justify-center text-xs cursor-pointer transition-colors ${
                                      row.dragging_factura
                                        ? "border-teal-400 bg-teal-50 text-teal-600"
                                        : "border-gray-300 text-gray-400 hover:border-teal-300 hover:text-teal-500"
                                    }`}
                                    onDragOver={(e) => { e.preventDefault(); setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, dragging_factura: true } : r)); }}
                                    onDragLeave={() => setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, dragging_factura: false } : r))}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      const file = e.dataTransfer.files[0];
                                      if (file) setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, file_factura: file, dragging_factura: false } : r));
                                    }}
                                    onClick={() => {
                                      const input = document.createElement("input");
                                      input.type = "file";
                                      input.accept = ".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx";
                                      input.onchange = (e) => {
                                        const file = (e.target as HTMLInputElement).files?.[0];
                                        if (file) setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, file_factura: file } : r));
                                      };
                                      input.click();
                                    }}
                                  >
                                    Arrastra o haz clic
                                  </div>
                                )}
                              </td>

                              {/* Columna Guía */}
                              <td className="border border-gray-300 p-1">
                                {row.url_guia && !row.file_guia ? (
                                  <div className="flex items-center gap-1">
                                    <a
                                      href={row.url_guia}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-700 rounded text-xs hover:bg-blue-200 truncate"
                                    >
                                      <ExternalLink className="h-3 w-3 shrink-0" />
                                      Ver guía
                                    </a>
                                    <button
                                      title="Reemplazar archivo"
                                      onClick={() => {
                                        const input = document.createElement("input");
                                        input.type = "file";
                                        input.accept = ".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx";
                                        input.onchange = (e) => {
                                          const file = (e.target as HTMLInputElement).files?.[0];
                                          if (file) setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, file_guia: file } : r));
                                        };
                                        input.click();
                                      }}
                                      className="text-blue-400 hover:text-blue-600 shrink-0 text-xs px-1 border border-blue-200 rounded"
                                    >
                                      ↺
                                    </button>
                                  </div>
                                ) : row.url_guia && row.file_guia ? (
                                  // Pendiente de reemplazo
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-1">
                                      <span className="text-gray-400 line-through truncate text-xs flex-1">actual</span>
                                      <button
                                        onClick={() => setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, file_guia: null } : r))}
                                        className="text-gray-300 hover:text-red-400 shrink-0 text-xs"
                                        title="Cancelar reemplazo"
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </div>
                                    <span className="inline-flex items-center gap-1 px-1 py-0.5 bg-amber-100 text-amber-700 rounded text-xs truncate w-full">
                                      <FileText className="h-3 w-3 shrink-0" />
                                      {row.file_guia.name}
                                    </span>
                                  </div>
                                ) : row.file_guia ? (
                                  <div className="flex items-center gap-1">
                                    <span className="inline-flex items-center gap-1 px-2 py-1 bg-green-100 text-green-700 rounded text-xs flex-1 truncate">
                                      <FileText className="h-3 w-3 shrink-0" />
                                      {row.file_guia.name}
                                    </span>
                                    <button
                                      onClick={() => setMultifacturasRows(prev => prev.map((r, i) =>
                                        i === idx ? { ...r, file_guia: null } : r
                                      ))}
                                      className="text-gray-400 hover:text-red-500 shrink-0"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <div
                                    className={`h-10 border-2 border-dashed rounded flex items-center justify-center text-xs cursor-pointer transition-colors ${
                                      row.dragging_guia
                                        ? "border-blue-400 bg-blue-50 text-blue-600"
                                        : "border-gray-300 text-gray-400 hover:border-blue-300 hover:text-blue-500"
                                    }`}
                                    onDragOver={(e) => { e.preventDefault(); setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, dragging_guia: true } : r)); }}
                                    onDragLeave={() => setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, dragging_guia: false } : r))}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      const file = e.dataTransfer.files[0];
                                      if (file) setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, file_guia: file, dragging_guia: false } : r));
                                    }}
                                    onClick={() => {
                                      const input = document.createElement("input");
                                      input.type = "file";
                                      input.accept = ".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx";
                                      input.onchange = (e) => {
                                        const file = (e.target as HTMLInputElement).files?.[0];
                                        if (file) setMultifacturasRows(prev => prev.map((r, i) => i === idx ? { ...r, file_guia: file } : r));
                                      };
                                      input.click();
                                    }}
                                  >
                                    Arrastra o haz clic
                                  </div>
                                )}
                              </td>

                              <td className="border border-gray-300 p-1 text-center">
                                <button
                                  onClick={() => setMultifacturasRows(prev => prev.filter((_, i) => i !== idx))}
                                  className="w-6 h-6 flex items-center justify-center bg-red-500 hover:bg-red-600 text-white rounded text-xs font-bold mx-auto"
                                >
                                  X
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="flex justify-between items-center pt-2 border-t mt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setMultifacturasRows(prev => [...prev, { nro_serie: "", nro_factura: "", galones: "", proyecto: "" }])}
                      className="text-xs"
                      disabled={multifacturasLoading || multifacturasSaving}
                    >
                      + Agregar fila
                    </Button>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={multifacturasSaving || multifacturasLoading || !multifacturasOrdenId}
                        onClick={async () => {
                          if (!multifacturasOrdenId) return;
                          setMultifacturasSaving(true);
                          try {
                            const ordenApi = multifacturasOrdenTipo === "compra" ? ordenesCompraApi : ordenesServicioApi;

                            // 1. Guardar filas de texto → obtener IDs
                            const saved = await ordenApi.saveMultifacturas(
                              multifacturasOrdenId,
                              multifacturasRows.map(r => ({
                                id_detalle: r.id_detalle,
                                nro_serie: r.nro_serie,
                                nro_factura: r.nro_factura,
                                galones: r.galones,
                                proyecto: r.proyecto,
                              }))
                            );

                            // 2. Subir archivos pendientes usando los IDs recién obtenidos
                            const updatedRows = await Promise.all(
                              multifacturasRows.map(async (row, i) => {
                                const detalleId = saved[i]?.id_detalle ?? row.id_detalle;
                                let url_factura = row.url_factura;
                                let url_guia = row.url_guia;

                                if (row.file_factura && detalleId) {
                                  const fd = new FormData();
                                  fd.append("file", row.file_factura);
                                  const res = await ordenApi.uploadMultifacturaFactura(multifacturasOrdenId, detalleId, fd);
                                  url_factura = res.fileUrl;
                                }
                                if (row.file_guia && detalleId) {
                                  const fd = new FormData();
                                  fd.append("file", row.file_guia);
                                  const res = await ordenApi.uploadMultifacturaGuia(multifacturasOrdenId, detalleId, fd);
                                  url_guia = res.fileUrl;
                                }

                                return {
                                  ...row,
                                  id_detalle: detalleId,
                                  url_factura,
                                  url_guia,
                                  file_factura: null,
                                  file_guia: null,
                                };
                              })
                            );

                            setMultifacturasRows(updatedRows);
                            toast.success("Guardado exitosamente");
                          } catch {
                            toast.error("Error al guardar");
                          } finally {
                            setMultifacturasSaving(false);
                          }
                        }}
                        className="bg-teal-600 hover:bg-teal-700 text-white text-xs"
                      >
                        {multifacturasSaving ? "Guardando..." : "Guardar"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setIsMultifacturasOpen(false)}
                        className="text-xs"
                      >
                        Cerrar
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>

              {/* Diálogo para subir Factura */}
              <Dialog open={isUploadFacturaDialogOpen} onOpenChange={setIsUploadFacturaDialogOpen}>
                <DialogContent className="sm:max-w-[500px]">
                  <DialogHeader>
                    <DialogTitle>Subir Factura</DialogTitle>
                    <DialogDescription>
                      Seleccione un archivo de factura para la orden {currentOrdenTypeForUpload === "compra" ? "de compra" : "de servicio"} #{currentOrdenIdForUpload}
                    </DialogDescription>
                  </DialogHeader>

                  <div className="space-y-4 py-4">
                    {/* Input de archivo */}
                    <div className="border-2 border-dashed border-orange-300 rounded-lg p-6 text-center hover:border-orange-400 transition-colors">
                      <input
                        type="file"
                        id="file-upload-factura"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                        onChange={handleFileFacturaSelect}
                        className="hidden"
                      />
                      <label
                        htmlFor="file-upload-factura"
                        className="cursor-pointer flex flex-col items-center"
                      >
                        <Upload className="h-12 w-12 text-orange-400 mb-3" />
                        <p className="text-sm font-semibold text-gray-700 mb-1">
                          Haz clic para seleccionar una factura
                        </p>
                        <p className="text-xs text-gray-500">
                          PDF, Word, Excel, o Imágenes
                        </p>
                      </label>
                    </div>

                    {/* Vista previa del archivo seleccionado */}
                    {selectedFileFactura && (
                      <div className="bg-orange-50 border border-orange-200 rounded-lg p-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <FileText className="h-8 w-8 text-orange-600" />
                            <div>
                              <p className="text-sm font-semibold text-gray-900">
                                {selectedFileFactura.name}
                              </p>
                              <p className="text-xs text-gray-500">
                                {(selectedFileFactura.size / 1024).toFixed(2)} KB
                              </p>
                            </div>
                          </div>
                          <button
                            onClick={() => setSelectedFileFactura(null)}
                            className="text-gray-400 hover:text-red-600 transition-colors"
                            title="Eliminar archivo"
                          >
                            <X className="h-5 w-5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onClick={handleCloseUploadFacturaDialog}
                    >
                      Cancelar
                    </Button>
                    <Button
                      onClick={handleConfirmUploadFactura}
                      disabled={!selectedFileFactura}
                      className="bg-orange-600 hover:bg-orange-700"
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      Confirmar Subida
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              {/* Diálogo para subir Guía de Remisión Transportistas */}
              <Dialog open={isUploadGuiaTransDialogOpen} onOpenChange={(open) => { if (!open) handleCloseUploadGuiaTransDialog(); }}>
                <DialogContent className="sm:max-w-[500px]">
                  <DialogHeader>
                    <DialogTitle>Subir Guía de Remisión Transportistas</DialogTitle>
                    <DialogDescription>
                      Seleccione el archivo de la guía de remisión transportistas para la orden {currentOrdenTypeForUpload === "compra" ? "de compra" : "de servicio"} #{currentOrdenIdForUpload}
                    </DialogDescription>
                  </DialogHeader>

                  <div className="space-y-4 py-4">
                    <div className="border-2 border-dashed border-teal-300 rounded-lg p-6 text-center hover:border-teal-400 transition-colors">
                      <input
                        type="file"
                        id="file-upload-guia-trans"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                        onChange={handleFileGuiaTransSelect}
                        className="hidden"
                      />
                      <label
                        htmlFor="file-upload-guia-trans"
                        className="cursor-pointer flex flex-col items-center"
                      >
                        <Upload className="h-12 w-12 text-teal-400 mb-3" />
                        <p className="text-sm font-semibold text-gray-700 mb-1">
                          Haz clic para seleccionar la guía
                        </p>
                        <p className="text-xs text-gray-500">
                          PDF, Word, Excel, o Imágenes
                        </p>
                      </label>
                    </div>

                    {selectedFileGuiaTrans && (
                      <div className="bg-teal-50 border border-teal-200 rounded-lg p-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <FileText className="h-8 w-8 text-teal-600" />
                            <div>
                              <p className="text-sm font-semibold text-gray-900">
                                {selectedFileGuiaTrans.name}
                              </p>
                              <p className="text-xs text-gray-500">
                                {(selectedFileGuiaTrans.size / 1024).toFixed(2)} KB
                              </p>
                            </div>
                          </div>
                          <button
                            onClick={() => setSelectedFileGuiaTrans(null)}
                            className="text-gray-400 hover:text-red-600 transition-colors"
                            title="Quitar archivo"
                          >
                            <X className="h-5 w-5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={handleCloseUploadGuiaTransDialog}>
                      Cancelar
                    </Button>
                    <Button
                      onClick={handleConfirmUploadGuiaTrans}
                      disabled={!selectedFileGuiaTrans || isUploadingGuiaTrans}
                      className="bg-teal-600 hover:bg-teal-700"
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      Confirmar Subida
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              {/* Diálogo de confirmación de identidad antes de guardar */}
              <LoginConfirmDialog
                open={isLoginConfirmOpen}
                onOpenChange={(open) => {
                  setIsLoginConfirmOpen(open);
                  if (!open) setIsSavingOrden(false);
                }}
                titulo="Confirmar identidad"
                descripcion={`Ingrese sus credenciales para ${ordenEditandoId ? 'actualizar' : 'guardar'} la orden de ${tipoOrden}.`}
                onSuccess={(usuario) => {
                  setIsLoginConfirmOpen(false);
                  executeOrdenSave(usuario);
                }}
              />
        </div>
      </div>
    </div>
  );
}
