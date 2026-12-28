export interface SandboxProbeResult {
  status: number | null;
  stderr: string | null;
}

export interface ElectronLaunchGuardArgs {
  platform?: NodeJS.Platform;
  probe?: () => SandboxProbeResult;
}

export function assertElectronCanLaunch(args?: ElectronLaunchGuardArgs): void;
