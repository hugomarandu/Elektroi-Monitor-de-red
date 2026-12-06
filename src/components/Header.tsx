import React, { useState, useEffect, useRef } from 'react';
import {
  Activity,
  Server,
  AlertTriangle,
  Radio,
  RefreshCw,
  Volume2,
  VolumeX,
  Layers,
  Database,
  History,
  ChevronDown,
  Palette,
  Check,
  FileText,
  GitFork
} from 'lucide-react';
import { useNetwork } from '../context/NetworkContext';
import { AppTheme } from '../types';

const THEMES: { id: AppTheme; name: string; tag: string; description: string; colors: string[] }[] = [
  {
    id: 'editorial',
    name: 'Editorial Monospaced',
    tag: 'Técnico Suizo',
    description: 'Papel técnico cálido, serifa editorial y contrastes nítidos',
    colors: ['#E4E3E0', '#FFFFFF', '#141414']
  },
  {
    id: 'cyber',
    name: 'NOC Cyber-Obsidian',
    tag: 'Sala de Control 24/7',
    description: 'Modo oscuro profundo para videowalls y turnos nocturnos',
    colors: ['#0B0F17', '#111827', '#0284C7', '#10B981']
  },
  {
    id: 'slate',
    name: 'Industrial Slate',
    tag: 'Enterprise Moderno',
    description: 'Estética limpia corporativa en azul cobalto y pizarra fría',
    colors: ['#F8FAFC', '#FFFFFF', '#2563EB', '#0F172A']
  },
  {
    id: 'terminal',
    name: 'Phosphor Terminal',
    tag: 'Retro-UNIX Console',
    description: 'Consola telecomunicaciones con monospace y fósforo verde',
    colors: ['#080C09', '#111612', '#4ADE80']
  },
  {
    id: 'bauhaus',
    name: 'Bauhaus Modernism',
    tag: 'Modernismo 1919',
    description: 'Composición geométrica, triada primaria (rojo vermellón, azul cobalto, amarillo cadmio) y contraste tipográfico',
    colors: ['#DE3831', '#134074', '#F4B41A', '#121212']
  },
  {
    id: 'ubiquiti',
    name: 'UniFi Enterprise',
    tag: 'Ubiquiti Dark Console',
    description: 'Elegancia de centro de datos UniFi: grafito profundo, azul cian luminoso y métricas de precisión',
    colors: ['#0B0E14', '#161B22', '#006FFF', '#00C389']
  },
  {
    id: 'glacier',
    name: 'Bruma Glaciar',
    tag: 'Blanco · Celeste · Gris',
    description: 'Tríada armoniosa de blanco puro, celeste grisáceo etéreo y gris grafito sobrio',
    colors: ['#FFFFFF', '#D8E2EC', '#475569']
  }
];

