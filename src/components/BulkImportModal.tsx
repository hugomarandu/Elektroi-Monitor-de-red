import React, { useState, useMemo, useRef } from 'react';
import {
  X,
  ListPlus,
  Server,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  UploadCloud,
  FileText,
  Loader2,
  HelpCircle,
  Check,
  Sparkles,
  Trash2,
  RefreshCw
} from 'lucide-react';
import { useNetwork } from '../context/NetworkContext';
import { DeviceType, NetworkDevice } from '../types';

interface BulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ParsedEntry {
  id: string;
  ipAddress: string;
  name: string;
  type: DeviceType;
  vendor: string;
  location: string;
  isDuplicate: boolean;
  isValid: boolean;
  error?: string;
}

export function isPrivateIp(ip: string): boolean {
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

function isValidIpOrHost(target: string): boolean {
  const clean = target.trim();
  if (!clean) return false;
  // IPv4 regex check
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  if (ipv4Regex.test(clean)) {
    const octets = clean.split('.').map(Number);
    return octets.every(o => o >= 0 && o <= 255);
  }
  // Hostname regex
  const hostRegex = /^[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?)*$/;
  return hostRegex.test(clean) && clean.length <= 253;
}

export const BulkImportModal: React.FC<BulkImportModalProps> = ({ isOpen, onClose }) => {
  const { devices, addRealDevicesBulk } = useNetwork();

  const [rawText, setRawText] = useState<string>('');
  const [defaultType, setDefaultType] = useState<DeviceType>('server_pc');
  const [defaultVendor, setDefaultVendor] = useState<string>('Genérico');
  const [defaultLocation, setDefaultLocation] = useState<string>('Red Local');
  const [defaultRack, setDefaultRack] = useState<string>('Rack 1');
  const [defaultSnmpVersion, setDefaultSnmpVersion] = useState<'v2c' | 'v3'>('v2c');
  const [namePrefix, setNamePrefix] = useState<string>('Equipo');

  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [importResult, setImportResult] = useState<{
    success: boolean;
    count: number;
    skipped: string[];
    devices: NetworkDevice[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Set of existing IPs for fast collision check
  const existingIpsSet = useMemo(() => {
    return new Set(devices.map(d => d.ipAddress.toLowerCase().trim()));
  }, [devices]);

  // Parse raw text into structured entries
  const parsedEntries = useMemo<ParsedEntry[]>(() => {
    if (!rawText.trim()) return [];

    const lines = rawText.split(/[\r\n]+/);
    const results: ParsedEntry[] = [];
    const seenInBatch = new Set<string>();

    let idx = 0;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      // Handle comma/semicolon/tab separation
      const tokens = line.split(/[,;\t]+/).map(t => t.trim()).filter(Boolean);
      if (tokens.length === 0) continue;

      // Case A: Multiple tokens on line that all look like IPs/hosts
      const allTokensLookLikeIps = tokens.every(tok => isValidIpOrHost(tok));

      if (allTokensLookLikeIps) {
        for (const target of tokens) {
          idx++;
          const lower = target.toLowerCase();
          const isDupInDb = existingIpsSet.has(lower);
          const isDupInBatch = seenInBatch.has(lower);
          seenInBatch.add(lower);

          const valid = isValidIpOrHost(target);
          results.push({
            id: `entry-${idx}-${target}`,
            ipAddress: target,
            name: namePrefix ? `${namePrefix} ${target}` : `Equipo ${target}`,
            type: defaultType,
            vendor: defaultVendor,
            location: defaultLocation,
            isDuplicate: isDupInDb || isDupInBatch,
            isValid: valid,
            error: !valid ? 'Formato de IP o host inválido' : isDupInDb ? 'Ya existe en el sistema' : isDupInBatch ? 'Duplicado en este lote' : undefined
          });
        }
      } else {
        // Case B: Single line formatted as: IP, [Nombre], [Tipo], [Fabricante], [Ubicación]
        idx++;
        const target = tokens[0];
        const lower = target.toLowerCase();
        const isDupInDb = existingIpsSet.has(lower);
        const isDupInBatch = seenInBatch.has(lower);
        seenInBatch.add(lower);

        const customName = tokens[1] || (namePrefix ? `${namePrefix} ${target}` : `Equipo ${target}`);
        
        let customType: DeviceType = defaultType;
        if (tokens[2]) {
          const typeStr = tokens[2].toLowerCase();
          if (typeStr.includes('switch') || typeStr.includes('router') || typeStr === 'switch_router') customType = 'switch_router';
          else if (typeStr.includes('servidor') || typeStr.includes('server') || typeStr.includes('pc') || typeStr === 'server_pc') customType = 'server_pc';
          else if (typeStr.includes('ups') || typeStr.includes('bateria')) customType = 'ups';
          else if (typeStr.includes('phone') || typeStr.includes('tel')) customType = 'ip_phone';
          else if (typeStr.includes('print') || typeStr.includes('imp')) customType = 'printer';
          else if (typeStr.includes('onu') || typeStr.includes('ont') || typeStr.includes('gpon')) customType = 'onu';
        }

        const customVendor = tokens[3] || defaultVendor;
        const customLocation = tokens[4] || defaultLocation;
        const valid = isValidIpOrHost(target);

        results.push({
          id: `entry-${idx}-${target}`,
          ipAddress: target,
          name: customName,
          type: customType,
          vendor: customVendor,
          location: customLocation,
          isDuplicate: isDupInDb || isDupInBatch,
          isValid: valid,
          error: !valid ? 'Formato inválido' : isDupInDb ? 'Ya registrado' : isDupInBatch ? 'Duplicado en lote' : undefined
        });
      }
    }

    return results;
  }, [rawText, existingIpsSet, defaultType, defaultVendor, defaultLocation, namePrefix]);

  const validEntriesToImport = useMemo(() => {
    return parsedEntries.filter(e => e.isValid && !e.isDuplicate);
  }, [parsedEntries]);

  const duplicateCount = useMemo(() => {
    return parsedEntries.filter(e => e.isDuplicate).length;
  }, [parsedEntries]);

  const invalidCount = useMemo(() => {
    return parsedEntries.filter(e => !e.isValid).length;
  }, [parsedEntries]);

  // Presets for quick evaluation
  const handleLoadExample = (type: 'lan' | 'wan' | 'mixed') => {
    if (type === 'lan') {
      setRawText(
`# Lote de Switches y Servidores de Distribución LAN
192.168.10.15, SW-DIST-PISO1, switch_router, Cisco Systems, Piso 1
192.168.10.16, SW-DIST-PISO2, switch_router, Cisco Systems, Piso 2
192.168.10.25, SRV-FILESERVER, server_pc, Dell PowerEdge, Datacenter
192.168.10.30, UPS-RACK-B, ups, APC Smart-UPS, Sala UPS
192.168.10.45, IMP-ADMIN-COLOR, printer, HP LaserJet, Administración`
      );
      setDefaultType('server_pc');
      setDefaultLocation('Sede Central');
    } else if (type === 'wan') {
      setRawText(
`# Enrutadores y Servicios Públicos WAN
8.8.8.8, Google-DNS-Primary, server_pc, Google LLC, Internet WAN
8.8.4.4, Google-DNS-Secondary, server_pc, Google LLC, Internet WAN
1.1.1.1, Cloudflare-Primary, server_pc, Cloudflare, Internet WAN
1.0.0.1, Cloudflare-Secondary, server_pc, Cloudflare, Internet WAN
127.0.0.1, Localhost-Loopback, server_pc, Linux Host, Servidor NMS`
      );
      setDefaultType('server_pc');
      setDefaultLocation('Nube / WAN');
    } else {
      setRawText(
`10.200.1.50, 10.200.1.51, 10.200.1.52, 10.200.1.53, 10.200.1.54
10.200.2.10
10.200.2.11
10.200.2.12`
      );
      setDefaultType('switch_router');
      setDefaultVendor('Mikrotik');
      setDefaultLocation('Red Marandú');
      setNamePrefix('Nodo');
    }
    setImportResult(null);
  };

  // Handle file upload (.txt or .csv)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        setRawText(content);
        setImportResult(null);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Perform bulk import
  const handleExecuteImport = async () => {
    if (validEntriesToImport.length === 0) return;

    setIsImporting(true);
    try {
      const payload = validEntriesToImport.map(entry => ({
        ipAddress: entry.ipAddress,
        name: entry.name,
        hostname: `host-${entry.ipAddress.replace(/[^a-zA-Z0-9]/g, '-')}`,
        type: entry.type,
        vendor: entry.vendor,
        location: entry.location,
        rackPosition: defaultRack,
        snmpVersion: defaultSnmpVersion
      }));

      const res = await addRealDevicesBulk({
        devices: payload,
        defaultType,
        defaultVendor,
        defaultLocation,
        defaultRack,
        defaultSnmpVersion
      });

      setImportResult({
        success: res.success,
        count: res.count,
        skipped: res.skipped || [],
        devices: res.devices || []
      });
    } catch (err) {
      console.error('Bulk import error:', err);
    } finally {
      setIsImporting(false);
    }
  };

  const handleReset = () => {
    setRawText('');
    setImportResult(null);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#141414]/60 backdrop-blur-[2px] overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-[#FFFFFF] border border-[#141414] rounded-sm p-4 sm:p-6 shadow-2xl space-y-4 my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#141414]/20 pb-3 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="p-1.5 bg-[#141414] text-[#FFFFFF] rounded-xs">
              <ListPlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-serif font-bold text-base text-[#141414] leading-tight">
                Importación Masiva de Dispositivos por Lote
              </h3>
              <p className="text-[11px] text-[#555555] font-serif">
                Da de alta múltiples equipos en una sola operación ingresando direcciones IP o hostnames separados por comas o saltos de línea.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-sm text-[#555555] hover:text-[#141414] hover:bg-[#EAE9E5] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* If successfully imported, show confirmation state */}
        {importResult ? (
          <div className="py-6 px-4 bg-[#F6F5F2] border border-[#141414]/20 rounded-sm text-center space-y-4 my-auto">
            <div className="inline-flex p-3 bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28]/30 rounded-full">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h4 className="font-serif font-bold text-lg text-[#141414]">
                ¡Importación Completada Exitosamente!
              </h4>
              <p className="text-xs text-[#555555] max-w-md mx-auto">
                Se han incorporado <strong>{importResult.count}</strong> nuevos dispositivos al monitoreo autónomo Elektroi. El motor ha iniciado el seguimiento continuo de conectividad y métricas.
              </p>
              {importResult.skipped.length > 0 && (
                <p className="text-[11px] text-[#8C5302] bg-[#FEF3C7] border border-[#F59E0B]/30 rounded-xs py-1 px-2.5 inline-block mt-2">
                  Se omitieron <strong>{importResult.skipped.length}</strong> direcciones por ya existir en el inventario.
                </p>
              )}
            </div>

            {/* List preview of added devices */}
            <div className="max-h-48 overflow-y-auto border border-[#141414]/20 rounded-xs bg-[#FFFFFF] text-left text-xs font-mono p-2 space-y-1">
              {importResult.devices.slice(0, 15).map(dev => (
                <div key={dev.id} className="flex items-center justify-between px-2 py-1 bg-[#F9F9F8] rounded-xs border border-[#141414]/10">
                  <div className="flex items-center space-x-2">
                    <span className={`w-2 h-2 rounded-full ${dev.status === 'online' ? 'bg-[#0A5C28]' : 'bg-[#9B1C1C]'}`} />
                    <span className="font-bold text-[#141414]">{dev.name}</span>
                    <span className="text-[#555555]">({dev.ipAddress})</span>
                  </div>
                  <span className="text-[10px] text-[#555555] uppercase">{dev.type}</span>
                </div>
              ))}
              {importResult.devices.length > 15 && (
                <div className="text-center text-[10px] text-[#777777] py-1">
                  ... y {importResult.devices.length - 15} equipos más dados de alta.
                </div>
              )}
            </div>

            <div className="flex justify-center space-x-2 pt-2">
              <button
                onClick={handleReset}
                className="px-3.5 py-1.5 bg-[#FFFFFF] hover:bg-[#EAE9E5] text-[#141414] border border-[#141414] rounded-sm text-xs font-serif font-bold transition-colors cursor-pointer"
              >
                Importar Otro Lote
              </button>
              <button
                onClick={onClose}
                className="px-4 py-1.5 bg-[#141414] hover:bg-[#2b2b2b] text-[#FFFFFF] font-serif font-bold rounded-sm text-xs transition-colors cursor-pointer"
              >
                Ver Equipos en el Tablero
              </button>
            </div>
          </div>
        ) : (
          /* Main Form View */
          <div className="space-y-3.5 overflow-y-auto pr-1 flex-1">
            {/* Quick helper controls bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center space-x-1.5">
                <span className="text-[11px] font-serif text-[#555555]">Plantillas de Ejemplo:</span>
                <button
                  type="button"
                  onClick={() => handleLoadExample('lan')}
                  className="px-2 py-0.5 bg-[#F0EFEA] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] border border-[#141414]/30 rounded-xs text-[10px] font-serif transition-colors cursor-pointer"
                >
                  LAN Corporativa (CSV)
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadExample('mixed')}
                  className="px-2 py-0.5 bg-[#F0EFEA] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] border border-[#141414]/30 rounded-xs text-[10px] font-serif transition-colors cursor-pointer"
                >
                  Lista Simple de IPs
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadExample('wan')}
                  className="px-2 py-0.5 bg-[#F0EFEA] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] border border-[#141414]/30 rounded-xs text-[10px] font-serif transition-colors cursor-pointer"
                >
                  Servidores WAN
                </button>
              </div>

              {/* Upload file button */}
              <div className="flex items-center space-x-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1 bg-[#FFFFFF] hover:bg-[#F0EFEA] text-[#141414] border border-[#141414]/40 rounded-xs text-[11px] font-serif flex items-center space-x-1 transition-colors cursor-pointer"
                  title="Cargar archivo de texto o CSV desde tu equipo"
                >
                  <UploadCloud className="w-3.5 h-3.5 text-[#555555]" />
                  <span>Subir Archivo (.txt / .csv)</span>
                </button>
                {rawText && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="p-1 text-[#888888] hover:text-[#9B1C1C] transition-colors"
                    title="Limpiar texto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Textarea for IP input */}
            <div className="space-y-1">
              <label htmlFor="bulk-ip-textarea" className="block text-xs font-serif font-bold text-[#141414] flex items-center justify-between">
                <span>Lista de Direcciones IP / Nombres de Host</span>
                <span className="text-[10px] font-mono font-normal text-[#555555]">
                  Separados por comas (,) o saltos de línea (Enter)
                </span>
              </label>
              <textarea
                id="bulk-ip-textarea"
                rows={5}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={`Pega aquí tus direcciones IP o hostnames. Formatos válidos:\n192.168.1.10, 192.168.1.11, 192.168.1.12\n\nO uno por línea:\n10.200.1.1\n10.200.1.2\nsw-core-marandu.local\n\nO con formato CSV:\n192.168.1.50, Router-BGP, switch_router, Mikrotik, Sala A`}
                className="w-full p-2.5 bg-[#FFFFFF] border border-[#141414] rounded-sm font-mono text-xs text-[#141414] placeholder-[#888888] focus:outline-none focus:ring-1 focus:ring-[#141414] resize-y"
              />
            </div>

            {/* Parsing Stats Badge */}
            {rawText.trim() && (
              <div className="flex flex-wrap items-center gap-2 p-2 bg-[#F6F5F2] border border-[#141414]/20 rounded-xs text-xs">
                <span className="font-serif font-bold text-[#141414]">Detección en tiempo real:</span>
                <span className="px-2 py-0.5 bg-[#FFFFFF] border border-[#141414]/30 rounded-xs font-mono font-bold text-[#141414]">
                  {parsedEntries.length} totales detectadas
                </span>
                <span className="px-2 py-0.5 bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28]/30 rounded-xs font-mono font-bold flex items-center space-x-1">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>{validEntriesToImport.length} listas para importar</span>
                </span>
                {duplicateCount > 0 && (
                  <span className="px-2 py-0.5 bg-[#FEF3C7] text-[#8C5302] border border-[#F59E0B]/30 rounded-xs font-mono flex items-center space-x-1">
                    <AlertTriangle className="w-3 h-3" />
                    <span>{duplicateCount} duplicadas (se omitirán)</span>
                  </span>
                )}
                {invalidCount > 0 && (
                  <span className="px-2 py-0.5 bg-[#FDE8E8] text-[#9B1C1C] border border-[#9B1C1C]/30 rounded-xs font-mono flex items-center space-x-1">
                    <AlertCircle className="w-3 h-3" />
                    <span>{invalidCount} formato inválido</span>
                  </span>
                )}
              </div>
            )}

            {/* Default Parameters Section */}
            <div className="bg-[#FBFBFA] border border-[#141414]/20 rounded-sm p-3 space-y-2.5">
              <span className="text-xs font-serif font-bold text-[#141414] block border-b border-[#141414]/15 pb-1">
                Configuración por Defecto para Equipos sin Metadatos Explícitos
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div>
                  <label className="block text-[11px] font-serif text-[#555555] mb-1">Tipo de Dispositivo</label>
                  <select
                    value={defaultType}
                    onChange={(e) => setDefaultType(e.target.value as DeviceType)}
                    className="w-full p-1.5 bg-[#FFFFFF] border border-[#141414]/40 rounded-xs text-xs font-serif text-[#141414]"
                  >
                    <option value="switch_router">Switch / Router</option>
                    <option value="onu">ONU (Fibra Óptica / GPON)</option>
                    <option value="server_pc">Servidor & PC</option>
                    <option value="ups">Sistema UPS</option>
                    <option value="ip_phone">Teléfono IP</option>
                    <option value="printer">Impresora</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-serif text-[#555555] mb-1">Fabricante</label>
                  <input
                    type="text"
                    value={defaultVendor}
                    onChange={(e) => setDefaultVendor(e.target.value)}
                    placeholder="Mikrotik, Cisco, Genérico..."
                    className="w-full p-1.5 bg-[#FFFFFF] border border-[#141414]/40 rounded-xs text-xs font-serif text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-serif text-[#555555] mb-1">Ubicación Física</label>
                  <input
                    type="text"
                    value={defaultLocation}
                    onChange={(e) => setDefaultLocation(e.target.value)}
                    placeholder="Datacenter, Rack 1..."
                    className="w-full p-1.5 bg-[#FFFFFF] border border-[#141414]/40 rounded-xs text-xs font-serif text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-serif text-[#555555] mb-1">Prefijo de Nombre</label>
                  <input
                    type="text"
                    value={namePrefix}
                    onChange={(e) => setNamePrefix(e.target.value)}
                    placeholder="Ej: SW, NODO, EQUIPO..."
                    className="w-full p-1.5 bg-[#FFFFFF] border border-[#141414]/40 rounded-xs text-xs font-serif text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-serif text-[#555555] mb-1">Rack / Gabinete</label>
                  <input
                    type="text"
                    value={defaultRack}
                    onChange={(e) => setDefaultRack(e.target.value)}
                    placeholder="Rack 1"
                    className="w-full p-1.5 bg-[#FFFFFF] border border-[#141414]/40 rounded-xs text-xs font-serif text-[#141414]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-serif text-[#555555] mb-1">Versión SNMP</label>
                  <select
                    value={defaultSnmpVersion}
                    onChange={(e) => setDefaultSnmpVersion(e.target.value as 'v2c' | 'v3')}
                    className="w-full p-1.5 bg-[#FFFFFF] border border-[#141414]/40 rounded-xs text-xs font-serif text-[#141414]"
                  >
                    <option value="v2c">SNMP v2c (Estándar)</option>
                    <option value="v3">SNMP v3 (Autenticación + Cifrado)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Live Table Preview of Parsed Entries */}
            {parsedEntries.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-serif">
                  <span className="font-bold text-[#141414]">
                    Previsualización del Lote ({parsedEntries.length} equipos analizados)
                  </span>
                  <span className="text-[11px] text-[#555555]">
                    Se darán de alta automáticamente en el motor y archivo de datos
                  </span>
                </div>

                <div className="border border-[#141414]/20 rounded-xs overflow-hidden max-h-44 overflow-y-auto bg-[#FFFFFF]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#EAE9E5] text-[#141414] font-serif font-bold text-[11px] sticky top-0 border-b border-[#141414]/20">
                      <tr>
                        <th className="p-1.5 pl-2.5">Estado</th>
                        <th className="p-1.5">Dirección IP / Host</th>
                        <th className="p-1.5">Nombre Asignado</th>
                        <th className="p-1.5">Tipo</th>
                        <th className="p-1.5">Fabricante</th>
                        <th className="p-1.5">Ubicación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#141414]/10 font-mono text-[11px]">
                      {parsedEntries.map((entry) => (
                        <tr
                          key={entry.id}
                          className={
                            entry.isDuplicate
                              ? 'bg-[#FEF9C3]/40 text-[#713F12]'
                              : !entry.isValid
                              ? 'bg-[#FEE2E2]/50 text-[#991B1B]'
                              : 'hover:bg-[#F6F5F2]'
                          }
                        >
                          <td className="p-1.5 pl-2.5 whitespace-nowrap">
                            {entry.isDuplicate ? (
                              <span className="px-1.5 py-0.5 bg-[#FEF3C7] text-[#8C5302] border border-[#F59E0B]/30 rounded-xs text-[10px] font-sans font-bold">
                                Duplicado
                              </span>
                            ) : !entry.isValid ? (
                              <span className="px-1.5 py-0.5 bg-[#FDE8E8] text-[#9B1C1C] border border-[#9B1C1C]/30 rounded-xs text-[10px] font-sans font-bold">
                                Inválido
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28]/30 rounded-xs text-[10px] font-sans font-bold">
                                Listo
                              </span>
                            )}
                          </td>
                          <td className="p-1.5 font-bold text-[#141414]">{entry.ipAddress}</td>
                          <td className="p-1.5 font-sans truncate max-w-[140px]" title={entry.name}>
                            {entry.name}
                          </td>
                          <td className="p-1.5 uppercase text-[10px] font-sans text-[#555555]">
                            {entry.type}
                          </td>
                          <td className="p-1.5 font-sans text-[#555555]">{entry.vendor}</td>
                          <td className="p-1.5 font-sans text-[#555555]">{entry.location}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        {!importResult && (
          <div className="flex items-center justify-between pt-3 border-t border-[#141414]/20 shrink-0">
            <div className="text-[11px] font-serif text-[#555555] flex items-center space-x-1">
              <HelpCircle className="w-3.5 h-3.5" />
              <span>
                {validEntriesToImport.length > 0
                  ? `Se importarán ${validEntriesToImport.length} dispositivos nuevos al inventario.`
                  : 'Ingresa al menos una IP válida para habilitar la importación.'}
              </span>
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 bg-[#FFFFFF] hover:bg-[#EAE9E5] text-[#141414] border border-[#141414] rounded-sm text-xs font-serif transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleExecuteImport}
                disabled={validEntriesToImport.length === 0 || isImporting}
                className="px-4 py-1.5 bg-[#141414] hover:bg-[#2b2b2b] text-[#FFFFFF] font-serif font-bold rounded-sm text-xs flex items-center space-x-1.5 border border-[#141414] transition-all cursor-pointer disabled:opacity-50 shadow-xs"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Importando Lote...</span>
                  </>
                ) : (
                  <>
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>Importar {validEntriesToImport.length} Dispositivos</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
