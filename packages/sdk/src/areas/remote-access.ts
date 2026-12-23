import type {
  RemoteAccessAuditResponse,
  RemoteAccessDevice,
  RemoteAccessDevicesResponse,
  RemoteAccessPasskeysResponse,
  RemoteAccessSignInLink,
  RemoteAccessSignInLinkState,
  RemoteAccessStatus,
} from "@pult/server-contract";
import { signalRequestArgs, type CreateSdkAreaArgs } from "./common.js";

export type {
  RemoteAccessAuditEntry,
  RemoteAccessAuditResponse,
  RemoteAccessDevice,
  RemoteAccessDeviceStatus,
  RemoteAccessDevicesResponse,
  RemoteAccessPasskey,
  RemoteAccessPasskeysResponse,
  RemoteAccessPublicOrigin,
  RemoteAccessSignInLink,
  RemoteAccessSignInLinkState,
  RemoteAccessStatus,
} from "@pult/server-contract";

export interface RemoteAccessReadArgs {
  signal?: AbortSignal;
}

export interface RemoteAccessArea {
  status(args?: RemoteAccessReadArgs): Promise<RemoteAccessStatus>;
  setEnabled(args: { enabled: boolean }): Promise<RemoteAccessStatus>;
  setPassword(args: { password: string }): Promise<RemoteAccessStatus>;
  clearPassword(): Promise<RemoteAccessStatus>;
  setPublicOrigin(args: {
    providerId: string;
    origin: string | null;
  }): Promise<RemoteAccessStatus>;
  createSignInLink(args?: {
    providerId?: string;
  }): Promise<RemoteAccessSignInLink>;
  signInLinkState(
    args: RemoteAccessReadArgs & { linkId: string },
  ): Promise<RemoteAccessSignInLinkState>;
  devices(args?: RemoteAccessReadArgs): Promise<RemoteAccessDevicesResponse>;
  approveDevice(args: { deviceId: string }): Promise<RemoteAccessDevice>;
  denyDevice(args: { deviceId: string }): Promise<RemoteAccessDevice>;
  revokeDevice(args: { deviceId: string }): Promise<RemoteAccessDevice>;
  passkeys(args?: RemoteAccessReadArgs): Promise<RemoteAccessPasskeysResponse>;
  removePasskey(args: { credentialId: string }): Promise<RemoteAccessStatus>;
  audit(
    args?: RemoteAccessReadArgs & { limit?: number },
  ): Promise<RemoteAccessAuditResponse>;
  unlock(): Promise<RemoteAccessStatus>;
}

export function createRemoteAccessArea(
  args: CreateSdkAreaArgs,
): RemoteAccessArea {
  const { transport } = args;
  const api = () => transport.api.v1["remote-access"];
  return {
    status: (input) =>
      transport.readJson(api().$get({}, ...signalRequestArgs(input?.signal))),
    setEnabled: (input) =>
      transport.readJson(api().$put({ json: { enabled: input.enabled } })),
    setPassword: (input) =>
      transport.readJson(
        api().password.$put({ json: { password: input.password } }),
      ),
    clearPassword: () => transport.readJson(api().password.$delete()),
    setPublicOrigin: (input) =>
      transport.readJson(
        api()["public-origins"][":providerId"].$put({
          param: { providerId: input.providerId },
          json: { origin: input.origin },
        }),
      ),
    createSignInLink: (input) =>
      transport.readJson(
        api()["sign-in-links"].$post({
          json: { providerId: input?.providerId ?? null },
        }),
      ),
    signInLinkState: (input) =>
      transport.readJson(
        api()["sign-in-links"][":linkId"].$get(
          { param: { linkId: input.linkId } },
          ...signalRequestArgs(input.signal),
        ),
      ),
    devices: (input) =>
      transport.readJson(
        api().devices.$get({}, ...signalRequestArgs(input?.signal)),
      ),
    approveDevice: (input) =>
      transport.readJson(
        api().devices[":deviceId"].approve.$post({
          param: { deviceId: input.deviceId },
        }),
      ),
    denyDevice: (input) =>
      transport.readJson(
        api().devices[":deviceId"].deny.$post({
          param: { deviceId: input.deviceId },
        }),
      ),
    revokeDevice: (input) =>
      transport.readJson(
        api().devices[":deviceId"].revoke.$post({
          param: { deviceId: input.deviceId },
        }),
      ),
    passkeys: (input) =>
      transport.readJson(
        api().passkeys.$get({}, ...signalRequestArgs(input?.signal)),
      ),
    removePasskey: (input) =>
      transport.readJson(
        api().passkeys[":credentialId"].$delete({
          param: { credentialId: input.credentialId },
        }),
      ),
    audit: (input) =>
      transport.readJson(
        api().audit.$get(
          {
            query: {
              limit: input?.limit,
            },
          },
          ...signalRequestArgs(input?.signal),
        ),
      ),
    unlock: () => transport.readJson(api().unlock.$post()),
  };
}