export const Header: React.FC = () => {
  const {
    pollingInterval,
    setPollingInterval,
    pollingMode,
    setPollingMode,
    manualPoll,
    activeAlerts,
    soundEnabled,
    setSoundEnabled,
    activeTab,
    setActiveTab,
    theme,
    setTheme,
    openAuditReport
  } = useNetwork();

  const [currentTime, setCurrentTime] = useState<string>(new Date().toLocaleTimeString());
  const [themeMenuOpen, setThemeMenuOpen] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [justPolledToast, setJustPolledToast] = useState<boolean>(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [themeMenuOpen]);

  const handleRefreshClick = () => {
    setIsRefreshing(true);
    manualPoll().finally(() => {
      setTimeout(() => {
        setIsRefreshing(false);
        setJustPolledToast(true);
        setTimeout(() => setJustPolledToast(false), 2000);
      }, 500);
    });
  };

  const criticalAlertsCount = activeAlerts.filter(a => a.severity === 'critical' && !a.acknowledged).length;
  const totalActiveCount = activeAlerts.length;

  return (
    <header className="border-b border-[#141414] bg-[#E4E3E0]/95 backdrop-blur-md sticky top-0 z-40">
      <div className="max-w-[1600px] mx-auto px-3 sm:px-5 lg:px-8">
        {/* Row 1: Brand & Quick NOC Utilities */}
        <div className="flex flex-wrap items-center justify-between gap-2 py-2 min-h-[3.25rem]">
          {/* Logo & Brand */}
          <div className="flex items-center space-x-2.5 shrink-0">
            <div className="relative flex items-center justify-center w-8 h-8 rounded-sm bg-[#141414] border border-[#141414] text-[#E4E3E0] shrink-0">
              <Activity className="w-4 h-4 text-[#E4E3E0]" />
              <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#10B981]"></span>
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-1.5">
                <span className="font-serif font-bold text-base tracking-tight text-[#141414] whitespace-nowrap">
                  Elektroi <span className="font-mono text-[11px] uppercase px-1.5 py-0.5 rounded-sm bg-[#141414] text-[#E4E3E0] font-bold ml-1">NMS</span>
                </span>
              </div>
              <p className="font-serif text-[11px] text-[#555555] hidden md:block truncate">
                Network Operations Center • Telemetría SNMP / ICMP
              </p>
            </div>
          </div>

          {/* Quick Actions & Live Polling Status */}
          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 min-w-0">
            {/* Export Audit Report PDF Button */}
            <button
              id="btn-export-audit-pdf"
              onClick={() => openAuditReport(null)}
              className="px-2 sm:px-2.5 py-1.5 bg-[#FFFFFF] hover:bg-[#141414] hover:text-[#FFFFFF] border border-[#141414] text-[#141414] rounded-sm text-xs font-medium flex items-center space-x-1.5 transition-all cursor-pointer group shrink-0"
              title="Exportar informe técnico de auditoría de red en PDF"
            >
              <FileText className="w-3.5 h-3.5 text-[#0284C7] group-hover:text-[#FFFFFF] transition-colors" />
              <span className="hidden sm:inline font-serif font-bold">Reporte PDF</span>
            </button>

            {/* Theme Selector Dropdown */}
            <div ref={themeMenuRef} className="relative shrink-0">
              <button
                id="btn-theme-selector"
                onClick={() => setThemeMenuOpen(!themeMenuOpen)}
                className="px-2 sm:px-2.5 py-1.5 bg-[#FFFFFF] hover:bg-[#F2F1ED] border border-[#141414] text-[#141414] rounded-sm text-xs font-medium flex items-center space-x-1.5 transition-all cursor-pointer"
                title="Selector de temas y estilos de Elektroi"
              >
                <Palette className="w-3.5 h-3.5 text-[#141414]" />
                <span className="hidden sm:inline font-serif font-bold">Tema:</span>
                <span className="hidden lg:inline font-mono text-[11px] font-bold uppercase truncate max-w-[110px]">
                  {THEMES.find(t => t.id === theme)?.tag || theme}
                </span>
                <ChevronDown className="w-3 h-3 text-[#141414]" />
              </button>

              {themeMenuOpen && (
                <div
                  className="fixed left-3 right-3 top-14 sm:top-auto sm:left-auto sm:right-0 sm:absolute sm:mt-1.5 sm:w-80 bg-[#FFFFFF] border border-[#141414] rounded-sm shadow-xl py-1 z-50 text-xs max-h-[75vh] overflow-y-auto"
                >
                  <div className="px-3 py-1.5 text-[#555555] border-b border-[#141414]/20 font-serif font-bold uppercase tracking-wider text-[10px] flex items-center justify-between">
                    <span>Aspecto Visual NMS</span>
                    <span className="font-mono text-[10px] lowercase">7 variantes</span>
                  </div>
                  {THEMES.map(t => (
                    <button
                      key={t.id}
                      onClick={() => {
                        setTheme(t.id);
                        setThemeMenuOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2 flex items-start justify-between border-b border-[#141414]/10 transition-colors cursor-pointer ${
                        theme === t.id
                          ? 'bg-[#EAE9E5] text-[#141414] font-bold'
                          : 'hover:bg-[#F9F8F5] text-[#141414]'
                      }`}
                    >
                      <div className="flex-1 pr-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-serif font-bold text-xs">{t.name}</span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded-sm border border-[#141414]/20 font-mono font-normal">
                            {t.tag}
                          </span>
                        </div>
                        <p className="text-[10px] text-[#555555] mt-0.5 leading-tight">
                          {t.description}
                        </p>
                      </div>
                      <div className="flex items-center space-x-1.5 pt-0.5 shrink-0">
                        <div className="flex -space-x-1">
                          {t.colors.map((c, i) => (
                            <span
                              key={i}
                              className="w-2.5 h-2.5 rounded-full border border-[#141414]/40"
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                        {theme === t.id && <Check className="w-3.5 h-3.5 text-[#0A5C28]" />}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Polling Mode & Controller (Modo Automático / Modo Manual) */}
            <div className="flex items-center space-x-1 sm:space-x-1.5 bg-[#FFFFFF] p-0.5 sm:p-1 rounded-sm border border-[#141414] text-xs shrink-0">
              {/* Mode Toggle Buttons: Automático | Manual */}
              <div className="flex items-center rounded-xs bg-[#EAE9E5] p-0.5 border border-[#141414]/20">
                <button
                  id="btn-polling-mode-auto"
                  type="button"
                  onClick={() => setPollingMode('auto')}
                  className={`px-1.5 sm:px-2 py-0.5 rounded-xs font-serif text-[11px] font-bold transition-all cursor-pointer flex items-center space-x-1 ${
                    pollingMode === 'auto'
                      ? 'bg-[#141414] text-[#FFFFFF] shadow-xs'
                      : 'text-[#555555] hover:text-[#141414]'
                  }`}
                  title="Activar sondeo automático periódico en segundo plano"
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${pollingMode === 'auto' ? 'bg-[#10B981] animate-pulse' : 'bg-[#888888]'}`}></span>
                  <span className="hidden sm:inline">Automático</span>
                  <span className="sm:hidden">Auto</span>
                </button>

                <button
                  id="btn-polling-mode-manual"
                  type="button"
                  onClick={() => setPollingMode('manual')}
                  className={`px-1.5 sm:px-2 py-0.5 rounded-xs font-serif text-[11px] font-bold transition-all cursor-pointer flex items-center space-x-1 ${
                    pollingMode === 'manual'
                      ? 'bg-[#141414] text-[#FFFFFF] shadow-xs'
                      : 'text-[#555555] hover:text-[#141414]'
                  }`}
                  title="Activar modo manual (el sondeo se ejecuta únicamente bajo demanda)"
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${pollingMode === 'manual' ? 'bg-[#D97706]' : 'bg-[#888888]'}`}></span>
                  <span>Manual</span>
                </button>
              </div>

              {/* Polling Interval Select */}
              <div className="hidden md:flex items-center">
                <select
                  id="select-polling-interval"
                  value={pollingInterval}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val === 0) {
                      setPollingMode('manual');
                    } else {
                      setPollingInterval(val);
                    }
                  }}
                  className="bg-transparent text-[#141414] font-mono focus:outline-none cursor-pointer text-xs font-semibold px-1 py-0.5 border-l border-[#141414]/15"
                  title={pollingMode === 'auto' ? `Intervalo de sondeo: cada ${pollingInterval}s` : 'Sondeo en modo manual'}
                >
                  {pollingMode === 'manual' ? (
                    <>
                      <option value={0} className="bg-[#FFFFFF] text-[#141414]">✋ Modo Manual (Bajo Demanda)</option>
                      <option value={2} className="bg-[#FFFFFF] text-[#141414]">Activar Auto: 2s (Agresivo)</option>
                      <option value={5} className="bg-[#FFFFFF] text-[#141414]">Activar Auto: 5s (Estándar)</option>
                      <option value={10} className="bg-[#FFFFFF] text-[#141414]">Activar Auto: 10s (Económico)</option>
                      <option value={30} className="bg-[#FFFFFF] text-[#141414]">Activar Auto: 30s (Tranquilo)</option>
                    </>
                  ) : (
                    <>
                      <option value={2} className="bg-[#FFFFFF] text-[#141414]">2s (Agresivo)</option>
                      <option value={5} className="bg-[#FFFFFF] text-[#141414]">5s (Estándar)</option>
                      <option value={10} className="bg-[#FFFFFF] text-[#141414]">10s (Económico)</option>
                      <option value={30} className="bg-[#FFFFFF] text-[#141414]">30s (Tranquilo)</option>
                      <option value={0} className="bg-[#FFFFFF] text-[#141414]">✋ Pausar / Modo Manual</option>
                    </>
                  )}
                </select>
              </div>

              {/* Manual Poll Trigger Button */}
              <button
                id="btn-manual-refresh"
                type="button"
                onClick={handleRefreshClick}
                disabled={isRefreshing}
                className={`flex items-center space-x-1 px-2 sm:px-2.5 py-1 rounded-sm border border-[#141414] transition-all cursor-pointer ${
                  pollingMode === 'manual'
                    ? 'bg-[#141414] hover:bg-[#333333] text-[#FFFFFF] font-bold shadow-xs'
                    : 'bg-[#FAF9F5] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414]'
                } ${isRefreshing ? 'opacity-80' : ''}`}
                title={pollingMode === 'manual' ? 'Ejecutar sondeo manual inmediato ahora' : 'Forzar ciclo de sondeo ICMP/SNMP ahora'}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#FFFFFF]' : ''}`} />
                <span className="hidden sm:inline font-serif text-[11px] whitespace-nowrap">
                  {isRefreshing
                    ? 'Sondeando...'
                    : pollingMode === 'manual'
                    ? 'Sondear Ahora'
                    : 'Forzar'}
                </span>
              </button>

              {/* Toast Feedback */}
              {justPolledToast && (
                <span className="hidden xl:inline-block text-[10px] font-mono text-[#0A5C28] bg-[#E2F7E8] px-1.5 py-0.5 rounded-xs border border-[#0A5C28]/30 animate-fade-in">
                  ✓ Actualizado
                </span>
              )}
            </div>

            {/* Sound Toggle */}
            <button
              id="btn-sound-toggle"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className={`p-1.5 rounded-sm border border-[#141414] transition-all shrink-0 cursor-pointer ${
                soundEnabled
                  ? 'bg-[#141414] text-[#E4E3E0]'
                  : 'bg-[#FFFFFF] text-[#888888] hover:text-[#141414]'
              }`}
              title={soundEnabled ? 'Alertas sonoras activadas' : 'Alertas sonoras silenciadas'}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            {/* NOC Clock */}
            <div className="hidden lg:flex items-center text-xs font-mono text-[#141414] bg-[#FFFFFF] px-2.5 py-1 rounded-sm border border-[#141414] shrink-0">
              <span className="text-[#10B981] mr-1.5">●</span>
              {currentTime}
            </div>
          </div>
        </div>

        {/* Row 2: Unified Responsive Navigation Tabs */}
        <nav
          aria-label="Navegación principal"
          className="border-t border-[#141414]/15 py-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          <div className="flex items-center gap-1 bg-[#D8D7D3] p-1 rounded-sm border border-[#141414] min-w-max lg:w-full lg:justify-between">
            <div className="flex items-center gap-1">
              <button
                id="tab-dashboard"
                onClick={() => setActiveTab('dashboard')}
                className={`px-2.5 sm:px-3 py-1 rounded-sm text-xs font-semibold transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'dashboard'
                    ? 'bg-[#141414] text-[#FFFFFF]'
                    : 'text-[#333333] hover:text-[#141414] hover:bg-[#CAC9C5]'
                }`}
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>Dashboard</span>
              </button>

              <button
                id="tab-devices"
                onClick={() => setActiveTab('devices')}
                className={`px-2.5 sm:px-3 py-1 rounded-sm text-xs font-semibold transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'devices'
                    ? 'bg-[#141414] text-[#FFFFFF]'
                    : 'text-[#333333] hover:text-[#141414] hover:bg-[#CAC9C5]'
                }`}
              >
                <Server className="w-3.5 h-3.5 shrink-0" />
                <span>Dispositivos</span>
              </button>

              <button
                id="tab-topology"
                onClick={() => setActiveTab('topology')}
                className={`px-2.5 sm:px-3 py-1 rounded-sm text-xs font-semibold transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'topology'
                    ? 'bg-[#141414] text-[#FFFFFF]'
                    : 'text-[#333333] hover:text-[#141414] hover:bg-[#CAC9C5]'
                }`}
              >
                <GitFork className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                <span>Mapa de Red</span>
              </button>

              <button
                id="tab-services"
                onClick={() => setActiveTab('services')}
                className={`px-2.5 sm:px-3 py-1 rounded-sm text-xs font-semibold transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'services'
                    ? 'bg-[#141414] text-[#FFFFFF]'
                    : 'text-[#333333] hover:text-[#141414] hover:bg-[#CAC9C5]'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>Servicios</span>
              </button>

              <button
                id="tab-alerts"
                onClick={() => setActiveTab('alerts')}
                className={`px-2.5 sm:px-3 py-1 rounded-sm text-xs font-semibold transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 cursor-pointer relative ${
                  activeTab === 'alerts'
                    ? 'bg-[#141414] text-[#FFFFFF]'
                    : 'text-[#333333] hover:text-[#141414] hover:bg-[#CAC9C5]'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Alertas</span>
                {totalActiveCount > 0 && (
                  <span className={`ml-0.5 text-[10px] px-1.5 py-0.2 rounded-sm font-bold font-mono ${
                    criticalAlertsCount > 0
                      ? 'bg-[#9B1C1C] text-white'
                      : 'bg-[#B45309] text-white'
                  }`}>
                    {totalActiveCount}
                  </span>
                )}
              </button>

              <button
                id="tab-discovery"
                onClick={() => setActiveTab('discovery')}
                className={`px-2.5 sm:px-3 py-1 rounded-sm text-xs font-semibold transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'discovery'
                    ? 'bg-[#141414] text-[#FFFFFF]'
                    : 'text-[#333333] hover:text-[#141414] hover:bg-[#CAC9C5]'
                }`}
              >
                <Radio className="w-3.5 h-3.5 shrink-0" />
                <span>Descubrimiento</span>
              </button>

              <button
                id="tab-events"
                onClick={() => setActiveTab('events')}
                className={`px-2.5 sm:px-3 py-1 rounded-sm text-xs font-semibold transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'events'
                    ? 'bg-[#141414] text-[#FFFFFF]'
                    : 'text-[#333333] hover:text-[#141414] hover:bg-[#CAC9C5]'
                }`}
              >
                <History className="w-3.5 h-3.5 shrink-0" />
                <span>Historial</span>
              </button>

              <button
                id="tab-architecture"
                onClick={() => setActiveTab('architecture')}
                className={`px-2.5 sm:px-3 py-1 rounded-sm text-xs font-semibold transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'architecture'
                    ? 'bg-[#141414] text-[#FFFFFF]'
                    : 'text-[#333333] hover:text-[#141414] hover:bg-[#CAC9C5]'
                }`}
              >
                <Database className="w-3.5 h-3.5 shrink-0" />
                <span>Arquitectura & DB</span>
              </button>
            </div>

            <span className="hidden xl:inline-block font-mono text-[10px] text-[#555555] px-2 whitespace-nowrap">
              {pollingMode === 'auto' ? `Sondeo ${pollingInterval}s` : 'Modo Manual'}
            </span>
          </div>
        </nav>
      </div>
    </header>
  );
};
