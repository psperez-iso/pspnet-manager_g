import React from 'react';
import {
  TECH_LOGO_ICON_KEYS,
  TECH_LOGO_ICON_LABELS,
  type TechLogoIconKey,
} from '../../domain/models/catalogs';
import type { CustomRealisticIconDefinition } from '../../domain/models/entities';

export interface SortedTechLogoItem {
  key: string;
  label: string;
  previewSpec: string;
  isCustom: boolean;
}

export function getTechLogoDisplayLabel(
  logoKey: string,
  customLabels?: Record<string, string>,
  customTechLogos?: CustomRealisticIconDefinition[]
): string {
  if (customLabels?.[logoKey]) return customLabels[logoKey];
  const found = customTechLogos?.find((c) => c.key === logoKey);
  if (found) return found.label;
  if (logoKey in TECH_LOGO_ICON_LABELS) {
    return TECH_LOGO_ICON_LABELS[logoKey as TechLogoIconKey];
  }
  return logoKey;
}

export function resolveTechLogoPreviewSpec(
  rawSpec: string,
  customImages?: Record<string, string>,
  customTechLogos?: CustomRealisticIconDefinition[]
): string {
  if (rawSpec.startsWith('data:image/')) return rawSpec;
  if (customImages?.[rawSpec]) return customImages[rawSpec];
  const found = customTechLogos?.find((c) => c.key === rawSpec);
  if (found) return found.imageDataUrl;
  return rawSpec;
}

export function buildSortedTechLogoEntries(
  customLabels?: Record<string, string>,
  customImages?: Record<string, string>,
  customTechLogos?: CustomRealisticIconDefinition[]
): SortedTechLogoItem[] {
  const list: SortedTechLogoItem[] = TECH_LOGO_ICON_KEYS.map((k) => ({
    key: k,
    label: getTechLogoDisplayLabel(k, customLabels, customTechLogos),
    previewSpec: customImages?.[k] ?? k,
    isCustom: false,
  }));

  for (const c of customTechLogos ?? []) {
    list.push({
      key: c.key,
      label: c.label,
      previewSpec: c.imageDataUrl,
      isCustom: true,
    });
  }

  return list.sort((a, b) =>
    a.label.localeCompare(b.label, 'es', { sensitivity: 'base', numeric: true })
  );
}

/**
 * Placa 3D biselada homogénea (acorde a la estética de los Iconos Realistas de PSPnet Manager)
 * para todos los logotipos oficiales de tecnólogos de energías renovables.
 */
function render3dBrandPlaque(params: {
  topBevel: string;
  plateFill: string;
  plateStroke: string;
  sideBevel?: string;
  accentBar?: string;
  children: React.ReactNode;
}) {
  const {
    topBevel,
    plateFill,
    plateStroke,
    sideBevel = '#0f172a',
    accentBar,
    children,
  } = params;

  return (
    <svg viewBox="0 0 96 54" className="h-full w-full drop-shadow-md">
      {/* Bisel superior 3D */}
      <polygon points="8,12 16,6 88,6 84,12" fill={topBevel} />
      {/* Bisel lateral derecho 3D */}
      <polygon points="84,12 88,6 88,41 84,47" fill={sideBevel} />
      {/* Placa frontal */}
      <rect
        x="6"
        y="12"
        width="78"
        height="35"
        rx="4.5"
        fill={plateFill}
        stroke={plateStroke}
        strokeWidth="1.4"
      />
      {accentBar && (
        <rect x="10" y="42.5" width="70" height="2" rx="1" fill={accentBar} />
      )}
      {children}
    </svg>
  );
}

