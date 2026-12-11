import React from 'react';
import {
  TECH_LOGO_ICON_KEYS,
  TECH_LOGO_ICON_LABELS,
  type TechLogoIconKey,
} from '../../domain/models/catalogs';
import type {
  CustomRealisticIconDefinition,
  TechLogoRenderVariant,
} from '../../domain/models/entities';

export interface SortedTechLogoItem {
  key: string;
  label: string;
  previewSpec: string;
  effectiveVariant: TechLogoRenderVariant | 'custom_image';
  isCustom: boolean;
}

export function getTechLogoDisplayLabel(
  logoKey: string,
  customLabels?: Record<string, string>,
  customTechLogos?: CustomRealisticIconDefinition[]
): string {
  const cleanKey = logoKey.replace(/^(?:plaque|logo3d)::/, '');
  if (customLabels?.[cleanKey]) return customLabels[cleanKey];
  const found = customTechLogos?.find((c) => c.key === cleanKey);
  if (found) return found.label;
  if (cleanKey in TECH_LOGO_ICON_LABELS) {
    return TECH_LOGO_ICON_LABELS[cleanKey as TechLogoIconKey];
  }
  return cleanKey;
}

export function resolveTechLogoPreviewSpec(
  rawSpec: string,
  customImages?: Record<string, string>,
  customTechLogos?: CustomRealisticIconDefinition[],
  globalVariant: TechLogoRenderVariant = '3d_logo',
  perKeyStyles?: Record<string, TechLogoRenderVariant>
): string {
  if (rawSpec.startsWith('data:image/')) return rawSpec;
  if (rawSpec.startsWith('plaque::') || rawSpec.startsWith('logo3d::')) {
    return rawSpec;
  }
  if (customImages?.[rawSpec]) return customImages[rawSpec];
  const found = customTechLogos?.find((c) => c.key === rawSpec);
  if (found) return found.imageDataUrl;

  const chosenVariant = perKeyStyles?.[rawSpec] ?? globalVariant;
  return chosenVariant === '3d_plaque'
    ? `plaque::${rawSpec}`
    : `logo3d::${rawSpec}`;
}

export function buildSortedTechLogoEntries(
  customLabels?: Record<string, string>,
  customImages?: Record<string, string>,
  customTechLogos?: CustomRealisticIconDefinition[],
  globalVariant: TechLogoRenderVariant = '3d_logo',
  perKeyStyles?: Record<string, TechLogoRenderVariant>,
  removedDefaultKeys?: string[]
): SortedTechLogoItem[] {
  const removedSet = new Set(removedDefaultKeys ?? []);
  const list: SortedTechLogoItem[] = [];

  for (const k of TECH_LOGO_ICON_KEYS) {
    if (removedSet.has(k)) continue;
    const hasCustomImg = Boolean(customImages?.[k]);
    const variant = perKeyStyles?.[k] ?? globalVariant;
    list.push({
      key: k,
      label: getTechLogoDisplayLabel(k, customLabels, customTechLogos),
      previewSpec: hasCustomImg
        ? customImages![k]
        : variant === '3d_plaque'
          ? `plaque::${k}`
          : `logo3d::${k}`,
      effectiveVariant: hasCustomImg ? 'custom_image' : variant,
      isCustom: false,
    });
  }

  for (const c of customTechLogos ?? []) {
    list.push({
      key: c.key,
      label: c.label,
      previewSpec: c.imageDataUrl,
      effectiveVariant: 'custom_image',
      isCustom: true,
    });
  }

  return list.sort((a, b) =>
    a.label.localeCompare(b.label, 'es', { sensitivity: 'base', numeric: true })
  );
}

function renderExtruded3dText(params: {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  frontFill: string;
  depthFill: string;
  highlightStroke?: string;
  italic?: boolean;
  serif?: boolean;
  letterSpacing?: number;
}) {
  const {
    text,
    x,
    y,
    fontSize,
    frontFill,
    depthFill,
    highlightStroke,
    italic = false,
    serif = false,
    letterSpacing = 0.6,
  } = params;

  const fontFam = serif ? 'Georgia, serif' : 'Arial Black, Inter, sans-serif';
  const fStyle = italic ? 'italic' : 'normal';

  return (
    <g>
      {[3.2, 2.4, 1.6, 0.8].map((offset) => (
        <text
          key={offset}
          x={x + offset * 0.65}
          y={y + offset}
          textAnchor="middle"
          fontSize={fontSize}
          fontStyle={fStyle}
          fontWeight="900"
          fontFamily={fontFam}
          letterSpacing={letterSpacing}
          fill={depthFill}
        >
          {text}
        </text>
      ))}
      <text
        x={x}
        y={y}
        textAnchor="middle"
        fontSize={fontSize}
        fontStyle={fStyle}
        fontWeight="900"
        fontFamily={fontFam}
        letterSpacing={letterSpacing}
        fill={frontFill}
        stroke={highlightStroke}
        strokeWidth={highlightStroke ? '0.45' : undefined}
      >
        {text}
      </text>
    </g>
  );
}

