import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Server,
  Network,
  PhoneCall,
  Printer,
  BatteryCharging,
  AlertOctagon,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ArrowUpRight,
  ArrowDownRight,
  Zap,
  Gauge,
  Cpu,
  History,
  ArrowUpDown,
  FileText,
  RefreshCw,
  Radio
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell
} from 'recharts';
import { useNetwork } from '../context/NetworkContext';
import { DeviceType, NetworkDevice, ActiveAlert, AuditLog } from '../types';
import { NetworkTopologyD3 } from './NetworkTopologyD3';
import { safeJsonParse } from '../utils/safeJson';

interface LiveMetricsState {
  totalDevices: number;
  onlineDevices: number;
  warningDevices: number;
  criticalDevices: number;
  healthPercent: number;
  avgPing: string;
  jitter: string;
  totalRxMbps: number;
  totalTxMbps: number;
}

interface LatencyPoint {
  time: string;
  latency: number;
  jitter: number;
}

interface StatusSlice {
  name: string;
  value: number;
  color: string;
}

// 1. Memoized Top Metric Cards (Targeted update via props)
const LiveMetricCards = React.memo<{
  metrics: LiveMetricsState;
  activeAlerts: ActiveAlert[];
  onAlertsClick: () => void;
}>(({ metrics, activeAlerts, onAlertsClick }) => {
  const criticalAlerts = activeAlerts.filter(a => a.severity === 'critical').length;
  const warningAlerts = activeAlerts.filter(a => a.severity === 'warning').length;

  return (
    <div id="dashboard-metric-cards" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {/* Total Devices */}
      <div id="card-total-devices" className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-3.5 shadow-none relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-serif font-bold text-[#555555] uppercase tracking-wider">Total Dispositivos</span>
          <div className="p-1.5 bg-[#EAE9E5] text-[#141414] border border-[#141414]/20 rounded-sm">
            <Network className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-3xl font-bold font-mono text-[#141414]">{metrics.totalDevices}</span>
          <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-sm bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28]">
            {metrics.healthPercent}% OK
          </span>
        </div>
        <div className="mt-2 text-xs text-[#555555] font-mono flex items-center space-x-2">
          <span className="text-[#0A5C28] font-bold">{metrics.onlineDevices} online</span>
          <span>•</span>
          <span className="text-[#B45309] font-bold">{metrics.warningDevices} aviso</span>
          <span>•</span>
          <span className="text-[#9B1C1C] font-bold">{metrics.criticalDevices} alerta</span>
        </div>
      </div>

      {/* Latency / Ping Health */}
      <div id="card-latency-health" className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-3.5 shadow-none relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-serif font-bold text-[#555555] uppercase tracking-wider">Latencia Media ICMP</span>
          <div className="p-1.5 bg-[#EAE9E5] text-[#141414] border border-[#141414]/20 rounded-sm">
            <Gauge className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-3xl font-bold font-mono text-[#141414]">{metrics.avgPing} <span className="text-base text-[#555555] font-normal">ms</span></span>
          <span className="text-xs text-[#0A5C28] font-mono flex items-center font-bold">
            0% pérdida
          </span>
        </div>
        <div className="mt-2 text-xs text-[#555555] font-mono">
          Jitter: <span className="text-[#141414] font-bold">{metrics.jitter} ms</span> • RTT min: 0.6ms
        </div>
      </div>

      {/* Aggregated Traffic */}
      <div id="card-aggregated-traffic" className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-3.5 shadow-none relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-serif font-bold text-[#555555] uppercase tracking-wider">Tráfico de Red</span>
          <div className="p-1.5 bg-[#EAE9E5] text-[#141414] border border-[#141414]/20 rounded-sm">
            <Zap className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <div className="text-2xl font-bold font-mono text-[#141414]">
            {(metrics.totalRxMbps / 1000).toFixed(2)} <span className="text-xs text-[#555555]">Gbps</span>
          </div>
          <div className="text-xs flex items-center space-x-1.5 text-[#141414] font-mono">
            <span className="text-[#0A5C28] flex items-center font-bold"><ArrowDownRight className="w-3.5 h-3.5" /> RX</span>
            <span className="text-[#1D4ED8] flex items-center font-bold"><ArrowUpRight className="w-3.5 h-3.5" /> TX</span>
          </div>
        </div>
        <div className="mt-2 text-xs text-[#555555] flex justify-between font-mono">
          <span>RX: {metrics.totalRxMbps.toFixed(0)} Mbps</span>
          <span>TX: {metrics.totalTxMbps.toFixed(0)} Mbps</span>
        </div>
      </div>

      {/* Active Alerts */}
      <div
        id="card-active-alerts-trigger"
        onClick={onAlertsClick}
        className="bg-[#FFFFFF] border border-[#141414] hover:bg-[#FAF9F5] cursor-pointer rounded-sm p-3.5 shadow-none relative overflow-hidden transition-all"
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-serif font-bold text-[#555555] uppercase tracking-wider">Alertas Activas</span>
          <div className={`p-1.5 rounded-sm border ${activeAlerts.length > 0 ? 'bg-[#FDE8E8] text-[#9B1C1C] border-[#9B1C1C]' : 'bg-[#E2F7E8] text-[#0A5C28] border-[#0A5C28]'}`}>
            <AlertOctagon className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className={`text-3xl font-bold font-mono ${activeAlerts.length > 0 ? 'text-[#9B1C1C]' : 'text-[#0A5C28]'}`}>
            {activeAlerts.length}
          </span>
          <span className="text-xs font-serif text-[#141414] font-bold hover:underline">
            Ver detalles →
          </span>
        </div>
        <div className="mt-2 text-xs text-[#555555] font-mono flex items-center space-x-2">
          <span className="text-[#9B1C1C] font-bold">{criticalAlerts} Críticas</span>
          <span>•</span>
          <span className="text-[#B45309] font-bold">{warningAlerts} Avisos</span>
        </div>
      </div>
    </div>
  );
});

// 2. Memoized Health Donut Chart Component
const LiveHealthDonutChart = React.memo<{
  statusData: StatusSlice[];
  healthPercent: number;
  onlineCount: number;
  warningCount: number;
  criticalCount: number;
  chartColors: any;
}>(({ statusData, healthPercent, onlineCount, warningCount, criticalCount, chartColors }) => {
  return (
    <div id="chart-health-donut" className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-4 shadow-none min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-serif font-bold text-[#141414]">Estado de Salud General</h3>
          <p className="text-xs text-[#555555]">Distribución de estados en la infraestructura</p>
        </div>
        <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-sm bg-[#EAE9E5] text-[#141414] border border-[#141414]/20">
          {healthPercent}% OK
        </span>
      </div>
      <div className="h-48 w-full flex items-center justify-center">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={statusData}
              cx="50%"
              cy="50%"
              innerRadius={50}
              outerRadius={75}
              paddingAngle={3}
              dataKey="value"
            >
              {statusData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} stroke={chartColors.tooltipBg} strokeWidth={2} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                backgroundColor: chartColors.tooltipBg,
                borderColor: chartColors.tooltipBorder,
                borderRadius: '2px',
                color: chartColors.tooltipText,
                fontSize: '11px',
                fontFamily: 'Courier Prime, Courier New, monospace'
              }}
              itemStyle={{ color: chartColors.tooltipText }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-xs pt-2 border-t border-[#141414]/15">
        <div>
          <span className="block font-bold font-mono text-[#0A5C28]">{onlineCount}</span>
          <span className="text-[#555555] text-[11px] font-serif">Normal</span>
        </div>
        <div>
          <span className="block font-bold font-mono text-[#B45309]">{warningCount}</span>
          <span className="text-[#555555] text-[11px] font-serif">Aviso</span>
        </div>
        <div>
          <span className="block font-bold font-mono text-[#9B1C1C]">{criticalCount}</span>
          <span className="text-[#555555] text-[11px] font-serif">Crítico</span>
        </div>
      </div>
    </div>
  );
});

// 3. Memoized Real-Time Latency Chart Component
const LiveLatencyAreaChart = React.memo<{
  data: LatencyPoint[];
  chartColors: any;
  avgPing: string;
}>(({ data, chartColors, avgPing }) => {
  return (
    <div id="chart-latency-area" className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-4 shadow-none lg:col-span-2 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h3 className="text-sm font-serif font-bold text-[#141414]">Telemetría de Latencia en Vivo (ICMP RTT)</h3>
          <p className="text-xs text-[#555555]">Sondeo continuo de tiempos de respuesta en milisegundos</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono shrink-0">
          <span className="flex items-center text-[#141414]">
            <span className="w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: chartColors.primary }}></span> Latencia (ms)
          </span>
          <span className="flex items-center text-[#555555]">
            <span className="w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: chartColors.secondary }}></span> Jitter
          </span>
        </div>
      </div>
      <div className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data}>
            <defs>
              <linearGradient id="latencyGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={chartColors.primary} stopOpacity={0.25} />
                <stop offset="95%" stopColor={chartColors.primary} stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="time" stroke="#555555" fontSize={10} tickLine={false} fontFamily="Courier Prime, Courier New, monospace" />
            <YAxis stroke="#555555" fontSize={10} tickLine={false} unit="ms" fontFamily="Courier Prime, Courier New, monospace" />
            <Tooltip
              contentStyle={{
                backgroundColor: chartColors.tooltipBg,
                borderColor: chartColors.tooltipBorder,
                borderRadius: '2px',
                color: chartColors.tooltipText,
                fontSize: '11px',
                fontFamily: 'Courier Prime, Courier New, monospace'
              }}
              itemStyle={{ color: chartColors.tooltipText }}
            />
            <Area type="monotone" dataKey="latency" stroke={chartColors.primary} strokeWidth={2} fillOpacity={1} fill="url(#latencyGradient)" name="Latencia (ms)" />
            <Area type="monotone" dataKey="jitter" stroke={chartColors.secondary} strokeWidth={1.5} fillOpacity={0} name="Jitter (ms)" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="flex justify-between items-center text-xs text-[#555555] pt-2 border-t border-[#141414]/15">
        <span className="font-serif">Intervalo de muestreo: 10s sondeo dirigido</span>
        <span className="text-[#141414] font-mono font-bold">Último RTT global: {avgPing} ms</span>
      </div>
    </div>
  );
});

// 4. Memoized Category Filter Pills (Preserves UI click state and button focus)
const CategoryFilterPills = React.memo<{
  filterType: DeviceType | 'all';
  setFilterType: (type: DeviceType | 'all') => void;
  categoryCounts: Record<DeviceType, number>;
  totalDevices: number;
}>(({ filterType, setFilterType, categoryCounts, totalDevices }) => {
  return (
    <div id="section-category-filters" className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-3.5 shadow-none">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
        <h3 className="text-sm font-serif font-bold text-[#141414]">
          Filtrar Vista por Tipo de Dispositivo
        </h3>
        <span className="text-xs text-[#555555] font-serif">
          Mostrando: <strong className="text-[#141414] font-mono">{filterType === 'all' ? 'Todos los tipos' : filterType}</strong>
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7 gap-2">
        {/* All */}
        <button
          id="filter-type-all"
          onClick={() => setFilterType('all')}
          className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
            filterType === 'all'
              ? 'bg-[#141414] border-[#141414] text-[#FFFFFF]'
              : 'bg-[#F6F5F2] border-[#141414]/20 text-[#141414] hover:border-[#141414]'
          }`}
        >
          <div className="flex items-center justify-between">
            <Network className={`w-3.5 h-3.5 ${filterType === 'all' ? 'text-[#FFFFFF]' : 'text-[#141414]'}`} />
            <span className={`font-mono text-xs font-bold px-1.5 py-0.2 rounded-sm ${
              filterType === 'all' ? 'bg-[#FFFFFF] text-[#141414]' : 'bg-[#EAE9E5] text-[#141414]'
            }`}>
              {totalDevices}
            </span>
          </div>
          <div className="mt-1.5 text-xs font-serif font-bold">Todos</div>
          <div className={`text-[10px] ${filterType === 'all' ? 'text-[#CCCCCC]' : 'text-[#666666]'}`}>Infraestructura</div>
        </button>

        {/* Switches & Routers */}
        <button
          id="filter-type-switch_router"
          onClick={() => setFilterType('switch_router')}
          className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
            filterType === 'switch_router'
              ? 'bg-[#141414] border-[#141414] text-[#FFFFFF]'
              : 'bg-[#F6F5F2] border-[#141414]/20 text-[#141414] hover:border-[#141414]'
          }`}
        >
          <div className="flex items-center justify-between">
            <Server className={`w-3.5 h-3.5 ${filterType === 'switch_router' ? 'text-[#FFFFFF]' : 'text-[#141414]'}`} />
            <span className={`font-mono text-xs font-bold px-1.5 py-0.2 rounded-sm ${
              filterType === 'switch_router' ? 'bg-[#FFFFFF] text-[#141414]' : 'bg-[#EAE9E5] text-[#141414]'
            }`}>
              {categoryCounts.switch_router}
            </span>
          </div>
          <div className="mt-1.5 text-xs font-serif font-bold">Switches / Routers</div>
          <div className={`text-[10px] ${filterType === 'switch_router' ? 'text-[#CCCCCC]' : 'text-[#666666]'}`}>Puertos, VLANs</div>
        </button>

        {/* Servers & PCs */}
        <button
          id="filter-type-server_pc"
          onClick={() => setFilterType('server_pc')}
          className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
            filterType === 'server_pc'
              ? 'bg-[#141414] border-[#141414] text-[#FFFFFF]'
              : 'bg-[#F6F5F2] border-[#141414]/20 text-[#141414] hover:border-[#141414]'
          }`}
        >
          <div className="flex items-center justify-between">
            <Cpu className={`w-3.5 h-3.5 ${filterType === 'server_pc' ? 'text-[#FFFFFF]' : 'text-[#141414]'}`} />
            <span className={`font-mono text-xs font-bold px-1.5 py-0.2 rounded-sm ${
              filterType === 'server_pc' ? 'bg-[#FFFFFF] text-[#141414]' : 'bg-[#EAE9E5] text-[#141414]'
            }`}>
              {categoryCounts.server_pc}
            </span>
          </div>
          <div className="mt-1.5 text-xs font-serif font-bold">Servidores & PCs</div>
          <div className={`text-[10px] ${filterType === 'server_pc' ? 'text-[#CCCCCC]' : 'text-[#666666]'}`}>CPU, RAM, Discos</div>
        </button>

        {/* IP Phones */}
        <button
          id="filter-type-ip_phone"
          onClick={() => setFilterType('ip_phone')}
          className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
            filterType === 'ip_phone'
              ? 'bg-[#141414] border-[#141414] text-[#FFFFFF]'
              : 'bg-[#F6F5F2] border-[#141414]/20 text-[#141414] hover:border-[#141414]'
          }`}
        >
          <div className="flex items-center justify-between">
            <PhoneCall className={`w-3.5 h-3.5 ${filterType === 'ip_phone' ? 'text-[#FFFFFF]' : 'text-[#141414]'}`} />
            <span className={`font-mono text-xs font-bold px-1.5 py-0.2 rounded-sm ${
              filterType === 'ip_phone' ? 'bg-[#FFFFFF] text-[#141414]' : 'bg-[#EAE9E5] text-[#141414]'
            }`}>
              {categoryCounts.ip_phone}
            </span>
          </div>
          <div className="mt-1.5 text-xs font-serif font-bold">Teléfonos IP</div>
          <div className={`text-[10px] ${filterType === 'ip_phone' ? 'text-[#CCCCCC]' : 'text-[#666666]'}`}>SIP, MOS, Codecs</div>
        </button>

        {/* Network Printers */}
        <button
          id="filter-type-printer"
          onClick={() => setFilterType('printer')}
          className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
            filterType === 'printer'
              ? 'bg-[#141414] border-[#141414] text-[#FFFFFF]'
              : 'bg-[#F6F5F2] border-[#141414]/20 text-[#141414] hover:border-[#141414]'
          }`}
        >
          <div className="flex items-center justify-between">
            <Printer className={`w-3.5 h-3.5 ${filterType === 'printer' ? 'text-[#FFFFFF]' : 'text-[#141414]'}`} />
            <span className={`font-mono text-xs font-bold px-1.5 py-0.2 rounded-sm ${
              filterType === 'printer' ? 'bg-[#FFFFFF] text-[#141414]' : 'bg-[#EAE9E5] text-[#141414]'
            }`}>
              {categoryCounts.printer}
            </span>
          </div>
          <div className="mt-1.5 text-xs font-serif font-bold">Impresoras</div>
          <div className={`text-[10px] ${filterType === 'printer' ? 'text-[#CCCCCC]' : 'text-[#666666]'}`}>Tóner, Papel</div>
        </button>

        {/* UPS */}
        <button
          id="filter-type-ups"
          onClick={() => setFilterType('ups')}
          className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
            filterType === 'ups'
              ? 'bg-[#141414] border-[#141414] text-[#FFFFFF]'
              : 'bg-[#F6F5F2] border-[#141414]/20 text-[#141414] hover:border-[#141414]'
          }`}
        >
          <div className="flex items-center justify-between">
            <BatteryCharging className={`w-3.5 h-3.5 ${filterType === 'ups' ? 'text-[#FFFFFF]' : 'text-[#141414]'}`} />
            <span className={`font-mono text-xs font-bold px-1.5 py-0.2 rounded-sm ${
              filterType === 'ups' ? 'bg-[#FFFFFF] text-[#141414]' : 'bg-[#EAE9E5] text-[#141414]'
            }`}>
              {categoryCounts.ups}
            </span>
          </div>
          <div className="mt-1.5 text-xs font-serif font-bold">Sistemas UPS</div>
          <div className={`text-[10px] ${filterType === 'ups' ? 'text-[#CCCCCC]' : 'text-[#666666]'}`}>Batería, Línea AC</div>
        </button>

        {/* ONUs */}
        <button
          id="filter-type-onu"
          onClick={() => setFilterType('onu')}
          className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
            filterType === 'onu'
              ? 'bg-[#141414] border-[#141414] text-[#FFFFFF]'
              : 'bg-[#F6F5F2] border-[#141414]/20 text-[#141414] hover:border-[#141414]'
          }`}
        >
          <div className="flex items-center justify-between">
            <Radio className={`w-3.5 h-3.5 ${filterType === 'onu' ? 'text-[#FFFFFF]' : 'text-[#141414]'}`} />
            <span className={`font-mono text-xs font-bold px-1.5 py-0.2 rounded-sm ${
              filterType === 'onu' ? 'bg-[#FFFFFF] text-[#141414]' : 'bg-[#EAE9E5] text-[#141414]'
            }`}>
              {categoryCounts.onu}
            </span>
          </div>
          <div className="mt-1.5 text-xs font-serif font-bold">ONUs</div>
          <div className={`text-[10px] ${filterType === 'onu' ? 'text-[#CCCCCC]' : 'text-[#666666]'}`}>Fibra GPON</div>
        </button>
      </div>
    </div>
  );
});

// 5. Memoized Critical Incidents Spotlight
const CriticalIncidentsSpotlight = React.memo<{
  activeAlerts: ActiveAlert[];
  devices: NetworkDevice[];
  setSelectedDevice: (device: NetworkDevice) => void;
  setActiveTab: (tab: any) => void;
}>(({ activeAlerts, devices, setSelectedDevice, setActiveTab }) => {
  if (activeAlerts.length === 0) return null;

  return (
    <div id="section-critical-incidents" className="bg-[#FFFFFF] border border-[#9B1C1C] rounded-sm p-4 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-serif font-bold text-[#9B1C1C] flex items-center space-x-2">
          <AlertTriangle className="w-4 h-4 text-[#9B1C1C]" />
          <span>Incidentes Relevantes en la Red</span>
        </h3>
        <button
          onClick={() => setActiveTab('alerts')}
          className="text-xs font-serif text-[#141414] font-bold hover:underline cursor-pointer"
        >
          Gestionar Alertas ({activeAlerts.length}) →
        </button>
      </div>

      <div className="space-y-2">
        {activeAlerts.slice(0, 3).map(alert => (
          <div
            key={alert.id}
            className={`p-3 rounded-sm border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
              alert.severity === 'critical'
                ? 'bg-[#FEF5F5] border-[#9B1C1C]/40 text-[#141414]'
                : 'bg-[#FEF9F0] border-[#B45309]/40 text-[#141414]'
            }`}
          >
            <div className="flex items-start space-x-3">
              <div className="mt-0.5">
                {alert.severity === 'critical' ? (
                  <XCircle className="w-4 h-4 text-[#9B1C1C]" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-bold font-serif text-xs text-[#141414]">{alert.deviceName}</span>
                  <span className="text-[11px] font-mono text-[#555555]">({alert.deviceIp})</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-sm font-mono font-bold uppercase tracking-wider ${
                    alert.severity === 'critical' ? 'bg-[#9B1C1C] text-white' : 'bg-[#B45309] text-white'
                  }`}>
                    {alert.severity}
                  </span>
                </div>
                <p className="text-xs text-[#333333] mt-0.5">{alert.title}: {alert.message}</p>
              </div>
            </div>

            <div className="flex items-center space-x-2 self-end sm:self-center">
              <span className="text-[11px] text-[#555555] font-mono">{alert.timestamp}</span>
              <button
                onClick={() => {
                  const dev = devices.find(d => d.id === alert.deviceId);
                  if (dev) setSelectedDevice(dev);
                }}
                className="px-2.5 py-1 text-xs bg-[#141414] hover:bg-[#333333] text-[#FFFFFF] rounded-sm font-medium transition-all cursor-pointer"
              >
                Diagnosticar
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
});

