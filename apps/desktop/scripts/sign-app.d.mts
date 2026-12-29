export declare const SIGNING_CERTIFICATE: string;
export declare function signApp(
  app: string,
  execute?: (file: string, args: string[]) => Promise<{ stdout: string }>,
): Promise<boolean>;
export default function afterSign(context: {
  appOutDir: string;
}): Promise<void>;