function renderFreestanding3dCompanyLogo(key: TechLogoIconKey) {
  switch (key) {
    case 'tlogo_omterra_official':
    case 'tlogo_omterra_dark': {
      const isDarkVar = key === 'tlogo_omterra_dark';
      return (
        <svg viewBox="0 0 112 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'omterra',
            x: 56,
            y: 31,
            fontSize: 21,
            frontFill: isDarkVar ? '#E9D5FF' : '#8C41DE',
            depthFill: '#3B0764',
            highlightStroke: '#FFFFFF',
            letterSpacing: 0.4,
          })}
          <g>
            <polygon points="14,41 101,41 99,45 12,45" fill="#1E1B4B" />
            <rect x="12" y="37" width="22" height="5" rx="1" fill="#500A78" />
            <rect x="34" y="37" width="22" height="5" fill="#8C41DE" />
            <rect x="56" y="37" width="21" height="5" fill="#C8A5FF" />
            <rect x="77" y="37" width="22" height="5" rx="1" fill="#1DB44C" />
          </g>
        </svg>
      );
    }

    case 'tlogo_siemens_gamesa_teal':
    case 'tlogo_sgre_dark': {
      const mainCol = key === 'tlogo_sgre_dark' ? '#2DD4BF' : '#0098A2';
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'SIEMENS',
            x: 58,
            y: 23,
            fontSize: 15.5,
            frontFill: mainCol,
            depthFill: '#115E59',
            highlightStroke: '#CCFBF1',
            letterSpacing: 1.1,
          })}
          {renderExtruded3dText({
            text: 'Gamesa',
            x: 58,
            y: 43,
            fontSize: 16.5,
            frontFill: '#10B981',
            depthFill: '#064E3B',
            highlightStroke: '#D1FAE5',
            letterSpacing: 0.5,
          })}
        </svg>
      );
    }

    case 'tlogo_gamesa_classic_green':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          <path
            d="M21,31 C21,19 32,16 37,22 L32,26 C29.5,22 25.5,24 25.5,31 C25.5,37 30,39 33.5,36 V32.5 H29.5 V28.5 H38.5 V40 C32,45 21,42 21,31 Z"
            fill="#064E3B"
            transform="translate(1.8, 2.4)"
          />
          <path
            d="M21,31 C21,19 32,16 37,22 L32,26 C29.5,22 25.5,24 25.5,31 C25.5,37 30,39 33.5,36 V32.5 H29.5 V28.5 H38.5 V40 C32,45 21,42 21,31 Z"
            fill="#10B981"
            stroke="#A7F3D0"
            strokeWidth="0.6"
          />
          {renderExtruded3dText({
            text: 'Gamesa',
            x: 74,
            y: 36,
            fontSize: 18,
            frontFill: '#10B981',
            depthFill: '#064E3B',
            highlightStroke: '#ECFDF5',
            letterSpacing: 0.4,
          })}
        </svg>
      );

    case 'tlogo_vestas_blue':
    case 'tlogo_vestas_navy': {
      const front = key === 'tlogo_vestas_navy' ? '#38BDF8' : '#2563EB';
      const depth = key === 'tlogo_vestas_navy' ? '#0C4A6E' : '#1E3A8A';
      return (
        <svg viewBox="0 0 112 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'Vestas',
            x: 55,
            y: 37,
            fontSize: 25,
            frontFill: front,
            depthFill: depth,
            highlightStroke: '#DBEAFE',
            italic: true,
            letterSpacing: 1.2,
          })}
        </svg>
      );
    }

    case 'tlogo_ge_vernova_evergreen':
    case 'tlogo_ge_vernova_lime': {
      const lime = '#C7FF05';
      const teal = '#0D9488';
      return (
        <svg viewBox="0 0 118 56" className="h-full w-full drop-shadow-lg">
          <circle cx="24.5" cy="30.5" r="15.5" fill="#042F2E" />
          <circle cx="23" cy="28" r="15.5" fill="#005E60" stroke={lime} strokeWidth="2.2" />
          <circle cx="23" cy="28" r="12" fill="none" stroke="#99F6E4" strokeWidth="0.9" strokeDasharray="4 2" />
          <text x="23" y="33" textAnchor="middle" fontSize="14" fontStyle="italic" fontWeight="900" fontFamily="Georgia, serif" fill="#FFFFFF">
            GE
          </text>
          {renderExtruded3dText({
            text: 'VERNOVA',
            x: 78,
            y: 34,
            fontSize: 14.5,
            frontFill: key === 'tlogo_ge_vernova_lime' ? lime : teal,
            depthFill: '#042F2E',
            highlightStroke: '#FFFFFF',
            letterSpacing: 0.9,
          })}
        </svg>
      );
    }

    case 'tlogo_ge_monogram_blue':
      return (
        <svg viewBox="0 0 100 58" className="h-full w-full drop-shadow-lg">
          <circle cx="52" cy="31" r="22" fill="#1E3A8A" />
          <circle cx="49" cy="28" r="22" fill="#1A73E8" stroke="#FFFFFF" strokeWidth="2.4" />
          <circle cx="49" cy="28" r="17.5" fill="none" stroke="#BFDBFE" strokeWidth="1.2" />
          <text x="49" y="35" textAnchor="middle" fontSize="20" fontStyle="italic" fontWeight="900" fontFamily="Georgia, serif" fill="#FFFFFF">
            GE
          </text>
        </svg>
      );

    case 'tlogo_nordex_blue':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'NORDEX',
            x: 58,
            y: 36,
            fontSize: 22,
            frontFill: '#0284C7',
            depthFill: '#0C4A6E',
            highlightStroke: '#E0F2FE',
            letterSpacing: 1.4,
          })}
          <polygon points="16,42 100,42 97,46 13,46" fill="#38BDF8" />
        </svg>
      );

    case 'tlogo_nordex_acciona':
      return (
        <svg viewBox="0 0 118 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'NORDEX',
            x: 59,
            y: 24,
            fontSize: 16.5,
            frontFill: '#0284C7',
            depthFill: '#0C4A6E',
            highlightStroke: '#E0F2FE',
            letterSpacing: 1.1,
          })}
          {renderExtruded3dText({
            text: 'acciona',
            x: 59,
            y: 44,
            fontSize: 16,
            frontFill: '#EF4444',
            depthFill: '#7F1D1D',
            highlightStroke: '#FEE2E2',
            letterSpacing: 0.8,
          })}
        </svg>
      );

    case 'tlogo_acciona_red':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          <path d="M18,22 L30,11 L26,23 L35,23 L21,37 L24,25 Z" fill="#7F1D1D" transform="translate(1.8,2.2)" />
          <path d="M18,22 L30,11 L26,23 L35,23 L21,37 L24,25 Z" fill="#EF4444" stroke="#FECACA" strokeWidth="0.6" />
          {renderExtruded3dText({
            text: 'acciona',
            x: 74,
            y: 35,
            fontSize: 19,
            frontFill: '#EF4444',
            depthFill: '#7F1D1D',
            highlightStroke: '#FEE2E2',
            letterSpacing: 0.7,
          })}
        </svg>
      );

    case 'tlogo_enercon_teal':
    case 'tlogo_enercon_arches':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          <path d="M24,23 A34,14 0 0,1 92,23" fill="none" stroke="#064E3B" strokeWidth="4" transform="translate(1.5,2)" />
          <path d="M24,23 A34,14 0 0,1 92,23" fill="none" stroke="#10B981" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M35,25 A23,9 0 0,1 81,25" fill="none" stroke="#34D399" strokeWidth="2.6" strokeLinecap="round" />
          {renderExtruded3dText({
            text: 'ENERCON',
            x: 58,
            y: 43,
            fontSize: 17.5,
            frontFill: '#10B981',
            depthFill: '#064E3B',
            highlightStroke: '#D1FAE5',
            letterSpacing: 1.2,
          })}
        </svg>
      );

    case 'tlogo_abb_red':
    case 'tlogo_abb_dark_plate':
      return (
        <svg viewBox="0 0 110 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'ABB',
            x: 55,
            y: 41,
            fontSize: 33,
            frontFill: '#FF000F',
            depthFill: '#7F1D1D',
            highlightStroke: '#FCA5A5',
            letterSpacing: 2,
          })}
          <line x1="14" y1="27" x2="96" y2="27" stroke="#0f172a" strokeOpacity="0.55" strokeWidth="1.8" />
        </svg>
      );

    case 'tlogo_ingeteam_red':
    case 'tlogo_ingeteam_dark':
      return (
        <svg viewBox="0 0 118 56" className="h-full w-full drop-shadow-lg">
          <circle cx="17" cy="29" r="7" fill="none" stroke="#7F1D1D" strokeWidth="3.2" transform="translate(1.5,2)" />
          <circle cx="17" cy="29" r="7" fill="none" stroke="#EF4444" strokeWidth="3" />
          <circle cx="17" cy="29" r="2.4" fill="#FCA5A5" />
          {renderExtruded3dText({
            text: 'Ingeteam',
            x: 71,
            y: 35,
            fontSize: 18.5,
            frontFill: '#EF4444',
            depthFill: '#7F1D1D',
            highlightStroke: '#FEE2E2',
            letterSpacing: 0.4,
          })}
        </svg>
      );

    case 'tlogo_isotrol_blue':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'ISOTROL',
            x: 58,
            y: 33,
            fontSize: 19.5,
            frontFill: '#0EA5E9',
            depthFill: '#0C4A6E',
            highlightStroke: '#E0F2FE',
            letterSpacing: 1.2,
          })}
          <path d="M22,41 Q58,47 94,41" stroke="#38BDF8" strokeWidth="2.8" fill="none" strokeLinecap="round" />
        </svg>
      );

    case 'tlogo_sma_solar':
      return (
        <svg viewBox="0 0 112 56" className="h-full w-full drop-shadow-lg">
          <polygon points="14,19 20,14 38,14 33,19" fill="#FCA5A5" />
          <polygon points="33,19 38,14 38,34 33,39" fill="#7F1D1D" />
          <rect x="14" y="19" width="19" height="20" rx="2.5" fill="#DC2626" />
          <path d="M17,30 Q23.5,21 30,30" stroke="#FFFFFF" strokeWidth="2.4" fill="none" />
          {renderExtruded3dText({
            text: 'SMA',
            x: 72,
            y: 37,
            fontSize: 26,
            frontFill: '#2563EB',
            depthFill: '#1E3A8A',
            highlightStroke: '#DBEAFE',
            letterSpacing: 1.5,
          })}
        </svg>
      );

    case 'tlogo_huawei_fusion':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          {[-48, -24, 0, 24, 48].map((deg) => (
            <ellipse
              key={deg}
              cx="58"
              cy="15"
              rx="2.7"
              ry="7.5"
              fill="#EF4444"
              stroke="#FCA5A5"
              strokeWidth="0.4"
              transform={`rotate(${deg} 58 23)`}
            />
          ))}
          {renderExtruded3dText({
            text: 'HUAWEI',
            x: 58,
            y: 44,
            fontSize: 17,
            frontFill: '#EF4444',
            depthFill: '#7F1D1D',
            highlightStroke: '#FEE2E2',
            letterSpacing: 1.5,
          })}
        </svg>
      );

    case 'tlogo_sungrow_orange':
      return (
        <svg viewBox="0 0 118 56" className="h-full w-full drop-shadow-lg">
          <path d="M26,20 A36,12 0 0,1 90,20" fill="none" stroke="#F97316" strokeWidth="3.2" strokeLinecap="round" />
          {renderExtruded3dText({
            text: 'SUNGROW',
            x: 59,
            y: 39,
            fontSize: 18,
            frontFill: '#F97316',
            depthFill: '#7C2D12',
            highlightStroke: '#FFEDD5',
            letterSpacing: 0.9,
          })}
        </svg>
      );

    case 'tlogo_envision_cyan':
      return (
        <svg viewBox="0 0 118 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'ENVISION',
            x: 59,
            y: 36,
            fontSize: 18.5,
            frontFill: '#06B6D4',
            depthFill: '#164E63',
            highlightStroke: '#CFFAFE',
            letterSpacing: 1.3,
          })}
        </svg>
      );

    case 'tlogo_goldwind_blue':
      return (
        <svg viewBox="0 0 118 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'GOLDWIND',
            x: 59,
            y: 36,
            fontSize: 17.5,
            frontFill: '#0284C7',
            depthFill: '#1E3A8A',
            highlightStroke: '#E0F2FE',
            letterSpacing: 0.9,
          })}
        </svg>
      );

    case 'tlogo_suzlon_green':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'SUZLON',
            x: 58,
            y: 36,
            fontSize: 21,
            frontFill: '#10B981',
            depthFill: '#064E3B',
            highlightStroke: '#D1FAE5',
            letterSpacing: 1.4,
          })}
        </svg>
      );

    case 'tlogo_alstom_power':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'ALSTOM',
            x: 58,
            y: 37,
            fontSize: 21,
            frontFill: '#3B82F6',
            depthFill: '#1E3A8A',
            highlightStroke: '#DBEAFE',
            letterSpacing: 1.3,
          })}
          <circle cx="63" cy="18" r="4" fill="#EF4444" stroke="#FCA5A5" strokeWidth="0.8" />
        </svg>
      );

    case 'tlogo_ecotecnia_wind':
      return (
        <svg viewBox="0 0 118 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'ecotècnia',
            x: 59,
            y: 36,
            fontSize: 19,
            frontFill: '#22C55E',
            depthFill: '#14532D',
            highlightStroke: '#DCFCE7',
            letterSpacing: 0.6,
          })}
        </svg>
      );

    case 'tlogo_made_endesa':
      return (
        <svg viewBox="0 0 112 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'MADE',
            x: 56,
            y: 38,
            fontSize: 26,
            frontFill: '#2563EB',
            depthFill: '#1E3A8A',
            highlightStroke: '#DBEAFE',
            letterSpacing: 2.2,
          })}
        </svg>
      );

    case 'tlogo_dtbird':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          <path d="M12,26 Q21,14 29,25 Q37,14 46,26" fill="none" stroke="#FACC15" strokeWidth="3.5" strokeLinecap="round" />
          {renderExtruded3dText({
            text: 'DTBird',
            x: 75,
            y: 37,
            fontSize: 20,
            frontFill: '#38BDF8',
            depthFill: '#0C4A6E',
            highlightStroke: '#E0F2FE',
            letterSpacing: 0.6,
          })}
        </svg>
      );

    case 'tlogo_biodiv_wind':
      return (
        <svg viewBox="0 0 118 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'BIODIV',
            x: 59,
            y: 30,
            fontSize: 19,
            frontFill: '#22C55E',
            depthFill: '#14532D',
            highlightStroke: '#DCFCE7',
            letterSpacing: 1,
          })}
          {renderExtruded3dText({
            text: 'WIND',
            x: 59,
            y: 45,
            fontSize: 11,
            frontFill: '#86EFAC',
            depthFill: '#14532D',
            letterSpacing: 2.2,
          })}
        </svg>
      );

    case 'tlogo_bioseco':
      return (
        <svg viewBox="0 0 116 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: 'BIOSECO',
            x: 58,
            y: 36,
            fontSize: 19.5,
            frontFill: '#14B8A6',
            depthFill: '#134E4A',
            highlightStroke: '#CCFBF1',
            letterSpacing: 1.1,
          })}
        </svg>
      );

    case 'tlogo_3d_observer':
      return (
        <svg viewBox="0 0 120 56" className="h-full w-full drop-shadow-lg">
          {renderExtruded3dText({
            text: '3D OBSERVER',
            x: 60,
            y: 35,
            fontSize: 15.5,
            frontFill: '#818CF8',
            depthFill: '#1E1B4B',
            highlightStroke: '#E0E7FF',
            letterSpacing: 0.7,
          })}
        </svg>
      );

    case 'tlogo_artificial_vision':
    default:
      return (
        <svg viewBox="0 0 120 56" className="h-full w-full drop-shadow-lg">
          <circle cx="19" cy="29" r="9" fill="#0F172A" stroke="#38BDF8" strokeWidth="2.4" />
          <circle cx="19" cy="29" r="3.6" fill="#38BDF8" />
          {renderExtruded3dText({
            text: 'ARTIFICIAL',
            x: 74,
            y: 25,
            fontSize: 12,
            frontFill: '#E2E8F0',
            depthFill: '#0F172A',
            letterSpacing: 0.8,
          })}
          {renderExtruded3dText({
            text: 'VISION',
            x: 74,
            y: 42,
            fontSize: 14.5,
            frontFill: '#38BDF8',
            depthFill: '#0C4A6E',
            highlightStroke: '#E0F2FE',
            letterSpacing: 1.5,
          })}
        </svg>
      );
  }
}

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
      <polygon points="8,12 16,6 88,6 84,12" fill={topBevel} />
      <polygon points="84,12 88,6 88,41 84,47" fill={sideBevel} />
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