// 6. Memoized Event History Preview
const RecentEventHistoryPreview = React.memo<{
  auditLogs: AuditLog[];
  setActiveTab: (tab: any) => void;
}>(({ auditLogs, setActiveTab }) => {
  return (
    <div id="section-event-history" className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-4 shadow-none">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3 border-b border-[#141414]/15 pb-2.5">
        <div className="flex items-center space-x-2">
          <History className="w-4 h-4 text-[#141414]" />
          <h3 className="font-serif font-bold text-sm text-[#141414]">
            Bitácora Reciente de Eventos y Transiciones de Estado
          </h3>
          <span className="text-[10px] font-mono px-1.5 py-0.2 bg-[#EAE9E5] text-[#141414] border border-[#141414]/30 rounded-xs">
            {auditLogs.length} en cola
          </span>
        </div>

        <button
          id="btn-goto-event-history"
          onClick={() => setActiveTab('events')}
          className="text-xs font-serif font-bold text-[#141414] hover:underline flex items-center space-x-1 cursor-pointer"
        >
          <span>Ver Historial Completo y Filtros</span>
          <span>→</span>
        </button>
      </div>

      <div className="divide-y divide-[#141414]/10">
        {auditLogs.slice(0, 4).map((log) => {
          const isCritical = log.severity === 'critical';
          const isWarning = log.severity === 'warning';
          return (
            <div key={log.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
              <div className="flex items-center space-x-2.5 min-w-0">
                <span
                  className={`text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-xs uppercase tracking-wider ${
                    isCritical
                      ? 'bg-[#FDE8E8] text-[#9B1C14] border border-[#9B1C14]'
                      : isWarning
                      ? 'bg-[#FEF5E7] text-[#B45309] border border-[#B45309]'
                      : 'bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28]'
                  }`}
                >
                  {log.severity}
                </span>
                <span className="font-mono font-bold text-[#141414] text-[11px] shrink-0">
                  {log.source}:
                </span>
                <span className="font-serif text-[#333333] truncate">
                  {log.message}
                </span>
              </div>

              <div className="flex items-center space-x-2 shrink-0 self-end sm:self-center font-mono text-[11px] text-[#555555]">
                <span>{log.date || 'Hoy'}</span>
                <span>{log.timestamp}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});

// 7. Memoized Audit PDF Export Banner
const AuditExportBanner = React.memo<{
  openAuditReport: (device: any) => void;
}>(({ openAuditReport }) => {
  return (
    <div id="banner-audit-export" className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-none">
      <div className="flex items-center space-x-3">
        <div className="p-2.5 bg-[#141414] text-[#38BDF8] rounded-sm shrink-0 border border-[#141414]">
          <FileText className="w-5 h-5" />
        </div>
        <div>
          <div className="flex items-center space-x-2">
            <h4 className="font-serif font-bold text-sm text-[#141414]">
              Exportador de Reportes de Auditoría de Red en PDF
            </h4>
            <span className="text-[10px] font-mono px-1.5 py-0.2 bg-[#0284C7] text-[#FFFFFF] rounded-xs font-bold">
              AUDITORÍA TI
            </span>
          </div>
          <p className="text-xs text-[#555555] font-sans mt-0.5">
            Genera informes técnicos certificados con inventario consolidado, SLA de latencia ICMP, evaluación SNMP v2c/v3 e incidentes activos.
          </p>
        </div>
      </div>
      <button
        id="btn-open-audit-pdf"
        onClick={() => openAuditReport(null)}
        className="w-full sm:w-auto px-3.5 py-2 bg-[#141414] hover:bg-[#2b2b2b] text-[#FFFFFF] font-serif font-bold text-xs rounded-sm flex items-center justify-center space-x-2 border border-[#141414] transition-all cursor-pointer shadow-xs shrink-0 group"
        title="Abrir asistente de generación de informes de auditoría PDF"
      >
        <FileText className="w-3.5 h-3.5 text-[#38BDF8] group-hover:scale-110 transition-transform" />
        <span>Generar Reporte PDF</span>
      </button>
    </div>
  );
});

// Main Dashboard Overview with State Isolation & Targeted Chart Polling
export const DashboardOverview: React.FC = () => {
  const {
    devices,
    activeAlerts,
    auditLogs,
    filterType,
    setFilterType,
    setSelectedDevice,
    setActiveTab,
    theme,
    openAuditReport,
    pollingInterval,
    pollingMode,
    lastPolledAt,
    manualPoll
  } = useNetwork();

  // Theme Colors for Charts
  const chartColors = useMemo(() => {
    return {
      online: theme === 'terminal' ? '#4ADE80' : theme === 'cyber' ? '#10B981' : theme === 'slate' ? '#059669' : theme === 'bauhaus' ? '#134074' : theme === 'ubiquiti' ? '#00C389' : theme === 'glacier' ? '#3B7A66' : '#0A5C28',
      warning: theme === 'terminal' ? '#FBBF24' : theme === 'cyber' ? '#F59E0B' : theme === 'slate' ? '#D97706' : theme === 'bauhaus' ? '#F4B41A' : theme === 'ubiquiti' ? '#FFAB00' : theme === 'glacier' ? '#C97A1E' : '#B45309',
      critical: theme === 'terminal' ? '#F87171' : theme === 'cyber' ? '#EF4444' : theme === 'slate' ? '#DC2626' : theme === 'bauhaus' ? '#DE3831' : theme === 'ubiquiti' ? '#FF5252' : theme === 'glacier' ? '#C53030' : '#9B1C1C',
      primary: theme === 'terminal' ? '#4ADE80' : theme === 'cyber' ? '#38BDF8' : theme === 'slate' ? '#2563EB' : theme === 'bauhaus' ? '#DE3831' : theme === 'ubiquiti' ? '#006FFF' : theme === 'glacier' ? '#4A7C9D' : '#141414',
      secondary: theme === 'terminal' ? '#22C55E' : theme === 'cyber' ? '#64748B' : theme === 'slate' ? '#94A3B8' : theme === 'bauhaus' ? '#134074' : theme === 'ubiquiti' ? '#556075' : theme === 'glacier' ? '#718096' : '#888888',
      tooltipBg: theme === 'terminal' ? '#0E1711' : theme === 'cyber' ? '#111827' : theme === 'ubiquiti' ? '#161B22' : '#FFFFFF',
      tooltipBorder: theme === 'terminal' ? '#1C4023' : theme === 'cyber' ? '#243040' : theme === 'slate' ? '#CBD5E1' : theme === 'ubiquiti' ? '#293140' : theme === 'glacier' ? '#C2D1E0' : '#141414',
      tooltipText: theme === 'terminal' ? '#4ADE80' : theme === 'cyber' ? '#F1F5F9' : theme === 'ubiquiti' ? '#F0F3F9' : theme === 'glacier' ? '#1E293B' : '#141414'
    };
  }, [theme]);

  // Initial calculation helpers
  const initialMetrics = useMemo<LiveMetricsState>(() => {
    const total = devices.length;
    const online = devices.filter(d => d.status === 'online').length;
    const warning = devices.filter(d => d.status === 'warning').length;
    const critical = devices.filter(d => d.status === 'critical' || d.status === 'offline').length;
    const health = total > 0 ? Math.round((online / total) * 100) : 0;
    const avg = total > 0
      ? (devices.reduce((acc, d) => acc + (d.ping?.currentLatencyMs || 0), 0) / total).toFixed(1)
      : '0.0';
    let rx = 0;
    let tx = 0;
    devices.forEach(d => {
      if (d.switchMetrics) {
        rx += d.switchMetrics.totalRxMbps;
        tx += d.switchMetrics.totalTxMbps;
      }
    });

    return {
      totalDevices: total,
      onlineDevices: online,
      warningDevices: warning,
      criticalDevices: critical,
      healthPercent: health,
      avgPing: avg,
      jitter: '0.3',
      totalRxMbps: rx,
      totalTxMbps: tx
    };
  }, [devices]);

  // 1. Aislamiento del Estado: Local states exclusively for chart properties & live telemetry
  const [liveMetrics, setLiveMetrics] = useState<LiveMetricsState>(initialMetrics);

  const [statusData, setStatusData] = useState<StatusSlice[]>(() => {
    const online = devices.filter(d => d.status === 'online').length;
    const warning = devices.filter(d => d.status === 'warning').length;
    const critical = devices.filter(d => d.status === 'critical' || d.status === 'offline').length;
    return [
      { name: 'En Línea (Normal)', value: online, color: chartColors.online },
      { name: 'Advertencia', value: warning, color: chartColors.warning },
      { name: 'Crítico / Caído', value: critical, color: chartColors.critical }
    ].filter(d => d.value > 0);
  });

  const [latencyTrendData, setLatencyTrendData] = useState<LatencyPoint[]>([
    { time: '17:00', latency: 2.1, jitter: 0.3 },
    { time: '17:03', latency: 2.4, jitter: 0.4 },
    { time: '17:06', latency: 2.8, jitter: 0.8 },
    { time: '17:09', latency: 2.2, jitter: 0.3 },
    { time: '17:12', latency: 3.1, jitter: 0.9 },
    { time: '17:15', latency: parseFloat(initialMetrics.avgPing) || 2.5, jitter: 0.4 }
  ]);

  // 2. Actualización Dirigida: Reload function that fetches telemetry and updates EXCLUSIVELY local chart states
  const reloadChartMetrics = useCallback(async () => {
    try {
      const res = await fetch('/api/network/poll', { method: 'POST' });
      if (!res.ok) {
        return;
      }

      // 4. Manejo de Errores JSON: Robust try-catch parser handling empty/corrupted bodies safely
      const data = await safeJsonParse(res);
      if (!data || !Array.isArray(data.devices)) {
        // Empty or invalid payload handled gracefully without corrupting UI
        return;
      }

      const polledDevices: NetworkDevice[] = data.devices;
      const total = polledDevices.length;
      const online = polledDevices.filter(d => d.status === 'online').length;
      const warning = polledDevices.filter(d => d.status === 'warning').length;
      const critical = polledDevices.filter(d => d.status === 'critical' || d.status === 'offline').length;
      const health = total > 0 ? Math.round((online / total) * 100) : 0;

      let rx = 0;
      let tx = 0;
      polledDevices.forEach(d => {
        if (d.switchMetrics) {
          rx += d.switchMetrics.totalRxMbps;
          tx += d.switchMetrics.totalTxMbps;
        }
      });

      const avg = total > 0
        ? (polledDevices.reduce((acc, d) => acc + (d.ping?.currentLatencyMs || 0), 0) / total).toFixed(1)
        : '0.0';

      // Update EXCLUSIVELY chart metrics and local props without re-rendering the container
      setLiveMetrics({
        totalDevices: total,
        onlineDevices: online,
        warningDevices: warning,
        criticalDevices: critical,
        healthPercent: health,
        avgPing: avg,
        jitter: '0.3',
        totalRxMbps: rx,
        totalTxMbps: tx
      });

      setStatusData([
        { name: 'En Línea (Normal)', value: online, color: chartColors.online },
        { name: 'Advertencia', value: warning, color: chartColors.warning },
        { name: 'Crítico / Caído', value: critical, color: chartColors.critical }
      ].filter(d => d.value > 0));

      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setLatencyTrendData(prev => {
        const newPoint = {
          time: nowTime,
          latency: parseFloat(avg) || 2.1,
          jitter: 0.3
        };
        return [...prev.slice(1), newPoint];
      });
    } catch (err) {
      // Robust catch: If closing a modal aborted the fetch or network connection dropped, keep UI intact
      console.warn('reloadChartMetrics: Handled refresh error gracefully:', err);
    }
  }, [chartColors]);

  // 1. Aislamiento del Estado & Respeto del Modo de Sondeo:
  // Si está en Modo Manual (pollingInterval <= 0 o pollingMode === 'manual'), no se ejecuta sondeo en segundo plano
  useEffect(() => {
    if (pollingInterval <= 0 || pollingMode === 'manual') {
      return;
    }
    const intervalMs = Math.max(2000, pollingInterval * 1000);
    const timer = setInterval(() => {
      reloadChartMetrics();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [reloadChartMetrics, pollingInterval, pollingMode]);

  // Actualizar métricas locales cuando el catálogo de dispositivos se actualiza (por ejemplo, tras un sondeo manual)
  useEffect(() => {
    setLiveMetrics(initialMetrics);
    const online = devices.filter(d => d.status === 'online').length;
    const warning = devices.filter(d => d.status === 'warning').length;
    const critical = devices.filter(d => d.status === 'critical' || d.status === 'offline').length;
    setStatusData([
      { name: 'En Línea (Normal)', value: online, color: chartColors.online },
      { name: 'Advertencia', value: warning, color: chartColors.warning },
      { name: 'Crítico / Caído', value: critical, color: chartColors.critical }
    ].filter(d => d.value > 0));
  }, [devices, initialMetrics, chartColors]);

  // Category counts
  const categoryCounts: Record<DeviceType, number> = useMemo(() => ({
    switch_router: devices.filter(d => d.type === 'switch_router').length,
    server_pc: devices.filter(d => d.type === 'server_pc').length,
    ip_phone: devices.filter(d => d.type === 'ip_phone').length,
    printer: devices.filter(d => d.type === 'printer').length,
    ups: devices.filter(d => d.type === 'ups').length,
    onu: devices.filter(d => d.type === 'onu').length,
  }), [devices]);

  const handleAlertsClick = useCallback(() => {
    setActiveTab('alerts');
  }, [setActiveTab]);

  return (
    <div id="dashboard-overview-container" className="space-y-4">
      {/* Banner Informativo de Modo Manual */}
      {pollingMode === 'manual' && (
        <div id="banner-manual-polling-active" className="bg-[#FFFFFF] border border-[#141414] p-3 rounded-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-none">
          <div className="flex items-center space-x-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#D97706] flex-shrink-0 animate-pulse"></span>
            <div>
              <span className="text-xs font-serif font-bold text-[#141414]">Modo de Sondeo Manual Activo:</span>{' '}
              <span className="text-xs text-[#555555]">
                La recolección de métricas ICMP/SNMP está en pausa automática. Se ejecuta solo bajo demanda.
              </span>
            </div>
          </div>
          <div className="flex items-center space-x-2 w-full sm:w-auto justify-end">
            <span className="text-[11px] font-mono text-[#666666]">Último: {lastPolledAt}</span>
            <button
              id="btn-dashboard-manual-poll"
              type="button"
              onClick={() => {
                manualPoll();
                reloadChartMetrics();
              }}
              className="px-2.5 py-1 bg-[#141414] hover:bg-[#333333] text-[#FFFFFF] text-xs font-serif font-bold rounded-sm flex items-center space-x-1.5 cursor-pointer shadow-xs transition-all"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Sondear Ahora</span>
            </button>
          </div>
        </div>
      )}

      {/* 1. Top Metric Cards (Isolated update) */}
      <LiveMetricCards
        metrics={liveMetrics}
        activeAlerts={activeAlerts}
        onAlertsClick={handleAlertsClick}
      />

      {/* 2. Audit & Compliance PDF Export Action Banner (Stable & Memoized) */}
      <AuditExportBanner openAuditReport={openAuditReport} />

      {/* 3. Interactive Charts Row (Isolated Targeted Updates) */}
      <div id="dashboard-charts-row" className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <LiveHealthDonutChart
          statusData={statusData}
          healthPercent={liveMetrics.healthPercent}
          onlineCount={liveMetrics.onlineDevices}
          warningCount={liveMetrics.warningDevices}
          criticalCount={liveMetrics.criticalDevices}
          chartColors={chartColors}
        />
        <LiveLatencyAreaChart
          data={latencyTrendData}
          chartColors={chartColors}
          avgPing={liveMetrics.avgPing}
        />
      </div>

      {/* 4. Dynamic D3 Network Topology Visualization (Memoized with Structural Signature) */}
      <NetworkTopologyD3 />

      {/* 5. Category Filter Pills (Preserves UI button clicks and focus) */}
      <CategoryFilterPills
        filterType={filterType}
        setFilterType={setFilterType}
        categoryCounts={categoryCounts}
        totalDevices={liveMetrics.totalDevices}
      />

      {/* 6. Critical Incidents Spotlight */}
      <CriticalIncidentsSpotlight
        activeAlerts={activeAlerts}
        devices={devices}
        setSelectedDevice={setSelectedDevice}
        setActiveTab={setActiveTab}
      />

      {/* 7. Recent Event History Preview */}
      <RecentEventHistoryPreview
        auditLogs={auditLogs}
        setActiveTab={setActiveTab}
      />
    </div>
  );
};
