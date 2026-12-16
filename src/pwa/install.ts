/** Native builds are installed from a store; nothing to show. */
export type InstallState = { kind: 'unavailable' };

export function useInstallState(): InstallState & { prompt?: () => void } {
  return { kind: 'unavailable' };
}
