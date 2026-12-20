import { masterApiFetch } from '@/lib/masterApi';

export type CreateDevicePayload = {
  name: string;
  platform: string;
};

export type CreateDeviceResult = {
  id: string;
  name: string;
  platform: string;
  status?: string | null;
  [k: string]: unknown;
};

export async function createDeviceRequest(
  payload: CreateDevicePayload,
): Promise<CreateDeviceResult> {
  const resp = await masterApiFetch('/api/devices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deviceName: payload.name.trim(),
      platform: payload.platform,
    }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    id?: string;
    error?: string;
    [k: string]: unknown;
  };
  if (!resp.ok) {
    throw new Error(String(data?.error || 'Failed to add device.'));
  }
  const id = String(data?.id || `dev-${Math.random().toString(36).slice(2, 10)}`);
  return {
    id,
    name: payload.name.trim(),
    platform: payload.platform,
    status: String((data?.status as string) || 'pending'),
    ...data,
  };
}

export async function revokeDeviceRequest(id: string): Promise<void> {
  const resp = await masterApiFetch(`/api/devices/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
  });
  if (!resp.ok) {
    const body = await resp.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || 'Failed to remove device.');
  }
}

export type PeerBlobKind = 'config' | 'qrcode';

export async function fetchPeerBlob(peerId: string, kind: PeerBlobKind): Promise<Blob> {
  const url =
    kind === 'qrcode'
      ? `/api/customer/qrcode/${encodeURIComponent(peerId)}`
      : `/api/customer/config/${encodeURIComponent(peerId)}`;
  const resp = await masterApiFetch(url);
  if (!resp.ok) {
    const body = (await resp.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || (kind === 'qrcode' ? 'QR code is unavailable.' : 'VPN config is unavailable.'));
  }
  return resp.blob();
}

export function triggerConfDownload(blob: Blob, safeName: string) {
  const clean = safeName.replace(/[^A-Za-z0-9_.-]/g, '-') || 'STEA-VPN-device';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${clean}.conf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}
