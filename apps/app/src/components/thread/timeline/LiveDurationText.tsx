import { useSecondTick } from "@/hooks/useSecondTick";
import { durationText } from "@/lib/duration-text";
import { useLanguage } from "@/lib/i18n";

export function LiveDurationText({ startedAt }: { startedAt: number }) {
  const language = useLanguage();
  const elapsedMs = useSecondTick() - startedAt;

  if (elapsedMs <= 1_000) return null;
  return <>{durationText(elapsedMs, language)}</>;
}
