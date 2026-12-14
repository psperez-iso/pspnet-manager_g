# PSPnet Manager

Aplicación web **local-first**, instalable offline (**PWA**), individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones, sincronización y fusión multi-dispositivo, validación oficial versionada, exportación documental y diagnóstico técnico guiado.

## Estado actual: v0.7.1 (Fases 1 a 7 + Mejoras Offline, Buscador Global, Fusión Selectiva, Planos As-Built de Alta Fidelidad y Soporte)

- **Modo App Instalable 100 % Offline (`PWA` + `Service Worker`):** precacheo automático de todos los activos compilados y manuales PDF para abrir y usar la aplicación en parques o subestaciones sin cobertura.
- **Buscador Global Instantáneo (`Ctrl + K`):** localización inmediata de IPs, números de serie, equipos, VLANs, subredes CIDR, armarios, instalaciones y aerogeneradores con salto a ficha o centrado directo en su Esquema.
- **Fusión Selectiva (`Merge`) por Instalación desde JSON:** importa únicamente los parques nuevos o editados por un compañero sin sobrescribir el resto de instalaciones locales.
- **Planos de Alta Fidelidad en segundo plano dentro del Dossier As-Built PDF:** renderiza fuera de pantalla los iconos 3D, logos de tecnólogos en sus 4 modos, colores de armarios y píldoras IP CIDR para los dossiers exportados en lote.
- **Centro de Soporte Web (`/soporte`) y Manuales Oficiales en PDF (`manuales/`):** buscador interno de guías paso a paso y preguntas frecuentes (FAQ), más el *Manual Básico de Usuario* y el *Manual Técnico de Funcionamiento* incluidos en PDF con portada e índice.
