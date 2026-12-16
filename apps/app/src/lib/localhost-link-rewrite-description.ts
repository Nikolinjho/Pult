import type { InterfaceLanguage } from "@pult/domain";
import { rewriteLocalhostLinkHref } from "@pult/client-core";

const EXAMPLE_HREF = "http://localhost:3000/";

export function localhostLinkRewriteDescription(
  currentHostname: string | undefined,
  language: InterfaceLanguage = "en",
): string | null {
  if (currentHostname === undefined) {
    return null;
  }

  const rewrittenHref = rewriteLocalhostLinkHref({
    currentHostname,
    enabled: true,
    href: EXAMPLE_HREF,
  });
  if (rewrittenHref === EXAMPLE_HREF) {
    return null;
  }

  if (language === "ru")
    return `Pult заменяет localhost в ссылках на адрес, по которому открыт интерфейс. Например, ${EXAMPLE_HREF} → ${rewrittenHref}`;
  return `When enabled, localhost URLs are rewritten to use the same host or IP address you use to open Pult. For example: ${EXAMPLE_HREF} → ${rewrittenHref}`;
}