export const TechnologistLogoIllustration: React.FC<{
  spec: string;
  className?: string;
}> = ({ spec, className = 'h-14 w-22' }) => {
  if (spec.startsWith('data:image/')) {
    return (
      <img
        src={spec}
        alt=""
        className={`${className} object-contain select-none drop-shadow-md`}
        draggable={false}
      />
    );
  }

  const key = spec as TechLogoIconKey;

  switch (key) {
    // 1-3: SIEMENS GAMESA / GAMESA (3 variantes oficiales: #0098A2 Teal, Gamesa Classic Green, SGRE Dark)
    case 'tlogo_siemens_gamesa_teal':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#5eead4',
            plateFill: '#0098A2',
            plateStroke: '#0d9488',
            accentBar: '#ffffff',
            children: (
              <>
                <text x="45" y="26" textAnchor="middle" fontSize="8.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.6" fill="#ffffff">
                  SIEMENS
                </text>
                <text x="45" y="36.5" textAnchor="middle" fontSize="9.2" fontWeight="700" fontFamily="sans-serif" fill="#e6fffa">
                  Gamesa
                </text>
              </>
            ),
          })}
        </div>
      );

    case 'tlogo_gamesa_classic_green':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#cbd5e1',
            plateFill: '#f8fafc',
            plateStroke: '#059669',
            accentBar: '#059669',
            children: (
              <>
                <path d="M18,29 C18,22 25,20 28,24 L25,26 C23.5,24 21,25 21,29 C21,33 24,34 26,32 V30 H23.5 V27.5 H29 V35 C25,38 18,36 18,29 Z" fill="#047857" />
                <text x="53" y="32.5" textAnchor="middle" fontSize="11.2" fontWeight="800" fontFamily="sans-serif" fill="#065f46">
                  Gamesa
                </text>
              </>
            ),
          })}
        </div>
      );

    case 'tlogo_sgre_dark':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#334155',
            plateFill: '#0f172a',
            plateStroke: '#0098A2',
            accentBar: '#0098A2',
            children: (
              <>
                <text x="45" y="26" textAnchor="middle" fontSize="8.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.7" fill="#2dd4bf">
                  SIEMENS
                </text>
                <text x="45" y="36.5" textAnchor="middle" fontSize="8.8" fontWeight="700" fontFamily="sans-serif" fill="#f8fafc">
                  Gamesa
                </text>
              </>
            ),
          })}
        </div>
      );

    // 4-5: VESTAS (2 variantes oficiales: #015AFF Blue Ribbon & #1F3144 Cloud Burst Navy italic wordmark)
    case 'tlogo_vestas_blue':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#60a5fa',
            plateFill: '#015AFF',
            plateStroke: '#1d4ed8',
            accentBar: '#bae6fd',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="14" fontStyle="italic" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#ffffff">
                Vestas
              </text>
            ),
          })}
        </div>
      );

    case 'tlogo_vestas_navy':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#cbd5e1',
            plateFill: '#f8fafc',
            plateStroke: '#1F3144',
            accentBar: '#015AFF',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="14" fontStyle="italic" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#1F3144">
                Vestas
              </text>
            ),
          })}
        </div>
      );

    // 6-8: GE / GE VERNOVA (3 variantes oficiales: Evergreen #005E60, Classic GE Monogram Blue #1A73E8, Charcoal + Lime #C7FF05)
    case 'tlogo_ge_vernova_evergreen':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#2dd4bf',
            plateFill: '#005E60',
            plateStroke: '#0f766e',
            accentBar: '#C7FF05',
            children: (
              <>
                <circle cx="20" cy="28.5" r="8.5" fill="none" stroke="#C7FF05" strokeWidth="1.4" />
                <text x="20" y="31.5" textAnchor="middle" fontSize="7.8" fontStyle="italic" fontWeight="900" fontFamily="serif" fill="#ffffff">
                  GE
                </text>
                <text x="56" y="27" textAnchor="middle" fontSize="7.2" fontWeight="800" fontFamily="sans-serif" letterSpacing="1.1" fill="#ffffff">
                  GE
                </text>
                <text x="56" y="36" textAnchor="middle" fontSize="8.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.9" fill="#C7FF05">
                  VERNOVA
                </text>
              </>
            ),
          })}
        </div>
      );

    case 'tlogo_ge_monogram_blue':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#93c5fd',
            plateFill: '#1A73E8',
            plateStroke: '#1e40af',
            children: (
              <>
                <circle cx="24" cy="29.5" r="10.5" fill="none" stroke="#ffffff" strokeWidth="1.7" />
                <text x="24" y="33.5" textAnchor="middle" fontSize="10.5" fontStyle="italic" fontWeight="900" fontFamily="serif" fill="#ffffff">
                  GE
                </text>
                <text x="58" y="28" textAnchor="middle" fontSize="7.5" fontWeight="800" fontFamily="sans-serif" fill="#ffffff">
                  Renewable
                </text>
                <text x="58" y="36.5" textAnchor="middle" fontSize="7.5" fontWeight="700" fontFamily="sans-serif" fill="#dbeafe">
                  Energy
                </text>
              </>
            ),
          })}
        </div>
      );

    case 'tlogo_ge_vernova_lime':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#475569',
            plateFill: '#18181b',
            plateStroke: '#C7FF05',
            accentBar: '#C7FF05',
            children: (
              <>
                <circle cx="20" cy="28.5" r="8" fill="#005E60" stroke="#C7FF05" strokeWidth="1.3" />
                <text x="20" y="31.5" textAnchor="middle" fontSize="7.5" fontWeight="900" fontFamily="serif" fill="#ffffff">
                  GE
                </text>
                <text x="56" y="32.5" textAnchor="middle" fontSize="8.6" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#C7FF05">
                  VERNOVA
                </text>
              </>
            ),
          })}
        </div>
      );

    // 9-11: NORDEX / ACCIONA (3 variantes oficiales: Nordex Group Blue, Nordex Acciona Windpower, Acciona Energía Red)
    case 'tlogo_nordex_blue':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#60a5fa',
            plateFill: '#004B87',
            plateStroke: '#0284c7',
            accentBar: '#38bdf8',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="12.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#ffffff">
                NORDEX
              </text>
            ),
          })}
        </div>
      );

    case 'tlogo_nordex_acciona':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#e2e8f0',
            plateFill: '#ffffff',
            plateStroke: '#004B87',
            accentBar: '#E30613',
            children: (
              <>
                <text x="45" y="25.5" textAnchor="middle" fontSize="9.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#004B87">
                  NORDEX
                </text>
                <text x="45" y="36" textAnchor="middle" fontSize="8.2" fontWeight="800" fontFamily="sans-serif" letterSpacing="0.6" fill="#E30613">
                  acciona
                </text>
              </>
            ),
          })}
        </div>
      );

    case 'tlogo_acciona_red':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#fca5a5',
            plateFill: '#E30613',
            plateStroke: '#991b1b',
            accentBar: '#ffffff',
            children: (
              <>
                <text x="45" y="29" textAnchor="middle" fontSize="11.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.9" fill="#ffffff">
                  acciona
                </text>
                <text x="45" y="38" textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="sans-serif" letterSpacing="1.4" fill="#fee2e2">
                  ENERGÍA
                </text>
              </>
            ),
          })}
        </div>
      );

    // 12-13: ENERCON (2 variantes oficiales: Verde esmeralda ENERCON & Placa blanca con arcos eólicos)
    case 'tlogo_enercon_teal':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#6ee7b7',
            plateFill: '#007A5E',
            plateStroke: '#047857',
            accentBar: '#a7f3d0',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="11.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.1" fill="#ffffff">
                ENERCON
              </text>
            ),
          })}
        </div>
      );

    case 'tlogo_enercon_arches':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#cbd5e1',
            plateFill: '#f8fafc',
            plateStroke: '#007A5E',
            accentBar: '#007A5E',
            children: (
              <>
                <path d="M27,25 A18,9 0 0,1 63,25" fill="none" stroke="#007A5E" strokeWidth="2.2" />
                <path d="M33,26.5 A12,6 0 0,1 57,26.5" fill="none" stroke="#10b981" strokeWidth="1.8" />
                <text x="45" y="37.5" textAnchor="middle" fontSize="9.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="1" fill="#007A5E">
                  ENERCON
                </text>
              </>
            ),
          })}
        </div>
      );

    // 14-15: ABB (2 variantes oficiales: Rojo ABB #FF000F & Placa Grafito ABB Network Manager)
    case 'tlogo_abb_red':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#fca5a5',
            plateFill: '#FF000F',
            plateStroke: '#991b1b',
            children: (
              <>
                <text x="45" y="36" textAnchor="middle" fontSize="18" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.5" fill="#ffffff">
                  ABB
                </text>
                <line x1="20" y1="28.5" x2="70" y2="28.5" stroke="#FF000F" strokeWidth="1.5" />
              </>
            ),
          })}
        </div>
      );

    case 'tlogo_abb_dark_plate':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#475569',
            plateFill: '#0f172a',
            plateStroke: '#FF000F',
            accentBar: '#FF000F',
            children: (
              <>
                <text x="45" y="31" textAnchor="middle" fontSize="15.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.5" fill="#FF000F">
                  ABB
                </text>
                <line x1="22" y1="24.5" x2="68" y2="24.5" stroke="#0f172a" strokeWidth="1.3" />
                <text x="45" y="39.5" textAnchor="middle" fontSize="5.8" fontWeight="700" fontFamily="sans-serif" letterSpacing="0.8" fill="#cbd5e1">
                  NETWORK MANAGER
                </text>
              </>
            ),
          })}
        </div>
      );

    // 16-17: INGETEAM (2 variantes oficiales: Rojo Ingeteam & Placa Oscura Ingeteam)
    case 'tlogo_ingeteam_red':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#cbd5e1',
            plateFill: '#ffffff',
            plateStroke: '#D90429',
            accentBar: '#D90429',
            children: (
              <text x="45" y="33" textAnchor="middle" fontSize="11.8" fontWeight="900" fontFamily="sans-serif" fill="#D90429">
                Ingeteam
              </text>
            ),
          })}
        </div>
      );

    case 'tlogo_ingeteam_dark':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#475569',
            plateFill: '#1e293b',
            plateStroke: '#ef4444',
            accentBar: '#ef4444',
            children: (
              <text x="45" y="33" textAnchor="middle" fontSize="11.8" fontWeight="900" fontFamily="sans-serif" fill="#f87171">
                Ingeteam
              </text>
            ),
          })}
        </div>
      );

    // 18: ISOTROL BLUENCE
    case 'tlogo_isotrol_blue':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#7dd3fc',
            plateFill: '#005596',
            plateStroke: '#0284c7',
            accentBar: '#38bdf8',
            children: (
              <>
                <text x="45" y="29" textAnchor="middle" fontSize="11.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#ffffff">
                  ISOTROL
                </text>
                <text x="45" y="38" textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="sans-serif" letterSpacing="1.2" fill="#7dd3fc">
                  BLUENCE SCADA
                </text>
              </>
            ),
          })}
        </div>
      );

    // 19: SMA SOLAR TECHNOLOGY
    case 'tlogo_sma_solar':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#93c5fd',
            plateFill: '#003366',
            plateStroke: '#dc2626',
            accentBar: '#ef4444',
            children: (
              <>
                <rect x="13" y="20" width="16" height="16" rx="2.5" fill="#dc2626" />
                <path d="M16,29 Q21,22 26,29" stroke="#ffffff" strokeWidth="2" fill="none" />
                <text x="53" y="34" textAnchor="middle" fontSize="15" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#ffffff">
                  SMA
                </text>
              </>
            ),
          })}
        </div>
      );

    // 20: HUAWEI FUSIONSOLAR
    case 'tlogo_huawei_fusion':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#fca5a5',
            plateFill: '#CF0A2C',
            plateStroke: '#991b1b',
            children: (
              <>
                <text x="45" y="28.5" textAnchor="middle" fontSize="10.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="1" fill="#ffffff">
                  HUAWEI
                </text>
                <text x="45" y="38" textAnchor="middle" fontSize="7" fontWeight="700" fontFamily="sans-serif" fill="#fecdd3">
                  FusionSolar
                </text>
              </>
            ),
          })}
        </div>
      );

    // 21: SUNGROW POWER
    case 'tlogo_sungrow_orange':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#fdba74',
            plateFill: '#F37021',
            plateStroke: '#c2410c',
            accentBar: '#ffffff',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="11.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#ffffff">
                SUNGROW
              </text>
            ),
          })}
        </div>
      );

    // 22: ENVISION ENERGY
    case 'tlogo_envision_cyan':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#67e8f9',
            plateFill: '#0f172a',
            plateStroke: '#06b6d4',
            accentBar: '#06b6d4',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="11.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#22d3ee">
                ENVISION
              </text>
            ),
          })}
        </div>
      );

    // 23: GOLDWIND
    case 'tlogo_goldwind_blue':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#93c5fd',
            plateFill: '#005BAC',
            plateStroke: '#1e3a8a',
            accentBar: '#38bdf8',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="10.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.9" fill="#ffffff">
                GOLDWIND
              </text>
            ),
          })}
        </div>
      );

    // 24: SUZLON
    case 'tlogo_suzlon_green':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#86efac',
            plateFill: '#008542',
            plateStroke: '#065f46',
            accentBar: '#0ea5e9',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="12.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#ffffff">
                SUZLON
              </text>
            ),
          })}
        </div>
      );

    // 25: ALSTOM POWER / WIND
    case 'tlogo_alstom_power':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#cbd5e1',
            plateFill: '#1e3a8a',
            plateStroke: '#1e40af',
            accentBar: '#ef4444',
            children: (
              <>
                <text x="45" y="33.5" textAnchor="middle" fontSize="12" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#ffffff">
                  ALSTOM
                </text>
                <circle cx="48.5" cy="24" r="2.2" fill="#ef4444" />
              </>
            ),
          })}
        </div>
      );

    // 26: ECOTÈCNIA
    case 'tlogo_ecotecnia_wind':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#a7f3d0',
            plateFill: '#065f46',
            plateStroke: '#10b981',
            accentBar: '#34d399',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="10.8" fontWeight="800" fontFamily="sans-serif" letterSpacing="0.6" fill="#ecfdf5">
                ecotècnia
              </text>
            ),
          })}
        </div>
      );

    // 27: MADE TECNOLOGÍAS RENOVABLES
    case 'tlogo_made_endesa':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#93c5fd',
            plateFill: '#1d4ed8',
            plateStroke: '#1e3a8a',
            accentBar: '#60a5fa',
            children: (
              <text x="45" y="34" textAnchor="middle" fontSize="14" fontWeight="900" fontFamily="sans-serif" letterSpacing="2" fill="#ffffff">
                MADE
              </text>
            ),
          })}
        </div>
      );

    // 28: DTBIRD & DTBAT
    case 'tlogo_dtbird':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#bae6fd',
            plateFill: '#0369a1',
            plateStroke: '#38bdf8',
            accentBar: '#facc15',
            children: (
              <>
                <path d="M15,29 Q20,23 24,28 Q28,23 32,29" fill="none" stroke="#fde047" strokeWidth="2" />
                <text x="55" y="33" textAnchor="middle" fontSize="11" fontWeight="900" fontFamily="sans-serif" fill="#ffffff">
                  DTBird
                </text>
              </>
            ),
          })}
        </div>
      );

    // 29: BIODIV-WIND
    case 'tlogo_biodiv_wind':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#bbf7d0',
            plateFill: '#14532d',
            plateStroke: '#22c55e',
            accentBar: '#4ade80',
            children: (
              <>
                <text x="45" y="28.5" textAnchor="middle" fontSize="10.5" fontWeight="900" fontFamily="sans-serif" fill="#ffffff">
                  BIODIV
                </text>
                <text x="45" y="37.5" textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="sans-serif" letterSpacing="1.5" fill="#86efac">
                  WIND
                </text>
              </>
            ),
          })}
        </div>
      );

    // 30: BIOSECO
    case 'tlogo_bioseco':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#a7f3d0',
            plateFill: '#0f766e',
            plateStroke: '#2dd4bf',
            accentBar: '#5eead4',
            children: (
              <text x="45" y="33.5" textAnchor="middle" fontSize="11.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="1" fill="#ffffff">
                BIOSECO
              </text>
            ),
          })}
        </div>
      );

    // 31: 3D OBSERVER
    case 'tlogo_3d_observer':
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#c7d2fe',
            plateFill: '#312e81',
            plateStroke: '#818cf8',
            accentBar: '#a5b4fc',
            children: (
              <>
                <text x="45" y="28.5" textAnchor="middle" fontSize="9.5" fontWeight="900" fontFamily="sans-serif" fill="#c7d2fe">
                  3D OBSERVER
                </text>
                <text x="45" y="37.5" textAnchor="middle" fontSize="6" fontWeight="700" fontFamily="sans-serif" letterSpacing="1" fill="#e0e7ff">
                  AVIFAUNA VISION
                </text>
              </>
            ),
          })}
        </div>
      );

    // 32: ARTIFICIAL VISION
    case 'tlogo_artificial_vision':
    default:
      return (
        <div className={className}>
          {render3dBrandPlaque({
            topBevel: '#99f6e4',
            plateFill: '#1e293b',
            plateStroke: '#38bdf8',
            accentBar: '#38bdf8',
            children: (
              <>
                <circle cx="20" cy="29.5" r="5.5" fill="none" stroke="#38bdf8" strokeWidth="1.6" />
                <circle cx="20" cy="29.5" r="2" fill="#38bdf8" />
                <text x="54" y="28" textAnchor="middle" fontSize="7.4" fontWeight="800" fontFamily="sans-serif" fill="#ffffff">
                  ARTIFICIAL
                </text>
                <text x="54" y="36.5" textAnchor="middle" fontSize="7.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="1" fill="#38bdf8">
                  VISION
                </text>
              </>
            ),
          })}
        </div>
      );
  }
};
