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
  macAddress?: string;
  type: DeviceType;
  vendor: string;
  location: string;
  hostedIn?: string;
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

function isValidIpv4(target: string): boolean {
  const clean = target.trim();
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  if (!ipv4Regex.test(clean)) return false;
  const octets = clean.split('.').map(Number);
  return octets.every(o => o >= 0 && o <= 255);
}

function isValidIpOrHost(target: string): boolean {
  const clean = target.trim();
  if (!clean) return false;
  if (isValidIpv4(clean)) return true;
  if (/^\d+(\.\d+)*$/.test(clean)) return false;
  // Hostname regex (must contain at least one dot or letter)
  const hostRegex = /^[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?)*$/;
  return hostRegex.test(clean) && /[a-zA-Z]/.test(clean) && clean.length <= 253;
}

function compareIpOrHostAsc(a: string, b: string): number {
  const aIsIp = isValidIpv4(a);
  const bIsIp = isValidIpv4(b);
  if (aIsIp && bIsIp) {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < 4; i++) {
      if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    return 0;
  }
  if (aIsIp && !bIsIp) return -1;
  if (!aIsIp && bIsIp) return 1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function detectCsvDelimiter(sampleLine: string): string {
  const commaCount = (sampleLine.match(/,/g) || []).length;
  const semiCount = (sampleLine.match(/;/g) || []).length;
  const tabCount = (sampleLine.match(/\t/g) || []).length;
  if (tabCount > commaCount && tabCount >= semiCount) return '\t';
  if (semiCount > commaCount) return ';';
  return ',';
}

function isMacAddress(val: string): boolean {
  const clean = val.trim();
  return (
    /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/.test(clean) ||
    /^([0-9A-Fa-f]{4}\.){2}[0-9A-Fa-f]{4}$/.test(clean)
  );
}

interface CsvExtractionResult {
  isStructuredCsv: boolean;
  pairs: Array<{ ipAddress: string; name: string; macAddress?: string }>;
  hasMacColumn: boolean;
  discardedColumns: number;
  skippedInvalidRows: number;
}

function extractIpNamePairsFromCsv(rawContent: string): CsvExtractionResult {
  const cleanedContent = rawContent.replace(/^\uFEFF/, '');
  const nonEmptyLines = cleanedContent
    .split(/[\r\n]+/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'));

  if (nonEmptyLines.length === 0) {
    return { isStructuredCsv: false, pairs: [], hasMacColumn: false, discardedColumns: 0, skippedInvalidRows: 0 };
  }

  const delimiter = detectCsvDelimiter(nonEmptyLines[0]);
  const firstRowCols = parseCsvLine(nonEmptyLines[0], delimiter);

  // Check if first row is a CSV header containing IP / Device Name / MAC columns
  const ipHeaderIdx = firstRowCols.findIndex(col => {
    const h = col.toLowerCase().replace(/[\s_-]+/g, ' ').trim();
    if (h.includes('ipv6')) return false;
    return (
      h === 'ip' ||
      h === 'ip address' ||
      h === 'ipv4' ||
      h === 'ipv4 address' ||
      h === 'direccion ip' ||
      h === 'dirección ip' ||
      h === 'ipaddress'
    );
  });

  const nameHeaderIdx = firstRowCols.findIndex(col => {
    const h = col.toLowerCase().replace(/[\s_-]+/g, ' ').trim();
    return (
      h === 'device name' ||
      h === 'devicename' ||
      h === 'nombre' ||
      h === 'nombre dispositivo' ||
      h === 'nombre del dispositivo' ||
      h === 'name' ||
      h === 'equipo' ||
      h === 'display name' ||
      h === 'alias' ||
      h === 'hostname'
    );
  });

  const macHeaderIdx = firstRowCols.findIndex(col => {
    const h = col.toLowerCase().replace(/[\s_-]+/g, ' ').trim();
    return (
      h === 'mac' ||
      h === 'mac address' ||
      h === 'macaddress' ||
      h === 'direccion mac' ||
      h === 'dirección mac' ||
      h === 'physical address' ||
      h === 'hw address' ||
      h === 'eth mac'
    );
  });

  if (ipHeaderIdx !== -1 && nonEmptyLines.length >= 2) {
    const pairs: Array<{ ipAddress: string; name: string; macAddress?: string }> = [];
    let skippedInvalidRows = 0;

    for (let i = 1; i < nonEmptyLines.length; i++) {
      const cols = parseCsvLine(nonEmptyLines[i], delimiter);
      const ip = (cols[ipHeaderIdx] || '').trim();
      if (!ip || ip.toUpperCase() === 'N/A' || ip === '-' || !isValidIpOrHost(ip)) {
        skippedInvalidRows++;
        continue;
      }
      const rawName = nameHeaderIdx !== -1 ? (cols[nameHeaderIdx] || '').trim() : '';
      const rawMac = macHeaderIdx !== -1 ? (cols[macHeaderIdx] || '').trim() : '';
      const normalizedMac =
        rawMac && rawMac.toUpperCase() !== 'N/A' && rawMac !== '-' && isMacAddress(rawMac)
          ? rawMac.toUpperCase()
          : undefined;
      pairs.push({
        ipAddress: ip,
        name: rawName || `Equipo ${ip}`,
        ...(normalizedMac ? { macAddress: normalizedMac } : {})
      });
    }

    pairs.sort((a, b) => compareIpOrHostAsc(a.ipAddress, b.ipAddress));
    const keptColumns = 1 + (nameHeaderIdx !== -1 ? 1 : 0) + (macHeaderIdx !== -1 ? 1 : 0);

    return {
      isStructuredCsv: true,
      pairs,
      hasMacColumn: macHeaderIdx !== -1 || pairs.some(p => Boolean(p.macAddress)),
      discardedColumns: Math.max(0, firstRowCols.length - keptColumns),
      skippedInvalidRows
    };
  }

  // Fallback for headerless multi-column CSV rows (e.g. pasted cnMaestro rows without header)
  if (firstRowCols.length >= 4 && !isValidIpOrHost(firstRowCols[0])) {
    const pairs: Array<{ ipAddress: string; name: string; macAddress?: string }> = [];
    let skippedInvalidRows = 0;
    let detectedMultiCol = false;

    for (const line of nonEmptyLines) {
      const cols = parseCsvLine(line, delimiter);
      const ipIdx = cols.findIndex(c => isValidIpv4(c));
      if (ipIdx === -1) {
        skippedInvalidRows++;
        continue;
      }
      detectedMultiCol = true;
      const ip = cols[ipIdx].trim();
      const macIdx = cols.findIndex((c, idx) => idx !== ipIdx && isMacAddress(c));
      const macAddress = macIdx !== -1 ? cols[macIdx].trim().toUpperCase() : undefined;

      // Pick the best name column (skip IP, MAC, N/A, empty, numeric-only metrics, and first account col if a dedicated name col exists)
      const candidateIndices = cols
        .map((val, idx) => ({ val: val.trim(), idx }))
        .filter(({ val, idx }) =>
          idx !== ipIdx &&
          idx !== macIdx &&
          val !== '' &&
          val.toUpperCase() !== 'N/A' &&
          !isMacAddress(val) &&
          !/^(online|offline|up|down)$/i.test(val)
        );
      // Prefer index 2 (standard cnMaestro Device Name) or first non-0 candidate
      const preferred =
        candidateIndices.find(c => c.idx === 2) ||
        candidateIndices.find(c => c.idx > 0 && c.idx < ipIdx) ||
        candidateIndices[0];

      pairs.push({
        ipAddress: ip,
        name: preferred ? preferred.val : `Equipo ${ip}`,
        ...(macAddress ? { macAddress } : {})
      });
    }

    if (detectedMultiCol && pairs.length > 0) {
      pairs.sort((a, b) => compareIpOrHostAsc(a.ipAddress, b.ipAddress));
      const hasMac = pairs.some(p => Boolean(p.macAddress));
      return {
        isStructuredCsv: true,
        pairs,
        hasMacColumn: hasMac,
        discardedColumns: Math.max(0, firstRowCols.length - (hasMac ? 3 : 2)),
        skippedInvalidRows
      };
    }
  }

  return { isStructuredCsv: false, pairs: [], hasMacColumn: false, discardedColumns: 0, skippedInvalidRows: 0 };
}

function formatCleanIpNameLine(ip: string, name: string, macAddress?: string): string {
  const safeName = name.includes(',') || name.includes('"')
    ? `"${name.replace(/"/g, '""')}"`
    : name;
  return macAddress ? `${ip}, ${safeName}, ${macAddress}` : `${ip}, ${safeName}`;
}

export const HOSTED_GROUP_RULES: Array<{ pattern: string; group: string }> = [
  { pattern: 'cnMaestro-cnmaestro_on_premises', group: 'cn.marandu.com.ar' },
  { pattern: 'API_MND-GLOBALExport-', group: 'cn-global.marandu.com.ar' },
  { pattern: 'API_MND-ESCUELASE', group: 'cn-escuelas.marandu.com.ar' },
  { pattern: 'cnMaestro-MARANDU_CNMAESTRO', group: 'Cloud MARANDU_CNMAESTRO' },
  { pattern: 'cnMaestro-MARANDUCOMUNICACIONESSEExport-', group: 'Cloud MARANDUCOMUNICACIONESSE' }
];

export function resolveHostedGroupFromFileName(fileName?: string): string | undefined {
  if (!fileName) return undefined;
  const exactMatch = HOSTED_GROUP_RULES.find(rule => fileName.includes(rule.pattern));
  if (exactMatch) return exactMatch.group;
  const lower = fileName.toLowerCase();
  const ciMatch = HOSTED_GROUP_RULES.find(rule => lower.includes(rule.pattern.toLowerCase()));
  return ciMatch?.group;
}

export const BulkImportModal: React.FC<BulkImportModalProps> = ({ isOpen, onClose }) => {
  const { devices, addRealDevicesBulk } = useNetwork();

  const [rawText, setRawText] = useState<string>('');
  const [defaultType, setDefaultType] = useState<DeviceType>('switch_router');
  const [defaultVendor, setDefaultVendor] = useState<string>('Genérico');
  const [defaultLocation, setDefaultLocation] = useState<string>('Red Local');
  const [defaultRack, setDefaultRack] = useState<string>('Rack 1');
  const [defaultSnmpVersion, setDefaultSnmpVersion] = useState<'v2c' | 'v3'>('v2c');
  const [namePrefix, setNamePrefix] = useState<string>('Equipo');
  const [detectedHostedGroup, setDetectedHostedGroup] = useState<string | undefined>(undefined);
  const [csvExtractionInfo, setCsvExtractionInfo] = useState<{
    fileName?: string;
    extractedCount: number;
    hasMacColumn?: boolean;
    discardedColumns: number;
    skippedRows: number;
  } | null>(null);

  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);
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

  // Detect if rawText currently contains raw structured CSV (e.g. pasted directly)
  const rawCsvDetection = useMemo(() => {
    if (!rawText.trim()) return null;
    const res = extractIpNamePairsFromCsv(rawText);
    return res.isStructuredCsv ? res : null;
  }, [rawText]);

  // Parse raw text into structured entries
  const parsedEntries = useMemo<ParsedEntry[]>(() => {
    if (!rawText.trim()) return [];

    // 1. Structured multi-column CSV mode (e.g. cnMaestro export pasted directly)
    if (rawCsvDetection && rawCsvDetection.pairs.length > 0) {
      const seenInBatch = new Set<string>();
      return rawCsvDetection.pairs.map((pair, i) => {
        const lower = pair.ipAddress.toLowerCase();
        const isDupInDb = existingIpsSet.has(lower);
        const isDupInBatch = seenInBatch.has(lower);
        seenInBatch.add(lower);
        const valid = isValidIpOrHost(pair.ipAddress);

        return {
          id: `csv-${i + 1}-${pair.ipAddress}`,
          ipAddress: pair.ipAddress,
          name: pair.name || (namePrefix ? `${namePrefix} ${pair.ipAddress}` : `Equipo ${pair.ipAddress}`),
          macAddress: pair.macAddress,
          type: defaultType,
          vendor: defaultVendor,
          location: defaultLocation,
          hostedIn: detectedHostedGroup,
          isDuplicate: isDupInDb || isDupInBatch,
          isValid: valid,
          error: !valid ? 'Formato inválido' : isDupInDb ? 'Ya registrado' : isDupInBatch ? 'Duplicado en lote' : undefined
        };
      });
    }

    // 2. Standard line-by-line / IP list / "IP, Nombre" parsing
    const lines = rawText.replace(/^\uFEFF/, '').split(/[\r\n]+/);
    const results: ParsedEntry[] = [];
    const seenInBatch = new Set<string>();

    let idx = 0;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      const delimiter = detectCsvDelimiter(line);
      const tokens = parseCsvLine(line, delimiter).filter(Boolean);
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
            hostedIn: detectedHostedGroup,
            isDuplicate: isDupInDb || isDupInBatch,
            isValid: valid,
            error: !valid ? 'Formato de IP o host inválido' : isDupInDb ? 'Ya existe en el sistema' : isDupInBatch ? 'Duplicado en este lote' : undefined
          });
        }
      } else {
        // Case B: Single line formatted as:
        // IP, [Nombre], [MAC], [Tipo], [Fabricante], [Ubicación]  OR  IP, [Nombre], [Tipo], [Fabricante], [Ubicación], [MAC]
        idx++;
        const target = tokens[0];
        const lower = target.toLowerCase();
        const isDupInDb = existingIpsSet.has(lower);
        const isDupInBatch = seenInBatch.has(lower);
        seenInBatch.add(lower);

        const customName = tokens[1] || (namePrefix ? `${namePrefix} ${target}` : `Equipo ${target}`);

        const macTokenIdx = tokens.findIndex((tok, tIdx) => tIdx >= 2 && isMacAddress(tok));
        const customMac = macTokenIdx !== -1 ? tokens[macTokenIdx].trim().toUpperCase() : undefined;
        const metadataTokens = tokens.filter((_, tIdx) => tIdx >= 2 && tIdx !== macTokenIdx);

        let customType: DeviceType = defaultType;
        if (metadataTokens[0]) {
          const typeStr = metadataTokens[0].toLowerCase();
          if (typeStr.includes('switch') || typeStr.includes('router') || typeStr === 'switch_router') customType = 'switch_router';
          else if (typeStr.includes('servidor') || typeStr.includes('server') || typeStr.includes('pc') || typeStr === 'server_pc') customType = 'server_pc';
          else if (typeStr.includes('ups') || typeStr.includes('bateria')) customType = 'ups';
          else if (typeStr.includes('phone') || typeStr.includes('tel')) customType = 'ip_phone';
          else if (typeStr.includes('print') || typeStr.includes('imp')) customType = 'printer';
          else if (typeStr.includes('onu') || typeStr.includes('ont') || typeStr.includes('gpon')) customType = 'onu';
        }

        const customVendor = metadataTokens[1] || defaultVendor;
        const customLocation = metadataTokens[2] || defaultLocation;
        const valid = isValidIpOrHost(target);

        results.push({
          id: `entry-${idx}-${target}`,
          ipAddress: target,
          name: customName,
          macAddress: customMac,
          type: customType,
          vendor: customVendor,
          location: customLocation,
          hostedIn: detectedHostedGroup,
          isDuplicate: isDupInDb || isDupInBatch,
          isValid: valid,
          error: !valid ? 'Formato inválido' : isDupInDb ? 'Ya registrado' : isDupInBatch ? 'Duplicado en lote' : undefined
        });
      }
    }

    return results;
  }, [rawText, rawCsvDetection, existingIpsSet, defaultType, defaultVendor, defaultLocation, namePrefix, detectedHostedGroup]);

  const validEntriesToImport = useMemo(() => {
    return parsedEntries.filter(e => e.isValid && !e.isDuplicate);
  }, [parsedEntries]);

  const duplicateCount = useMemo(() => {
    return parsedEntries.filter(e => e.isDuplicate).length;
  }, [parsedEntries]);

  const invalidCount = useMemo(() => {
    return parsedEntries.filter(e => !e.isValid).length;
  }, [parsedEntries]);

  const applyCsvExtractionToTextarea = (content: string, fileName?: string) => {
    const resolvedGroup = resolveHostedGroupFromFileName(fileName);
    setDetectedHostedGroup(resolvedGroup);

    const extraction = extractIpNamePairsFromCsv(content);
    if (extraction.isStructuredCsv && extraction.pairs.length > 0) {
      const cleanLines = extraction.pairs.map(p => formatCleanIpNameLine(p.ipAddress, p.name, p.macAddress));
      setRawText(cleanLines.join('\n'));
      setCsvExtractionInfo({
        fileName,
        extractedCount: extraction.pairs.length,
        hasMacColumn: extraction.hasMacColumn,
        discardedColumns: extraction.discardedColumns,
        skippedRows: extraction.skippedInvalidRows
      });
    } else {
      setRawText(content.replace(/^\uFEFF/, ''));
      setCsvExtractionInfo(fileName ? {
        fileName,
        extractedCount: 0,
        hasMacColumn: false,
        discardedColumns: 0,
        skippedRows: 0
      } : null);
    }
    setImportError(null);
    setImportResult(null);
  };

  // Presets for quick evaluation
  const handleLoadExample = (type: 'lan' | 'wan' | 'mixed' | 'cnmaestro') => {
    setCsvExtractionInfo(null);
    setDetectedHostedGroup(undefined);
    setImportError(null);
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
    } else if (type === 'cnmaestro') {
      const sampleCsv = `"Managed Account","MAC","Device Name","IP Address","IPv6 Address","Device Type","Serial Number","Description","Active S/W Version","Duration","Status","Status Time","Status Time (Seconds)","Height"
"Base Infrastructure","BC:A9:93:DC:6A:EA","flia.FURLAM","10.100.78.151","N/A","ePMP SM","EYAL0ZCZ7SSZ","","4.7","401d 5h 45m","Online","2d 13h 43m","222183","N/A"
"Base Infrastructure","58:C1:7A:4B:43:DC","SMs > HCD_Profundidad","10.100.78.250","N/A","ePMP Force 180 SM","E8WF07VVX6TC","","4.5.6","633d 10h 16m","Offline","1d 8h 45m","117939","N/A"
"Base Infrastructure","58:C1:7A:4B:40:E8","Torre10-2","10.100.78.15","N/A","ePMP Force 180 AP","E8WF07G8362C","","4.5","824d 7h 10m","Online","4d 1h 53m","352408","N/A"
"Base Infrastructure","58:C1:7A:B8:C9:7A","PTP-FliaFurlam","10.100.78.14","N/A","ePMP AP","E5YC04THGBMM","","4.7.0.123","1092d 9h 26m","Online","4d 1h 52m","352350","N/A"
"Base Infrastructure","58:C1:7A:B8:BD:CE","Torre10-1","10.100.78.13","N/A","ePMP AP","E5YC0125Q8SK","","4.7.0.123","1093d 5h 4m","Online","4d 1h 16m","350204","N/A"
"Base Infrastructure","BC:A9:93:4F:1B:29","AP-r190-Municipalidad","192.168.1.33","N/A","cnPilot r195W","WFXM1KN6SSW3","Municipalidad de Profundidad","4.7.3-R21","1142d 7h 14m","Online","4d 1h 53m","352419","N/A"`;
      applyCsvExtractionToTextarea(sampleCsv, 'cnMaestro-ejemplo.csv');
      setDefaultType('switch_router');
      setDefaultVendor('Cambium / ePMP');
      setDefaultLocation('Torres de Telecomunicaciones');
      return;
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
        applyCsvExtractionToTextarea(content, file.name);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSortCurrentEntriesByIp = () => {
    if (parsedEntries.length === 0) return;
    const sorted = [...parsedEntries].sort((a, b) => compareIpOrHostAsc(a.ipAddress, b.ipAddress));
    const lines = sorted.map(e => formatCleanIpNameLine(e.ipAddress, e.name, e.macAddress));
    setRawText(lines.join('\n'));
    setCsvExtractionInfo(prev => ({
      fileName: prev?.fileName,
      extractedCount: sorted.length,
      hasMacColumn: prev?.hasMacColumn || sorted.some(e => Boolean(e.macAddress)),
      discardedColumns: rawCsvDetection?.discardedColumns || prev?.discardedColumns || 0,
      skippedRows: rawCsvDetection?.skippedInvalidRows || prev?.skippedRows || 0
    }));
  };

  // Perform bulk import
  const handleExecuteImport = async () => {
    if (validEntriesToImport.length === 0) return;

    setIsImporting(true);
    setImportError(null);
    try {
      const payload = validEntriesToImport.map(entry => ({
        ipAddress: entry.ipAddress,
        name: entry.name,
        hostname: `host-${entry.ipAddress.replace(/[^a-zA-Z0-9]/g, '-')}`,
        ...(entry.macAddress ? { macAddress: entry.macAddress } : {}),
        type: entry.type,
        vendor: entry.vendor,
        location: entry.location,
        rackPosition: defaultRack,
        snmpVersion: defaultSnmpVersion,
        ...(entry.hostedIn ? { hostedIn: entry.hostedIn } : {})
      }));

      const res = await addRealDevicesBulk({
        devices: payload,
        defaultType,
        defaultVendor,
        defaultLocation,
        defaultRack,
        defaultSnmpVersion
      });

      if (!res.success) {
        setImportError(res.error || 'Error al guardar los dispositivos en el servidor.');
        return;
      }

      setImportResult({
        success: res.success,
        count: res.count,
        skipped: res.skipped || [],
        devices: res.devices || []
      });
    } catch (err: any) {
      console.error('Bulk import error:', err);
      setImportError(err?.message || 'Error inesperado al importar el lote.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleReset = () => {
    setRawText('');
    setCsvExtractionInfo(null);
    setDetectedHostedGroup(undefined);
    setImportError(null);
    setImportResult(null);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#141414]/60 backdrop-blur-[2px] overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-[#FFFFFF] border border-[#141414] rounded-sm p-4 sm:p-6 shadow-2xl space-y-4 my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start sm:items-center justify-between gap-2 border-b border-[#141414]/20 pb-3 shrink-0">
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
                <div key={dev.id} className="flex items-center justify-between gap-2 px-2 py-1 bg-[#F9F9F8] rounded-xs border border-[#141414]/10">
                  <div className="flex items-center space-x-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${dev.status === 'online' ? 'bg-[#0A5C28]' : 'bg-[#9B1C1C]'}`} />
                    <span className="font-bold text-[#141414] truncate">{dev.name}</span>
                    <span className="text-[#555555] shrink-0">({dev.ipAddress})</span>
                  </div>
                  <div className="flex items-center space-x-2 shrink-0">
                    <span className="text-[10px] px-1.5 py-0.5 bg-[#EAE9E5] text-[#141414] rounded-xs">
                      {dev.hostedIn || 'Desconocido'}
                    </span>
                    <span className="text-[10px] text-[#555555] uppercase">{dev.type}</span>
                  </div>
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
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-serif text-[#555555]">Plantillas:</span>
                <button
                  type="button"
                  onClick={() => handleLoadExample('cnmaestro')}
                  className="px-2 py-0.5 bg-[#F0EFEA] hover:bg-[#141414] hover:text-[#FFFFFF] text-[#141414] border border-[#141414]/30 rounded-xs text-[10px] font-serif transition-colors cursor-pointer"
                >
                  CSV cnMaestro (IP + Nombre)
                </button>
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

              {/* Upload file & Sort buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.csv,text/csv,text/plain"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1 bg-[#FFFFFF] hover:bg-[#F0EFEA] text-[#141414] border border-[#141414]/40 rounded-xs text-[11px] font-serif flex items-center space-x-1 transition-colors cursor-pointer"
                  title="Cargar archivo .csv (ej. cnMaestro) o .txt para extraer y ordenar IP + Nombre automáticamente"
                >
                  <UploadCloud className="w-3.5 h-3.5 text-[#555555]" />
                  <span>Subir Archivo (.txt / .csv)</span>
                </button>
                {parsedEntries.length > 1 && (
                  <button
                    type="button"
                    onClick={handleSortCurrentEntriesByIp}
                    className="px-2 py-1 bg-[#FFFFFF] hover:bg-[#F0EFEA] text-[#141414] border border-[#141414]/40 rounded-xs text-[11px] font-serif flex items-center space-x-1 transition-colors cursor-pointer"
                    title="Extraer IP + Nombre y ordenar ascendentemente por dirección IP"
                  >
                    <RefreshCw className="w-3 h-3 text-[#555555]" />
                    <span>Ordenar por IP</span>
                  </button>
                )}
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

            {/* Automatic CSV Extraction & Group Assignment Banner */}
            {(csvExtractionInfo || rawCsvDetection || detectedHostedGroup) && (
              <div className="p-2.5 bg-[#E2F7E8] border border-[#0A5C28]/40 rounded-xs text-[11px] font-serif text-[#0A5C28] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start sm:items-center space-x-2">
                  <Sparkles className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                  <div className="space-y-0.5">
                    <div>
                      {csvExtractionInfo?.fileName ? (
                        <>Archivo <strong>{csvExtractionInfo.fileName}</strong> procesado: </>
                      ) : (
                        <>Formato CSV estructurado detectado: </>
                      )}
                      {(csvExtractionInfo?.extractedCount || rawCsvDetection?.pairs.length || 0) > 0 ? (
                        <>
                          se extrajeron y ordenaron por IP <strong>{csvExtractionInfo?.extractedCount || rawCsvDetection?.pairs.length}</strong> registros (<em>{(csvExtractionInfo?.hasMacColumn || rawCsvDetection?.hasMacColumn) ? 'IP + Nombre + MAC' : 'IP + Nombre'}</em>)
                          {(csvExtractionInfo?.discardedColumns ?? rawCsvDetection?.discardedColumns ?? 0) > 0 && (
                            <>, descartando <strong>{csvExtractionInfo?.discardedColumns ?? rawCsvDetection?.discardedColumns}</strong> columnas innecesarias</>
                          )}
                          {(csvExtractionInfo?.skippedRows ?? rawCsvDetection?.skippedInvalidRows ?? 0) > 0 && (
                            <> ({csvExtractionInfo?.skippedRows ?? rawCsvDetection?.skippedInvalidRows} filas sin IP válida omitidas)</>
                          )}.
                        </>
                      ) : (
                        <>archivo cargado correctamente ({parsedEntries.length} líneas detectadas).</>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[#0A5C28]/90">Alojado en (Grupo asignado):</span>
                      <span className="px-1.5 py-0.5 bg-[#FFFFFF] text-[#141414] border border-[#0A5C28]/40 rounded-xs font-mono font-bold text-[10px]">
                        {detectedHostedGroup || 'Desconocido'}
                      </span>
                    </div>
                  </div>
                </div>
                {rawCsvDetection && (
                  <button
                    type="button"
                    onClick={handleSortCurrentEntriesByIp}
                    className="px-2 py-0.5 bg-[#FFFFFF] text-[#0A5C28] border border-[#0A5C28]/50 rounded-xs text-[10px] font-bold hover:bg-[#0A5C28] hover:text-[#FFFFFF] transition-colors cursor-pointer"
                  >
                    {rawCsvDetection.hasMacColumn ? 'Limpiar texto a IP, Nombre, MAC' : 'Limpiar texto a IP, Nombre'}
                  </button>
                )}
              </div>
            )}

            {/* Textarea for IP input */}
            <div className="space-y-1">
              <label htmlFor="bulk-ip-textarea" className="block text-xs font-serif font-bold text-[#141414] flex flex-wrap items-center justify-between gap-1">
                <span>Lista de Direcciones IP / Nombres de Host</span>
                <span className="text-[10px] font-mono font-normal text-[#555555]">
                  Admite CSV exportados (cnMaestro u otros), &quot;IP, Nombre&quot; o IPs sueltas
                </span>
              </label>
              <textarea
                id="bulk-ip-textarea"
                rows={5}
                value={rawText}
                onChange={(e) => {
                  const val = e.target.value;
                  setRawText(val);
                  if (!val.trim()) {
                    setCsvExtractionInfo(null);
                    setDetectedHostedGroup(undefined);
                  }
                }}
                placeholder={`Sube un archivo .csv (ej. exportación cnMaestro) o pega aquí tus líneas.\nEl sistema extraerá automáticamente IP y Nombre ordenados por IP.\n\nEjemplos válidos:\n10.100.78.13, Torre10-1\n10.100.78.14, PTP-FliaFurlam\n192.168.1.33, AP-r190-Municipalidad`}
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
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-serif">
                  <span className="font-bold text-[#141414]">
                    Previsualización del Lote ({parsedEntries.length} equipos analizados)
                  </span>
                  <span className="text-[11px] text-[#555555]">
                    Se darán de alta automáticamente en el motor y archivo de datos
                  </span>
                </div>

                <div className="border border-[#141414]/20 rounded-xs max-h-44 overflow-auto bg-[#FFFFFF]">
                  <table className="w-full min-w-[760px] text-left text-xs border-collapse">
                    <thead className="bg-[#EAE9E5] text-[#141414] font-serif font-bold text-[11px] sticky top-0 border-b border-[#141414]/20">
                      <tr>
                        <th className="p-1.5 pl-2.5">Estado</th>
                        <th className="p-1.5">Dirección IP / Host</th>
                        <th className="p-1.5">Nombre Asignado</th>
                        <th className="p-1.5">MAC</th>
                        <th className="p-1.5">Alojado en</th>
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
                          <td className="p-1.5 font-mono text-[10px] text-[#141414] whitespace-nowrap">
                            {entry.macAddress || '—'}
                          </td>
                          <td className="p-1.5 font-mono text-[10px] text-[#141414] whitespace-nowrap">
                            {entry.hostedIn || 'Desconocido'}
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

        {/* Import Error Banner */}
        {!importResult && importError && (
          <div className="p-2.5 bg-[#FDE8E8] border border-[#9B1C1C]/40 rounded-xs text-xs text-[#9B1C1C] flex items-center space-x-2 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="font-serif">{importError}</span>
          </div>
        )}

        {/* Footer Actions */}
        {!importResult && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#141414]/20 shrink-0">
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
