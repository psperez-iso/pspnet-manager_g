export type SupportCategoryKey =
  | 'getting_started'
  | 'installations_turbines'
  | 'inventory_ip'
  | 'diagrams'
  | 'sync_teamwork'
  | 'validation_exports'
  | 'assistant_diagnostics';

export const SUPPORT_CATEGORY_LABELS: Record<SupportCategoryKey, string> = {
  getting_started: 'Primeros Pasos, Buscador y Offline',
  installations_turbines: 'Instalaciones, Aeros y Fauna',
  inventory_ip: 'Inventario, Armarios e IPv4/VLAN',
  diagrams: 'Esquemas de Red (3 Modos)',
  sync_teamwork: 'Sincronización y Trabajo en Equipo',
  validation_exports: 'Validación Oficial y Exportaciones',
  assistant_diagnostics: 'Asistente Técnico y Diagnóstico',
};

export interface SupportGuideArticle {
  id: string;
  category: SupportCategoryKey;
  title: string;
  summary: string;
  route: string;
  routeLabel: string;
  steps: string[];
  keywords: string[];
}

export interface SupportFaqItem {
  id: string;
  category: SupportCategoryKey;
  question: string;
  answer: string;
  keywords: string[];
}

export const SUPPORT_GUIDE_ARTICLES: readonly SupportGuideArticle[] = [
  {
    id: 'guide-onboarding-pwa',
    category: 'getting_started',
    title: 'Puesta en marcha inicial e instalación como App Offline',
    summary:
      'Cómo arrancar PSPnet Manager por primera vez, identificar tu ordenador y dejar la aplicación instalada para usarla en campo sin cobertura.',
    route: '/',
    routeLabel: 'Ir a Inicio',
    steps: [
      'Al abrir la aplicación limpia por primera vez, escribe un nombre reconocible para tu equipo (por ejemplo «Portátil Campo» o «PC Oficina») y pulsa «Vincular carpeta de backups y sincronizar automáticamente».',
      'Si en esa carpeta ya existían copias .json, la aplicación cargará automáticamente la más reciente y quedará lista en estado verde (Sincronizado).',
      'Para trabajar en subestaciones o parques sin internet, pulsa el botón «Instalar App» en la barra lateral izquierda (o el icono de instalación de la barra de direcciones de Chrome/Edge). Una vez instalada, podrás abrirla desde el escritorio aunque no tengas conexión.',
      'En la esquina superior izquierda dispones en cualquier momento del conmutador Claro / Oscuro para adaptar el contraste a oficina o exteriores.',
    ],
    keywords: [
      'bienvenida',
      'instalar',
      'offline',
      'sin internet',
      'campo',
      'tablet',
      'pwa',
      'tema claro',
      'oscuro',
      'alias',
    ],
  },
  {
    id: 'guide-ctrl-k-search',
    category: 'getting_started',
    title: 'Buscador Global Instantáneo (Atajo Ctrl + K)',
    summary:
      'Localiza en milisegundos cualquier dirección IP, número de serie, equipo, VLAN, armario, parque o aerogenerador desde cualquier pantalla.',
    route: '/',
    routeLabel: 'Probar desde Inicio',
    steps: [
      'Pulsa la combinación de teclas Ctrl + K (o haz clic en la barra superior «Buscar IP, equipo, serie, VLAN, aero…»).',
      'Escribe cualquier dato parcial: una IP (ej. 10.205.40.12), una marca o modelo (Fortigate), un número de serie, una VLAN (VLAN 50), un parque o un aerogenerador (AE14).',
      'Usa las flechas arriba/abajo y pulsa Enter para abrir su ficha, o pulsa el botón «Esquema» (Shift + Enter) para abrir directamente el plano de esa planta y centrar la cámara sobre el equipo.',
    ],
    keywords: [
      'buscar',
      'buscador',
      'ctrl+k',
      'ctrl k',
      'localizar',
      'rapido',
      'serie',
      'centrar esquema',
    ],
  },
  {
    id: 'guide-installations-turbines',
    category: 'installations_turbines',
    title: 'Gestión de Instalaciones, Aerogeneradores y Sistemas Ambientales',
    summary:
      'Alta y edición de parques eólicos, plantas fotovoltaicas, SETs de evacuación, máquinas eólicas y vigilancia de avifauna/quirópteros.',
    route: '/instalaciones',
    routeLabel: 'Abrir Instalaciones',
    steps: [
      'En «Instalaciones» pulsa «Nueva instalación» para registrar parques eólicos, plantas FV, BESS, termosolares o subestaciones (SET), indicando potencias nominal/liberada, ubicación y la SET en la que evacúa.',
      'En parques eólicos indica el número de máquinas, sus tecnólogos (Omterra, Vestas, Gamesa, Nordex…) y si disponen de sistemas de Avifauna (Automática o Manual) y Quirópteros.',
      'La aplicación crea y mantiene sincronizadas automáticamente todas las unidades individuales en la sección «Aerogeneradores», donde puedes detallar modelo, tipo de PLC y versiones de software/alarmas máquina a máquina.',
    ],
    keywords: [
      'parque eolico',
      'fotovoltaica',
      'subestacion',
      'set',
      'evacuacion',
      'potencia nominal',
      'aerogeneradores',
      'avifauna',
      'quiropteros',
      'omterra',
    ],
  },
  {
    id: 'guide-inventory-ip',
    category: 'inventory_ip',
    title: 'Inventario de Red, Armarios y Direccionamiento IPv4 / VLAN',
    summary:
      'Cómo organizar los armarios/ubicaciones, dar de alta equipos de comunicaciones y configurar sus bocas, IPs locales, NAT, VRF y subredes CIDR.',
    route: '/inventario',
    routeLabel: 'Abrir Inventario',
    steps: [
      'Selecciona una instalación y pulsa «Armarios» para crear sus bastidores, casetas o cuadros (ej. Armario Rack Comunicaciones, Armario Control SCADA).',
      'Pulsa «Redes CIDR» para declarar los segmentos IPv4 y VLANs de la planta (con cálculo automático de rango útil y color identificativo).',
      'Añade cada equipo con «Nuevo dispositivo» (Router, Firewall, Switch, PPC, SCADA, RTU, PLC…) y pulsa el botón «IPs» de su fila para registrar tanto sus bocas físicas (ETH, Fibra, Serie) como sus direcciones IP Locales, Corporativas/NAT o Telecontrol, vinculando cada IP NAT con su IP local y su Firewall.',
      'Si varios elementos similares (por ejemplo decenas de Trackers solares) saturan la vista, activa la selección múltiple y pulsa «Combinar seleccionados en cuadro».',
    ],
    keywords: [
      'inventario',
      'dispositivos',
      'armarios',
      'ip',
      'ipv4',
      'mascara',
      'cidr',
      'gateway',
      'vlan',
      'nat',
      'vrf',
      'puertos',
      'bocas',
      'combinar',
    ],
  },
  {
    id: 'guide-diagrams',
    category: 'diagrams',
    title: 'Editor de Esquemas de Red (3 Modos Independientes y Bloqueo)',
    summary:
      'Diseño visual de topologías en modos Con armarios, Sin armarios y Simple 3D, estilos personalizados y exportación de planos PDF.',
    route: '/esquemas',
    routeLabel: 'Abrir Esquemas',
    steps: [
      'Elige entre las 3 vistas independientes de cada planta: «Con armarios» (equipos agrupados dentro de sus cuadros), «Sin armarios» (topología lógica limpia) y «Simple» (iconos realistas en 3D y logotipos de tecnólogos). Mover nodos en un modo no descoloca los otros dos.',
      'Pulsa «Editar esquema» para arrastrar equipos, unir bocas tirando líneas entre puertos, añadir barras Multi-VLAN o insertar iconos libres (Nube WAN, Centro de Control o Logos de Tecnólogos).',
      'En «Con armarios» pulsa el botón «Estilo» de cualquier armario para personalizar su color, tipo de borde o relleno (o replicarlo a todos los armarios de ese esquema). Haz doble clic en una línea libre para cambiar su color o trazo.',
      'Cuando termines de colocar un modo, pulsa «Validar / Bloquear modo»: el esquema pasará automáticamente a modo visualización con candado para evitar desplazamientos accidentales. Usa el botón «PDF» superior para descargar el plano en A4 apaisado (fondo claro neutro u oscuro).',
    ],
    keywords: [
      'esquemas',
      'topologia',
      'planos',
      'con armarios',
      'sin armarios',
      'simple',
      'iconos 3d',
      'logos',
      'bloquear',
      'pdf',
      'estilo armario',
    ],
  },
  {
    id: 'guide-sync-merge',
    category: 'sync_teamwork',
    title: 'Uso diario de la Sincronización, Backups JSON y Fusión en Equipo',
    summary:
      'Cómo guardar tus cambios en la carpeta compartida, interpretar el semáforo de sincronización y unir el trabajo de varios compañeros sin pisarse.',
    route: '/administracion?sec=admin-sec-sync',
    routeLabel: 'Ver Sincronización',
    steps: [
      'El botón superior «Sincronización» actúa como semáforo: Verde significa que tus datos coinciden al 100 % con el último JSON de la carpeta; Ámbar indica que partiste sincronizado y estás editando cambios nuevos; Rojo avisa de que el archivo de la carpeta tiene diferencias pendientes de revisar.',
      'Si compartes carpeta (OneDrive, Google Drive o red local) con otros compañeros, verás un aviso compacto ámbar en la barra superior si otro equipo tiene modificaciones sin guardar aún en JSON, y recibirás una alerta preventiva antes de sobrescribir o importar.',
      'Al terminar tu trabajo, abre el botón «Sincronización» y pulsa «Guardar estado actual en carpeta» para generar una copia fechada con hora oficial de España y dejar tu equipo al día.',
      'Si tú has editado el Parque A y otro compañero ha guardado cambios en el Parque B dentro de un JSON, pulsa «Fusionar parques…»: podrás marcar únicamente el Parque B para incorporarlo a tu ordenador en segundos sin perder ni sobrescribir tu Parque A.',
    ],
    keywords: [
      'sincronizacion',
      'backup',
      'json',
      'carpeta',
      'semaforo',
      'verde',
      'ambar',
      'rojo',
      'fusionar',
      'merge',
      'equipo',
      'compañero',
      'deshacer',
    ],
  },
  {
    id: 'guide-validation-exports',
    category: 'validation_exports',
    title: 'Validación Oficial (v1, v2…) y Centro de Exportación Documental',
    summary:
      'Auditoría pre-validación con aprobación de avisos, control de versiones oficiales y descarga de Excels, PDFs y Paquete Completo .ZIP.',
    route: '/exportaciones',
    routeLabel: 'Abrir Exportaciones',
    steps: [
      'En «Validación y Versiones» revisa el Checklist automático de la planta. Si algún aviso corresponde a una configuración normal de esa instalación, pulsa «Validar / Es normal» para dejar constancia de que ha sido comprobado.',
      'Pulsa «Validar y emitir v1» para congelar una versión oficial inmutable. Si más adelante alguien modifica cualquier dato de esa planta (incluso su potencia nominal), pasará automáticamente a «Pendiente de revisión» y te mostrará arriba exactamente qué cambió (antes → ahora) para aprobar una v2 o volver a v1.',
      'En «Exportación Documental» elige el alcance (Todas, Una instalación o Varias a la carta filtradas por tipología o SET), selecciona el estilo de Excel («Ejecutivo / Reunión» con tablas filtrables y colores o «Bruto / Datos Planos» para BI) y descarga cualquier entregable individual (Inventarios, Mapa de Parcheo, Matriz NAT/Firewalls, Vigilancia Ambiental sin IPs, Dossier As-Built PDF con planos de alta fidelidad o Auditoría IP).',
      'Con «Descargar Paquete Completo (.zip)» obtendrás todos los documentos ordenados por carpetas junto con el Libro Maestro Consolidado (con Portada navegable y Dashboard de gráficos).',
    ],
    keywords: [
      'validacion',
      'versiones',
      'v1',
      'checklist',
      'exportacion',
      'excel',
      'ejecutivo',
      'bruto',
      'zip',
      'dossier',
      'as-built',
      'patching',
      'parcheo',
      'dashboard',
    ],
  },
  {
    id: 'guide-imports-assistant',
    category: 'assistant_diagnostics',
    title: 'Carga Masiva de Plantillas Excel/CSV y Herramientas de Diagnóstico',
    summary:
      'Carga masiva mediante plantillas inteligentes con vista previa de cambios y herramientas locales de consulta y resolución de averías.',
    route: '/importaciones',
    routeLabel: 'Abrir Plantillas Inteligentes',
    steps: [
      'En «Plantillas Inteligentes» descarga las Plantillas Inteligentes Excel (con desplegables oficiales y manual incluido) para dar de alta parques completos, redes o aerogeneradores, revisando siempre la vista previa de altas/modificaciones antes de aplicar.',
      'En «Asistente Técnico → Consultas y Auditoría Local» escribe preguntas en español (por ejemplo una IP exacta, «Camino entre Firewall y PPC» o «¿Qué IPs duplicadas hay?»). Cada respuesta distingue claramente entre Dato registrado, Resultado calculado, Hipótesis, Comprobación recomendada y No disponible.',
      'En la pestaña «Diagnóstico Guiado» (o pulsando el icono de estetoscopio en cualquier equipo de Inventario) inicia una sesión de diagnóstico ante una caída de red o telecontrol: marca cada paso como OK / Fallo / N/A, anota tus mediciones de campo y exporta el informe final en Excel o PDF.',
    ],
    keywords: [
      'importar',
      'plantilla',
      'csv',
      'asistente',
      'consultas',
      'diagnostico',
      'averias',
      'fallo',
      'ping',
      'camino',
    ],
  },
];

