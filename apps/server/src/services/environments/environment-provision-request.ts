import type { EnvironmentProvisionCommand } from "@pult/host-daemon-contract";

export interface EnvironmentProvisionRequest {
  command: EnvironmentProvisionCommand;
}
