import React from 'react';
import { createRoot } from 'react-dom/client';
import { toPng } from 'html-to-image';
import {
  GROUP_TYPE_LABELS,
} from '../../domain/models/catalogs';
import type {
  AppSettings,
  Connection,
  Device,
  Diagram,
  DiagramCabinetViewMode,
  Group,
  IpAddress,
  Network,
} from '../../domain/models/entities';
import { DEFAULT_SUBNET_COLOR_RULES } from '../../domain/models/defaults';
import { resolveNetworkColor } from '../../domain/ipv4/ipv4Engine';
import {
  getDiagramModeEdgeLayouts,
  getDiagramModeNodeLayouts,
} from '../../storage/repositories/diagramRepository';
import {
  DeviceIconBadge,
  getDeviceEffectiveTextColor,
  getRoleDisplayLabel,
} from '../../components/ui/DeviceIconBadge';
import {
  RealisticDeviceIllustration,
  resolveRealisticIconSpec,
} from '../../components/ui/RealisticNetworkIcons';
import { resolveTechLogoPreviewSpec } from '../../components/ui/TechnologistLogoIcons';

interface OffscreenDiagramRenderInput {
  groups: Group[];
  devices: Device[];
  ipAddresses: IpAddress[];
  networks: Network[];
  connections: Connection[];
  diagram?: Diagram;
  settings?: AppSettings;
  mode: DiagramCabinetViewMode;
}

