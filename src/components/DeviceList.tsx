import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Server,
  Network,
  Router,
  PhoneCall,
  Printer,
  BatteryCharging,
  Search,
  Check,
  Copy,
  Plus,
  Trash2,
  Activity,
  Zap,
  Wifi,
  Radio,
  X,
  RotateCw,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  FileText,
  SlidersHorizontal,
  Filter,
  Sparkles,
  Layers,
  ArrowUpDown,
  ListPlus,
  Moon,
  Clock,
  Sunrise,
  Wrench,
  ShieldCheck,
  Sliders,
  ChevronDown,
  ChevronRight,
  Cloud
} from 'lucide-react';
import { useNetwork } from '../context/NetworkContext';
import { NetworkDevice, DeviceType, DeviceStatus, RealPingResult, RealPortResult, AvailabilityProfile } from '../types';
import { BulkImportModal, HOSTED_GROUP_RULES } from './BulkImportModal';

export type ExtendedDeviceCategory =
  | 'all'
  | 'switch'
  | 'router'
  | 'ups'
  | 'server_pc'
  | 'ip_phone'
  | 'printer'
  | 'onu';

export function isRouterDevice(dev: NetworkDevice): boolean {
  if (dev.type !== 'switch_router') return false;
  const str = `${dev.name} ${dev.model} ${dev.hostname} ${dev.vendor}`.toLowerCase();
  return (
    str.includes('router') ||
    str.includes('rt-') ||
    str.includes('gateway') ||
    str.includes('srx') ||
    str.includes('bgp') ||
    (str.includes('mikrotik') && !str.includes('switch') && !str.includes('crs'))
  );
}

export function isSwitchDevice(dev: NetworkDevice): boolean {
  if (dev.type !== 'switch_router') return false;
  return !isRouterDevice(dev);
}

export function isPrivateIpAddress(ip: string): boolean {
  if (!ip) return false;
  const clean = ip.trim();
  if (clean === '127.0.0.1' || clean === 'localhost' || clean === '::1') return false;
  const parts = clean.split('.').map(Number);
  if (parts.length !== 4) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  return false;
}

interface ParsedQuery {
  explicitType: ExtendedDeviceCategory | null;
  explicitStatus: DeviceStatus | null;
  explicitVendor: string | null;
  explicitIp: string | null;
  explicitLocation: string | null;
  terms: string[];
}

function parseSmartQuery(query: string): ParsedQuery {
  const q = query.trim().toLowerCase();
  if (!q) {
    return {
      explicitType: null,
      explicitStatus: null,
      explicitVendor: null,
      explicitIp: null,
      explicitLocation: null,
      terms: []
    };
  }

  const rawTokens = q.split(/\s+/).filter(Boolean);
  let explicitType: ExtendedDeviceCategory | null = null;
  let explicitStatus: 'online' | 'offline' | 'warning' | 'critical' | 'maintenance' | 'modo_descanso' | null = null;
  let explicitVendor: string | null = null;
  let explicitIp: string | null = null;
  let explicitLocation: string | null = null;
  const terms: string[] = [];

  for (const token of rawTokens) {
    if (token.startsWith('type:') || token.startsWith('tipo:')) {
      const val = token.split(':')[1] || '';
      if (val.includes('switch')) explicitType = 'switch';
      else if (val.includes('router') || val.includes('rt')) explicitType = 'router';
      else if (val.includes('ups') || val.includes('sai') || val.includes('bat')) explicitType = 'ups';
      else if (val.includes('serv') || val.includes('pc')) explicitType = 'server_pc';
      else if (val.includes('phone') || val.includes('tel') || val.includes('voip')) explicitType = 'ip_phone';
      else if (val.includes('print') || val.includes('imp')) explicitType = 'printer';
      else if (val.includes('onu') || val.includes('ont') || val.includes('gpon') || val.includes('fibra')) explicitType = 'onu';
    } else if (token.startsWith('status:') || token.startsWith('estado:')) {
      const val = token.split(':')[1] || '';
      if (val.includes('mant') || val.includes('maint')) explicitStatus = 'maintenance';
      else if (val.includes('desc') || val.includes('sleep')) explicitStatus = 'modo_descanso';
      else if (val.includes('on')) explicitStatus = 'online';
      else if (val.includes('off') || val.includes('caid') || val.includes('down')) explicitStatus = 'offline';
      else if (val.includes('warn') || val.includes('alert') || val.includes('deg')) explicitStatus = 'warning';
      else if (val.includes('crit')) explicitStatus = 'critical';
    } else if (token.startsWith('vendor:') || token.startsWith('marca:')) {
      explicitVendor = token.split(':')[1] || '';
    } else if (token.startsWith('ip:')) {
      explicitIp = token.split(':')[1] || '';
    } else if (token.startsWith('loc:') || token.startsWith('ubicacion:')) {
      explicitLocation = token.split(':')[1] || '';
    } else {
      terms.push(token);
    }
  }

  return {
    explicitType,
    explicitStatus,
    explicitVendor,
    explicitIp,
    explicitLocation,
    terms
  };
}

