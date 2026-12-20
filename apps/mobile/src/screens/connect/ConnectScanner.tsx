import type { InterfaceLanguage } from "@pult/domain";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef, useState } from "react";
import { Linking, View } from "react-native";
import {
  parseConnectPairingPayload,
  type ConnectPairingInput,
} from "@/data/connect";
import { Button, GROUPED_CARD_RADIUS, Icon, Text } from "@/ui";

interface ConnectScannerProps {
  onScanned: (input: ConnectPairingInput) => void;
  active: boolean;
  language: InterfaceLanguage;
}

const CARD_STYLE = {
  borderRadius: GROUPED_CARD_RADIUS,
  borderCurve: "continuous" as const,
};

export function ConnectScanner({
  onScanned,
  active,
  language,
}: ConnectScannerProps) {
  const ru = language === "ru";
  const [permission, requestPermission] = useCameraPermissions();
  const [invalid, setInvalid] = useState(false);
  const handledRef = useRef(false);
  useEffect(() => {
    if (active) handledRef.current = false;
  }, [active]);

  if (!permission) return null;
  if (!permission.granted) {
    return (
      <View
        className="items-center gap-4 border border-border bg-surface-grouped-cell px-6 py-6"
        style={CARD_STYLE}
        testID="connect-scanner-permission"
      >
        <Icon name="Camera" size={32} />
        <Text variant="bodyLarge" className="text-center">
          {ru
            ? "Для сканирования QR-кода нужен доступ к камере."
            : "Pult needs the camera to scan the pairing QR code."}
        </Text>
        {permission.canAskAgain ? (
          <Button onPress={() => void requestPermission()}>
            {ru ? "Разрешить доступ" : "Allow camera"}
          </Button>
        ) : (
          <Button
            variant="outline"
            onPress={() => void Linking.openSettings()}
            icon="Settings"
          >
            {ru ? "Открыть настройки" : "Open Settings"}
          </Button>
        )}
      </View>
    );
  }

  return (
    <View className="gap-2">
      <View
        className="overflow-hidden bg-surface-grouped-cell"
        style={[CARD_STYLE, { height: 240 }]}
        testID="connect-scanner"
      >
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={
            active
              ? ({ data }) => {
                  if (handledRef.current) return;
                  const parsed = parseConnectPairingPayload(data);
                  if (!parsed) {
                    setInvalid(true);
                    return;
                  }
                  handledRef.current = true;
                  setInvalid(false);
                  onScanned(parsed);
                }
              : undefined
          }
        />
      </View>
      <Text variant="footnote" tone="muted" className="px-4">
        {invalid
          ? ru
            ? "Это не QR-код для привязки телефона."
            : "Not a Pult pairing code."
          : ru
            ? "Наведите камеру на QR-код из раздела «Мобильные устройства» в настройках Pult."
            : "Point the camera at the QR code from Pult Settings → Mobile → Add mobile device."}
      </Text>
    </View>
  );
}
