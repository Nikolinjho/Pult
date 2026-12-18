import { MessageTime } from "@/components/thread/timeline/message-time";
import { useLanguage } from "@/lib/i18n";

const dateOptions = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
} as const;

const formatters = {
  en: new Intl.DateTimeFormat("en", dateOptions),
  ru: new Intl.DateTimeFormat("ru", dateOptions),
};

export function PaletteSearchDate({ timestamp }: { timestamp: number }) {
  const language = useLanguage();
  return (
    <MessageTime
      timestamp={timestamp}
      label={formatters[language].format(timestamp)}
      className="shrink-0 whitespace-nowrap text-xs leading-4 tabular-nums text-subtle-foreground"
    />
  );
}
