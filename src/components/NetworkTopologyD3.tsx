import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import * as d3 from 'd3';
import {
  Network,
  Server,
  PhoneCall,
  Printer,
  BatteryCharging,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Layers,
  GitFork,
  Search,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Activity,
  Sliders,
  Sparkles,
  Info,
  Radio,
  Share2,
  ExternalLink
} from 'lucide-react';
import { useNetwork } from '../context/NetworkContext';
import { NetworkDevice, DeviceType, DeviceStatus } from '../types';

export interface TopologyNode extends d3.SimulationNodeDatum {
  id: string;
  name: string;
  hostname: string;
  ip: string;
  type: DeviceType | 'gateway' | 'vlan_hub';
  rawType: DeviceType;
  status: DeviceStatus;
  latency: number;
  packetLoss: number;
  layer: number; // 0 = WAN/Gateway, 1 = Core Switch, 2 = Subnet/VLAN Hub, 3 = End Device
  layerName: string;
  vlan?: number;
  vendor?: string;
  model?: string;
  location?: string;
  uptimeDays?: number;
  device?: NetworkDevice;
  trafficRx?: number;
  trafficTx?: number;
  radius: number;
}

export interface TopologyLink extends d3.SimulationLinkDatum<TopologyNode> {
  id: string;
  source: string | TopologyNode;
  target: string | TopologyNode;
  speed: string;
  vlan?: number;
  status: 'up' | 'warning' | 'down';
  trafficMbps: number;
}

