import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  HelpCircle,
  LifeBuoy,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_FAQ_ITEMS,
  SUPPORT_GUIDE_ARTICLES,
  type SupportCategoryKey,
} from './supportKnowledgeBase';
import { normalizeForSearch } from '../../utils/sanitize';

export const SupportPage: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<
    SupportCategoryKey | 'all'
  >('all');
  const [activeSectionTab, setActiveSectionTab] = useState<
    'all' | 'guides' | 'faq'
  >('all');
  const [expandedFaqIds, setExpandedFaqIds] = useState<Set<string>>(
    () => new Set([SUPPORT_FAQ_ITEMS[0].id, SUPPORT_FAQ_ITEMS[2].id])
  );

  const normTokens = useMemo(() => {
    const clean = normalizeForSearch(searchQuery);
    return clean.split(/\s+/).filter(Boolean);
  }, [searchQuery]);

  const filteredGuides = useMemo(() => {
    return SUPPORT_GUIDE_ARTICLES.filter((art) => {
      if (activeCategory !== 'all' && art.category !== activeCategory) {
        return false;
      }
      if (normTokens.length === 0) return true;
      const hay = normalizeForSearch(
        `${art.title} ${art.summary} ${art.steps.join(' ')} ${art.keywords.join(' ')} ${SUPPORT_CATEGORY_LABELS[art.category]}`
      );
      return normTokens.every((tk) => hay.includes(tk));
    });
  }, [activeCategory, normTokens]);

  const filteredFaqs = useMemo(() => {
    return SUPPORT_FAQ_ITEMS.filter((faq) => {
      if (activeCategory !== 'all' && faq.category !== activeCategory) {
        return false;
      }
      if (normTokens.length === 0) return true;
      const hay = normalizeForSearch(
        `${faq.question} ${faq.answer} ${faq.keywords.join(' ')} ${SUPPORT_CATEGORY_LABELS[faq.category]}`
      );
      return normTokens.every((tk) => hay.includes(tk));
    });
  }, [activeCategory, normTokens]);

  const toggleFaq = (id: string) => {
    setExpandedFaqIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isSearching = normTokens.length > 0;

  return (
    <div className="space-y-6">
      {/* Cabecera principal y Descarga Directa de los 2 Manuales Oficiales PDF */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div className="flex items-start gap-3">
          <span className="rounded-2xl bg-emerald-500/15 p-2.5 text-emerald-500 ring-1 ring-emerald-500/30">
            <LifeBuoy className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Centro de Soporte, Guía de Uso y Preguntas Frecuentes
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Consulta rápida paso a paso sobre todas las herramientas de PSPnet Manager, respuestas a dudas habituales y descarga local de los manuales oficiales en PDF.
            </p>
          </div>
        </div>
      </div>

      {/* Tarjetas de los 2 Manuales Oficiales en PDF incluidos en local */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-white p-5 shadow-sm dark:bg-[#111921]">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-500">
              <BookOpen className="h-5 w-5" />
            </span>
            <div>
              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800 uppercase dark:text-emerald-300">
                Manual 1 · Uso Práctico Diario
              </span>
              <h2 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                Manual Básico de Usuario y Operación (PDF)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Guía clara con portada e índice para aprender a manejar cada apartado de la aplicación (incluyendo cómo usar la sincronización y fusión de parques) sin entrar en tecnicismos internos.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 pt-3 text-xs dark:border-slate-800">
            <a
              href="./manuales/Manual_Basico_Usuario_PSPnet_Manager.pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <FileText className="h-3.5 w-3.5 text-emerald-500" />
              <span>Abrir PDF</span>
            </a>
            <a
              href="./manuales/Manual_Basico_Usuario_PSPnet_Manager.pdf"
              download="Manual_Basico_Usuario_PSPnet_Manager.pdf"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 font-bold text-slate-950 shadow-sm hover:bg-emerald-400"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Descargar Manual Básico</span>
            </a>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-sky-500/35 bg-white p-5 shadow-sm dark:bg-[#111921]">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-sky-500/15 p-2.5 text-sky-500">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[10px] font-extrabold text-sky-800 uppercase dark:text-sky-300">
                Manual 2 · Funcionamiento Interno y Arquitectura
              </span>
              <h2 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                Manual Técnico y de Funcionamiento (PDF)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Documento técnico profesional con portada e índice que detalla cómo funciona internamente la app (persistencia local, protocolo multi-dispositivo, motor IPv4, topología, versiones y asistente) sin código fuente.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 pt-3 text-xs dark:border-slate-800">
            <a
              href="./manuales/Manual_Tecnico_Arquitectura_PSPnet_Manager.pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <FileText className="h-3.5 w-3.5 text-sky-500" />
              <span>Abrir PDF</span>
            </a>
            <a
              href="./manuales/Manual_Tecnico_Arquitectura_PSPnet_Manager.pdf"
              download="Manual_Tecnico_Arquitectura_PSPnet_Manager.pdf"
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-1.5 font-bold text-white shadow-sm hover:bg-sky-500"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Descargar Manual Técnico</span>
            </a>
          </div>
        </div>
      </section>

      {/* Buscador Instantáneo dentro de Soporte + Filtros por Categoría y Tipo */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-emerald-500" />
            <input
              type="search"
              aria-label="Buscar dentro de la guía de uso y preguntas frecuentes"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar en Soporte (ej. sincronización, fusionar parques, offline, armarios, v1, Ctrl+K, IP duplicada…)"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-9 pl-10 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                title="Limpiar búsqueda"
                className="absolute top-2.5 right-2.5 rounded-lg p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex self-start rounded-xl border border-slate-300 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-900">
            {(
              [
                { id: 'all', label: `Todo (${filteredGuides.length + filteredFaqs.length})` },
                { id: 'guides', label: `Guías de Uso (${filteredGuides.length})` },
                { id: 'faq', label: `Preguntas Frecuentes (${filteredFaqs.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSectionTab(tab.id)}
                className={`rounded-lg px-3 py-1.5 font-bold transition ${
                  activeSectionTab === tab.id
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Píldoras de filtro por categoría temática */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className={`rounded-xl border px-3 py-1 font-bold transition ${
              activeCategory === 'all'
                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            Todas las áreas
          </button>
          {(Object.keys(SUPPORT_CATEGORY_LABELS) as SupportCategoryKey[]).map(
            (catKey) => (
              <button
                key={catKey}
                type="button"
                onClick={() => setActiveCategory(catKey)}
                className={`rounded-xl border px-3 py-1 font-semibold transition ${
                  activeCategory === catKey
                    ? 'border-emerald-500 bg-emerald-500/15 font-bold text-emerald-800 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {SUPPORT_CATEGORY_LABELS[catKey]}
              </button>
            )
          )}
        </div>
      </section>

      {filteredGuides.length === 0 && filteredFaqs.length === 0 && (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs dark:border-slate-800 dark:bg-[#111921]">
          <HelpCircle className="mx-auto h-9 w-9 text-slate-400" />
          <h2 className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white">
            Sin coincidencias para «{searchQuery}»
          </h2>
          <p className="mt-1 text-slate-500 dark:text-slate-400">
            Prueba con términos más generales como «sincronización», «armarios», «IP», «offline», «Excel» o «validación».
          </p>
        </section>
      )}

      {/* BLOQUE 1: GUÍA BÁSICA DE USO PASO A PASO */}
      {(activeSectionTab === 'all' || activeSectionTab === 'guides') &&
        filteredGuides.length > 0 && (
          <section className="space-y-3.5">
            <div className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-emerald-500" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Guía Básica de Uso por Funciones ({filteredGuides.length})
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredGuides.map((guide) => (
                <article
                  key={guide.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800/90 dark:bg-[#111921]"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          {SUPPORT_CATEGORY_LABELS[guide.category]}
                        </span>
                        <h3 className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                          {guide.title}
                        </h3>
                      </div>

                      <Link
                        to={guide.route}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <span>{guide.routeLabel}</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {guide.summary}
                    </p>

                    <ol className="space-y-2 border-t border-slate-200/80 pt-3 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                      {guide.steps.map((step, sIdx) => (
                        <li key={sIdx} className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-[10px] font-extrabold text-emerald-800 dark:text-emerald-300">
                            {sIdx + 1}
                          </span>
                          <span className="leading-relaxed">{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

      {/* BLOQUE 2: PREGUNTAS FRECUENTES (FAQ) INTERACTIVAS */}
      {(activeSectionTab === 'all' || activeSectionTab === 'faq') &&
        filteredFaqs.length > 0 && (
          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-5 w-5 text-sky-500" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Preguntas Frecuentes — FAQ ({filteredFaqs.length})
                </h2>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedFaqIds(new Set(filteredFaqs.map((f) => f.id)))
                  }
                  className="font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Expandir todas
                </button>
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <button
                  type="button"
                  onClick={() => setExpandedFaqIds(new Set())}
                  className="font-semibold text-slate-500 hover:underline dark:text-slate-400"
                >
                  Contraer todas
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {filteredFaqs.map((faq) => {
                // Si el usuario está escribiendo en el buscador, desplegar automáticamente las preguntas coincidentes
                const isOpen = isSearching || expandedFaqIds.has(faq.id);
                return (
                  <div
                    key={faq.id}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white transition dark:border-slate-800/90 dark:bg-[#111921]"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggleFaq(faq.id)}
                      className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left"
                    >
                      <div className="space-y-1">
                        <span className="inline-block rounded bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                          {SUPPORT_CATEGORY_LABELS[faq.category]}
                        </span>
                        <h3 className="text-xs font-bold text-slate-900 sm:text-sm dark:text-white">
                          {faq.question}
                        </h3>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                    </button>

                    {isOpen && (
                      <div className="border-t border-slate-200/80 bg-slate-50/60 px-5 py-3.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-300">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
    </div>
  );
};
