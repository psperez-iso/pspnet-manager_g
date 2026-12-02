import React from 'react';
import {
  Activity,
  CloudSun,
  Cpu,
  Gauge,
  HardDrive,
  Layers,
  Monitor,
  Network,
  Radio,
  Router,
  Server,
  Shield,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_ROLE_ICON_MAP,
  type BuiltinIconKey,
  type DeviceRole,
} from '../../domain/models/catalogs';
import type { RoleIconMapping } from '../../domain/models/entities';

export function resolveEffectiveDeviceIconSpec(
  role: DeviceRole,
  iconOverride?: string,
  roleDefaultIcons?: RoleIconMapping
): string {
  if (iconOverride && iconOverride.trim().length > 0) {
    return iconOverride.trim();
  }
  const fromGlobalRole = roleDefaultIcons?.[role];
  if (fromGlobalRole && fromGlobalRole.trim().length > 0) {
    return fromGlobalRole.trim();
  }
  return DEFAULT_ROLE_ICON_MAP[role] ?? 'hard_drive';
}

export function renderIconBySpec(spec: string, sizeClass = 'h-4 w-4'): React.ReactNode {
  if (spec.startsWith('data:image/')) {
    return (
      <img
        src={spec}
        alt="Icono de dispositivo"
        className={`${sizeClass} shrink-0 rounded object-contain`}
      />
    );
  }

  const key = spec as BuiltinIconKey;
  const cls = `${sizeClass} shrink-0`;
  switch (key) {
    case 'router':
      return <Router className={cls} />;
    case 'radio':
      return <Radio className={cls} />;
    case 'shield':
      return <Shield className={cls} />;
    case 'network':
      return <Network className={cls} />;
    case 'server':
      return <Server className={cls} />;
    case 'layers':
      return <Layers className={cls} />;
    case 'monitor':
      return <Monitor className={cls} />;
    case 'cpu':
      return <Cpu className={cls} />;
    case 'wrench':
      return <Wrench className={cls} />;
    case 'zap':
      return <Zap className={cls} />;
    case 'gauge':
      return <Gauge className={cls} />;
    case 'activity':
      return <Activity className={cls} />;
    case 'cloud_sun':
      return <CloudSun className={cls} />;
    case 'hard_drive':
    default:
      return <HardDrive className={cls} />;
  }
}

export async function readAndResizeIconImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido (PNG, SVG, JPG o WebP).');
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('La imagen supera 2 MB. Usa un icono ligero.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.readAsDataURL(file);
  });

  if (file.type === 'image/svg+xml' && rawDataUrl.length < 32000) {
    return rawDataUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 96;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(16, Math.round(img.width * scale));
        const h = Math.max(16, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

interface DeviceIconBadgeProps {
  role: DeviceRole;
  iconOverride?: string;
  roleDefaultIcons?: RoleIconMapping;
  accentColor?: string;
  size?: 'sm' | 'md';
}

export const DeviceIconBadge: React.FC<DeviceIconBadgeProps> = ({
  role,
  iconOverride,
  roleDefaultIcons,
  accentColor = '#10b981',
  size = 'md',
}) => {
  const spec = resolveEffectiveDeviceIconSpec(role, iconOverride, roleDefaultIcons);
  const iconSize = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const padClass = size === 'sm' ? 'p-1' : 'p-1.5';

  return (
    <span
      style={{
        backgroundColor: `${accentColor}20`,
        color: accentColor,
      }}
      className={`inline-flex items-center justify-center rounded-lg ${padClass}`}
    >
      {renderIconBySpec(spec, iconSize)}
    </span>
  );
};
