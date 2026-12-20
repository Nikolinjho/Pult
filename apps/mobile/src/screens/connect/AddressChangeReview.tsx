import type { InterfaceLanguage } from "@pult/domain";
import { Stack } from "expo-router";
import { View } from "react-native";
import type { AddressChange } from "@/data/connect";
import { useTheme } from "@/theme";
import { Button, Icon, Text } from "@/ui";
import { GroupedScreen } from "../settings/GroupedScreen";
import { SettingsSection } from "../settings/SettingsRows";
import { describeAddressChange } from "./address-change-copy";

interface AddressChangeReviewProps {
  change: AddressChange;
  label: string;
  language: InterfaceLanguage;
  decide(confirmed: boolean): void;
}

export function AddressChangeReview({
  change,
  label,
  language,
  decide,
}: AddressChangeReviewProps) {
  const { tokens } = useTheme();
  const copy = describeAddressChange(change, language);
  return (
    <>
      <Stack.Screen
        options={{ title: language === "ru" ? "Подключение" : "Connect" }}
      />
      <GroupedScreen testID="connect-address-review">
        <View className="flex-row items-center gap-3">
          <Icon name="Laptop" color={tokens.primary} />
          <Text variant="headline" className="flex-1">
            {label}
          </Text>
        </View>
        <SettingsSection>
          <View className="gap-4 p-4">
            <View className="flex-row items-center gap-2">
              <Icon name="AlertTriangle" color={tokens.warningText} />
              <Text
                variant="heading"
                className="flex-1"
                accessibilityRole="header"
              >
                {copy.title}
              </Text>
            </View>
            <Text>{copy.message}</Text>
            {copy.rows.map(({ label, value }) => (
              <View key={label} className="gap-1">
                <Text variant="caption">{label}</Text>
                <Text mono selectable>
                  {value}
                </Text>
              </View>
            ))}
            {copy.unchanged ? (
              <View className="flex-row items-center gap-2">
                <Icon name="Check" color={tokens.success} size={16} />
                <Text variant="caption" className="flex-1">
                  {copy.unchanged}
                </Text>
              </View>
            ) : null}
          </View>
        </SettingsSection>
        <View className="flex-1 justify-end gap-3">
          <Button testID="connect-confirm-address" onPress={() => decide(true)}>
            {copy.confirm}
          </Button>
          <Button
            variant="outline"
            testID="connect-keep-address"
            onPress={() => decide(false)}
          >
            {copy.cancel}
          </Button>
        </View>
      </GroupedScreen>
    </>
  );
}