const NetworkTopologyD3Component: React.FC = () => {
  const { devices, setSelectedDevice, theme, activeAlerts, setActiveTab } = useNetwork();

  const svgRef = useRef<SVGSVGElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const simulationRef = useRef<d3.Simulation<TopologyNode, TopologyLink> | null>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const nodeElementsRef = useRef<d3.Selection<SVGGElement, TopologyNode, SVGGElement, unknown> | null>(null);
  const linkLinesRef = useRef<d3.Selection<SVGLineElement, TopologyLink, SVGGElement, unknown> | null>(null);
  const packetGroupRef = useRef<d3.Selection<SVGGElement, unknown, null, undefined> | null>(null);
  const simLinksRef = useRef<TopologyLink[]>([]);
  const simNodesRef = useRef<TopologyNode[]>([]);
  const initialHierarchicalPosRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const setSelectedDeviceRef = useRef(setSelectedDevice);
  setSelectedDeviceRef.current = setSelectedDevice;

  // Layout & Display Controls
  const [layoutMode, setLayoutMode] = useState<'hierarchical' | 'force'>('hierarchical');
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [showTrafficFlow, setShowTrafficFlow] = useState<boolean>(true);
  const [filterStatus, setFilterStatus] = useState<DeviceStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [hoveredNode, setHoveredNode] = useState<TopologyNode | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [canvasWidth, setCanvasWidth] = useState<number>(900);
  const canvasHeight = isExpanded
    ? Math.max(460, Math.floor(window.innerHeight * 0.78))
    : canvasWidth < 640
    ? 380
    : canvasWidth < 1024
    ? 440
    : 500;
  const dimensions = useMemo(() => ({ width: canvasWidth, height: canvasHeight }), [canvasWidth, canvasHeight]);

  // Theme-aware color palette
  const themeColors = useMemo(() => {
    const isDark = theme === 'cyber' || theme === 'terminal';
    return {
      bg: isDark ? '#0F172A' : '#FFFFFF',
      border: isDark ? '#334155' : '#141414',
      cardBg: isDark ? '#1E293B' : '#F6F5F2',
      textPrimary: isDark ? '#F8FAFC' : '#141414',
      textSecondary: isDark ? '#94A3B8' : '#555555',
      linkStroke: isDark ? '#334155' : '#D1D0CB',
      linkActive: isDark ? '#38BDF8' : '#141414',
      online: isDark ? '#10B981' : '#0A5C28',
      warning: isDark ? '#F59E0B' : '#B45309',
      critical: isDark ? '#EF4444' : '#9B1C1C',
      gatewayNode: isDark ? '#0284C7' : '#141414',
      switchNode: isDark ? '#2563EB' : '#141414',
      packetColor: isDark ? '#38BDF8' : '#0A5C28',
    };
  }, [theme]);

  // Measure only stage width to avoid height ResizeObserver feedback loops
  useEffect(() => {
    const target = stageRef.current;
    if (!target) return;
    const initialW = Math.floor(target.getBoundingClientRect().width);
    if (initialW > 0) {
      setCanvasWidth(prev => (Math.abs(prev - initialW) >= 4 ? initialW : prev));
    }
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextW = Math.floor(entry.contentRect.width);
        if (nextW > 0) {
          setCanvasWidth(prev => (Math.abs(prev - nextW) >= 4 ? nextW : prev));
        }
      }
    });

    observer.observe(target);
    return () => observer.disconnect();
  }, [isExpanded]);

  // Topology structural signature: only changes if nodes/status/type change (avoids rebuilding graph on latency jitter)
  const topologySignature = useMemo(() => {
    return devices.map(d => `${d.id}:${d.type}:${d.status}:${d.name}`).join('|');
  }, [devices]);

  // Build Topology Graph Structure (Nodes & Links)
  const { nodes, links } = useMemo(() => {
    const nodeList: TopologyNode[] = [];
    const linkList: TopologyLink[] = [];

    // Find or identify Gateway / Edge Router
    const edgeDevice = devices.find(d => 
      d.name.includes('EDGE') || 
      d.name.includes('RT') || 
      d.model.toLowerCase().includes('gateway') || 
      d.model.toLowerCase().includes('router')
    );

    // Find Core Switch
    const coreSwitch = devices.find(d => 
      (d.type === 'switch_router' && d.id !== edgeDevice?.id) ||
      d.name.includes('CORE') || 
      d.name.includes('SW-CORE')
    ) || edgeDevice;

    // 1. Process all physical network devices
    devices.forEach((dev) => {
      let layer = 3;
      let layerName = 'Dispositivo Terminal';
      let radius = 22;

      const isGateway = dev.id === edgeDevice?.id;
      const isCore = dev.id === coreSwitch?.id && !isGateway;

      if (isGateway) {
        layer = 0;
        layerName = 'Capa WAN / Borde BGP';
        radius = 28;
      } else if (isCore) {
        layer = 1;
        layerName = 'Capa Conmutación Core L3';
        radius = 26;
      } else if (dev.type === 'switch_router') {
        layer = 1;
        layerName = 'Conmutador de Distribución';
        radius = 24;
      } else {
        layer = 3;
        layerName = dev.type === 'server_pc' ? 'Servidor de Producción'
          : dev.type === 'ip_phone' ? 'Telefonía VoIP'
          : dev.type === 'printer' ? 'Impresora de Red'
          : dev.type === 'onu' ? 'ONU (Fibra Óptica)'
          : 'Sistema UPS Crítico';
        radius = 20;
      }

      // Infer VLAN from IP subnet
      let vlan = 1;
      if (dev.ipAddress.includes('.10.')) vlan = 10;
      else if (dev.ipAddress.includes('.20.')) vlan = 20;
      else if (dev.ipAddress.includes('.30.')) vlan = 30;
      else if (dev.ipAddress.includes('.40.')) vlan = 40;
      else if (dev.ipAddress.includes('.50.')) vlan = 50;

      nodeList.push({
        id: dev.id,
        name: dev.name,
        hostname: dev.hostname,
        ip: dev.ipAddress,
        type: isGateway ? 'gateway' : dev.type,
        rawType: dev.type,
        status: dev.status,
        latency: dev.ping?.currentLatencyMs ?? 0,
        packetLoss: dev.ping?.packetLossPercent ?? 0,
        layer,
        layerName,
        vlan,
        vendor: dev.vendor,
        model: dev.model,
        location: dev.location,
        uptimeDays: dev.uptimeDays,
        device: dev,
        trafficRx: dev.switchMetrics?.totalRxMbps,
        trafficTx: dev.switchMetrics?.totalTxMbps,
        radius
      });
    });

    // 2. Synthesize intermediate Subnet/VLAN Distribution Hubs for hierarchy clarity
    const vlanHubs: { vlan: number; name: string; ipRange: string; color: string }[] = [
      { vlan: 20, name: 'VLAN 20 • Datacenter Servers', ipRange: '192.168.20.0/24', color: '#2563EB' },
      { vlan: 30, name: 'VLAN 30 • VoIP Telephony', ipRange: '192.168.30.0/24', color: '#7C3AED' },
      { vlan: 40, name: 'VLAN 40 • Office Peripherals', ipRange: '192.168.40.0/24', color: '#D97706' },
      { vlan: 50, name: 'VLAN 50 • Critical Power / UPS', ipRange: '192.168.50.0/24', color: '#059669' },
    ];

    // Check if there are discovered devices from other subnets (e.g. 192.168.1.0/24)
    const otherSubnets = new Set<string>();
    devices.forEach(d => {
      const parts = d.ipAddress.split('.');
      if (parts.length === 4) {
        const thirdOctet = parseInt(parts[2], 10);
        if (![10, 20, 30, 40, 50].includes(thirdOctet)) {
          otherSubnets.add(`${parts[0]}.${parts[1]}.${parts[2]}.0/24`);
        }
      }
    });

    Array.from(otherSubnets).forEach((subnet, idx) => {
      vlanHubs.push({
        vlan: 100 + idx,
        name: `Subred Detectada • ${subnet}`,
        ipRange: subnet,
        color: '#0D9488'
      });
    });

    vlanHubs.forEach(hub => {
      nodeList.push({
        id: `hub-vlan-${hub.vlan}`,
        name: hub.name,
        hostname: hub.ipRange,
        ip: hub.ipRange,
        type: 'vlan_hub',
        rawType: 'switch_router',
        status: 'online',
        latency: 0.5,
        packetLoss: 0,
        layer: 2,
        layerName: `Segmento L2/L3 (VLAN ${hub.vlan})`,
        vlan: hub.vlan,
        radius: 18
      });
    });

    // 3. Build Hierarchy Links
    // Link Gateway to Core Switch
    if (edgeDevice && coreSwitch && edgeDevice.id !== coreSwitch.id) {
      linkList.push({
        id: `link-${edgeDevice.id}-${coreSwitch.id}`,
        source: edgeDevice.id,
        target: coreSwitch.id,
        speed: '10G Trunk Uplink',
        status: 'up',
        trafficMbps: 1640
      });
    }

    // Link Core Switch to each VLAN Distribution Hub
    const primarySwitchId = coreSwitch ? coreSwitch.id : (edgeDevice ? edgeDevice.id : nodeList[0]?.id);
    if (primarySwitchId) {
      vlanHubs.forEach(hub => {
        linkList.push({
          id: `link-${primarySwitchId}-hub-${hub.vlan}`,
          source: primarySwitchId,
          target: `hub-vlan-${hub.vlan}`,
          speed: '10G Inter-VLAN',
          vlan: hub.vlan,
          status: 'up',
          trafficMbps: 450 + (hub.vlan * 8)
        });
      });
    }

    // Link each End Device to its corresponding VLAN Hub (or switch directly)
    nodeList.filter(n => n.layer === 3).forEach(endNode => {
      let targetHubId = `hub-vlan-${endNode.vlan}`;
      // Fallback if hub doesn't exist
      if (!nodeList.some(n => n.id === targetHubId)) {
        targetHubId = primarySwitchId;
      }

      linkList.push({
        id: `link-${targetHubId}-${endNode.id}`,
        source: targetHubId,
        target: endNode.id,
        speed: endNode.rawType === 'server_pc' ? '10G Fiber' : endNode.rawType === 'ip_phone' ? '100M PoE' : '1G Access',
        vlan: endNode.vlan,
        status: endNode.status === 'offline' ? 'down' : endNode.status === 'critical' ? 'warning' : 'up',
        trafficMbps: endNode.trafficRx || Math.round(15 + (endNode.latency * 4))
      });
    });

    return { nodes: nodeList, links: linkList };
  }, [topologySignature]);

  // Filtered nodes based on status and search query
  const filteredNodeIds = useMemo(() => {
    const ids = new Set<string>();
    nodes.forEach(n => {
      let matchesStatus = true;
      if (filterStatus === 'warning') matchesStatus = n.status === 'warning';
      else if (filterStatus === 'critical') matchesStatus = n.status === 'critical' || n.status === 'offline';
      else if (filterStatus === 'online') matchesStatus = n.status === 'online';

      let matchesSearch = true;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        matchesSearch = n.name.toLowerCase().includes(q) ||
          n.ip.toLowerCase().includes(q) ||
          n.hostname.toLowerCase().includes(q) ||
          (n.vendor && n.vendor.toLowerCase().includes(q)) || false;
      }

      if (matchesStatus && matchesSearch) {
        ids.add(n.id);
      }
    });

    // Always preserve gateway and hubs if children match search
    if (searchQuery.trim()) {
      nodes.filter(n => n.layer <= 2).forEach(n => ids.add(n.id));
    }

    return ids;
  }, [nodes, filterStatus, searchQuery]);

  const filteredNodeIdsRef = useRef<Set<string>>(filteredNodeIds);
  filteredNodeIdsRef.current = filteredNodeIds;

  // Main D3 Rendering & Physics Simulation Loop (does NOT re-run on filter/traffic toggles)
  useEffect(() => {
    if (!svgRef.current || dimensions.width === 0 || dimensions.height === 0) return;

    const width = dimensions.width;
    const height = dimensions.height;
    const svg = d3.select(svgRef.current);

    svg.selectAll('*').remove();

    // Create main zoomable group
    const g = svg.append('g').attr('class', 'zoom-root');

    // Attach Zoom Behavior
    const zoomBehavior = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.3, 3.5])
      .on('zoom', (event) => {
        g.attr('transform', event.transform);
      });

    svg.call(zoomBehavior);
    zoomBehaviorRef.current = zoomBehavior;

    // Clone data for D3 mutation safety
    const simNodes: TopologyNode[] = nodes.map(d => ({ ...d }));
    const simLinks: TopologyLink[] = links.map(d => ({ ...d }));
    simNodesRef.current = simNodes;
    simLinksRef.current = simLinks;

    const initialPosMap = new Map<string, { x: number; y: number }>();

    // Define Layout Coordinates
    if (layoutMode === 'hierarchical') {
      const yScale = height / 500;
      const layerY: Record<number, number> = {
        0: Math.round(62 * yScale),
        1: Math.round(160 * yScale),
        2: Math.round(274 * yScale),
        3: Math.min(height - 90, Math.round(395 * yScale))
      };

      const layerGroups: Record<number, TopologyNode[]> = { 0: [], 1: [], 2: [], 3: [] };
      simNodes.forEach(n => {
        if (layerGroups[n.layer]) {
          layerGroups[n.layer].push(n);
        }
      });

      const padX = width < 520 ? 52 : 110;

      Object.entries(layerGroups).forEach(([layerKey, groupNodes]) => {
        const l = parseInt(layerKey, 10);
        const count = groupNodes.length;

        if (l === 3 && count > (width < 640 ? 4 : 10)) {
          // Distribute end devices cleanly across rows so they never collide or jitter
          const minColStep = width < 640 ? 78 : 88;
          const maxCols = Math.max(width < 640 ? 3 : 6, Math.floor((width - padX) / minColStep));
          const rows = Math.ceil(count / maxCols);
          const rowGap = rows > 2 ? Math.max(36, Math.round(42 * yScale)) : Math.max(44, Math.round(54 * yScale));

          groupNodes.forEach((node, idx) => {
            const row = Math.floor(idx / maxCols);
            const col = idx % maxCols;
            const itemsInRow = row === rows - 1 ? count - row * maxCols : maxCols;
            const span = Math.min(width - padX, Math.max(1, itemsInRow - 1) * (width < 640 ? 78 : 95));
            const startX = (width - span) / 2;
            const step = itemsInRow > 1 ? span / (itemsInRow - 1) : 0;

            node.x = itemsInRow === 1 ? width / 2 : startX + col * step;
            node.y = (layerY[3] - 10) + row * rowGap;
            node.fx = node.x;
            node.fy = node.y;
            initialPosMap.set(node.id, { x: node.x, y: node.y });
          });
        } else {
          const totalSpan = Math.min(width - padX, Math.max(1, count - 1) * (width < 640 ? 90 : 140));
          const startX = (width - totalSpan) / 2;
          const step = count > 1 ? totalSpan / (count - 1) : 0;

          groupNodes.forEach((node, idx) => {
            node.y = layerY[l] || Math.round(250 * yScale);
            node.x = count === 1 ? width / 2 : startX + idx * step;
            node.fx = node.x;
            node.fy = node.y;
            initialPosMap.set(node.id, { x: node.x, y: node.y });
          });
        }
      });
    } else {
      // Seed force nodes in a calm circle around center to prevent chaotic startup explosions
      const cx = width / 2;
      const cy = height / 2;
      simNodes.forEach((node, idx) => {
        const angle = (idx / Math.max(1, simNodes.length)) * Math.PI * 2;
        const r = node.layer === 0 ? 15 : node.layer === 1 ? 75 : node.layer === 2 ? 140 : 210;
        node.x = cx + Math.cos(angle) * r;
        node.y = cy + Math.sin(angle) * r;
      });
    }

    initialHierarchicalPosRef.current = initialPosMap;

    // Initialize D3 Force Simulation
    const simulation = d3.forceSimulation<TopologyNode, TopologyLink>(simNodes)
      .force('link', d3.forceLink<TopologyNode, TopologyLink>(simLinks)
        .id(d => d.id)
        .distance(d => {
          const s = typeof d.source === 'object' ? (d.source as TopologyNode) : null;
          const t = typeof d.target === 'object' ? (d.target as TopologyNode) : null;
          if (s?.layer === 0 && t?.layer === 1) return 90;
          if (s?.layer === 1 && t?.layer === 2) return 110;
          return 90;
        })
        .strength(layoutMode === 'hierarchical' ? 0 : 0.7)
      )
      .force('charge', layoutMode === 'hierarchical' ? null : d3.forceManyBody().strength(-360))
      .force('collide', layoutMode === 'hierarchical' ? null : d3.forceCollide().radius(d => (d as TopologyNode).radius + 22).iterations(2))
      .force('center', layoutMode === 'force' ? d3.forceCenter(width / 2, height / 2) : null)
      .alphaDecay(0.05)
      .velocityDecay(0.55)
      .alphaMin(0.008);

    // Pre-settle force layout synchronously so it renders calmly with zero erratic jumping
    if (layoutMode === 'force') {
      simulation.stop();
      for (let i = 0; i < 140; i++) {
        simulation.tick();
      }
      simulation.alpha(0.05).restart();
    } else {
      // Hierarchical positions are fixed until user drags a node
      simulation.tick(1);
      simulation.stop();
    }

    simulationRef.current = simulation;

    // Define Defs (Arrowheads, Gradients, Filters, Patterns)
    const defs = svg.append('defs');

    // Subtle background grid pattern
    const pattern = defs.append('pattern')
      .attr('id', 'topo-grid')
      .attr('width', 24)
      .attr('height', 24)
      .attr('patternUnits', 'userSpaceOnUse');

    pattern.append('circle')
      .attr('cx', 12)
      .attr('cy', 12)
      .attr('r', 1)
      .attr('fill', theme === 'cyber' || theme === 'terminal' ? '#334155' : '#D1D0CB')
      .attr('opacity', 0.6);

    // Background rect with grid
    g.append('rect')
      .attr('width', width * 3)
      .attr('height', height * 3)
      .attr('x', -width)
      .attr('y', -height)
      .attr('fill', 'url(#topo-grid)')
      .attr('pointer-events', 'none');

    // Render Hierarchical Layer Bands in background
    if (layoutMode === 'hierarchical') {
      const yScale = height / 500;
      const bands = [
        { label: 'CAPA 1: WAN & BORDE (INTERNET)', y: Math.round(35 * yScale), h: Math.round(55 * yScale), color: '#EAE9E5' },
        { label: 'CAPA 2: CONMUTACIÓN CORE L3', y: Math.round(130 * yScale), h: Math.round(60 * yScale), color: '#F1F0EC' },
        { label: 'CAPA 3: SEGMENTACIÓN & VLANS', y: Math.round(245 * yScale), h: Math.round(65 * yScale), color: '#EAE9E5' },
        { label: 'CAPA 4: DISPOSITIVOS TERMINALES & HOSTS', y: Math.round(350 * yScale), h: Math.max(Math.round(120 * yScale), height - Math.round(365 * yScale)), color: '#F6F5F2' }
      ];

      const bandGroup = g.append('g').attr('class', 'layer-bands').attr('opacity', 0.5);

      bands.forEach(b => {
        bandGroup.append('rect')
          .attr('x', 20)
          .attr('y', b.y)
          .attr('width', width - 40)
          .attr('height', b.h)
          .attr('rx', 4)
          .attr('fill', theme === 'cyber' || theme === 'terminal' ? '#1E293B' : b.color)
          .attr('stroke', themeColors.border)
          .attr('stroke-width', 0.5)
          .attr('stroke-dasharray', '3,3');

        bandGroup.append('text')
          .attr('x', 30)
          .attr('y', b.y + 16)
          .attr('fill', themeColors.textSecondary)
          .attr('font-size', '9px')
          .attr('font-family', 'Courier Prime, monospace')
          .attr('font-weight', 'bold')
          .attr('letter-spacing', '0.05em')
          .text(b.label);
      });
    }

    // Render Links Group
    const linkGroup = g.append('g').attr('class', 'links');
    const linkLines = linkGroup.selectAll<SVGLineElement, TopologyLink>('line')
      .data(simLinks)
      .enter()
      .append('line')
      .attr('stroke', d => {
        if (d.status === 'down') return themeColors.critical;
        if (d.status === 'warning') return themeColors.warning;
        return themeColors.linkStroke;
      })
      .attr('stroke-width', d => d.speed.includes('10G') ? 2.5 : 1.5)
      .attr('stroke-dasharray', d => d.status === 'down' ? '4,4' : d.speed.includes('Inter-VLAN') ? '5,3' : 'none')
      .attr('opacity', 0.85);

    // Animated Packet Particles Group (managed by dedicated effect)
    const packetGroup = g.append('g').attr('class', 'packets');
    packetGroupRef.current = packetGroup;

    // Render Nodes Group
    const nodeGroup = g.append('g').attr('class', 'nodes');
    const nodeElements = nodeGroup.selectAll<SVGGElement, TopologyNode>('g')
      .data(simNodes)
      .enter()
      .append('g')
      .attr('class', 'node')
      .attr('cursor', 'pointer')
      .call(d3.drag<SVGGElement, TopologyNode>()
        .on('start', (event, d) => {
          if (layoutMode === 'force' && !event.active) {
            simulation.alphaTarget(0.25).restart();
          }
          d.fx = d.x;
          d.fy = d.y;
        })
        .on('drag', (event, d) => {
          d.fx = event.x;
          d.fy = event.y;
          d.x = event.x;
          d.y = event.y;
          if (layoutMode === 'hierarchical') {
            nodeElements.attr('transform', n => `translate(${n.x || 0}, ${n.y || 0})`);
            linkLines
              .attr('x1', l => (l.source as TopologyNode).x || 0)
              .attr('y1', l => (l.source as TopologyNode).y || 0)
              .attr('x2', l => (l.target as TopologyNode).x || 0)
              .attr('y2', l => (l.target as TopologyNode).y || 0);
          }
        })
        .on('end', (event, d) => {
          if (layoutMode === 'force') {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null;
            d.fy = null;
          } else {
            d.fx = d.x;
            d.fy = d.y;
          }
        })
      );

    // Pulsing Outer Rings for Alert / Critical nodes
    nodeElements.each(function (d) {
      const el = d3.select(this);
      const isCritical = d.status === 'critical' || d.status === 'offline';
      const isWarning = d.status === 'warning';

      if (isCritical || isWarning) {
        el.append('circle')
          .attr('r', d.radius + 8)
          .attr('fill', 'none')
          .attr('stroke', isCritical ? themeColors.critical : themeColors.warning)
          .attr('stroke-width', 2)
          .attr('stroke-dasharray', '4,2')
          .attr('opacity', 0.7)
          .append('animateTransform')
          .attr('attributeName', 'transform')
          .attr('type', 'rotate')
          .attr('from', '0')
          .attr('to', '360')
          .attr('dur', '8s')
          .attr('repeatCount', 'indefinite');
      }

      // Base Node Outer Glow Ring
      el.append('circle')
        .attr('r', d.radius + 3)
        .attr('fill', 'none')
        .attr('stroke', () => {
          if (d.type === 'vlan_hub') return theme === 'cyber' ? '#38BDF8' : '#555555';
          if (d.status === 'online') return themeColors.online;
          if (d.status === 'warning') return themeColors.warning;
          return themeColors.critical;
        })
        .attr('stroke-width', d.layer <= 1 ? 2.5 : 1.8)
        .attr('opacity', 0.9);

      // Node Body Circle
      el.append('circle')
        .attr('r', d.radius)
        .attr('fill', () => {
          if (d.type === 'gateway') return themeColors.gatewayNode;
          if (d.type === 'vlan_hub') return theme === 'cyber' ? '#1E293B' : '#EAE9E5';
          if (d.rawType === 'switch_router') return themeColors.switchNode;
          return themeColors.cardBg;
        })
        .attr('stroke', themeColors.border)
        .attr('stroke-width', 1.5);

      // Node Icon / Glyph inside
      const iconGroup = el.append('g')
        .attr('transform', `translate(-8, -8)`);

      const iconColor = (d.type === 'gateway' || d.rawType === 'switch_router')
        ? (theme === 'cyber' || theme === 'terminal' ? '#F8FAFC' : '#FFFFFF')
        : themeColors.textPrimary;

      // Render simplified SVG shapes according to device type
      if (d.type === 'gateway') {
        // Router / Gateway arrows glyph
        iconGroup.append('path')
          .attr('d', 'M3 8h10M8 3l5 5-5 5')
          .attr('stroke', iconColor)
          .attr('stroke-width', 1.8)
          .attr('fill', 'none');
      } else if (d.rawType === 'switch_router' || d.type === 'vlan_hub') {
        // Switch square hub
        iconGroup.append('rect')
          .attr('x', 2)
          .attr('y', 3)
          .attr('width', 12)
          .attr('height', 10)
          .attr('rx', 1.5)
          .attr('fill', 'none')
          .attr('stroke', iconColor)
          .attr('stroke-width', 1.5);
        iconGroup.append('circle').attr('cx', 5).attr('cy', 8).attr('r', 1).attr('fill', iconColor);
        iconGroup.append('circle').attr('cx', 8).attr('cy', 8).attr('r', 1).attr('fill', iconColor);
        iconGroup.append('circle').attr('cx', 11).attr('cy', 8).attr('r', 1).attr('fill', iconColor);
      } else if (d.rawType === 'server_pc') {
        // Server racks icon
        iconGroup.append('rect').attr('x', 2).attr('y', 2).attr('width', 12).attr('height', 4).attr('rx', 1).attr('fill', 'none').attr('stroke', iconColor).attr('stroke-width', 1.2);
        iconGroup.append('rect').attr('x', 2).attr('y', 9).attr('width', 12).attr('height', 4).attr('rx', 1).attr('fill', 'none').attr('stroke', iconColor).attr('stroke-width', 1.2);
        iconGroup.append('circle').attr('cx', 11).attr('cy', 4).attr('r', 0.8).attr('fill', iconColor);
        iconGroup.append('circle').attr('cx', 11).attr('cy', 11).attr('r', 0.8).attr('fill', iconColor);
      } else if (d.rawType === 'ip_phone') {
        // Phone receiver
        iconGroup.append('path')
          .attr('d', 'M4 3a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V3z')
          .attr('fill', 'none')
          .attr('stroke', iconColor)
          .attr('stroke-width', 1.2);
        iconGroup.append('circle').attr('cx', 8).attr('cy', 12).attr('r', 1).attr('fill', iconColor);
      } else if (d.rawType === 'printer') {
        // Printer shape
        iconGroup.append('path')
          .attr('d', 'M4 5V2h8v3M4 11h8v3H4zM2 5h12a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z')
          .attr('fill', 'none')
          .attr('stroke', iconColor)
          .attr('stroke-width', 1.2);
      } else if (d.rawType === 'ups') {
        // Battery power icon
        iconGroup.append('rect').attr('x', 2).attr('y', 4).attr('width', 12).attr('height', 8).attr('rx', 1).attr('fill', 'none').attr('stroke', iconColor).attr('stroke-width', 1.2);
        iconGroup.append('path').attr('d', 'M14 6v4').attr('stroke', iconColor).attr('stroke-width', 1.5);
        iconGroup.append('path').attr('d', 'M6 8h4').attr('stroke', iconColor).attr('stroke-width', 1.5);
      } else if (d.rawType === 'onu') {
        // Optical network unit icon
        iconGroup.append('rect').attr('x', 2).attr('y', 5).attr('width', 12).attr('height', 6).attr('rx', 1).attr('fill', 'none').attr('stroke', iconColor).attr('stroke-width', 1.2);
        iconGroup.append('circle').attr('cx', 5).attr('cy', 8).attr('r', 1).attr('fill', iconColor);
        iconGroup.append('path').attr('d', 'M8 8h4').attr('stroke', iconColor).attr('stroke-width', 1.2);
        iconGroup.append('path').attr('d', 'M11 2l2 3').attr('stroke', iconColor).attr('stroke-width', 1.2);
      }

      // Small Status Dot
      el.append('circle')
        .attr('cx', d.radius * 0.7)
        .attr('cy', -d.radius * 0.7)
        .attr('r', 4.5)
        .attr('fill', () => {
          if (d.status === 'online') return themeColors.online;
          if (d.status === 'warning') return themeColors.warning;
          return themeColors.critical;
        })
        .attr('stroke', themeColors.bg)
        .attr('stroke-width', 1.5);

      // Node Primary Label (Hostname or Name)
      el.append('text')
        .attr('dy', d.radius + 13)
        .attr('text-anchor', 'middle')
        .attr('font-size', d.layer <= 1 ? '11px' : '10px')
        .attr('font-family', 'Courier Prime, monospace')
        .attr('font-weight', 'bold')
        .attr('fill', themeColors.textPrimary)
        .text(d.name.length > 18 ? `${d.name.slice(0, 16)}...` : d.name);

      // Node Secondary Label (IP or Subnet)
      el.append('text')
        .attr('dy', d.radius + 24)
        .attr('text-anchor', 'middle')
        .attr('font-size', '9px')
        .attr('font-family', 'Courier Prime, monospace')
        .attr('fill', themeColors.textSecondary)
        .text(d.ip);
    });

    nodeElementsRef.current = nodeElements;
    linkLinesRef.current = linkLines;

    // Apply initial positions immediately
    linkLines
      .attr('x1', d => (d.source as TopologyNode).x || 0)
      .attr('y1', d => (d.source as TopologyNode).y || 0)
      .attr('x2', d => (d.target as TopologyNode).x || 0)
      .attr('y2', d => (d.target as TopologyNode).y || 0);
    nodeElements.attr('transform', d => `translate(${d.x || 0}, ${d.y || 0})`);

    // Dimming and Opacity based on current search/status filters
    const activeIds = filteredNodeIdsRef.current;
    nodeElements.attr('opacity', d => (activeIds.has(d.id) ? 1 : 0.18));
    linkLines.attr('opacity', d => {
      const sId = typeof d.source === 'object' ? (d.source as TopologyNode).id : (d.source as string);
      const tId = typeof d.target === 'object' ? (d.target as TopologyNode).id : (d.target as string);
      return activeIds.has(sId) && activeIds.has(tId as any) ? 0.85 : 0.1;
    });

    // Node Interaction Handlers
    nodeElements
      .on('mouseenter', (event, d) => {
        setHoveredNode(d);
        const rect = svgRef.current?.getBoundingClientRect();
        if (rect) {
          setTooltipPos({
            x: event.clientX - rect.left,
            y: event.clientY - rect.top
          });
        }

        // Highlight connected links
        linkLines.attr('stroke', (l) => {
          const sId = typeof l.source === 'object' ? (l.source as TopologyNode).id : l.source;
          const tId = typeof l.target === 'object' ? (l.target as TopologyNode).id : l.target;
          if (sId === d.id || tId === d.id) return themeColors.linkActive;
          return themeColors.linkStroke;
        }).attr('stroke-width', (l) => {
          const sId = typeof l.source === 'object' ? (l.source as TopologyNode).id : l.source;
          const tId = typeof l.target === 'object' ? (l.target as TopologyNode).id : l.target;
          return (sId === d.id || tId === d.id) ? 3 : 1.2;
        });
      })
      .on('mousemove', (event) => {
        const rect = svgRef.current?.getBoundingClientRect();
        if (rect) {
          setTooltipPos({
            x: event.clientX - rect.left,
            y: event.clientY - rect.top
          });
        }
      })
      .on('mouseleave', () => {
        setHoveredNode(null);
        setTooltipPos(null);
        linkLines.attr('stroke', l => {
          if (l.status === 'down') return themeColors.critical;
          if (l.status === 'warning') return themeColors.warning;
          return themeColors.linkStroke;
        }).attr('stroke-width', l => l.speed.includes('10G') ? 2.5 : 1.5);
      })
      .on('click', (_, d) => {
        if (d.device) {
          setSelectedDeviceRef.current(d.device);
        }
      });

    // Simulation Tick Update
    simulation.on('tick', () => {
      linkLines
        .attr('x1', d => (d.source as TopologyNode).x || 0)
        .attr('y1', d => (d.source as TopologyNode).y || 0)
        .attr('x2', d => (d.target as TopologyNode).x || 0)
        .attr('y2', d => (d.target as TopologyNode).y || 0);

      nodeElements.attr('transform', d => `translate(${d.x || 0}, ${d.y || 0})`);
    });

    return () => {
      simulation.stop();
      nodeElementsRef.current = null;
      linkLinesRef.current = null;
      packetGroupRef.current = null;
    };
  }, [nodes, links, dimensions, layoutMode, theme, themeColors]);

  // Lightweight Filter Dimming Effect (no SVG rebuild, no simulation restart)
  useEffect(() => {
    if (!nodeElementsRef.current || !linkLinesRef.current) return;
    nodeElementsRef.current.attr('opacity', d => (filteredNodeIds.has(d.id) ? 1 : 0.18));
    linkLinesRef.current.attr('opacity', d => {
      const sId = typeof d.source === 'object' ? (d.source as TopologyNode).id : (d.source as string);
      const tId = typeof d.target === 'object' ? (d.target as TopologyNode).id : (d.target as string);
      return filteredNodeIds.has(sId) && filteredNodeIds.has(tId as any) ? 0.85 : 0.1;
    });
  }, [filteredNodeIds]);

  // Lightweight Traffic Packet Particles Effect (decoupled from physics simulation)
  useEffect(() => {
    const packetGroup = packetGroupRef.current;
    if (!packetGroup) return;

    if (!showTrafficFlow) {
      packetGroup.selectAll('*').remove();
      return;
    }

    let t = 0;
    const packetTimer = d3.timer(() => {
      t = (t + 0.005) % 1;
      const activeIds = filteredNodeIdsRef.current;
      const validLinks = simLinksRef.current.filter(l => {
        if (l.status === 'down') return false;
        const sId = typeof l.source === 'object' ? (l.source as TopologyNode).id : (l.source as string);
        const tId = typeof l.target === 'object' ? (l.target as TopologyNode).id : (l.target as string);
        return activeIds.has(sId) && activeIds.has(tId);
      });

      const packets = packetGroup.selectAll<SVGCircleElement, TopologyLink>('circle')
        .data(validLinks, l => l.id);

      packets.enter()
        .append('circle')
        .attr('r', 2.5)
        .attr('fill', themeColors.packetColor)
        .attr('opacity', 0.85)
        .merge(packets)
        .attr('cx', l => {
          const s = l.source as TopologyNode;
          const target = l.target as TopologyNode;
          return (s.x || 0) + ((target.x || 0) - (s.x || 0)) * t;
        })
        .attr('cy', l => {
          const s = l.source as TopologyNode;
          const target = l.target as TopologyNode;
          return (s.y || 0) + ((target.y || 0) - (s.y || 0)) * t;
        });

      packets.exit().remove();
    });

    return () => {
      packetTimer.stop();
    };
  }, [showTrafficFlow, themeColors, nodes, links, dimensions, layoutMode]);

  // Zoom control callbacks
  const handleZoomIn = () => {
    if (svgRef.current && zoomBehaviorRef.current) {
      d3.select(svgRef.current).transition().duration(250).call(zoomBehaviorRef.current.scaleBy, 1.3);
    }
  };

  const handleZoomOut = () => {
    if (svgRef.current && zoomBehaviorRef.current) {
      d3.select(svgRef.current).transition().duration(250).call(zoomBehaviorRef.current.scaleBy, 0.75);
    }
  };

  const handleResetZoom = () => {
    if (svgRef.current && zoomBehaviorRef.current) {
      d3.select(svgRef.current).transition().duration(350).call(zoomBehaviorRef.current.transform, d3.zoomIdentity);
    }
  };

  const handleReheat = () => {
    if (layoutMode === 'hierarchical') {
      simNodesRef.current.forEach(n => {
        const pos = initialHierarchicalPosRef.current.get(n.id);
        if (pos) {
          n.x = pos.x;
          n.y = pos.y;
          n.fx = pos.x;
          n.fy = pos.y;
        }
      });
      if (nodeElementsRef.current && linkLinesRef.current) {
        nodeElementsRef.current.transition().duration(300).attr('transform', d => `translate(${d.x || 0}, ${d.y || 0})`);
        linkLinesRef.current.transition().duration(300)
          .attr('x1', d => (d.source as TopologyNode).x || 0)
          .attr('y1', d => (d.source as TopologyNode).y || 0)
          .attr('x2', d => (d.target as TopologyNode).x || 0)
          .attr('y2', d => (d.target as TopologyNode).y || 0);
      }
    } else if (simulationRef.current) {
      simulationRef.current.alpha(0.5).restart();
    }
  };

  // Device counts by status
  const onlineCount = nodes.filter(n => n.layer === 3 && n.status === 'online').length;
  const warningCount = nodes.filter(n => n.layer === 3 && n.status === 'warning').length;
  const criticalCount = nodes.filter(n => n.layer === 3 && (n.status === 'critical' || n.status === 'offline')).length;

  return (
    <div
      ref={containerRef}
      className={`bg-[#FFFFFF] border border-[#141414] rounded-sm flex flex-col relative min-w-0 ${
        isExpanded ? 'fixed inset-2 sm:inset-4 z-50 shadow-2xl overflow-hidden' : 'w-full'
      }`}
    >
      {/* Header Bar */}
      <div className="p-3 border-b border-[#141414] bg-[#FFFFFF] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center space-x-2.5 min-w-0">
          <div className="p-1.5 bg-[#141414] text-[#FFFFFF] rounded-sm shrink-0">
            <GitFork className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-serif font-bold text-[#141414]">
                Topología Dinámica de Red (D3.js)
              </h3>
              <span className="text-[10px] font-mono px-2 py-0.2 bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28] rounded-xs font-bold">
                EN VIVO
              </span>
            </div>
            <p className="text-xs text-[#555555] font-serif">
              Visualización jerárquica de conmutadores Core, routers de borde, distribución VLAN y hosts descubiertos
            </p>
          </div>
        </div>

        {/* Toolbar & Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Search */}
          <div className="relative w-full sm:w-auto">
            <Search className="w-3.5 h-3.5 absolute left-2 top-2 text-[#555555]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar host, IP, vendor..."
              className="pl-7 pr-2 py-1 text-xs font-mono bg-[#FFFFFF] border border-[#141414] rounded-sm focus:outline-none w-full sm:w-44"
            />
          </div>

          {/* Layout Mode Toggle */}
          <div className="inline-flex rounded-sm border border-[#141414] overflow-hidden">
            <button
              id="topo-layout-hierarchical"
              onClick={() => setLayoutMode('hierarchical')}
              className={`px-2.5 py-1 text-xs font-serif flex items-center space-x-1 transition-colors ${
                layoutMode === 'hierarchical'
                  ? 'bg-[#141414] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] text-[#141414] hover:bg-[#EAE9E5]'
              }`}
              title="Disposición jerárquica por capas (WAN → Core → VLANs → Terminales)"
            >
              <Layers className="w-3 h-3" />
              <span>Jerárquico</span>
            </button>
            <button
              id="topo-layout-force"
              onClick={() => setLayoutMode('force')}
              className={`px-2.5 py-1 text-xs font-serif flex items-center space-x-1 border-l border-[#141414] transition-colors ${
                layoutMode === 'force'
                  ? 'bg-[#141414] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] text-[#141414] hover:bg-[#EAE9E5]'
              }`}
              title="Disposición por física libre con resortes D3"
            >
              <Share2 className="w-3 h-3" />
              <span>Fuerza Libre</span>
            </button>
          </div>

          {/* Status Filter */}
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as any)}
            className="text-xs font-serif bg-[#FFFFFF] border border-[#141414] rounded-sm px-2 py-1 focus:outline-none"
          >
            <option value="all">Todos los Estados</option>
            <option value="online">Solo Normal ({onlineCount})</option>
            <option value="warning">Con Avisos ({warningCount})</option>
            <option value="critical">Críticos / Caídos ({criticalCount})</option>
          </select>

          {/* Traffic Flow Toggle */}
          <button
            id="topo-traffic-toggle"
            onClick={() => setShowTrafficFlow(!showTrafficFlow)}
            className={`p-1.5 border border-[#141414] rounded-sm text-xs transition-colors ${
              showTrafficFlow ? 'bg-[#141414] text-[#FFFFFF]' : 'bg-[#FFFFFF] text-[#141414] hover:bg-[#EAE9E5]'
            }`}
            title="Activar/Desactivar animación de paquetes de tráfico"
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>

          {/* Zoom Controls */}
          <div className="inline-flex rounded-sm border border-[#141414] overflow-hidden bg-[#FFFFFF]">
            <button
              id="topo-zoom-in"
              onClick={handleZoomIn}
              className="p-1.5 hover:bg-[#EAE9E5] text-[#141414] transition-colors"
              title="Acercar (+)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              id="topo-zoom-out"
              onClick={handleZoomOut}
              className="p-1.5 hover:bg-[#EAE9E5] text-[#141414] border-l border-[#141414] transition-colors"
              title="Alejar (-)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              id="topo-zoom-reset"
              onClick={handleResetZoom}
              className="p-1.5 hover:bg-[#EAE9E5] text-[#141414] border-l border-[#141414] transition-colors font-mono text-[11px]"
              title="Restablecer Vista (1:1)"
            >
              1:1
            </button>
            <button
              id="topo-reheat"
              onClick={handleReheat}
              className="p-1.5 hover:bg-[#EAE9E5] text-[#141414] border-l border-[#141414] transition-colors"
              title="Re-ejecutar física y centrado"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Fullscreen Expand Toggle */}
          <button
            id="topo-expand-toggle"
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-1.5 border border-[#141414] rounded-sm text-[#141414] hover:bg-[#EAE9E5] transition-colors"
            title={isExpanded ? 'Salir de pantalla completa' : 'Expandir topología'}
          >
            {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          {/* Open Dedicated Network Map Tab Button */}
          <button
            onClick={() => setActiveTab('topology')}
            className="px-2.5 py-1.5 bg-[#141414] hover:bg-[#2b2b2b] text-[#FFFFFF] font-serif font-bold text-xs rounded-sm flex items-center space-x-1.5 transition-all cursor-pointer shadow-xs"
            title="Abrir vista completa y avanzada de Mapa de Red"
          >
            <span>Mapa de Red</span>
            <ExternalLink className="w-3 h-3 text-[#38BDF8]" />
          </button>
        </div>
      </div>

      {/* SVG Canvas Stage */}
      <div ref={stageRef} className="relative flex-1 bg-[#FAF9F5] overflow-hidden" style={{ height: `${dimensions.height}px` }}>
        <svg
          ref={svgRef}
          width={dimensions.width}
          height={dimensions.height}
          className="w-full h-full block"
        />

        {/* Floating Legend Badge */}
        <div className="hidden sm:block absolute bottom-2.5 left-2.5 max-w-[calc(100%-1.25rem)] bg-[#FFFFFF]/95 backdrop-blur-xs border border-[#141414] rounded-sm p-2 text-[10px] font-mono text-[#141414] space-y-1 shadow-xs pointer-events-auto">
          <div className="font-serif font-bold text-xs border-b border-[#141414]/20 pb-0.5 mb-1 flex items-center justify-between">
            <span>Jerarquía de Red</span>
            <span className="text-[9px] text-[#555555] font-mono">{nodes.length} nodos</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#141414] border border-[#141414] inline-block"></span>
            <span>Gateway / Router de Borde (Nivel 0)</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#141414] border border-[#141414] inline-block"></span>
            <span>Switch Core L3 / Agregación (Nivel 1)</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#EAE9E5] border border-[#555555] inline-block"></span>
            <span>Subredes / Enlaces VLAN (Nivel 2)</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="w-2 h-2 rounded-full bg-[#0A5C28] inline-block"></span>
            <span>Online</span>
            <span className="w-2 h-2 rounded-full bg-[#B45309] inline-block ml-1"></span>
            <span>Aviso</span>
            <span className="w-2 h-2 rounded-full bg-[#9B1C1C] inline-block ml-1"></span>
            <span>Crítico</span>
          </div>
        </div>

        {/* Interaction Hint Overlay */}
        <div className="absolute top-2.5 right-2.5 bg-[#FFFFFF]/90 border border-[#141414]/30 rounded-sm px-2 py-1 text-[10px] font-mono text-[#555555] pointer-events-none hidden sm:block">
          Arrastra los nodos • Rueda del ratón para Zoom • Clic en nodo para diagnóstico
        </div>

        {/* Hover Tooltip Card */}
        {hoveredNode && tooltipPos && (
          <div
            className="absolute z-30 pointer-events-none bg-[#FFFFFF] border border-[#141414] rounded-sm p-3 shadow-lg text-xs font-mono w-64 max-w-[calc(100%-1rem)]"
            style={{
              left: Math.max(8, Math.min(tooltipPos.x + 15, dimensions.width - 268)),
              top: Math.max(8, Math.min(tooltipPos.y + 15, dimensions.height - 180))
            }}
          >
            <div className="flex items-center justify-between border-b border-[#141414]/15 pb-1.5 mb-1.5">
              <span className="font-serif font-bold text-sm text-[#141414] truncate">
                {hoveredNode.name}
              </span>
              <span
                className={`text-[9px] font-bold px-1.5 py-0.2 rounded-xs uppercase tracking-wider ${
                  hoveredNode.status === 'online'
                    ? 'bg-[#E2F7E8] text-[#0A5C28] border border-[#0A5C28]'
                    : hoveredNode.status === 'warning'
                    ? 'bg-[#FEF5E7] text-[#B45309] border border-[#B45309]'
                    : 'bg-[#FDE8E8] text-[#9B1C1C] border border-[#9B1C1C]'
                }`}
              >
                {hoveredNode.status}
              </span>
            </div>

            <div className="space-y-1 text-[11px] text-[#555555]">
              <div className="flex justify-between">
                <span>Dirección IP:</span>
                <strong className="text-[#141414]">{hoveredNode.ip}</strong>
              </div>
              <div className="flex justify-between">
                <span>Capa Jerárquica:</span>
                <span className="text-[#141414] font-bold">{hoveredNode.layerName}</span>
              </div>
              {hoveredNode.vendor && (
                <div className="flex justify-between">
                  <span>Fabricante:</span>
                  <span className="text-[#141414] truncate max-w-[130px]">{hoveredNode.vendor}</span>
                </div>
              )}
              {hoveredNode.model && (
                <div className="flex justify-between">
                  <span>Modelo:</span>
                  <span className="text-[#141414] truncate max-w-[130px]">{hoveredNode.model}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Latencia RTT:</span>
                <strong className="text-[#141414]">{hoveredNode.latency.toFixed(1)} ms</strong>
              </div>
              {hoveredNode.uptimeDays !== undefined && (
                <div className="flex justify-between">
                  <span>Tiempo en línea:</span>
                  <span className="text-[#141414]">{hoveredNode.uptimeDays.toFixed(1)} días</span>
                </div>
              )}
              {hoveredNode.vlan && (
                <div className="flex justify-between">
                  <span>VLAN Asignada:</span>
                  <span className="text-[#2563EB] font-bold">VLAN {hoveredNode.vlan}</span>
                </div>
              )}
            </div>

            {hoveredNode.device && (
              <div className="mt-2 pt-1.5 border-t border-[#141414]/15 text-[10px] text-[#0A5C28] font-bold text-center">
                Haz clic para abrir Diagnóstico SNMP & Puertos →
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Info Bar */}
      <div className="p-2 bg-[#EAE9E5] border-t border-[#141414] flex flex-col sm:flex-row sm:items-center justify-between text-[11px] font-mono text-[#555555] gap-1.5">
        <div className="flex items-center space-x-3">
          <span>Nodos totales: <strong className="text-[#141414]">{nodes.length}</strong></span>
          <span>•</span>
          <span>Enlaces: <strong className="text-[#141414]">{links.length}</strong></span>
          <span>•</span>
          <span>Modo: <strong className="text-[#141414]">{layoutMode === 'hierarchical' ? 'Jerárquico por Capas' : 'Fuerza Libre'}</strong></span>
        </div>
        <div className="flex items-center space-x-2">
          <span className="text-[#0A5C28] font-bold">{onlineCount} Normal</span>
          <span>•</span>
          <span className="text-[#B45309] font-bold">{warningCount} Aviso</span>
          <span>•</span>
          <span className="text-[#9B1C1C] font-bold">{criticalCount} Crítico</span>
        </div>
      </div>
    </div>
  );
};

export const NetworkTopologyD3 = React.memo(NetworkTopologyD3Component);
