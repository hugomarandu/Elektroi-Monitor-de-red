/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { NetworkProvider, useNetwork } from './context/NetworkContext';
import { Header } from './components/Header';
import { DashboardOverview } from './components/DashboardOverview';
import { DeviceList } from './components/DeviceList';
import { NetworkMapView } from './components/NetworkMapView';
import { ServicesMonitor } from './components/ServicesMonitor';
import { AlertsManager } from './components/AlertsManager';
import { DiscoveryScanner } from './components/DiscoveryScanner';
import { EventHistory } from './components/EventHistory';
import { ArchitectureDocs } from './components/ArchitectureDocs';
import { DeviceDetailModal } from './components/DeviceDetailModal';
import { AuditReportModal } from './components/AuditReportModal';
import { QuickDiagnosticDrawer } from './components/QuickDiagnosticDrawer';

const AppContent: React.FC = () => {
  const {
    activeTab,
    selectedDevice,
    setSelectedDevice,
    manualPoll,
    isAuditModalOpen,
    setIsAuditModalOpen,
    auditTargetDevice,
    isDiagnosticDrawerOpen,
    closeQuickDiagnostic,
    diagnosticTargetDevice
  } = useNetwork();

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#E4E3E0] text-[#141414] flex flex-col font-sans selection:bg-[#141414] selection:text-[#E4E3E0]">
      {/* Top NOC Header */}
      <Header />

      {/* Main Content Area */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-3 sm:px-5 lg:px-8 py-4 sm:py-5 min-w-0">
        {activeTab === 'dashboard' && <DashboardOverview />}
        {activeTab === 'devices' && <DeviceList />}
        {activeTab === 'topology' && <NetworkMapView />}
        {activeTab === 'services' && <ServicesMonitor />}
        {activeTab === 'alerts' && <AlertsManager />}
        {activeTab === 'discovery' && <DiscoveryScanner />}
        {activeTab === 'events' && <EventHistory />}
        {activeTab === 'architecture' && <ArchitectureDocs />}
      </main>

      {/* Device Detail Deep-dive Modal */}
      {selectedDevice && (
        <DeviceDetailModal
          device={selectedDevice}
          onClose={() => setSelectedDevice(null)}
          onManualPoll={manualPoll}
        />
      )}

      {/* Network Audit Report PDF Generator Modal */}
      <AuditReportModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        initialDevice={auditTargetDevice}
      />

      {/* Simultaneous Quick Diagnostic Side Drawer */}
      <QuickDiagnosticDrawer
        isOpen={isDiagnosticDrawerOpen}
        onClose={closeQuickDiagnostic}
        device={diagnosticTargetDevice}
      />

      {/* Subdued NOC Footer */}
      <footer className="border-t border-[#141414] bg-[#DBD9D5] py-3 text-center text-xs text-[#555555]">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-5 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span className="font-serif tracking-tight text-[#141414] text-xs">Elektroi NMS • Plataforma de Telemetría y Monitoreo de Red en Tiempo Real</span>
          <span className="font-mono text-[11px] text-[#555555]">SNMPv2c/v3 • ICMP • Syslog • Raw Socket Poller Engine</span>
        </div>
      </footer>
    </div>
  );
};

export default function App() {
  return (
    <NetworkProvider>
      <AppContent />
    </NetworkProvider>
  );
}