interface BoxCoord {
  x: number;
  y: number;
  w: number;
  h: number;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `rgba(168, 85, 247, ${alpha})`;
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const OffscreenHighFidelityScene: React.FC<
  OffscreenDiagramRenderInput & {
    canvasW: number;
    canvasH: number;
    shiftX: number;
    shiftY: number;
    devBoxes: Map<string, BoxCoord & { dev: Device; memberCount: number }>;
    grpBoxes: Map<string, BoxCoord & { grp: Group; memberCount: number }>;
    freeBoxes: Map<
      string,
      BoxCoord & { label: string; resolvedSpec: string; id: string }
    >;
    busBoxes: Array<BoxCoord & { id: string; label: string; colorHex: string }>;
  }
> = ({
  ipAddresses,
  networks,
  connections,
  diagram,
  settings,
  mode,
  canvasW,
  canvasH,
  shiftX,
  shiftY,
  devBoxes,
  grpBoxes,
  freeBoxes,
  busBoxes,
}) => {
  const pdfTheme = settings?.pdfDefaultTheme ?? 'light';
  const isDark = pdfTheme === 'dark';
  const bgHex = isDark ? '#0b1219' : '#e2e8f0';
  const cardBg = isDark ? '#111921' : '#ffffff';
  const cardBorder = isDark ? '#334155' : '#cbd5e1';
  const titleText = isDark ? '#f8fafc' : '#0f172a';
  const subText = isDark ? '#94a3b8' : '#475569';

  const rules = settings?.subnetColorRules ?? DEFAULT_SUBNET_COLOR_RULES;
  const netMap = new Map(networks.map((n) => [n.id, n]));
  const edgeLayouts = diagram ? getDiagramModeEdgeLayouts(diagram, mode) : {};

  const ipsByDev = new Map<
    string,
    Array<{ id: string; text: string; colorHex: string; vlan?: number }>
  >();
  for (const ip of ipAddresses) {
    const assocNet = ip.networkId ? netMap.get(ip.networkId) : undefined;
    const colorHex = assocNet
      ? resolveNetworkColor(assocNet.cidr, rules, assocNet.colorOverride)
      : resolveNetworkColor(ip.address, rules);
    const isNat =
      ip.category === 'nat_corporate' || ip.category === 'tso_telecontrol';
    const arr = ipsByDev.get(ip.deviceId) ?? [];
    arr.push({
      id: ip.id,
      text: `${isNat ? `[${ip.vrfScope || 'NAT'}] ` : ''}${ip.address}/${ip.prefixLength}`,
      colorHex,
      vlan: ip.vlanId ?? assocNet?.vlanId,
    });
    ipsByDev.set(ip.deviceId, arr);
  }

  const defaultCabColor = settings?.cabinetDefaultColorHex ?? '#a855f7';
  const defaultCabBorder = settings?.cabinetDefaultBorderStyle ?? 'dashed';
  const clusterColor = settings?.clusterBoxColorHex ?? '#f59e0b';
  const defaultFreeLinkColor = settings?.freeLinkDefaultColorHex ?? '#0ea5e9';

  const resolveEndpointCenter = (
    entityId: string
  ): { cx: number; cy: number } | null => {
    if (entityId.startsWith('free::')) {
      const fb = freeBoxes.get(entityId.slice('free::'.length));
      if (fb) {
        return {
          cx: fb.x + shiftX + fb.w / 2,
          cy: fb.y + shiftY + fb.h / 2,
        };
      }
    }
    const dbx = devBoxes.get(entityId);
    if (dbx) {
      return {
        cx: dbx.x + shiftX + dbx.w / 2,
        cy: dbx.y + shiftY + dbx.h / 2,
      };
    }
    const fbDirect = freeBoxes.get(entityId);
    if (fbDirect) {
      return {
        cx: fbDirect.x + shiftX + fbDirect.w / 2,
        cy: fbDirect.y + shiftY + fbDirect.h / 2,
      };
    }
    return null;
  };

  return (
    <div
      style={{
        position: 'relative',
        width: `${canvasW}px`,
        height: `${canvasH}px`,
        backgroundColor: bgHex,
        fontFamily: 'Inter, Calibri, system-ui, sans-serif',
        overflow: 'hidden',
      }}
    >
      {/* 1. Recuadros de Armarios con sus colores, bordes y opacidad personalizados */}
      {Array.from(grpBoxes.values()).map(({ grp, x, y, w, h, memberCount }) => {
        const st = diagram?.cabinetStyles?.[grp.id];
        const effCol = st?.colorHex || defaultCabColor;
        const effBorder = st?.borderStyle || defaultCabBorder;
        const effWidth = st?.borderWidth ?? 2;
        const effFill =
          st?.fillOpacityPercent !== undefined
            ? Math.max(0, Math.min(0.45, st.fillOpacityPercent / 100))
            : 0.06;

        return (
          <div
            key={`off-grp-${grp.id}`}
            style={{
              position: 'absolute',
              left: `${x + shiftX}px`,
              top: `${y + shiftY}px`,
              width: `${w}px`,
              height: `${h}px`,
              borderColor: hexToRgba(effCol, 0.7),
              borderStyle: effBorder,
              borderWidth: `${effWidth}px`,
              backgroundColor: hexToRgba(effCol, effFill),
              borderRadius: '18px',
              padding: '10px 14px',
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                backgroundColor: isDark
                  ? 'rgba(17, 25, 33, 0.92)'
                  : 'rgba(255, 255, 255, 0.94)',
                padding: '5px 12px',
                borderRadius: '10px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.12)',
              }}
            >
              <span
                style={{
                  width: '9px',
                  height: '9px',
                  borderRadius: '999px',
                  backgroundColor: effCol,
                }}
              />
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  color: titleText,
                }}
              >
                {grp.name}
              </span>
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 600,
                  color: subText,
                }}
              >
                {GROUP_TYPE_LABELS[grp.type]} · {memberCount} eq.
              </span>
            </div>
          </div>
        );
      })}

      {/* 2. Capa SVG para todas las líneas de conexión ortogonales, enlaces libres y etiquetas de bocas */}
      <svg
        width={canvasW}
        height={canvasH}
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
        }}
      >
        {connections.map((conn, idx) => {
          const s = devBoxes.get(conn.sourceDeviceId);
          const t = devBoxes.get(conn.targetDeviceId);
          if (!s || !t) return null;

          const sx = s.x + shiftX + s.w / 2;
          const sy = s.y + shiftY + s.h / 2;
          const tx = t.x + shiftX + t.w / 2;
          const ty = t.y + shiftY + t.h / 2;
          const midY = (sy + ty) / 2 + ((idx % 3) - 1) * 8;

          const customEdgeStyle = edgeLayouts[conn.id]?.styleOverride;
          const strokeCol =
            customEdgeStyle?.strokeColor ||
            (conn.mediumType === 'fiber'
              ? '#ec4899'
              : conn.mediumType === 'serial'
                ? '#64748b'
                : conn.isNatLink
                  ? '#2563eb'
                  : conn.validationState === 'suggested'
                    ? '#f59e0b'
                    : '#10b981');

          const dashArray =
            customEdgeStyle?.dashStyle === 'dashed'
              ? '7 5'
              : customEdgeStyle?.dashStyle === 'dotted'
                ? '2.5 4'
                : conn.validationState !== 'confirmed'
                  ? '6 4'
                  : undefined;

          const strokeW = customEdgeStyle?.strokeWidth ?? 2.3;
          const badgeTxt = [
            conn.sourcePortLabel,
            conn.targetPortLabel ? `↔ ${conn.targetPortLabel}` : '',
            conn.isNatLink ? 'NAT' : '',
            conn.label || '',
          ]
            .filter(Boolean)
            .join(' ')
            .slice(0, 32);

          const lx = (sx + tx) / 2;
          const ly = midY;

          return (
            <g key={`off-conn-${conn.id}`}>
              <path
                d={`M ${sx} ${sy} L ${sx} ${midY} L ${tx} ${midY} L ${tx} ${ty}`}
                fill="none"
                stroke={strokeCol}
                strokeWidth={strokeW}
                strokeDasharray={dashArray}
                strokeLinejoin="round"
              />
              {badgeTxt && (
                <g transform={`translate(${lx}, ${ly})`}>
                  <rect
                    x={-Math.min(92, badgeTxt.length * 3.3 + 8)}
                    y={-9}
                    width={Math.min(184, badgeTxt.length * 6.6 + 16)}
                    height={18}
                    rx={6}
                    fill={isDark ? '#0f172a' : '#ffffff'}
                    stroke={strokeCol}
                    strokeWidth={1.1}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight="700"
                    fill={isDark ? '#e2e8f0' : '#1e293b'}
                  >
                    {badgeTxt}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Enlaces de iconos libres / WAN / Logos */}
        {(diagram?.freeRealisticLinks ?? []).map((fl) => {
          const pA = resolveEndpointCenter(fl.sourceId);
          const pB = resolveEndpointCenter(fl.targetId);
          if (!pA || !pB) return null;
          const flModeStyle = fl.styleByMode?.[mode];
          const col =
            flModeStyle?.strokeColor ||
            (fl.mediumType === 'fiber'
              ? '#ec4899'
              : fl.mediumType === 'serial'
                ? '#64748b'
                : defaultFreeLinkColor);
          const dash =
            flModeStyle?.dashStyle === 'dashed'
              ? '8 5'
              : flModeStyle?.dashStyle === 'dotted'
                ? '3 4'
                : undefined;
          const midY = (pA.cy + pB.cy) / 2;
          return (
            <g key={`off-fl-${fl.id}`}>
              <path
                d={`M ${pA.cx} ${pA.cy} L ${pA.cx} ${midY} L ${pB.cx} ${midY} L ${pB.cx} ${pB.cy}`}
                fill="none"
                stroke={col}
                strokeWidth={flModeStyle?.strokeWidth ?? 2.4}
                strokeDasharray={dash}
              />
              {fl.label && (
                <g transform={`translate(${(pA.cx + pB.cx) / 2}, ${midY})`}>
                  <rect
                    x={-48}
                    y={-9}
                    width={96}
                    height={18}
                    rx={6}
                    fill={isDark ? '#0f172a' : '#ffffff'}
                    stroke={col}
                    strokeWidth={1.1}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight="700"
                    fill={col}
                  >
                    {fl.label.slice(0, 18)}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>

      {/* 3. Barras de Bus LAN / Multi-VLAN */}
      {busBoxes.map((bus) => (
        <div
          key={`off-bus-${bus.id}`}
          style={{
            position: 'absolute',
            left: `${bus.x + shiftX}px`,
            top: `${bus.y + shiftY}px`,
            width: `${bus.w}px`,
            height: `${bus.h}px`,
            backgroundColor: hexToRgba(bus.colorHex, 0.2),
            border: `2px solid ${bus.colorHex}`,
            borderRadius: '999px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '11px',
            fontWeight: 800,
            color: titleText,
          }}
        >
          {bus.label}
        </div>
      ))}

      {/* 4. Nodos de Dispositivos (Modo Simple -> Ilustraciones Realistas 3D; Modo Armarios -> Tarjetas Técnicas con Icono e IPs coloreadas) */}
      {Array.from(devBoxes.values()).map(({ dev, x, y, w, h, memberCount }) => {
        const isCluster = dev.role === 'device_cluster' || memberCount > 0;
        const roleLabel = getRoleDisplayLabel(
          dev.role,
          settings?.roleCustomLabels,
          settings?.customDeviceTypes
        );
        const textColor = getDeviceEffectiveTextColor(
          dev.role,
          dev.textColorOverride,
          settings?.roleTextColors,
          settings?.customDeviceTypes
        );
        const devIps = ipsByDev.get(dev.id) ?? [];

        if (mode === 'simple') {
          const clusterOverride = diagram?.clusterRealisticIcons?.[dev.id];
          const realSpec =
            clusterOverride ||
            dev.realisticIconOverride ||
            resolveRealisticIconSpec(
              dev.role,
              settings?.realisticRoleIcons,
              settings?.realisticCatalogCustomImages,
              settings?.customRealisticIcons
            );

          return (
            <div
              key={`off-dev-s-${dev.id}`}
              style={{
                position: 'absolute',
                left: `${x + shiftX}px`,
                top: `${y + shiftY}px`,
                width: `${w}px`,
                minHeight: `${h}px`,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: '6px',
                boxSizing: 'border-box',
              }}
            >
              <div
                style={
                  isCluster
                    ? {
                        padding: '6px 10px',
                        borderRadius: '14px',
                        border: `2px dashed ${clusterColor}`,
                        backgroundColor: hexToRgba(clusterColor, 0.1),
                      }
                    : undefined
                }
              >
                <RealisticDeviceIllustration
                  spec={realSpec}
                  className="h-14 w-20"
                />
              </div>
              <div
                style={{
                  marginTop: '4px',
                  backgroundColor: isDark
                    ? 'rgba(15, 23, 42, 0.92)'
                    : 'rgba(255, 255, 255, 0.94)',
                  border: `1px solid ${isCluster ? clusterColor : cardBorder}`,
                  borderRadius: '8px',
                  padding: '2px 8px',
                  maxWidth: '190px',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: textColor || titleText,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {dev.name}
                  {isCluster && memberCount > 0 ? ` (×${memberCount})` : ''}
                </div>
                {devIps[0] && (
                  <div
                    style={{
                      fontSize: '9.5px',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      color: devIps[0].colorHex,
                    }}
                  >
                    {devIps[0].text}
                  </div>
                )}
              </div>
            </div>
          );
        }

        // Modo Con Armarios / Sin Armarios: tarjeta completa de alta fidelidad
        return (
          <div
            key={`off-dev-c-${dev.id}`}
            style={{
              position: 'absolute',
              left: `${x + shiftX}px`,
              top: `${y + shiftY}px`,
              width: `${w}px`,
              minHeight: `${h}px`,
              backgroundColor: cardBg,
              border: isCluster
                ? `2px dashed ${clusterColor}`
                : `1.5px solid ${cardBorder}`,
              borderRadius: '14px',
              padding: '9px 11px',
              boxShadow: '0 4px 10px rgba(15, 23, 42, 0.10)',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <DeviceIconBadge
                role={dev.role}
                iconOverride={dev.iconOverride}
                roleDefaultIcons={settings?.roleDefaultIcons}
                customDeviceTypes={settings?.customDeviceTypes}
                accentColor={
                  isCluster ? clusterColor : textColor || '#10b981'
                }
                size="sm"
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: textColor || titleText,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {dev.name}
                </div>
                <div
                  style={{
                    fontSize: '9.5px',
                    fontWeight: 600,
                    color: subText,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {roleLabel}
                  {isCluster && memberCount > 0
                    ? ` · ${memberCount} equipos`
                    : dev.vendor || dev.model
                      ? ` · ${[dev.vendor, dev.model].filter(Boolean).join(' ')}`
                      : ''}
                </div>
              </div>
            </div>

            {devIps.length > 0 && (
              <div
                style={{
                  marginTop: '6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                }}
              >
                {devIps.slice(0, 3).map((ipLine) => (
                  <div
                    key={ipLine.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '4px',
                      backgroundColor: hexToRgba(ipLine.colorHex, 0.14),
                      borderLeft: `3px solid ${ipLine.colorHex}`,
                      borderRadius: '5px',
                      padding: '1.5px 6px',
                      fontSize: '9.5px',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      color: titleText,
                    }}
                  >
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {ipLine.text}
                    </span>
                    {ipLine.vlan !== undefined && (
                      <span
                        style={{
                          fontSize: '8.5px',
                          color: ipLine.colorHex,
                          fontWeight: 800,
                        }}
                      >
                        V{ipLine.vlan}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* 5. Iconos Libres y Logos de Tecnólogos (en su modo activo: Logo 3D, Placa 3D, Oficial 2D o Personalizado) */}
      {Array.from(freeBoxes.values()).map((fn) => (
        <div
          key={`off-free-${fn.id}`}
          style={{
            position: 'absolute',
            left: `${fn.x + shiftX}px`,
            top: `${fn.y + shiftY}px`,
            width: `${fn.w}px`,
            minHeight: `${fn.h}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
          }}
        >
          <RealisticDeviceIllustration
            spec={fn.resolvedSpec}
            className="h-14 w-24"
          />
          {fn.label && (
            <span
              style={{
                marginTop: '3px',
                fontSize: '10.5px',
                fontWeight: 800,
                color: titleText,
                backgroundColor: isDark
                  ? 'rgba(15, 23, 42, 0.88)'
                  : 'rgba(255, 255, 255, 0.92)',
                padding: '1.5px 7px',
                borderRadius: '6px',
                border: `1px solid ${cardBorder}`,
              }}
            >
              {fn.label}
            </span>
          )}
        </div>
      ))}
    </div>
  );
};

/**
 * Renderiza en segundo plano (offscreen DOM) el esquema visual de alta fidelidad con iconos 3D,
 * logos de tecnólogos en sus 4 modos, colores de armarios y píldoras IP CIDR, devolviendo un PNG 2x.
 * Si se ejecuta en un entorno sin motor gráfico real (ej. tests unitarios jsdom), devuelve `null`
 * limpiamente para usar el trazador vectorial de respaldo.
 */
export async function renderHighFidelityOffscreenDiagramPng(
  input: OffscreenDiagramRenderInput
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    return null;
  }

  const { groups, devices, diagram, settings, mode } = input;
  const visDevs = devices.filter(
    (d) => !d.isHidden && !d.parentDeviceId && !d.clusterParentId
  );
  if (visDevs.length === 0 && (diagram?.freeRealisticNodes?.length ?? 0) === 0) {
    return null;
  }

  const clusterMembersCount = new Map<string, number>();
  for (const d of devices) {
    if (d.clusterParentId) {
      clusterMembersCount.set(
        d.clusterParentId,
        (clusterMembersCount.get(d.clusterParentId) ?? 0) + 1
      );
    }
  }

  const groupMembersCount = new Map<string, number>();
  for (const d of visDevs) {
    if (d.groupId) {
      groupMembersCount.set(
        d.groupId,
        (groupMembersCount.get(d.groupId) ?? 0) + 1
      );
    }
  }

  const layouts = diagram ? getDiagramModeNodeLayouts(diagram, mode) : {};
  const devBoxes = new Map<
    string,
    BoxCoord & { dev: Device; memberCount: number }
  >();

  visDevs.forEach((d, idx) => {
    const l = layouts[d.id];
    const x = l?.x ?? 100 + (idx % 4) * 300;
    const y = l?.y ?? 100 + Math.floor(idx / 4) * 185;
    const w =
      mode === 'simple'
        ? 175
        : l?.width ?? (d.role === 'switch' ? 280 : 228);
    const h =
      mode === 'simple'
        ? 105
        : l?.height ?? (d.role === 'switch' ? 92 : 108);
    devBoxes.set(d.id, {
      x,
      y,
      w,
      h,
      dev: d,
      memberCount: clusterMembersCount.get(d.id) ?? 0,
    });
  });

  const grpBoxes = new Map<
    string,
    BoxCoord & { grp: Group; memberCount: number }
  >();
  if (mode === 'with_cabinets') {
    groups
      .filter((g) => !g.hidden)
      .forEach((g, idx) => {
        const l = layouts[g.id];
        if (l) {
          grpBoxes.set(g.id, {
            x: l.x,
            y: l.y,
            w: g.collapsed ? 280 : l.width ?? 440,
            h: g.collapsed ? 82 : l.height ?? 290,
            grp: g,
            memberCount: groupMembersCount.get(g.id) ?? 0,
          });
        } else {
          const members = visDevs
            .filter((d) => d.groupId === g.id)
            .map((d) => devBoxes.get(d.id)!);
          if (members.length > 0) {
            const minX = Math.min(...members.map((m) => m.x)) - 28;
            const minY = Math.min(...members.map((m) => m.y)) - 48;
            const maxX = Math.max(...members.map((m) => m.x + m.w)) + 28;
            const maxY = Math.max(...members.map((m) => m.y + m.h)) + 26;
            grpBoxes.set(g.id, {
              x: minX,
              y: minY,
              w: maxX - minX,
              h: maxY - minY,
              grp: g,
              memberCount: groupMembersCount.get(g.id) ?? 0,
            });
          } else {
            grpBoxes.set(g.id, {
              x: 70 + (idx % 3) * 470,
              y: 70 + Math.floor(idx / 3) * 330,
              w: 390,
              h: 230,
              grp: g,
              memberCount: 0,
            });
          }
        }
      });
  }

  const freeBoxes = new Map<
    string,
    BoxCoord & { label: string; resolvedSpec: string; id: string }
  >();
  for (const fn of diagram?.freeRealisticNodes ?? []) {
    if (fn.visibleInModes?.[mode] === false) continue;

    const isTechLogo =
      fn.iconSpec.startsWith('tlogo_') ||
      fn.iconSpec.startsWith('custom_tlogo_') ||
      fn.iconSpec.startsWith('plaque::') ||
      fn.iconSpec.startsWith('logo3d::') ||
      fn.iconSpec.startsWith('official::');

    const resolvedSpec = isTechLogo
      ? resolveTechLogoPreviewSpec(
          fn.iconSpec,
          settings?.techLogoCustomImages,
          settings?.customTechLogoIcons,
          settings?.techLogoDisplayStyle ?? '3d_logo',
          settings?.techLogoPerKeyStyle
        )
      : settings?.realisticCatalogCustomImages?.[fn.iconSpec] ??
        settings?.customRealisticIcons?.find((c) => c.key === fn.iconSpec)
          ?.imageDataUrl ??
        fn.iconSpec;

    const pos =
      fn.positionsByMode?.[mode] ??
      fn.positionsByMode?.simple ??
      fn.positionsByMode?.with_cabinets ??
      fn.positionsByMode?.without_cabinets ?? { x: 80, y: 80 };

    freeBoxes.set(fn.id, {
      id: fn.id,
      x: pos.x,
      y: pos.y,
      w: 150,
      h: 92,
      label: fn.showLabel ? fn.label : '',
      resolvedSpec,
    });
  }

  const busBoxes: Array<
    BoxCoord & { id: string; label: string; colorHex: string }
  > = (diagram?.busSegments ?? []).map((b) => ({
    id: b.id,
    x: b.x,
    y: b.y,
    w: b.width,
    h: 30,
    label: b.label,
    colorHex: b.color,
  }));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const box of [
    ...devBoxes.values(),
    ...grpBoxes.values(),
    ...freeBoxes.values(),
    ...busBoxes,
  ]) {
    if (box.x < minX) minX = box.x;
    if (box.y < minY) minY = box.y;
    if (box.x + box.w > maxX) maxX = box.x + box.w;
    if (box.y + box.h > maxY) maxY = box.y + box.h;
  }

  if (!Number.isFinite(minX)) return null;

  const pad = 44;
  const canvasW = Math.min(3400, Math.max(960, Math.ceil(maxX - minX + pad * 2)));
  const canvasH = Math.min(2400, Math.max(580, Math.ceil(maxY - minY + pad * 2)));
  const shiftX = pad - minX;
  const shiftY = pad - minY;

  const hostEl = document.createElement('div');
  hostEl.style.position = 'fixed';
  hostEl.style.left = '-14000px';
  hostEl.style.top = '0px';
  hostEl.style.width = `${canvasW}px`;
  hostEl.style.height = `${canvasH}px`;
  hostEl.style.pointerEvents = 'none';
  hostEl.style.zIndex = '-1';
  document.body.appendChild(hostEl);

  const root = createRoot(hostEl);
  try {
    root.render(
      <OffscreenHighFidelityScene
        {...input}
        canvasW={canvasW}
        canvasH={canvasH}
        shiftX={shiftX}
        shiftY={shiftY}
        devBoxes={devBoxes}
        grpBoxes={grpBoxes}
        freeBoxes={freeBoxes}
        busBoxes={busBoxes}
      />
    );

    // Dar un ciclo de pintado al navegador para montar SVGs e imágenes DataURL locales
    await new Promise<void>((resolve) =>
      window.requestAnimationFrame(() => {
        window.setTimeout(resolve, 45);
      })
    );

    const targetScene = hostEl.firstElementChild as HTMLElement | null;
    if (!targetScene) return null;

    const pdfTheme = settings?.pdfDefaultTheme ?? 'light';
    const bgHex = pdfTheme === 'dark' ? '#0b1219' : '#e2e8f0';

    const dataUrl = await toPng(targetScene, {
      cacheBust: false,
      pixelRatio: 2,
      backgroundColor: bgHex,
    });

    if (!dataUrl || !dataUrl.startsWith('data:image/png')) {
      return null;
    }

    return { dataUrl, width: canvasW, height: canvasH };
  } catch {
    return null;
  } finally {
    root.unmount();
    hostEl.remove();
  }
}
