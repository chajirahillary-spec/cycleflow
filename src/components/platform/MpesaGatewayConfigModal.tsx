'use client';

import React from 'react';
import ModalShell from '@/components/ui/ModalShell';
import MpesaGatewayForm from '@/components/payments/MpesaGatewayForm';
import type { SafeTenantGatewaySummary } from '@/lib/mpesa/tenantConfigPure';

export interface MpesaGatewayConfigModalProps {
  isOpen: boolean;
  business: {
    id: string;
    name: string;
    slug?: string;
    codePrefix?: string;
  };
  initialGateway?: SafeTenantGatewaySummary | null;
  onClose: () => void;
  onSaved: (gateway: SafeTenantGatewaySummary) => void | Promise<void>;
}

export default function MpesaGatewayConfigModal({
  isOpen,
  business,
  initialGateway,
  onClose,
  onSaved,
}: MpesaGatewayConfigModalProps) {
  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={`M-Pesa Integration — ${business.name}`}
      subtitle="Encrypted per-organization Daraja configuration"
      maxWidthClass="max-w-2xl"
    >
      <MpesaGatewayForm
        business={business}
        initialGateway={initialGateway}
        canEditCredentials
        onSaved={onSaved}
        onCancel={onClose}
      />
    </ModalShell>
  );
}