function renderPlaqueVariantLogo(key: TechLogoIconKey) {
  switch (key) {
    case 'tlogo_omterra_official':
    case 'tlogo_omterra_dark': {
      const dark = key === 'tlogo_omterra_dark';
      return render3dBrandPlaque({
        topBevel: '#C8A5FF',
        plateFill: dark ? '#1B1734' : '#ffffff',
        plateStroke: '#8C41DE',
        children: (
          <>
            <text x="45" y="30.5" textAnchor="middle" fontSize="12.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.5" fill={dark ? '#ffffff' : '#500A78'}>omterra</text>
            <rect x="15" y="36.5" width="15" height="3" fill="#500A78" />
            <rect x="30" y="36.5" width="15" height="3" fill="#8C41DE" />
            <rect x="45" y="36.5" width="15" height="3" fill="#C8A5FF" />
            <rect x="60" y="36.5" width="15" height="3" fill="#1DB44C" />
          </>
        ),
      });
    }
    case 'tlogo_siemens_gamesa_teal':
      return render3dBrandPlaque({
        topBevel: '#5eead4',
        plateFill: '#0098A2',
        plateStroke: '#0d9488',
        accentBar: '#ffffff',
        children: (
          <>
            <text x="45" y="26" textAnchor="middle" fontSize="8.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.6" fill="#ffffff">SIEMENS</text>
            <text x="45" y="36.5" textAnchor="middle" fontSize="9.2" fontWeight="700" fontFamily="sans-serif" fill="#e6fffa">Gamesa</text>
          </>
        ),
      });
    case 'tlogo_gamesa_classic_green':
      return render3dBrandPlaque({
        topBevel: '#cbd5e1',
        plateFill: '#f8fafc',
        plateStroke: '#059669',
        accentBar: '#059669',
        children: (
          <>
            <path d="M18,29 C18,22 25,20 28,24 L25,26 C23.5,24 21,25 21,29 C21,33 24,34 26,32 V30 H23.5 V27.5 H29 V35 C25,38 18,36 18,29 Z" fill="#047857" />
            <text x="53" y="32.5" textAnchor="middle" fontSize="11.2" fontWeight="800" fontFamily="sans-serif" fill="#065f46">Gamesa</text>
          </>
        ),
      });
    case 'tlogo_sgre_dark':
      return render3dBrandPlaque({
        topBevel: '#334155',
        plateFill: '#0f172a',
        plateStroke: '#0098A2',
        accentBar: '#0098A2',
        children: (
          <>
            <text x="45" y="26" textAnchor="middle" fontSize="8.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.7" fill="#2dd4bf">SIEMENS</text>
            <text x="45" y="36.5" textAnchor="middle" fontSize="8.8" fontWeight="700" fontFamily="sans-serif" fill="#f8fafc">Gamesa</text>
          </>
        ),
      });
    case 'tlogo_vestas_blue':
      return render3dBrandPlaque({
        topBevel: '#60a5fa',
        plateFill: '#015AFF',
        plateStroke: '#1d4ed8',
        accentBar: '#bae6fd',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="14" fontStyle="italic" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#ffffff">Vestas</text>,
      });
    case 'tlogo_vestas_navy':
      return render3dBrandPlaque({
        topBevel: '#cbd5e1',
        plateFill: '#f8fafc',
        plateStroke: '#1F3144',
        accentBar: '#015AFF',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="14" fontStyle="italic" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#1F3144">Vestas</text>,
      });
    case 'tlogo_ge_vernova_evergreen':
      return render3dBrandPlaque({
        topBevel: '#2dd4bf',
        plateFill: '#005E60',
        plateStroke: '#0f766e',
        accentBar: '#C7FF05',
        children: (
          <>
            <circle cx="20" cy="28.5" r="8.5" fill="none" stroke="#C7FF05" strokeWidth="1.4" />
            <text x="20" y="31.5" textAnchor="middle" fontSize="7.8" fontStyle="italic" fontWeight="900" fontFamily="serif" fill="#ffffff">GE</text>
            <text x="56" y="32.5" textAnchor="middle" fontSize="8.4" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.9" fill="#C7FF05">VERNOVA</text>
          </>
        ),
      });
    case 'tlogo_ge_monogram_blue':
      return render3dBrandPlaque({
        topBevel: '#93c5fd',
        plateFill: '#1A73E8',
        plateStroke: '#1e40af',
        children: (
          <>
            <circle cx="24" cy="29.5" r="10.5" fill="none" stroke="#ffffff" strokeWidth="1.7" />
            <text x="24" y="33.5" textAnchor="middle" fontSize="10.5" fontStyle="italic" fontWeight="900" fontFamily="serif" fill="#ffffff">GE</text>
            <text x="58" y="32.5" textAnchor="middle" fontSize="8" fontWeight="800" fontFamily="sans-serif" fill="#ffffff">Renewable</text>
          </>
        ),
      });
    case 'tlogo_ge_vernova_lime':
      return render3dBrandPlaque({
        topBevel: '#475569',
        plateFill: '#18181b',
        plateStroke: '#C7FF05',
        accentBar: '#C7FF05',
        children: (
          <>
            <circle cx="20" cy="28.5" r="8" fill="#005E60" stroke="#C7FF05" strokeWidth="1.3" />
            <text x="20" y="31.5" textAnchor="middle" fontSize="7.5" fontWeight="900" fontFamily="serif" fill="#ffffff">GE</text>
            <text x="56" y="32.5" textAnchor="middle" fontSize="8.6" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#C7FF05">VERNOVA</text>
          </>
        ),
      });
    case 'tlogo_nordex_blue':
      return render3dBrandPlaque({
        topBevel: '#60a5fa',
        plateFill: '#004B87',
        plateStroke: '#0284c7',
        accentBar: '#38bdf8',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="12.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#ffffff">NORDEX</text>,
      });
    case 'tlogo_nordex_acciona':
      return render3dBrandPlaque({
        topBevel: '#e2e8f0',
        plateFill: '#ffffff',
        plateStroke: '#004B87',
        accentBar: '#E30613',
        children: (
          <>
            <text x="45" y="25.5" textAnchor="middle" fontSize="9.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#004B87">NORDEX</text>
            <text x="45" y="36" textAnchor="middle" fontSize="8.2" fontWeight="800" fontFamily="sans-serif" letterSpacing="0.6" fill="#E30613">acciona</text>
          </>
        ),
      });
    case 'tlogo_acciona_red':
      return render3dBrandPlaque({
        topBevel: '#fca5a5',
        plateFill: '#E30613',
        plateStroke: '#991b1b',
        accentBar: '#ffffff',
        children: <text x="45" y="33" textAnchor="middle" fontSize="11.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.9" fill="#ffffff">acciona</text>,
      });
    case 'tlogo_enercon_teal':
    case 'tlogo_enercon_arches':
      return render3dBrandPlaque({
        topBevel: '#6ee7b7',
        plateFill: '#007A5E',
        plateStroke: '#047857',
        accentBar: '#a7f3d0',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="11.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.1" fill="#ffffff">ENERCON</text>,
      });
    case 'tlogo_abb_red':
    case 'tlogo_abb_dark_plate':
      return render3dBrandPlaque({
        topBevel: '#fca5a5',
        plateFill: key === 'tlogo_abb_dark_plate' ? '#0f172a' : '#FF000F',
        plateStroke: '#991b1b',
        accentBar: key === 'tlogo_abb_dark_plate' ? '#FF000F' : undefined,
        children: <text x="45" y="36" textAnchor="middle" fontSize="18" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.5" fill={key === 'tlogo_abb_dark_plate' ? '#FF000F' : '#ffffff'}>ABB</text>,
      });
    case 'tlogo_ingeteam_red':
    case 'tlogo_ingeteam_dark':
      return render3dBrandPlaque({
        topBevel: '#cbd5e1',
        plateFill: key === 'tlogo_ingeteam_dark' ? '#1e293b' : '#ffffff',
        plateStroke: '#D90429',
        accentBar: '#D90429',
        children: <text x="45" y="33" textAnchor="middle" fontSize="11.8" fontWeight="900" fontFamily="sans-serif" fill={key === 'tlogo_ingeteam_dark' ? '#f87171' : '#D90429'}>Ingeteam</text>,
      });
    case 'tlogo_isotrol_blue':
      return render3dBrandPlaque({
        topBevel: '#7dd3fc',
        plateFill: '#005596',
        plateStroke: '#0284c7',
        accentBar: '#38bdf8',
        children: <text x="45" y="33" textAnchor="middle" fontSize="11.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#ffffff">ISOTROL</text>,
      });
    case 'tlogo_sma_solar':
      return render3dBrandPlaque({
        topBevel: '#93c5fd',
        plateFill: '#003366',
        plateStroke: '#dc2626',
        accentBar: '#ef4444',
        children: <text x="45" y="34" textAnchor="middle" fontSize="15" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#ffffff">SMA</text>,
      });
    case 'tlogo_huawei_fusion':
      return render3dBrandPlaque({
        topBevel: '#fca5a5',
        plateFill: '#CF0A2C',
        plateStroke: '#991b1b',
        children: <text x="45" y="33" textAnchor="middle" fontSize="11" fontWeight="900" fontFamily="sans-serif" letterSpacing="1" fill="#ffffff">HUAWEI</text>,
      });
    case 'tlogo_sungrow_orange':
      return render3dBrandPlaque({
        topBevel: '#fdba74',
        plateFill: '#F37021',
        plateStroke: '#c2410c',
        accentBar: '#ffffff',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="11.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.8" fill="#ffffff">SUNGROW</text>,
      });
    case 'tlogo_envision_cyan':
      return render3dBrandPlaque({
        topBevel: '#67e8f9',
        plateFill: '#0f172a',
        plateStroke: '#06b6d4',
        accentBar: '#06b6d4',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="11.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#22d3ee">ENVISION</text>,
      });
    case 'tlogo_goldwind_blue':
      return render3dBrandPlaque({
        topBevel: '#93c5fd',
        plateFill: '#005BAC',
        plateStroke: '#1e3a8a',
        accentBar: '#38bdf8',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="10.8" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.9" fill="#ffffff">GOLDWIND</text>,
      });
    case 'tlogo_suzlon_green':
      return render3dBrandPlaque({
        topBevel: '#86efac',
        plateFill: '#008542',
        plateStroke: '#065f46',
        accentBar: '#0ea5e9',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="12.2" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#ffffff">SUZLON</text>,
      });
    case 'tlogo_alstom_power':
      return render3dBrandPlaque({
        topBevel: '#cbd5e1',
        plateFill: '#1e3a8a',
        plateStroke: '#1e40af',
        accentBar: '#ef4444',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="12" fontWeight="900" fontFamily="sans-serif" letterSpacing="1.2" fill="#ffffff">ALSTOM</text>,
      });
    case 'tlogo_ecotecnia_wind':
      return render3dBrandPlaque({
        topBevel: '#a7f3d0',
        plateFill: '#065f46',
        plateStroke: '#10b981',
        accentBar: '#34d399',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="10.8" fontWeight="800" fontFamily="sans-serif" letterSpacing="0.6" fill="#ecfdf5">ecotècnia</text>,
      });
    case 'tlogo_made_endesa':
      return render3dBrandPlaque({
        topBevel: '#93c5fd',
        plateFill: '#1d4ed8',
        plateStroke: '#1e3a8a',
        accentBar: '#60a5fa',
        children: <text x="45" y="34" textAnchor="middle" fontSize="14" fontWeight="900" fontFamily="sans-serif" letterSpacing="2" fill="#ffffff">MADE</text>,
      });
    case 'tlogo_dtbird':
      return render3dBrandPlaque({
        topBevel: '#bae6fd',
        plateFill: '#0369a1',
        plateStroke: '#38bdf8',
        accentBar: '#facc15',
        children: <text x="45" y="33" textAnchor="middle" fontSize="11.5" fontWeight="900" fontFamily="sans-serif" fill="#ffffff">DTBird</text>,
      });
    case 'tlogo_biodiv_wind':
      return render3dBrandPlaque({
        topBevel: '#bbf7d0',
        plateFill: '#14532d',
        plateStroke: '#22c55e',
        accentBar: '#4ade80',
        children: <text x="45" y="33" textAnchor="middle" fontSize="10.5" fontWeight="900" fontFamily="sans-serif" fill="#ffffff">BIODIV</text>,
      });
    case 'tlogo_bioseco':
      return render3dBrandPlaque({
        topBevel: '#a7f3d0',
        plateFill: '#0f766e',
        plateStroke: '#2dd4bf',
        accentBar: '#5eead4',
        children: <text x="45" y="33.5" textAnchor="middle" fontSize="11.5" fontWeight="900" fontFamily="sans-serif" letterSpacing="1" fill="#ffffff">BIOSECO</text>,
      });
    case 'tlogo_3d_observer':
      return render3dBrandPlaque({
        topBevel: '#c7d2fe',
        plateFill: '#312e81',
        plateStroke: '#818cf8',
        accentBar: '#a5b4fc',
        children: <text x="45" y="33" textAnchor="middle" fontSize="9.8" fontWeight="900" fontFamily="sans-serif" fill="#c7d2fe">3D OBSERVER</text>,
      });
    case 'tlogo_artificial_vision':
    default:
      return render3dBrandPlaque({
        topBevel: '#99f6e4',
        plateFill: '#1e293b',
        plateStroke: '#38bdf8',
        accentBar: '#38bdf8',
        children: <text x="45" y="33" textAnchor="middle" fontSize="8.8" fontWeight="900" fontFamily="sans-serif" fill="#38bdf8">ARTIFICIAL VISION</text>,
      });
  }
}

export const TechnologistLogoIllustration: React.FC<{
  spec: string;
  className?: string;
}> = ({ spec, className = 'h-14 w-24' }) => {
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

  if (spec.startsWith('plaque::')) {
    const cleanKey = spec.slice('plaque::'.length) as TechLogoIconKey;
    return <div className={className}>{renderPlaqueVariantLogo(cleanKey)}</div>;
  }

  const cleanKey = spec.replace(/^logo3d::/, '') as TechLogoIconKey;
  return (
    <div className={className}>
      {renderFreestanding3dCompanyLogo(cleanKey)}
    </div>
  );
};
