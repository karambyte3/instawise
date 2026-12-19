/** Native builds have no Web Push (SPECS §7: feature detection, in-app history always works). */
export type PushSupport = 'unsupported' | 'needs-install' | 'denied' | 'available';

export function pushSupport(): PushSupport {
  return 'unsupported';
}

export async function currentPushEndpoint(): Promise<string | null> {
  return null;
}

export async function enablePush(_publicKey: string): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } } | null> {
  return null;
}

export async function disablePush(): Promise<string | null> {
  return null;
}
