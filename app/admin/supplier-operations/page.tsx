'use client';
import AdminShell from '@/components/admin/AdminShell';
import SupplierOperations from '@/components/admin/SupplierOperations';
import { useAdminT } from '@/lib/admin/i18n';

export default function SupplierOperationsPage() {
  const tr=useAdminT();
  return <AdminShell title={tr('Supplier operations')} description={tr('Manage activated suppliers, live business records and manual account inventory.')}>
    <SupplierOperations/>
  </AdminShell>;
}
