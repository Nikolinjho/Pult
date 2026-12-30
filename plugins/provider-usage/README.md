# Provider usage

Shows usage from enabled usage-source plugins in the sidebar. When a location has
more than one provider, the card opens on an **All** tab that stacks every provider
tab's accounts, each marked with its provider icon. Provider tabs use provider icons,
with pooled accounts stacked under each provider. Each account shows its plan and,
per usage window, a bar, the percent used, and the time until reset.
The card lists account metadata cheaply, then fetches the accounts on the selected
tab. Unopened tabs have no quota badge until measured, and a badge shows only while
that provider's accounts are off screen. Shared sources such as Account Pooler are selected by default; an explicit
machine selection shows that machine’s local usage instead.

An unconfigured shared source remains selectable and shows setup guidance.
Failed refreshes retain the last available measurements with a retry notice.
Account authentication failures and plans without reported limits have separate
states; unavailable usage is never represented as zero consumption.

## Сравнение аккаунтов и история квоты

В настройках Provider usage таблица сравнивает аккаунты одного провайдера на выбранной машине или в пуле. Расход сортируется по убыванию, время до сброса – по возрастанию. Пропуски идут в конце. Фильтр «От 80%» учитывает ровно 80%. Пятичасовая и недельная квоты независимы. Вкладка «Все лимиты» показывает также квоты отдельных моделей и другие периоды.

Имя аккаунта в таблице и кнопка «История» у каждого лимита открывают график. Щелчок или клавиши со стрелками выбирают замер. Время на графике и в предупреждении соответствует часовому поясу устройства. После ошибки обновления штриховка и текст отмечают последнее известное значение.

Плагин хранит в SQLite только успешные замеры, для которых источник указал время. Повторный ответ с тем же временем не добавляет точку. У каждого источника, ресурса, аккаунта, провайдера, окна и модели своя история. Срок хранения – 14 дней, максимум 512 точек на окно и 32 768 точек на плагин. Разрыв линии обозначает пропущенный замер или паузу дольше 30 минут. Пунктир отмечает время сброса, которое сообщил провайдер. История начинается с первых замеров после обновления плагина.

### SDK и CLI

`pult plugin rpc inspect pult--provider-usage --json` возвращает схемы трёх методов. В CLI каждый метод принимает JSON из файла.

| Метод | Пример содержимого файла | Результат |
| --- | --- | --- |
| `getUsage` | `{"machineIds":null,"providerIds":[],"force":false,"maxAgeMs":60000}` | Список машин, источников и доступных аккаунтов без опроса квот. Поле `providerIds` выбирает провайдеров для опроса. При `force: true` плагин запрашивает свежие данные у источника. Поле `usage.observedAt` содержит время замера в миллисекундах Unix, `refreshError` – ошибку обновления. |
| `compareUsage` | `{"machineId":"source:pool","providerId":"agent","comparison":{"period":"five-hour","sort":"usage","highOnly":true}}` | Строки `rows` с аккаунтом и квотой. Без замера `quota` равна `null`. Второй период – `weekly`, сортировка по сбросу – `reset`. |
| `getUsageHistory` | `{"historyId":"<historyId из usage.windows или quota>"}` | Массив `samples` от ранних замеров к поздним. Точка содержит расход `usedPercent`, время замера `observedAt` и сброса `resetsAt` в миллисекундах Unix, признаки разрыва `gapBefore` и сброса `resetBefore`. Если время сброса неизвестно, `resetsAt` равно `null`. |

```sh
pult plugin rpc call pult--provider-usage getUsage --input-file usage.json --json
pult plugin rpc call pult--provider-usage compareUsage --input-file comparison.json --json
pult plugin rpc call pult--provider-usage getUsageHistory --input-file history.json --json
```

В SDK те же методы доступны через `pult.sdk.plugins.callRpc`. Пример для плагина с контрактом из `server.ts` и идентификатором окна из `getUsage`.

```ts
const { samples } = await pult.sdk.plugins.callRpc({
  pluginId: "pult--provider-usage",
  method: "getUsageHistory",
  input: { historyId },
  outputSchema: providerUsageRpcContract.getUsageHistory.output,
});
```

## Расход токенов

Раздел «Расход токенов» в настройках показывает токены и примерную стоимость за 7, 30 или 90 дней по моделям или проектам. Данные считает сам Pult: он записывает токены каждого хода и хранит записи 90 дней. История начинается с первого хода после обновления. Удаление треда или проекта расход не меняет, удалённый проект остаётся строкой «Удалённый проект».

Оценка берёт обычные цены API. Это не счёт за подписку. Она не учитывает fast mode, надбавку за длинный контекст и платные инструменты. Если Claude за один ход записал cache и на 5 минут, и на час, вся запись считается по часовой цене. Для модели без известной цены раздел показывает только токены.

Тот же отчёт печатает `pult usage report --days 30 --by project`. В SDK он доступен как `pult.sdk.system.experimental_usageReport({ days: 30, by: "project" })`.

### Источники данных

Use `pult plugin rpc list --method provider-usage.v1.listResources --json` to find sources
and `pult plugin rpc inspect <plugin-id> provider-usage.v1.listResources --json`
to inspect their published contracts. RPC calls accept JSON through
`--input-file`. See the Plugin Guide for the contract API.

`pult settings usage --json` and `pult.sdk.system.usageLimits()` remain the
host-local provider-maintenance view; they do not aggregate shared pool accounts.

Codex, Claude Code, and ACP provider plugins explicitly implement the usage contract
for their own providers. Account Pooler implements it for shared accounts. The
contract is owned here and copied into each source; no additional adapter plugin,
provider-kit helper, or core runtime convention is required. Other providers must
explicitly implement the contract to appear in these displays.

OpenCode's host-local source reports OpenCode Go subscription limits when a Go
Console account or API key is configured on the selected machine. Its five-hour, weekly, and monthly
windows come from Go's usage API. Other providers used through OpenCode and Zen
pay-as-you-go spending are not included.

Known provider-issued account identities are deduplicated within the selected
location. Unknown identities are never merged by email. Structured plan and quota
window metadata give both displays consistent labels.

Provider Usage is enabled by default for newly registered installations. Existing
explicit enable/disable choices are preserved. Right-click the footer shortcut and
choose **Hide** to move it into **More**. Settings → Appearance → Sidebar footer
controls order and visibility for every footer action. The usage settings page
remains available. These preferences belong to Pult, not the plugin.

## Limit notifications

Provider usage shows an alert every 15% of a subscription window by default,
then once more at 100%. The **Limit notifications** setting also supports
every 10%, every 20%, only 80% and 100%, or Off. Each account, model-specific quota, and five-hour or weekly
window tracks its own highest reported threshold across restarts. Closing the
alert keeps that threshold quiet until the next window. A higher threshold can
still open a new alert.

Usage measurements for active providers refresh after work settles. A rate-limit
failure can also trigger an alert. Reset and automatic retry times appear when
available.