export const DeviceList: React.FC = () => {
  const {
    devices,
    filterType,
    setFilterType,
    filterStatus,
    setFilterStatus,
    searchQuery,
    setSearchQuery,
    setSelectedDevice,
    addRealDevice,
    deleteRealDevice,
    testRealPing,
    testRealPorts,
    isRealEngineActive,
    openAuditReport,
    openQuickDiagnostic
  } = useNetwork();

  const [copiedIp, setCopiedIp] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [sortBy, setSortBy] = useState<'name' | 'ip' | 'latency' | 'status'>('name');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Add Device Modal State
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [showBulkImportModal, setShowBulkImportModal] = useState<boolean>(false);
  const [newDeviceIp, setNewDeviceIp] = useState<string>('');
  const [newDeviceName, setNewDeviceName] = useState<string>('');
  const [newDeviceType, setNewDeviceType] = useState<DeviceType>('switch_router');
  const [newDeviceProfile, setNewDeviceProfile] = useState<AvailabilityProfile>('scheduled_sleep');
  const [newDeviceVendor, setNewDeviceVendor] = useState<string>('Mikrotik');
  const [newDeviceLocation, setNewDeviceLocation] = useState<string>('Sala de Servidores');
  const [newDeviceRack, setNewDeviceRack] = useState<string>('Rack 1 - U12');
  const [newDeviceSnmp, setNewDeviceSnmp] = useState<string>('public');

  // Probe testing state inside Add Modal
  const [isTestingPing, setIsTestingPing] = useState<boolean>(false);
  const [pingTestResult, setPingTestResult] = useState<RealPingResult | null>(null);
  const [isTestingPorts, setIsTestingPorts] = useState<boolean>(false);
  const [portTestResults, setPortTestResults] = useState<RealPortResult[] | null>(null);
  const [isSavingDevice, setIsSavingDevice] = useState<boolean>(false);

  const handleCopyIp = (ip: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(ip);
    setCopiedIp(ip);
    setTimeout(() => setCopiedIp(null), 2000);
  };

  const handleRunPingTest = async () => {
    if (!newDeviceIp.trim()) return;
    setIsTestingPing(true);
    setPingTestResult(null);
    try {
      const result = await testRealPing(newDeviceIp.trim(), 3);
      setPingTestResult(result);
    } catch (err) {
      console.error('Ping test error:', err);
    } finally {
      setIsTestingPing(false);
    }
  };

  const handleRunPortTest = async () => {
    if (!newDeviceIp.trim()) return;
    setIsTestingPorts(true);
    setPortTestResults(null);
    try {
      const ports = [22, 80, 443, 8291, 5060, 9100];
      const results = await testRealPorts(newDeviceIp.trim(), ports);
      setPortTestResults(results);
    } catch (err) {
      console.error('Port test error:', err);
    } finally {
      setIsTestingPorts(false);
    }
  };

  const handleSaveNewDevice = async () => {
    if (!newDeviceIp.trim()) return;
    setIsSavingDevice(true);
    try {
      await addRealDevice({
        name: newDeviceName.trim() || `Equipo ${newDeviceIp.trim()}`,
        ipAddress: newDeviceIp.trim(),
        hostname: `${newDeviceName.trim().toLowerCase().replace(/\s+/g, '-') || 'host'}.lan`,
        type: newDeviceType,
        vendor: newDeviceVendor.trim() || 'Dispositivo de Red',
        model: 'Hardware Físico / VM',
        location: newDeviceLocation.trim() || 'Red Local',
        rackPosition: newDeviceRack.trim() || 'Rack 1',
        snmpVersion: 'v2c',
        availabilityProfile: newDeviceProfile,
        sleepScheduleEnabled: newDeviceProfile === 'scheduled_sleep'
      });
      setShowAddModal(false);
      setNewDeviceIp('');
      setNewDeviceName('');
      setNewDeviceProfile('scheduled_sleep');
      setPingTestResult(null);
      setPortTestResults(null);
    } catch (err) {
      console.error('Failed to save device:', err);
    } finally {
      setIsSavingDevice(false);
    }
  };

  const handleDeleteDevice = async (id: string, name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm(`¿Eliminar ${name} del monitoreo activo?`)) {
      await deleteRealDevice(id);
    }
  };

  // Smart category state (extends filterType to distinguish switches vs routers)
  const [extendedFilterType, setExtendedFilterType] = useState<ExtendedDeviceCategory>(() => {
    if (filterType === 'all') return 'all';
    if (filterType === 'ups' || filterType === 'server_pc' || filterType === 'ip_phone' || filterType === 'printer' || filterType === 'onu') {
      return filterType;
    }
    return 'all';
  });

  // Sync with context filterType if modified externally
  useEffect(() => {
    if (filterType === 'all') {
      setExtendedFilterType('all');
    } else if (filterType === 'ups' || filterType === 'server_pc' || filterType === 'ip_phone' || filterType === 'printer' || filterType === 'onu') {
      setExtendedFilterType(filterType);
    }
  }, [filterType]);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Keyboard shortcut: Press "/" to focus search, "Escape" to clear
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement !== searchInputRef.current) {
        const tagName = (document.activeElement?.tagName || '').toLowerCase();
        if (tagName !== 'input' && tagName !== 'textarea' && tagName !== 'select') {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
      } else if (e.key === 'Escape' && document.activeElement === searchInputRef.current) {
        if (searchQuery) {
          setSearchQuery('');
        } else {
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [searchQuery, setSearchQuery]);

  // Dynamic counts for all categories and statuses based on live devices
  const counts = useMemo(() => {
    return {
      byCategory: {
        all: devices.length,
        switch: devices.filter(isSwitchDevice).length,
        router: devices.filter(isRouterDevice).length,
        ups: devices.filter(d => d.type === 'ups').length,
        server_pc: devices.filter(d => d.type === 'server_pc').length,
        ip_phone: devices.filter(d => d.type === 'ip_phone').length,
        printer: devices.filter(d => d.type === 'printer').length,
        onu: devices.filter(d => d.type === 'onu').length,
      },
      byStatus: {
        all: devices.length,
        online: devices.filter(d => d.status === 'online').length,
        offline: devices.filter(d => d.status === 'offline' || d.status === 'critical').length,
        warning: devices.filter(d => d.status === 'warning').length,
        modo_descanso: devices.filter(d => d.status === 'modo_descanso').length,
        descanso_probable: devices.filter(d => d.status === 'descanso_probable').length,
        esperando_encendido: devices.filter(d => d.status === 'esperando_encendido').length,
      }
    };
  }, [devices]);

  const parsedQuery = useMemo(() => parseSmartQuery(searchQuery), [searchQuery]);

  // Intelligent filter system combining categories, statuses, and multi-term queries
  const filteredDevices = useMemo(() => {
    return devices.filter(dev => {
      // 1. Category Filter (explicit from search or selected pill)
      const targetCategory: ExtendedDeviceCategory | 'switch_router' =
        parsedQuery.explicitType ||
        (extendedFilterType !== 'all' ? extendedFilterType : (filterType !== 'all' ? filterType : 'all'));

      if (targetCategory === 'switch') {
        if (!isSwitchDevice(dev)) return false;
      } else if (targetCategory === 'router') {
        if (!isRouterDevice(dev)) return false;
      } else if (targetCategory === 'switch_router') {
        if (dev.type !== 'switch_router') return false;
      } else if (targetCategory !== 'all') {
        if (dev.type !== targetCategory) return false;
      }

      // 2. Status Filter (explicit from search or selected pill)
      const targetStatus = parsedQuery.explicitStatus || filterStatus;
      if (targetStatus === 'online') {
        if (dev.status !== 'online') return false;
      } else if (targetStatus === 'offline') {
        // Offline matches both offline and critical
        if (dev.status !== 'offline' && dev.status !== 'critical') return false;
      } else if (targetStatus === 'warning') {
        if (dev.status !== 'warning') return false;
      } else if (targetStatus === 'critical') {
        if (dev.status !== 'critical') return false;
      }

      // 3. Explicit prefix qualifiers
      if (parsedQuery.explicitVendor && !dev.vendor.toLowerCase().includes(parsedQuery.explicitVendor)) {
        return false;
      }
      if (parsedQuery.explicitIp && !dev.ipAddress.toLowerCase().includes(parsedQuery.explicitIp)) {
        return false;
      }
      if (parsedQuery.explicitLocation && !dev.location.toLowerCase().includes(parsedQuery.explicitLocation)) {
        return false;
      }

      // 4. Natural search query terms (must match all terms)
      if (parsedQuery.terms.length > 0) {
        for (const term of parsedQuery.terms) {
          // Smart keyword matching
          const isTermSwitch = term === 'switch' || term === 'switches' || term === 'sw';
          const isTermRouter = term === 'router' || term === 'routers' || term === 'rtr' || term === 'gateway';
          const isTermUps = term === 'ups' || term === 'sai' || term === 'bateria' || term === 'batería';
          const isTermServer = term === 'server' || term === 'servidor' || term === 'pc';
          const isTermPhone = term === 'phone' || term === 'telefono' || term === 'teléfono' || term === 'voip';
          const isTermPrinter = term === 'printer' || term === 'impresora';
          const isTermOnu = term === 'onu' || term === 'ont' || term === 'gpon' || term === 'fibra';

          const isTermOnline = term === 'online' || term === 'enlinea' || term === 'up' || term === 'activo';
          const isTermOffline = term === 'offline' || term === 'caido' || term === 'caído' || term === 'down';
          const isTermWarning = term === 'warning' || term === 'alerta' || term === 'degradado';

          let matched = false;

          if (isTermSwitch && isSwitchDevice(dev)) matched = true;
          else if (isTermRouter && isRouterDevice(dev)) matched = true;
          else if (isTermUps && dev.type === 'ups') matched = true;
          else if (isTermServer && dev.type === 'server_pc') matched = true;
          else if (isTermPhone && dev.type === 'ip_phone') matched = true;
          else if (isTermPrinter && dev.type === 'printer') matched = true;
          else if (isTermOnu && dev.type === 'onu') matched = true;
          else if (isTermOnline && dev.status === 'online') matched = true;
          else if (isTermOffline && (dev.status === 'offline' || dev.status === 'critical')) matched = true;
          else if (isTermWarning && dev.status === 'warning') matched = true;
          else {
            // General text match
            const matchName = dev.name.toLowerCase().includes(term);
            const matchIp = dev.ipAddress.toLowerCase().includes(term);
            const matchHost = dev.hostname.toLowerCase().includes(term);
            const matchMac = dev.macAddress.toLowerCase().includes(term);
            const matchVendor = dev.vendor.toLowerCase().includes(term);
            const matchModel = dev.model.toLowerCase().includes(term);
            const matchLocation = dev.location.toLowerCase().includes(term);
            const matchRack = (dev.rackPosition || '').toLowerCase().includes(term);
            const matchHostedIn = (dev.hostedIn?.trim() || 'Desconocido').toLowerCase().includes(term);
            const matchSnmp = dev.snmpVersion.toLowerCase().includes(term);

            // Device specific metrics
            let matchSpecific = false;
            if (dev.phoneMetrics?.extension?.toLowerCase().includes(term)) matchSpecific = true;
            if (dev.upsMetrics?.lineStatus?.toLowerCase().includes(term)) matchSpecific = true;
            if (dev.printerMetrics?.printerState?.toLowerCase().includes(term)) matchSpecific = true;
            if (dev.serverMetrics?.services?.some(s => s.name.toLowerCase().includes(term))) matchSpecific = true;

            matched = matchName || matchIp || matchHost || matchMac || matchVendor || matchModel || matchLocation || matchRack || matchHostedIn || matchSnmp || matchSpecific;
          }

          if (!matched) return false;
        }
      }

      return true;
    });
  }, [devices, extendedFilterType, filterType, filterStatus, parsedQuery]);

  // Sort devices
  const sortedDevices = useMemo(() => {
    return [...filteredDevices].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'ip') return a.ipAddress.localeCompare(b.ipAddress);
      if (sortBy === 'latency') return a.ping.currentLatencyMs - b.ping.currentLatencyMs;
      if (sortBy === 'status') {
        const order: Record<DeviceStatus, number> = {
          critical: 0,
          offline: 1,
          warning: 2,
          esperando_encendido: 3,
          descanso_probable: 4,
          modo_descanso: 5,
          maintenance: 6,
          online: 7
        };
        return order[a.status] - order[b.status];
      }
      return 0;
    });
  }, [filteredDevices, sortBy]);

  // Group devices by hostedIn ("Alojado en") so CSV batches remain cleanly separated
  const groupedDevices = useMemo(() => {
    const groupsMap = new Map<string, NetworkDevice[]>();
    for (const dev of sortedDevices) {
      const groupName = dev.hostedIn?.trim() || 'Desconocido';
      const bucket = groupsMap.get(groupName);
      if (bucket) {
        bucket.push(dev);
      } else {
        groupsMap.set(groupName, [dev]);
      }
    }

    const canonicalOrder = HOSTED_GROUP_RULES.map(rule => rule.group);
    return Array.from(groupsMap.entries())
      .sort(([a], [b]) => {
        if (a === 'Desconocido' && b !== 'Desconocido') return 1;
        if (b === 'Desconocido' && a !== 'Desconocido') return -1;
        const idxA = canonicalOrder.indexOf(a);
        const idxB = canonicalOrder.indexOf(b);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return a.localeCompare(b, undefined, { sensitivity: 'base' });
      })
      .map(([groupName, items]) => ({
        groupName,
        items,
        onlineCount: items.filter(d => d.status === 'online').length,
        warningCount: items.filter(d => d.status === 'warning').length,
        offlineCount: items.filter(d => d.status === 'offline' || d.status === 'critical').length
      }));
  }, [sortedDevices]);

  const toggleGroupCollapse = (groupName: string) => {
    setCollapsedGroups(prev => ({ ...prev, [groupName]: !prev[groupName] }));
  };

  const areAllGroupsCollapsed =
    groupedDevices.length > 0 && groupedDevices.every(g => Boolean(collapsedGroups[g.groupName]));

  const handleToggleAllGroups = () => {
    if (areAllGroupsCollapsed) {
      setCollapsedGroups({});
    } else {
      const next: Record<string, boolean> = {};
      groupedDevices.forEach(g => {
        next[g.groupName] = true;
      });
      setCollapsedGroups(next);
    }
  };

  const handleSelectCategory = (cat: ExtendedDeviceCategory) => {
    setExtendedFilterType(cat);
    if (cat === 'switch' || cat === 'router') {
      setFilterType('switch_router');
    } else if (cat === 'all') {
      setFilterType('all');
    } else {
      setFilterType(cat);
    }
  };

  const handleSelectStatus = (status: DeviceStatus | 'all') => {
    setFilterStatus(status);
  };

  const handleResetFilters = () => {
    setExtendedFilterType('all');
    setFilterType('all');
    setFilterStatus('all');
    setSearchQuery('');
    if (searchInputRef.current) {
      searchInputRef.current.value = '';
    }
  };

  const getDeviceIcon = (item: NetworkDevice | DeviceType) => {
    if (typeof item === 'object') {
      if (item.type === 'switch_router') {
        if (isRouterDevice(item)) {
          return <Router className="w-4 h-4 text-[#141414]" />;
        }
        return <Network className="w-4 h-4 text-[#141414]" />;
      }
      return getDeviceIconByType(item.type);
    }
    return getDeviceIconByType(item);
  };

  const getDeviceIconByType = (type: DeviceType) => {
    switch (type) {
      case 'switch_router':
        return <Network className="w-4 h-4 text-[#141414]" />;
      case 'server_pc':
        return <Server className="w-4 h-4 text-[#141414]" />;
      case 'ip_phone':
        return <PhoneCall className="w-4 h-4 text-[#141414]" />;
      case 'printer':
        return <Printer className="w-4 h-4 text-[#141414]" />;
      case 'ups':
        return <BatteryCharging className="w-4 h-4 text-[#141414]" />;
      case 'onu':
        return <Radio className="w-4 h-4 text-[#141414]" />;
    }
  };

  const getStatusBadge = (status: DeviceStatus) => {
    switch (status) {
      case 'online':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[11px] font-mono font-bold bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#0A5C28] mr-1.5"></span>
            ONLINE
          </span>
        );
      case 'warning':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[11px] font-mono font-bold bg-[#FEF5E7] text-[#8C5302] border border-[#8C5302]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#8C5302] mr-1.5"></span>
            WARNING
          </span>
        );
      case 'critical':
      case 'offline':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[11px] font-mono font-bold bg-[#FDE8E8] text-[#9B1C1C] border border-[#9B1C1C]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#9B1C1C] mr-1.5"></span>
            {status.toUpperCase()}
          </span>
        );
      case 'modo_descanso':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[11px] font-mono font-bold bg-[#EEF2FF] text-[#4338CA] border border-[#6366F1]" title="Modo Descanso Programado / Asueto (Supresión legítima de alertas)">
            <Moon className="w-3 h-3 mr-1 text-[#4338CA]" />
            DESCANSO
          </span>
        );
      case 'descanso_probable':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[11px] font-mono font-bold bg-[#FAF5FF] text-[#7C3AED] border border-[#A855F7]" title="Descanso Probable (Ventana de transición 13:00 - 14:00 hs)">
            <Clock className="w-3 h-3 mr-1 text-[#7C3AED]" />
            TRANSICIÓN
          </span>
        );
      case 'esperando_encendido':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[11px] font-mono font-bold bg-[#FFFBEB] text-[#B45309] border border-[#F59E0B]" title="Esperando Encendido (Tolerancia matutina 07:00 a 07:15 hs)">
            <Sunrise className="w-3 h-3 mr-1 text-[#B45309]" />
            INICIANDO
          </span>
        );
    }
  };

  const isAnyFilterActive =
    extendedFilterType !== 'all' ||
    filterType !== 'all' ||
    filterStatus !== 'all' ||
    searchQuery.trim() !== '' ||
    parsedQuery.explicitType !== null ||
    parsedQuery.explicitStatus !== null;

  // Visual options for Smart Category filter pills
  const categoryOptions: { key: ExtendedDeviceCategory; label: string; icon: React.ReactNode; count: number }[] = [
    { key: 'all', label: 'Todos', icon: <Layers className="w-3.5 h-3.5" />, count: counts.byCategory.all },
    { key: 'switch', label: 'Switches', icon: <Network className="w-3.5 h-3.5" />, count: counts.byCategory.switch },
    { key: 'router', label: 'Routers', icon: <Router className="w-3.5 h-3.5" />, count: counts.byCategory.router },
    { key: 'ups', label: 'Sistemas UPS', icon: <BatteryCharging className="w-3.5 h-3.5" />, count: counts.byCategory.ups },
    { key: 'server_pc', label: 'Servidores & PCs', icon: <Server className="w-3.5 h-3.5" />, count: counts.byCategory.server_pc },
    { key: 'ip_phone', label: 'Teléfonos IP', icon: <PhoneCall className="w-3.5 h-3.5" />, count: counts.byCategory.ip_phone },
    { key: 'printer', label: 'Impresoras', icon: <Printer className="w-3.5 h-3.5" />, count: counts.byCategory.printer },
    { key: 'onu', label: 'ONUs', icon: <Radio className="w-3.5 h-3.5" />, count: counts.byCategory.onu },
  ];

  // Visual options for Smart Status filter pills
  const statusOptions: { key: DeviceStatus | 'all'; label: string; dotClass: string; count: number }[] = [
    { key: 'all', label: 'Todos', dotClass: 'bg-[#555555]', count: counts.byStatus.all },
    { key: 'online', label: 'En Línea / Online', dotClass: 'bg-[#0A5C28]', count: counts.byStatus.online },
    { key: 'offline', label: 'Fuera de Línea / Offline', dotClass: 'bg-[#9B1C1C]', count: counts.byStatus.offline },
    { key: 'modo_descanso', label: 'Modo Descanso', dotClass: 'bg-[#4338CA]', count: counts.byStatus.modo_descanso },
    { key: 'descanso_probable', label: 'Desc. Probable', dotClass: 'bg-[#7C3AED]', count: counts.byStatus.descanso_probable },
    { key: 'esperando_encendido', label: 'Iniciando (07h)', dotClass: 'bg-[#B45309]', count: counts.byStatus.esperando_encendido },
    { key: 'warning', label: 'Advertencia / Warning', dotClass: 'bg-[#8C5302]', count: counts.byStatus.warning },
  ];

  return (
    <div className="space-y-3.5">
      {/* ========================================================================= */}
      {/* 1. BARRA DE BÚSQUEDA INTELIGENTE & CONTROLES DE VISTA */}
      {/* ========================================================================= */}
      <div className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-3.5 space-y-3 shadow-none">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Smart Search Input with Shortcut and Clear Button */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#555555]" />
            <input
              ref={searchInputRef}
              id="input-search-devices"
              type="text"
              placeholder="Buscar por Nombre, IP, MAC, Hostname, Alojado en, Ubicación (o type:ups, status:offline)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-16 py-2 bg-[#FFFFFF] border border-[#141414] rounded-sm text-xs text-[#141414] placeholder-[#777777] focus:outline-none focus:ring-1 focus:ring-[#141414] font-mono"
            />
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center space-x-1">
              {searchQuery ? (
                <button
                  onClick={() => setSearchQuery('')}
                  className="p-1 text-[#555555] hover:text-[#141414] hover:bg-[#EAE9E5] rounded-xs transition-colors cursor-pointer"
                  title="Limpiar búsqueda (Escape)"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono font-bold bg-[#F0EFEA] text-[#777777] border border-[#D0CECA] rounded-xs">
                  /
                </kbd>
              )}
            </div>
          </div>

          {/* Action Controls: Sort, View Toggle, PDF, Add Device */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Sort Dropdown */}
            <div className="flex items-center space-x-1.5 border border-[#141414] rounded-sm px-2 py-1.5 bg-[#FFFFFF]">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#555555]" />
              <select
                id="select-sort-by"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-transparent text-[#141414] focus:outline-none cursor-pointer font-serif text-xs pr-1"
              >
                <option value="name">Ordenar: Nombre</option>
                <option value="status">Ordenar: Severidad</option>
                <option value="ip">Ordenar: IP</option>
                <option value="latency">Ordenar: Latencia</option>
              </select>
            </div>

            {/* View Mode Toggle */}
            <div className="flex bg-[#EAE9E5] border border-[#141414] rounded-sm p-0.5">
              <button
                onClick={() => setViewMode('grid')}
                className={`px-2.5 py-1 rounded-sm text-xs font-serif transition-colors ${
                  viewMode === 'grid' ? 'bg-[#141414] text-[#FFFFFF] font-bold' : 'text-[#555555] hover:text-[#141414]'
                }`}
              >
                Tarjetas
              </button>
              <button
                onClick={() => setViewMode('table')}
                className={`px-2.5 py-1 rounded-sm text-xs font-serif transition-colors ${
                  viewMode === 'table' ? 'bg-[#141414] text-[#FFFFFF] font-bold' : 'text-[#555555] hover:text-[#141414]'
                }`}
              >
                Tabla
              </button>
            </div>

            {/* Export PDF Audit Report Button */}
            <button
              onClick={() => openAuditReport(null)}
              className="px-3 py-1.5 bg-[#FFFFFF] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] font-serif font-bold rounded-sm text-xs flex items-center space-x-1.5 border border-[#141414] transition-all cursor-pointer group"
              title="Exportar auditoría técnica de los equipos mostrados en formato PDF"
            >
              <FileText className="w-3.5 h-3.5 text-[#0284C7] group-hover:text-[#FFFFFF] transition-colors" />
              <span className="hidden sm:inline">Exportar PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>

            {/* Bulk Import Devices Button */}
            <button
              onClick={() => setShowBulkImportModal(true)}
              className="px-3 py-1.5 bg-[#FFFFFF] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] font-serif font-bold rounded-sm text-xs flex items-center space-x-1.5 border border-[#141414] transition-all cursor-pointer group shadow-xs"
              title="Importar masivamente una lista de direcciones IP separadas por comas o saltos de línea"
            >
              <ListPlus className="w-3.5 h-3.5 text-[#0A5C28] group-hover:text-[#FFFFFF] transition-colors" />
              <span className="hidden sm:inline">Importar Lote (IPs)</span>
              <span className="sm:hidden">Lote IPs</span>
            </button>

            {/* Add Real Device Button */}
            <button
              onClick={() => setShowAddModal(true)}
              className="px-3 py-1.5 bg-[#141414] hover:bg-[#2b2b2b] text-[#FFFFFF] font-serif font-bold rounded-sm text-xs flex items-center space-x-1.5 border border-[#141414] transition-all cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Agregar Equipo</span>
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* 2. FILTROS INTELIGENTES: TIPO DE DISPOSITIVO (Switches, Routers, UPS, etc.) */}
        {/* ========================================================================= */}
        <div className="pt-2 border-t border-[#141414]/15 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
            <div className="flex items-center space-x-2 text-xs text-[#141414] font-serif font-bold">
              <Filter className="w-3.5 h-3.5 text-[#141414]" />
              <span>Tipo de Dispositivo:</span>
            </div>
            {parsedQuery.explicitType && (
              <span className="text-[11px] font-mono text-[#0284C7] bg-[#E0F2FE] px-2 py-0.5 rounded-xs font-bold border border-[#BAE6FD]">
                Filtro automático aplicado desde búsqueda: <strong className="uppercase">{parsedQuery.explicitType}</strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {categoryOptions.map(cat => {
              const isSelected =
                (parsedQuery.explicitType ? parsedQuery.explicitType === cat.key : extendedFilterType === cat.key) ||
                (cat.key === 'all' && extendedFilterType === 'all' && !parsedQuery.explicitType && filterType === 'all');

              return (
                <button
                  key={cat.key}
                  onClick={() => handleSelectCategory(cat.key)}
                  className={`px-2.5 py-1.5 rounded-sm text-xs font-serif flex items-center space-x-1.5 border transition-all cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#141414] text-[#FFFFFF] border-[#141414] font-bold shadow-xs'
                      : 'bg-[#F9F8F5] hover:bg-[#EAE9E5] text-[#141414] border-[#141414]/30'
                  }`}
                >
                  <span className={isSelected ? 'text-[#38BDF8]' : 'text-[#555555]'}>{cat.icon}</span>
                  <span>{cat.label}</span>
                  <span
                    className={`ml-1 text-[10px] font-mono px-1.5 py-0.2 rounded-xs font-bold ${
                      isSelected ? 'bg-[#FFFFFF] text-[#141414]' : 'bg-[#E5E4DE] text-[#555555]'
                    }`}
                  >
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* ========================================================================= */}
          {/* 3. FILTROS INTELIGENTES: ESTADO OPERATIVO (Online / Offline / Warning) */}
          {/* ========================================================================= */}
          <div className="pt-2 border-t border-[#141414]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
            <div className="flex items-center space-x-2 text-xs text-[#141414] font-serif font-bold">
              <Activity className="w-3.5 h-3.5 text-[#141414]" />
              <span>Estado Operativo:</span>
            </div>
            {parsedQuery.explicitStatus && (
              <span className="text-[11px] font-mono text-[#9B1C1C] bg-[#FDE8E8] px-2 py-0.5 rounded-xs font-bold border border-[#F8B4B4]">
                Filtro automático aplicado desde búsqueda: <strong className="uppercase">{parsedQuery.explicitStatus}</strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {statusOptions.map(st => {
              const isSelected = parsedQuery.explicitStatus ? parsedQuery.explicitStatus === st.key : filterStatus === st.key;

              return (
                <button
                  key={st.key}
                  onClick={() => handleSelectStatus(st.key)}
                  className={`px-2.5 py-1.5 rounded-sm text-xs font-serif flex items-center space-x-1.5 border transition-all cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#141414] text-[#FFFFFF] border-[#141414] font-bold shadow-xs'
                      : 'bg-[#F9F8F5] hover:bg-[#EAE9E5] text-[#141414] border-[#141414]/30'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${st.dotClass}`}></span>
                  <span>{st.label}</span>
                  <span
                    className={`ml-1 text-[10px] font-mono px-1.5 py-0.2 rounded-xs font-bold ${
                      isSelected ? 'bg-[#FFFFFF] text-[#141414]' : 'bg-[#E5E4DE] text-[#555555]'
                    }`}
                  >
                    {st.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* ========================================================================= */}
          {/* 4. FILTROS ACTIVOS & ATAJOS RÁPIDOS DE NOC */}
          {/* ========================================================================= */}
          {isAnyFilterActive && (
            <div className="pt-2 border-t border-[#141414]/15 flex flex-wrap items-center justify-between gap-2 bg-[#F6F5F2] p-2 rounded-sm">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-serif font-bold text-[#555555] text-[11px]">Filtros Activos:</span>
                
                {/* Active Category Tag */}
                {extendedFilterType !== 'all' && (
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 bg-[#FFFFFF] border border-[#141414] rounded-xs text-[11px] font-mono font-bold text-[#141414]">
                    <span>Tipo: {categoryOptions.find(c => c.key === extendedFilterType)?.label}</span>
                    <button
                      onClick={() => handleSelectCategory('all')}
                      className="hover:text-[#9B1C1C] cursor-pointer ml-1"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}

                {/* Active Status Tag */}
                {filterStatus !== 'all' && (
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 bg-[#FFFFFF] border border-[#141414] rounded-xs text-[11px] font-mono font-bold text-[#141414]">
                    <span>Estado: {statusOptions.find(s => s.key === filterStatus)?.label}</span>
                    <button
                      onClick={() => handleSelectStatus('all')}
                      className="hover:text-[#9B1C1C] cursor-pointer ml-1"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}

                {/* Active Search Text Tag */}
                {searchQuery.trim() !== '' && (
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 bg-[#FFFFFF] border border-[#141414] rounded-xs text-[11px] font-mono font-bold text-[#141414]">
                    <span>Búsqueda: "{searchQuery.trim()}"</span>
                    <button
                      onClick={() => setSearchQuery('')}
                      className="hover:text-[#9B1C1C] cursor-pointer ml-1"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>

              {/* Reset All Button */}
              <button
                onClick={handleResetFilters}
                className="px-2.5 py-1 bg-[#FFFFFF] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#9B1C1C] border border-[#9B1C1C] rounded-xs text-xs font-serif font-bold flex items-center space-x-1 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restablecer Filtros</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Counter summary & Quick NOC presets */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#555555] px-1 font-serif">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            Mostrando <strong className="text-[#141414] font-mono">{sortedDevices.length}</strong> de <span className="font-mono">{devices.length}</span> dispositivos
          </span>
          <span className="text-[#888888] hidden sm:inline">•</span>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono">
            <span className="text-[#0A5C28] font-bold">🟢 {counts.byStatus.online} Online</span>
            <span className="text-[#8C5302] font-bold">🟡 {counts.byStatus.warning} Warning</span>
            <span className="text-[#9B1C1C] font-bold">🔴 {counts.byStatus.offline} Offline</span>
          </div>
        </div>

        {/* Quick Presets for NOC */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[#777777] hidden md:inline">Atajos NOC:</span>
          <button
            onClick={() => {
              setFilterStatus('offline');
              setExtendedFilterType('all');
            }}
            className="px-2 py-0.5 bg-[#FFFFFF] hover:bg-[#FDE8E8] text-[#9B1C1C] border border-[#F8B4B4] rounded-xs font-mono font-bold cursor-pointer transition-colors"
          >
            🔴 Ver Caídos
          </button>
          <button
            onClick={() => {
              handleSelectCategory('ups');
              setFilterStatus('all');
            }}
            className="px-2 py-0.5 bg-[#FFFFFF] hover:bg-[#FEF5E7] text-[#8C5302] border border-[#FEEBC8] rounded-xs font-mono font-bold cursor-pointer transition-colors"
          >
            🔋 Solo UPS
          </button>
          <button
            onClick={() => {
              handleSelectCategory('switch');
              setFilterStatus('all');
            }}
            className="px-2 py-0.5 bg-[#FFFFFF] hover:bg-[#E0F2FE] text-[#0284C7] border border-[#BAE6FD] rounded-xs font-mono font-bold cursor-pointer transition-colors"
          >
            🌐 Switches
          </button>
        </div>
      </div>

      {/* Empty State with Diagnostic Feedback */}
      {sortedDevices.length === 0 && (
        <div className="bg-[#FFFFFF] border border-[#141414] rounded-sm p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-[#F6F5F2] border border-[#141414]/20 flex items-center justify-center mx-auto text-[#555555]">
            <Search className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-serif font-bold text-[#141414]">No se encontraron dispositivos coincidentes</h3>
            <p className="text-xs text-[#555555] mt-1 max-w-md mx-auto font-serif">
              Ningún equipo coincide con los criterios de búsqueda y filtros seleccionados.
            </p>
          </div>

          <div className="bg-[#F9F8F5] p-3 rounded-sm border border-[#141414]/20 max-w-md mx-auto text-left text-xs font-mono space-y-1">
            <div className="text-[11px] font-bold text-[#141414] uppercase tracking-wider font-serif">Filtros aplicados:</div>
            {searchQuery && <div>• Búsqueda de texto: <strong className="text-[#141414]">"{searchQuery}"</strong></div>}
            {extendedFilterType !== 'all' && <div>• Categoría: <strong className="text-[#141414]">{extendedFilterType}</strong></div>}
            {filterStatus !== 'all' && <div>• Estado: <strong className="text-[#141414]">{filterStatus}</strong></div>}
          </div>

          <div className="flex items-center justify-center space-x-2 pt-2">
            <button
              onClick={handleResetFilters}
              className="px-4 py-2 bg-[#141414] text-[#FFFFFF] rounded-sm text-xs font-serif font-bold flex items-center space-x-2 hover:bg-[#2b2b2b] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restablecer Todos los Filtros</span>
            </button>
            <button
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2 bg-[#FFFFFF] text-[#141414] border border-[#141414] rounded-sm text-xs font-serif font-bold hover:bg-[#F0EFEA] transition-colors cursor-pointer"
            >
              + Registrar Nuevo Equipo
            </button>
          </div>
        </div>
      )}

      {/* Group Controls Summary Bar */}
      {sortedDevices.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FFFFFF] border border-[#141414] rounded-sm px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 font-serif">
            <span className="font-bold text-[#141414] flex items-center space-x-1.5">
              <Cloud className="w-3.5 h-3.5 text-[#555555]" />
              <span>Grupos de Alojamiento ({groupedDevices.length}):</span>
            </span>
            <span className="text-[11px] text-[#555555] font-mono">
              {sortedDevices.length} dispositivo{sortedDevices.length !== 1 ? 's' : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={handleToggleAllGroups}
            className="px-2.5 py-1 bg-[#F6F5F2] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] border border-[#141414]/40 rounded-xs text-[11px] font-serif font-bold flex items-center space-x-1 transition-colors cursor-pointer"
          >
            {areAllGroupsCollapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Expandir todos</span>
              </>
            ) : (
              <>
                <ChevronRight className="w-3.5 h-3.5" />
                <span>Contraer todos</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Grid View (Grouped & Collapsible) */}
      {viewMode === 'grid' && sortedDevices.length > 0 && (
        <div className="space-y-3">
          {groupedDevices.map(({ groupName, items, onlineCount, warningCount, offlineCount }) => {
            const isCollapsed = Boolean(collapsedGroups[groupName]);
            const isUnknownGroup = groupName === 'Desconocido';

            return (
              <div key={groupName} className="bg-[#FFFFFF] border border-[#141414] rounded-sm overflow-hidden">
                {/* Collapsible Group Header */}
                <button
                  type="button"
                  onClick={() => toggleGroupCollapse(groupName)}
                  aria-expanded={!isCollapsed}
                  className="w-full px-3.5 py-2.5 bg-[#EAE9E5] hover:bg-[#DFDDD8] border-b border-[#141414]/20 flex flex-wrap items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center space-x-2.5 min-w-0">
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-[#141414] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#141414] shrink-0" />
                    )}
                    {isUnknownGroup ? (
                      <Server className="w-4 h-4 text-[#555555] shrink-0" />
                    ) : (
                      <Cloud className="w-4 h-4 text-[#141414] shrink-0" />
                    )}
                    <span className="font-serif font-bold text-sm text-[#141414] truncate">
                      {groupName}
                    </span>
                    <span className="px-2 py-0.5 bg-[#FFFFFF] border border-[#141414]/30 rounded-xs font-mono text-[10px] font-bold text-[#141414] shrink-0">
                      {items.length} {items.length === 1 ? 'equipo' : 'equipos'}
                    </span>
                  </div>

                  <div className="flex items-center space-x-2 text-[10px] font-mono shrink-0">
                    {onlineCount > 0 && (
                      <span className="px-1.5 py-0.5 bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28]/30 rounded-xs font-bold">
                        {onlineCount} online
                      </span>
                    )}
                    {warningCount > 0 && (
                      <span className="px-1.5 py-0.5 bg-[#FEF5E7] text-[#8C5302] border border-[#8C5302]/30 rounded-xs font-bold">
                        {warningCount} alerta
                      </span>
                    )}
                    {offlineCount > 0 && (
                      <span className="px-1.5 py-0.5 bg-[#FDE8E8] text-[#9B1C1C] border border-[#9B1C1C]/30 rounded-xs font-bold">
                        {offlineCount} offline
                      </span>
                    )}
                  </div>
                </button>

                {/* Collapsible Group Cards */}
                {!isCollapsed && (
                  <div className="p-3 bg-[#F6F5F2]/50 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {items.map(dev => (
                      <div
                        key={dev.id}
                        onClick={() => setSelectedDevice(dev)}
                        className="bg-[#FFFFFF] border border-[#141414] hover:border-[#000000] rounded-sm p-3.5 shadow-none transition-all cursor-pointer flex flex-col justify-between group"
                      >
                        {/* Card Header */}
                        <div>
                          <div className="flex items-start justify-between">
                            <div className="flex items-center space-x-2.5">
                              <div className="p-1.5 bg-[#EAE9E5] rounded-sm border border-[#141414]/30">
                                {getDeviceIcon(dev)}
                              </div>
                              <div>
                                <h4 className="text-sm font-serif font-bold text-[#141414] group-hover:underline transition-colors">
                                  {dev.name}
                                </h4>
                                <p className="text-[11px] text-[#555555] font-mono">{dev.vendor} • {dev.model}</p>
                              </div>
                            </div>
                            <div className="flex items-center space-x-1.5">
                              {getStatusBadge(dev.status)}
                              <button
                                onClick={(e) => handleDeleteDevice(dev.id, dev.name, e)}
                                className="p-1 text-[#888888] hover:text-[#9B1C1C] hover:bg-[#FDE8E8] rounded-xs transition-colors"
                                title="Eliminar dispositivo del monitoreo"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Networking identifiers */}
                          <div className="mt-2.5 space-y-1.5 text-xs bg-[#F6F5F2] p-2 rounded-sm border border-[#141414]/20 font-mono">
                            <div className="grid grid-cols-2 gap-2">
                              <div className="flex items-center justify-between pr-2 border-r border-[#141414]/20">
                                <span className="text-[#555555] text-[10px]">IP:</span>
                                <button
                                  onClick={(e) => handleCopyIp(dev.ipAddress, e)}
                                  className="text-[#141414] hover:underline font-bold flex items-center space-x-1"
                                  title="Copiar IP"
                                >
                                  <span>{dev.ipAddress}</span>
                                  {copiedIp === dev.ipAddress ? (
                                    <Check className="w-3 h-3 text-[#0A5C28]" />
                                  ) : (
                                    <Copy className="w-3 h-3 text-[#555555]" />
                                  )}
                                </button>
                              </div>
                              <div className="flex items-center justify-between pl-1">
                                <span className="text-[#555555] text-[10px]">Ping:</span>
                                <span className="text-[#141414] font-bold">
                                  {dev.ping.currentLatencyMs.toFixed(1)}ms
                                </span>
                              </div>
                            </div>
                            <div className="pt-1 border-t border-[#141414]/10 flex items-center justify-between text-[10px]">
                              <span className="text-[#555555]">MAC:</span>
                              <span className="text-[#141414] font-bold">{dev.macAddress?.trim() || 'Desconocido'}</span>
                            </div>
                          </div>

                          {/* Telemetry teaser */}
                          <div className="mt-2.5">
                            {dev.switchMetrics && (
                              <div className="text-xs space-y-1">
                                <div className="flex justify-between text-[#555555] text-[11px] font-mono">
                                  <span>Puertos Up: <strong className="text-[#0A5C28]">{dev.switchMetrics.portsUp}/{dev.switchMetrics.portsTotal}</strong></span>
                                  <span>{(dev.switchMetrics.totalRxMbps / 1000).toFixed(1)} Gbps</span>
                                </div>
                              </div>
                            )}
                            {dev.serverMetrics && (
                              <div className="text-xs space-y-1 font-mono text-[11px]">
                                <div className="flex justify-between text-[#555555]">
                                  <span>CPU: <strong className="text-[#141414]">{dev.serverMetrics.cpuUsagePercent}%</strong></span>
                                  <span>RAM: <strong className="text-[#141414]">{dev.serverMetrics.ramUsagePercent}%</strong></span>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Card Footer */}
                        <div className="mt-3 pt-2.5 border-t border-[#141414]/15 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#555555] font-serif">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="truncate max-w-[150px] sm:max-w-none">{dev.location}</span>
                            <span className="px-1.5 py-0.5 bg-[#EAE9E5] text-[#141414] border border-[#141414]/20 rounded-xs font-mono text-[10px] truncate max-w-[160px]" title={`Alojado en: ${dev.hostedIn?.trim() || 'Desconocido'}`}>
                              {dev.hostedIn?.trim() || 'Desconocido'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openQuickDiagnostic(dev);
                              }}
                              className="text-[10px] text-[#92400E] bg-[#FFFBEB] hover:bg-[#D97706] hover:text-[#FFFFFF] border border-[#FCD34D] font-mono font-bold flex items-center space-x-1 px-2 py-0.5 rounded-xs transition-colors cursor-pointer group"
                              title="Diagnóstico Rápido: Ejecución simultánea de Ping, Traceroute y SNMP"
                            >
                              <Zap className="w-3 h-3 text-[#D97706] group-hover:text-[#FFFFFF] transition-colors" />
                              <span>Diagnóstico</span>
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openAuditReport(dev);
                              }}
                              className="text-[10px] text-[#0284C7] hover:text-[#141414] font-mono flex items-center space-x-1 px-1.5 py-0.5 rounded-xs hover:bg-[#EAE9E5] transition-colors cursor-pointer"
                              title="Exportar ficha técnica y auditoría en PDF de este equipo"
                            >
                              <FileText className="w-3 h-3" />
                              <span>PDF</span>
                            </button>
                            <span className="font-mono text-[10px] hidden sm:inline">Sondeo: {dev.lastPolled}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Table View (Grouped & Collapsible with "Alojado en" column) */}
      {viewMode === 'table' && sortedDevices.length > 0 && (
        <div className="space-y-3">
          {groupedDevices.map(({ groupName, items, onlineCount, warningCount, offlineCount }) => {
            const isCollapsed = Boolean(collapsedGroups[groupName]);
            const isUnknownGroup = groupName === 'Desconocido';

            return (
              <div key={groupName} className="bg-[#FFFFFF] border border-[#141414] rounded-sm overflow-hidden">
                {/* Collapsible Group Header */}
                <button
                  type="button"
                  onClick={() => toggleGroupCollapse(groupName)}
                  aria-expanded={!isCollapsed}
                  className="w-full px-3.5 py-2.5 bg-[#EAE9E5] hover:bg-[#DFDDD8] border-b border-[#141414]/20 flex flex-wrap items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center space-x-2.5 min-w-0">
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-[#141414] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#141414] shrink-0" />
                    )}
                    {isUnknownGroup ? (
                      <Server className="w-4 h-4 text-[#555555] shrink-0" />
                    ) : (
                      <Cloud className="w-4 h-4 text-[#141414] shrink-0" />
                    )}
                    <span className="font-serif font-bold text-sm text-[#141414] truncate">
                      {groupName}
                    </span>
                    <span className="px-2 py-0.5 bg-[#FFFFFF] border border-[#141414]/30 rounded-xs font-mono text-[10px] font-bold text-[#141414] shrink-0">
                      {items.length} {items.length === 1 ? 'equipo' : 'equipos'}
                    </span>
                  </div>

                  <div className="flex items-center space-x-2 text-[10px] font-mono shrink-0">
                    {onlineCount > 0 && (
                      <span className="px-1.5 py-0.5 bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28]/30 rounded-xs font-bold">
                        {onlineCount} online
                      </span>
                    )}
                    {warningCount > 0 && (
                      <span className="px-1.5 py-0.5 bg-[#FEF5E7] text-[#8C5302] border border-[#8C5302]/30 rounded-xs font-bold">
                        {warningCount} alerta
                      </span>
                    )}
                    {offlineCount > 0 && (
                      <span className="px-1.5 py-0.5 bg-[#FDE8E8] text-[#9B1C1C] border border-[#9B1C1C]/30 rounded-xs font-bold">
                        {offlineCount} offline
                      </span>
                    )}
                  </div>
                </button>

                {/* Collapsible Group Table */}
                {!isCollapsed && (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[980px] text-left text-xs border-collapse font-serif">
                      <thead>
                        <tr className="border-b border-[#141414] bg-[#F6F5F2] text-[#141414]">
                          <th className="px-4 py-2.5">Equipo</th>
                          <th className="px-4 py-2.5">Tipo</th>
                          <th className="px-4 py-2.5">Dirección IP</th>
                          <th className="px-4 py-2.5">MAC</th>
                          <th className="px-4 py-2.5">Alojado en</th>
                          <th className="px-4 py-2.5">Estado</th>
                          <th className="px-4 py-2.5">Latencia</th>
                          <th className="px-4 py-2.5">Ubicación</th>
                          <th className="px-4 py-2.5 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#141414]/15">
                        {items.map(dev => {
                          const hostedLabel = dev.hostedIn?.trim() || 'Desconocido';
                          const isUnknownHosted = hostedLabel === 'Desconocido';
                          return (
                            <tr
                              key={dev.id}
                              onClick={() => setSelectedDevice(dev)}
                              className="hover:bg-[#F9F8F5] cursor-pointer transition-colors"
                            >
                              <td className="px-4 py-2.5">
                                <div className="flex items-center space-x-2">
                                  {getDeviceIcon(dev)}
                                  <div>
                                    <div className="font-serif font-bold text-[#141414]">{dev.name}</div>
                                    <div className="text-[10px] text-[#555555] font-mono">{dev.vendor} {dev.model}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-2.5 font-serif text-[#141414]">
                                {isRouterDevice(dev)
                                  ? 'Router'
                                  : dev.type === 'switch_router'
                                  ? 'Switch'
                                  : dev.type === 'ups'
                                  ? 'Sistema UPS'
                                  : dev.type === 'server_pc'
                                  ? 'Servidor / PC'
                                  : dev.type === 'ip_phone'
                                  ? 'Teléfono IP'
                                  : dev.type === 'onu'
                                  ? 'ONU'
                                  : 'Impresora'}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[#141414] font-bold">
                                {dev.ipAddress}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] text-[#141414] whitespace-nowrap">
                                {dev.macAddress?.trim() || 'Desconocido'}
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-xs font-mono text-[11px] border ${
                                    isUnknownHosted
                                      ? 'bg-[#F6F5F2] text-[#555555] border-[#141414]/20'
                                      : 'bg-[#EAE9E5] text-[#141414] border-[#141414]/35 font-bold'
                                  }`}
                                >
                                  {hostedLabel}
                                </span>
                              </td>
                              <td className="px-4 py-2.5">
                                {getStatusBadge(dev.status)}
                              </td>
                              <td className="px-4 py-2.5 font-mono">
                                {dev.ping.currentLatencyMs.toFixed(1)} ms
                              </td>
                              <td className="px-4 py-2.5 text-[#555555] font-mono text-[11px]">
                                {dev.location}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="flex items-center justify-end space-x-1.5" onClick={e => e.stopPropagation()}>
                                  <button
                                    onClick={() => openQuickDiagnostic(dev)}
                                    className="px-2.5 py-1 rounded-sm bg-[#FFFBEB] hover:bg-[#D97706] hover:text-[#FFFFFF] text-[#92400E] border border-[#FCD34D] font-medium transition-all text-xs flex items-center space-x-1 cursor-pointer group"
                                    title="Diagnóstico Rápido: Ejecución simultánea de Ping, Traceroute y verificación SNMP"
                                  >
                                    <Zap className="w-3.5 h-3.5 text-[#D97706] group-hover:text-[#FFFFFF] transition-colors" />
                                    <span>Diagnóstico Rápido</span>
                                  </button>
                                  <button
                                    onClick={() => setSelectedDevice(dev)}
                                    className="px-2.5 py-1 rounded-sm bg-[#FFFFFF] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] border border-[#141414] font-medium transition-all text-xs cursor-pointer"
                                  >
                                    Inspeccionar
                                  </button>
                                  <button
                                    onClick={() => openAuditReport(dev)}
                                    className="p-1 text-[#555555] hover:text-[#0284C7] hover:bg-[#F0F9FF] border border-transparent hover:border-[#BAE6FD] rounded-xs transition-colors cursor-pointer"
                                    title={`Exportar Ficha Técnica de Auditoría PDF (${dev.name})`}
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={(e) => handleDeleteDevice(dev.id, dev.name, e)}
                                    className="p-1 text-[#888888] hover:text-[#9B1C1C] hover:bg-[#FDE8E8] rounded-xs transition-colors cursor-pointer"
                                    title="Eliminar"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================== */}
      {/* MODAL: REGISTRAR EQUIPO REAL CON PRUEBA PREVIA EN VIVO */}
      {/* ========================================================== */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#141414]/50 backdrop-blur-[2px]">
          <div className="relative w-full max-w-xl max-h-[92vh] overflow-y-auto bg-[#FFFFFF] border border-[#141414] rounded-sm p-4 sm:p-5 shadow-2xl space-y-4">
            {/* Modal Title */}
            <div className="flex items-center justify-between border-b border-[#141414]/20 pb-3">
              <div className="flex items-center space-x-2">
                <Server className="w-5 h-5 text-[#141414]" />
                <h3 className="font-serif font-bold text-base text-[#141414]">
                  Registrar Dispositivo de Red Físico / Real
                </h3>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded-sm text-[#555555] hover:text-[#141414]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#555555] font-serif">
              El motor autónomo Elektroi iniciará el sondeo continuo (ICMP Ping cada 10s + chequeo de sockets) y lo guardará en disco.
            </p>

            {/* Bulk Import Shortcut Banner */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between p-2.5 bg-[#F6F5F2] border border-[#141414]/20 rounded-xs text-xs gap-2">
              <div className="flex items-center space-x-2 text-[#141414]">
                <ListPlus className="w-4 h-4 text-[#0A5C28] shrink-0" />
                <span className="font-serif">¿Deseas agregar múltiples equipos a la vez usando una lista?</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddModal(false);
                  setShowBulkImportModal(true);
                }}
                className="px-2.5 py-1 bg-[#FFFFFF] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] border border-[#141414] rounded-xs font-serif font-bold text-[11px] transition-colors cursor-pointer shrink-0"
              >
                Abrir Importador Masivo (IPs) →
              </button>
            </div>

            {/* Form Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[#141414] font-serif font-bold mb-1">Dirección IP *</label>
                <input
                  type="text"
                  placeholder="ej. 192.168.1.1 o 8.8.8.8"
                  value={newDeviceIp}
                  onChange={(e) => setNewDeviceIp(e.target.value)}
                  className="w-full bg-[#FFFFFF] border border-[#141414] rounded-sm px-3 py-1.5 font-mono text-[#141414] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[#141414] font-serif font-bold mb-1">Nombre Descriptivo</label>
                <input
                  type="text"
                  placeholder="ej. Router BGP Core"
                  value={newDeviceName}
                  onChange={(e) => setNewDeviceName(e.target.value)}
                  className="w-full bg-[#FFFFFF] border border-[#141414] rounded-sm px-3 py-1.5 font-serif text-[#141414] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[#141414] font-serif font-bold mb-1">Tipo de Dispositivo</label>
                <select
                  value={newDeviceType}
                  onChange={(e) => setNewDeviceType(e.target.value as DeviceType)}
                  className="w-full bg-[#FFFFFF] border border-[#141414] rounded-sm px-3 py-1.5 font-serif text-[#141414] focus:outline-none"
                >
                  <option value="switch_router">Switch / Router / Firewall</option>
                  <option value="onu">ONU (Fibra Óptica / GPON)</option>
                  <option value="server_pc">Servidor Linux/Windows / PC</option>
                  <option value="ip_phone">Teléfono IP / PBX</option>
                  <option value="printer">Impresora de Red</option>
                  <option value="ups">UPS / Sistema de Respaldo</option>
                </select>
              </div>

              <div>
                <label className="block text-[#141414] font-serif font-bold mb-1">Fabricante / Vendor</label>
                <input
                  type="text"
                  placeholder="ej. Cisco, Mikrotik, Ubiquiti, Dell"
                  value={newDeviceVendor}
                  onChange={(e) => setNewDeviceVendor(e.target.value)}
                  className="w-full bg-[#FFFFFF] border border-[#141414] rounded-sm px-3 py-1.5 font-serif text-[#141414] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[#141414] font-serif font-bold mb-1">Ubicación / Sitio</label>
                <input
                  type="text"
                  placeholder="ej. Nodo Central / Planta 2"
                  value={newDeviceLocation}
                  onChange={(e) => setNewDeviceLocation(e.target.value)}
                  className="w-full bg-[#FFFFFF] border border-[#141414] rounded-sm px-3 py-1.5 font-serif text-[#141414] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[#141414] font-serif font-bold mb-1">Comunidad SNMP (Lectura)</label>
                <input
                  type="text"
                  placeholder="public"
                  value={newDeviceSnmp}
                  onChange={(e) => setNewDeviceSnmp(e.target.value)}
                  className="w-full bg-[#FFFFFF] border border-[#141414] rounded-sm px-3 py-1.5 font-mono text-[#141414] focus:outline-none"
                />
              </div>
            </div>

            {/* LIVE PRE-SAVE TESTS */}
            <div className="bg-[#F6F5F2] border border-[#141414]/30 rounded-sm p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-serif font-bold text-[#141414] flex items-center space-x-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#141414] shrink-0" />
                  <span>Diagnóstico Previo de Conectividad en Tiempo Real</span>
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleRunPingTest}
                    disabled={!newDeviceIp || isTestingPing}
                    className="px-2.5 py-1 bg-[#FFFFFF] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] border border-[#141414] rounded-sm text-[11px] font-mono transition-colors disabled:opacity-50"
                  >
                    {isTestingPing ? 'Enviando Ping...' : 'Probar Ping ICMP'}
                  </button>
                  <button
                    onClick={handleRunPortTest}
                    disabled={!newDeviceIp || isTestingPorts}
                    className="px-2.5 py-1 bg-[#FFFFFF] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] border border-[#141414] rounded-sm text-[11px] font-mono transition-colors disabled:opacity-50"
                  >
                    {isTestingPorts ? 'Probando...' : 'Verificar Puertos'}
                  </button>
                </div>
              </div>

              {/* Ping Result Display */}
              {pingTestResult && (
                <div className={`p-2.5 rounded-sm border text-xs font-mono ${
                  pingTestResult.online
                    ? 'bg-[#E2F7E8] text-[#0A5C28] border-[#0A5C28]'
                    : 'bg-[#FDE8E8] text-[#9B1C1C] border-[#9B1C1C]'
                }`}>
                  <div className="font-bold flex items-center justify-between">
                    <div className="flex items-center space-x-1">
                      {pingTestResult.online ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                      <span>{pingTestResult.online ? '¡HOST RESPONDE A ICMP!' : 'HOST INACCESIBLE VÍA ICMP'}</span>
                    </div>
                    <span className="text-[11px]">
                      Latencia: <strong>{pingTestResult.latencyMs} ms</strong> • Pérdida: <strong>{pingTestResult.packetLossPercent}%</strong>
                    </span>
                  </div>

                  {!pingTestResult.online && (
                    <div className="mt-2 pt-2 border-t border-[#9B1C1C]/20 text-[11px] text-[#771D1D] space-y-1.5 font-sans">
                      <p className="leading-snug">
                        <strong>¿Por qué no responde?</strong>{' '}
                        {isPrivateIpAddress(newDeviceIp) ? (
                          <span>
                            La IP <code>{newDeviceIp}</code> pertenece a una subred privada (RFC 1918). Al ejecutarse Elektroi NMS en un contenedor Cloud sin túnel VPN directo a tu LAN/Intranet física, el servidor no puede enrutar paquetes a tu red privada.
                          </span>
                        ) : (
                          <span>
                            El host de destino no responde a peticiones ICMP Echo (posiblemente bloqueado por un firewall en el equipo o fuera de línea).
                          </span>
                        )}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1 font-mono text-[10px]">
                        <span className="text-[#555555]">Probar hosts alcanzables por WAN:</span>
                        <button
                          type="button"
                          onClick={() => {
                            setNewDeviceIp('8.8.8.8');
                            setNewDeviceName('Google Public DNS');
                            setNewDeviceVendor('Google LLC');
                            setNewDeviceType('server_pc');
                          }}
                          className="px-1.5 py-0.5 bg-[#FFFFFF] border border-[#141414]/30 rounded-xs hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] transition-colors cursor-pointer"
                        >
                          8.8.8.8 (Google)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNewDeviceIp('1.1.1.1');
                            setNewDeviceName('Cloudflare DNS');
                            setNewDeviceVendor('Cloudflare');
                            setNewDeviceType('server_pc');
                          }}
                          className="px-1.5 py-0.5 bg-[#FFFFFF] border border-[#141414]/30 rounded-xs hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] transition-colors cursor-pointer"
                        >
                          1.1.1.1 (Cloudflare)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNewDeviceIp('127.0.0.1');
                            setNewDeviceName('Servidor NMS Localhost');
                            setNewDeviceVendor('Linux Container');
                            setNewDeviceType('server_pc');
                          }}
                          className="px-1.5 py-0.5 bg-[#FFFFFF] border border-[#141414]/30 rounded-xs hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] transition-colors cursor-pointer"
                        >
                          127.0.0.1 (Loopback)
                        </button>
                      </div>

                      <div className="pt-0.5 text-[11px] text-[#0A5C28] flex items-center space-x-1 font-sans">
                        <span className="font-bold">Aviso:</span>
                        <span>Puedes hacer clic en "Guardar Dispositivo" igualmente; el equipo quedará registrado en tu inventario con telemetría adaptada.</span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Port Result Display */}
              {portTestResults && (
                <div className="p-2 bg-[#FFFFFF] rounded-sm border border-[#141414]/20 text-xs font-mono space-y-1">
                  <div className="text-[11px] text-[#555555]">Puertos verificados:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {portTestResults.map(p => (
                      <span
                        key={p.port}
                        className={`px-1.5 py-0.5 rounded-sm text-[10px] font-bold border ${
                          p.open
                            ? 'bg-[#E2F7E8] text-[#0A5C28] border-[#0A5C28]'
                            : 'bg-[#EAE9E5] text-[#777777] border-[#CCCCCC]'
                        }`}
                      >
                        {p.serviceName} ({p.port}): {p.open ? `${p.latencyMs}ms (Abierto)` : 'Cerrado'}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex justify-end space-x-2 pt-2 border-t border-[#141414]/20">
              <button
                onClick={() => setShowAddModal(false)}
                className="px-3 py-1.5 bg-[#FFFFFF] hover:bg-[#EAE9E5] text-[#141414] border border-[#141414] rounded-sm text-xs font-serif"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveNewDevice}
                disabled={!newDeviceIp.trim() || isSavingDevice}
                className="px-4 py-1.5 bg-[#141414] hover:bg-[#2b2b2b] text-[#FFFFFF] font-serif font-bold rounded-sm text-xs flex items-center space-x-1.5 border border-[#141414] transition-colors disabled:opacity-50"
              >
                {isSavingDevice ? <RotateCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Guardar y Monitorear</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* MODAL: IMPORTACIÓN MASIVA DE EQUIPOS POR LOTE DE IPs */}
      {/* ========================================================== */}
      <BulkImportModal
        isOpen={showBulkImportModal}
        onClose={() => setShowBulkImportModal(false)}
      />
    </div>
  );
};