export const SUPPORT_FAQ_ITEMS: readonly SupportFaqItem[] = [
  {
    id: 'faq-offline-field',
    category: 'getting_started',
    question: '¿Puedo abrir y usar PSPnet Manager en una subestación o parque sin cobertura de internet?',
    answer:
      'Sí. Todos tus datos residen localmente en tu navegador. Si pulsas «Instalar App» en la barra lateral izquierda mientras tienes conexión en la oficina, todos los archivos del programa quedan guardados en tu equipo para abrir la aplicación en mitad del campo totalmente offline, consultar IPs, editar esquemas y generar PDFs o Excels.',
    keywords: ['offline', 'sin cobertura', 'sin red', 'campo', 'instalar', 'internet'],
  },
  {
    id: 'faq-privacy-cloud',
    category: 'getting_started',
    question: '¿Las direcciones IP, NATs o configuraciones de firewalls se envían a algún servidor externo?',
    answer:
      'Nunca. PSPnet Manager funciona 100 % en local dentro de tu navegador sin servidores intermedios, sin telemetría y sin inteligencia artificial externa. Los únicos archivos que salen son los backups .json, Excels, PDFs o ZIPs que tú decides guardar en tu ordenador o carpeta corporativa.',
    keywords: ['privacidad', 'seguridad', 'servidor', 'nube', 'datos', 'ciberseguridad'],
  },
  {
    id: 'faq-sync-colors',
    category: 'sync_teamwork',
    question: '¿Qué significan los colores Verde, Ámbar y Rojo del botón superior «Sincronización»?',
    answer:
      'Verde indica que tus datos actuales coinciden exactamente (0 diferencias) con la copia JSON más reciente de tu carpeta vinculada. Ámbar indica que empezaste la sesión sincronizado y estás realizando cambios locales pendientes de guardar. Rojo advierte de que aún no has exportado copia o de que el archivo JSON de la carpeta contiene cambios distintos a los tuyos.',
    keywords: ['semaforo', 'colores', 'verde', 'ambar', 'naranja', 'rojo', 'sincronizacion'],
  },
  {
    id: 'faq-team-collision',
    category: 'sync_teamwork',
    question: '¿Cómo evitamos pisarnos el trabajo si dos compañeros usamos la misma carpeta compartida?',
    answer:
      'Primero, asigna un nombre claro a tu ordenador con «Renombrar equipo» dentro del botón Sincronización. Cuando otro compañero edite algo, verás un aviso ámbar arriba indicando qué equipo tiene cambios sin guardar. Y si ambos habéis editado parques distintos a la vez, utiliza el botón «Fusionar parques…» para traer únicamente las instalaciones que editó tu compañero sin sobrescribir las tuyas.',
    keywords: ['compañero', 'pisar', 'multiusuario', 'varios equipos', 'onedrive', 'drive', 'fusionar', 'merge'],
  },
  {
    id: 'faq-undo-mistake',
    category: 'sync_teamwork',
    question: 'He borrado o modificado algo por error, ¿cómo vuelvo atrás?',
    answer:
      'Tienes dos niveles de protección: 1) En la barra superior derecha aparece siempre el botón «Deshacer cambio» (y «Revertir cambio»), que te muestra qué operación vas a deshacer y restaura el punto anterior. 2) Cuando eliminas dispositivos, armarios, redes o instalaciones, aparece además una barra inferior de recuperación rápida y quedan listados en «Administración → Cola Deshacer».',
    keywords: ['deshacer', 'borrar', 'error', 'recuperar', 'eliminado', 'revertir'],
  },
  {
    id: 'faq-ctrl-k-center',
    category: 'getting_started',
    question: '¿Cómo puedo localizar rápidamente a qué parque y armario pertenece una IP concreta?',
    answer:
      'Pulsa Ctrl + K desde cualquier pantalla y escribe la dirección IP (o parte de ella). Verás al instante el equipo, su armario y su planta; pulsa «Ver en Inventario» para abrir su tabla filtrada o «Esquema» para abrir el plano de esa planta centrado directamente sobre el dispositivo.',
    keywords: ['buscar ip', 'ctrl+k', 'encontrar', 'donde esta', 'esquema'],
  },
  {
    id: 'faq-duplicate-ip',
    category: 'inventory_ip',
    question: '¿Por qué la aplicación me permite guardar una IP duplicada o un gateway fuera de subred?',
    answer:
      'Por diseño de ingeniería real: al documentar plantas existentes (As-Built) es habitual encontrar colisiones reales o configuraciones heredadas que deben inventariarse para poder depurarlas. La aplicación permite guardarlas sin bloquearte, pero las marca inmediatamente con alerta visual roja/ámbar en Inventario, en el Checklist de Validación y en el informe de «Auditoría de Salud y Conflictos IP».',
    keywords: ['ip duplicada', 'repetida', 'conflicto', 'gateway', 'error ip', 'guardar'],
  },
  {
    id: 'faq-three-diagram-modes',
    category: 'diagrams',
    question: 'Si muevo o recoloco iconos en el «Esquema Simple», ¿se descoloca mi esquema «Con armarios»?',
    answer:
      'No. Las posiciones, tamaños, estilos de líneas y bloqueos de «Con armarios», «Sin armarios» y «Simple» se guardan de forma totalmente independiente. Puedes diseñar una vista ejecutiva con iconos 3D y logos en Simple manteniendo intacto el plano técnico detallado por armarios.',
    keywords: ['mover', 'descolocar', 'modos', 'con armarios', 'simple', 'independiente'],
  },
  {
    id: 'faq-lock-diagram',
    category: 'diagrams',
    question: '¿Qué ocurre al pulsar «Validar / Bloquear modo» en un esquema?',
    answer:
      'El modo activo queda protegido con un candado para que ningún equipo, armario o línea pueda desplazarse accidentalmente, y si estabas en modo edición cambia de forma automática a modo visualización. Puedes desbloquearlo cuando necesites hacer una reforma.',
    keywords: ['bloquear', 'candado', 'validar esquema', 'modo visualizacion'],
  },
  {
    id: 'faq-tech-logos-modes',
    category: 'diagrams',
    question: '¿Cómo funcionan los 4 modos de Logos de Tecnólogos (Logo 3D, Placa 3D, Logo Oficial y Personalizado)?',
    answer:
      'En «Administración → Logos Tecnólogos» puedes alternar con un clic todos los logotipos entre «Logo 3D» (letras/emblema extruidos sin caja), «Placa 3D» (placa rectangular biselada), «Logo Oficial» (logotipo 2D corporativo propio de cada marca) y «Personalizado». Cualquier cambio individual o imagen subida en un tecnólogo concreto se conserva siempre guardado dentro de «Personalizado».',
    keywords: ['logos', 'tecnologos', 'placa 3d', 'logo 3d', 'oficial', 'personalizado', 'omterra'],
  },
  {
    id: 'faq-deleted-icons-restore',
    category: 'diagrams',
    question: 'Si elimino iconos que no utilizo y más adelante pulso «Restaurar», ¿vuelven a aparecer?',
    answer:
      'Tú decides en ese momento: siempre que pulses «Restaurar» en cualquier catálogo de iconos, la aplicación te preguntará si prefieres restaurar únicamente los nombres/estilos manteniendo ocultos los iconos eliminados, o si deseas restaurar incluyendo también todos los iconos eliminados.',
    keywords: ['eliminar icono', 'restaurar iconos', 'borrados', 'recuperar iconos'],
  },
  {
    id: 'faq-rename-technologist',
    category: 'installations_turbines',
    question: 'Si cambia el nombre comercial de un tecnólogo (ej. a Omterra), ¿tengo que editar cada aerogenerador uno a uno?',
    answer:
      'No. Ve a «Administración → Tecnólogos» y pulsa el icono del lápiz (✎) junto al tecnólogo que quieras renombrar. Al guardar el nuevo nombre, la aplicación actualiza automáticamente en cascada todas las fichas de instalaciones y todos los aerogeneradores existentes conservando sus modelos, PLCs y versiones.',
    keywords: ['renombrar tecnologo', 'cambiar nombre', 'omterra', 'cascada', 'lapiz'],
  },
  {
    id: 'faq-validation-pending-review',
    category: 'validation_exports',
    question: '¿Por qué una planta que estaba «Validada» ha pasado sola a «Pendiente de revisión»?',
    answer:
      'Para garantizar rigor documental: cuando una planta tiene una versión oficial emitida (ej. v1) y se modifica cualquier dato maestro (como su potencia nominal), dispositivo, IP o enlace, pasa automáticamente a «Pendiente de revisión» conservando intacta la foto de v1. Al entrar en «Validación y Versiones» verás un cuadro con los cambios exactos (antes → ahora) para aprobarlos como v2 o descartarlos volviendo a v1.',
    keywords: ['pendiente de revision', 'cambio estado', 'validada', 'potencia nominal', 'aprobar cambios', 'v2'],
  },
  {
    id: 'faq-checklist-normal-warning',
    category: 'validation_exports',
    question: 'El Checklist de Validación marca un aviso que en mi planta es normal, ¿puedo validarlo?',
    answer:
      'Sí. En «Validación y Versiones» cada aviso o error incluye el botón «Validar / Es normal» (y «Dar apartado por comprobado»). Al pulsarlo deja de contabilizarse como incidencia pendiente y queda registrado con sello «COMPROBADO Y VALIDADO» y fecha/hora.',
    keywords: ['aviso normal', 'checklist', 'comprobado', 'ignorar aviso', 'validar punto'],
  },
  {
    id: 'faq-excel-executive-vs-raw',
    category: 'validation_exports',
    question: '¿Qué diferencia hay entre exportar Excel en formato «Ejecutivo / Reunión» y «Bruto / Datos Planos»?',
    answer:
      'El formato «Ejecutivo / Reunión» incluye cabecera corporativa, paneles inmovilizados, tablas nativas de Excel con autofiltros desplegables ya activados, anchos autoajustados y semáforos suaves de color. El formato «Bruto / Datos Planos» coloca los nombres de columna estrictamente en la fila 1 sin celdas combinadas, ideal para cruzar datos con PowerBI, tablas dinámicas o scripts.',
    keywords: ['ejecutivo', 'bruto', 'excel', 'powerbi', 'tablas dinamicas', 'filtros'],
  },
  {
    id: 'faq-assistant-ping',
    category: 'assistant_diagnostics',
    question: '¿El Asistente Técnico Local ejecuta ping reales o inventa conexiones entre equipos de la misma subred?',
    answer:
      'Ninguna de las dos cosas: el Asistente nunca simula haber ejecutado ping/Telnet (te indica los comandos exactos en «Comprobación recomendada» junto a los datos IP/Gateway registrados) ni asume enlaces físicos por el mero hecho de compartir rango IPv4, calculando caminos únicamente sobre enlaces documentados en Esquemas.',
    keywords: ['asistente', 'ping', 'telnet', 'camino', 'subred', 'enlaces'],
  },
];
