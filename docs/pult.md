# Пульт

«Пульт» — локальный форк BB для работы с одними и теми же разговорами с Mac и iPhone. Интерфейс, встроенный браузер, терминалы, сервер и запуск Claude Code и Codex основаны на BB (`796cdcc0f`).

В поставку входят два провайдера — Claude Code и Codex.

## Сборка и запуск

Нужны Node.js 22, pnpm 9 и Xcode 26 или новее для компиляции иконки. На Mac с Apple Silicon:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm exec turbo run desktop:build --filter=@pult/desktop
```

Открой `apps/desktop/release/mac-arm64/Pult.app`. Данные по умолчанию лежат в `~/.local/share/pult`. Сервер слушает `127.0.0.1:38986`, daemon — `127.0.0.1:38987`. Для отдельного экземпляра можно задать `PULT_DATA_DIR`, `PULT_SERVER_PORT`, `PULT_HOST_DAEMON_PORT` и `PULT_DESKTOP_USER_DATA_DIR` при запуске.

## Переустановка на Mac

Дождись завершения активных задач в Pult. Из корня репозитория запусти установщик в cmux или Terminal, откуда он сможет продолжить работу после выхода из Pult.

```sh
node scripts/reinstall-pult.mjs
```

Команда ставит собранное приложение в `~/Applications/Pult.app`. Передай путь к `Pult.app` первым аргументом, если сборка лежит в другой папке.

Установщик запускается один раз и блокирует параллельную установку. При повторе с той же сборкой он сразу завершает работу. При обновлении он проверяет подпись подготовленной копии до выхода из Pult, сохраняет предыдущую сборку и проверяет PID и `/health` нового приложения в течение 30 секунд. По завершении команда печатает путь к резервной копии приложения. При сбое установщик возвращает предыдущую сборку. Если она работала до обновления, установщик открывает её и проверяет `/health`. Копию данных можно сделать отдельно по [инструкции экспорта](#резервная-копия). После ошибки повторяй команду вручную из того же терминала.

## iPhone

Подключи Mac и iPhone к одному приватному tailnet и открой «Пульт» на Mac. В **Settings → Tailscale** нажми **Set up** и открой выданный HTTPS-адрес в Safari. Доступ к этому адресу должен быть ограничен доверенными устройствами в ACL tailnet.

То же действие из репозитория:

```sh
corepack pnpm pult:phone setup
corepack pnpm pult:phone status
```

На macOS Пульт автоматически находит отдельную службу userspace Tailscale, если её сокет лежит в `tailscale/tailscaled.sock` внутри каталога данных Пульта. Для службы с другим путём укажи сокет явно:

```sh
PULT_TAILSCALE_SOCKET="/path/to/tailscaled.sock" "$HOME/Applications/Pult.app/Contents/MacOS/Pult"
```

Открывай тот же разговор на iPhone и Mac. Сервер хранит историю и очередь, а CLI провайдера выполняется на Mac. Закрытие окна на Mac оставляет приложение запущенным. Выход из приложения останавливает принадлежащий ему сервер. `corepack pnpm pult:phone teardown` отключает маршрут, который создал Пульт.

## CLI

В тредах Pult используй `pult`. Для работы из обычного терминала запусти
исполняемый файл из установленного приложения:

```sh
pult_cli="$HOME/Applications/Pult.app/Contents/Resources/app.asar.unpacked/node_modules/pult-app/host-daemon/dist/pult"
"$pult_cli" status
```

Если нужен короткий вызов вне тредов, добавь ссылку в каталог из PATH:

```sh
mkdir -p "$HOME/.local/bin"
ln -s "$pult_cli" "$HOME/.local/bin/pult"
pult guide
```

`pult` из Pult.app поддерживает прежние вызовы. `pult settings mobile-app`
показывает шаги доступа с iPhone, а `pult tailscale status` выводит состояние
и адрес приватного доступа.

## Метка клиента Claude Code

Claude-провайдер запускает Claude Code через Agent SDK и передаёт `CLAUDE_CODE_ENTRYPOINT=pult`. Прежнее значение `cli` Claude Code в SDK-режиме превращал в `sdk-cli`, а пятичасовое окно подписки считается по этой метке: см. [anthropics/claude-code#97074](https://github.com/anthropics/claude-code/issues/97074) и [get-bb/bb#6951](https://github.com/get-bb/bb/issues/6951). Перенос на интерактивный CLI не состоялся: в интерактивном режиме нет промежуточного вывода текста и thinking, а у CLI нет структурного каталога встроенных команд.

A/B 28 ноября 2026 на одном аккаунте Max: та же работа под `sdk-cli` расходовала пятичасовое окно примерно в 2,3 раза быстрее, чем под `pult` (диапазон 1,5–3,6 из-за шага метра). Замер покрывает сессии с новым большим контекстом. Длинные треды с преобладанием чтения кэша не измерялись, Anthropic политику меток не подтверждал.

- Метку выставляет только `buildSessionEnv` в `plugins/provider-claude-code/src/bridge/bridge.ts`. Её получают сессии, resume, fork, пробы моделей и команд, context usage и проверки состояния провайдера. Унаследованные `CLAUDE_CODE_ENTRYPOINT` и `CLAUDE_AGENT_SDK_CLIENT_APP` перезаписываются или удаляются.
- Настройки для метки нет. `envVars` треда не возвращают `cli` или `sdk-cli` и не выдают Pult за другой клиент.
- Дочерние процессы инструментов наследуют метку. `claude`, запущенный из Bash-инструмента треда, тоже записывается как `pult`.
- Проверка: `grep -ho '"entrypoint":"[^"]*"'` по transcript новой сессии в `~/.claude/projects/` показывает только `pult`.

## Резервная копия

В установленном Пульте можно экспортировать резервную копию работающего сервера и восстановить её в отдельный каталог:

```sh
pult server export --out "$HOME/pult-backup.tar.gz"
pult server import "$HOME/pult-backup.tar.gz" --data-dir "$HOME/pult-restored"
```

Архив хранит данные в открытом виде. Чтобы открыть восстановленный профиль, закрой Пульт и запусти его с `PULT_DATA_DIR="$HOME/pult-restored"`.

CloudCLI и установленный Pult используют собственные профили данных. История CloudCLI требует отдельного переноса.

## Релизы

Первая версия под именем Pult — `0.51.0`, тег `v0.51.0`. Версия лежит в двух `package.json`: `packages/pult-app` и `apps/desktop`. CI-проверка `Version Lockstep` (`.github/workflows/check-version-lockstep.mjs`) падает, если они расходятся. Локально:

```sh
node .github/workflows/check-version-lockstep.mjs
```

Выпуск новой версии:

```sh
node scripts/bump-version.mjs --patch
pnpm install --frozen-lockfile
git tag v<версия>
git push origin v<версия>
gh release create v<версия> --title "v<версия>" --notes-file <файл с заметками>
```

`bump-version.mjs` меняет обе версии разом (вместо `--patch` можно `--minor`, `--major` или явный номер). Если после правки `pnpm install --frozen-lockfile` падает, обнови lockfile и закоммить его вместе с версией. `GET /system/version` и `pult updates` берут последнюю версию из GitHub Release репозитория Pult. Без Release обновление не увидят.

## Перенос новой версии bb

Pult — форк BB, и новые снимки bb приходят с исходными именами. Порядок переноса:

1. Положи снимок bb в рабочее дерево поверх Pult-дельты или на отдельную ветку, чтобы дельту было видно диффом.
2. Выполни `pnpm rebrand apply .`. Кодмод (`packages/scripts/src/rebrand/`) переименовывает пути и токены по карте имён. Повторный запуск ничего не меняет.
3. Перенеси Pult-дельту: то, чего нет в bb (метка клиента Claude Code, провайдеры, `packages/pult-app`, совместимость со старыми именами, эта страница).
4. Выполни `pnpm rebrand report .`. Ожидается `0 leftovers`. Остаток значит, что кодмод пропустил токен или нужно исключение в `packages/scripts/src/rebrand/exceptions.json` с причиной.
5. Прогони тесты через Turbo (`pnpm exec turbo run test`, `typecheck`, `lint`) и сравни с базовым прогоном до переноса.

Режимы исключений: `skip` оставляет файл как есть, `package-names-only` меняет только имена пакетов. Так устроены `apps/mobile`, `apps/connect`, `ai-gateway`, `apps/web` и `packages/connect-db{,-pg}`: Pult их не поставляет, переименованы только имена пакетов, чтобы pnpm разрешал workspace-зависимости. Содержимое `apps/web` (сайт getbb.app) остаётся апстримным.

Слабые места кодмода, которые надо проверять руками после `apply`:

- escape-последовательности, после которых идёт `b` (`\u001b(Bb`);
- пути, разбитые на части (`"@get-bb", "plugin-sdk"`);
- квадратные маркеры вроде `[bb system]`: кодмод принимает их за прозу и меняет регистр;
- CLI-команды плагинов, которых нет в `CLI_SUBCOMMANDS` (`rename-map.ts`);
- отдельное слово `BB` в прозе превращается в `PULT`, даже когда речь о проекте-источнике;
- дрейф длины: записи, смещения и хеши, зависящие от длины строки.

## Совместимость со старыми именами

Pult принимает старые имена bb, чтобы не ломать установленные данные, плагины и привычки. Весь список имён — в `packages/config/src/legacy-names.ts`. Принимается:

- каталог `.bb/` в репозитории: читатели берут `.pult/`, затем `.bb/`. Команда `pult workspace migrate [path]` переносит каталог в `.pult/`;
- пакеты `bb-plugin-*` и спецификаторы `@get-bb/plugin-sdk`, `@bb/plugin-sdk`;
- ключ `"bb"` в манифесте плагина и `engines.bb`;
- префикс `[bb] ` в именах тредов и маркеры `[bb …]` в старых тредах;
- алиас маршрута плагина `bb--<id>`;
- ключи localStorage `bb.*` и `bb:*` (мигрируют при запуске);
- команда `bb` как алиас `pult`.

Переменные окружения `BB_*` больше не читаются и не передаются дочерним процессам: Pult понимает только `PULT_*`. `BB_THREAD_ID` без `PULT_THREAD_ID` не делает процесс тредом Pult, сервисы машин с одним `BB_DATA_DIR` не считаются своими. Ключи `BB_*` в разделе `config` файла `config.json` отбрасываются с предупреждением в логе: переименуй их в `PULT_*`. Записи `BB_*` в `env.json` передаются как есть, без двойников `PULT_*`.

Исключение — `pnpm cloud:dev` (`scripts/pult-cloud-dev.mjs`, `scripts/lib/cloud-dev-env.mjs`). Скрипт читает только `PULT_CLOUD_DEV_*`, но передаёт дочерним процессам ещё и двойников `BB_CLOUD_DEV_*`: апстримные `apps/web` и `packages/connect-db-pg` переименованы только по имени пакета и читают `BB_*`.

Граница с Connect. Значения, которые уходят в `apps/connect` и на hosted gate, намеренно остаются `bb`: заголовки `x-bb-connect-machine` и `x-bb-gate-*`, OAuth-scope `bb`, `bb--mcp`. Это контракт по проводу с кодом Connect, у которого переименованы только имена пакетов. Менять их можно только вместе с хостинговой стороной.

## Перенос данных

При первом запуске Pult сам переносит данные из прежнего профиля `~/.local/share/pult` (каталог тот же, имена внутри старые). Код: `apps/server/src/services/data-migration/pult-rename-migration.ts` и миграция Drizzle `0166`.

Порядок:

1. Резервная копия `~/.local/share/pult.pre-rename-<YYYYMMDD-HHmmss>`. Это клон APFS. Если клонирование недоступно, копируются только `bb.db*`, `plugins/` и корневые `*.json`.
2. Журнал `migration-pult-rename.json` в каталоге данных. По нему прерванный перенос продолжается с нужного шага, после успеха файл удаляется.
3. Файлы `bb.db*` переименовываются в `pult.db*`.
4. Миграция Drizzle `0166` переписывает в базе виды расширений `bb/*` в `pult/*` и id плагинов `bb--X`, `bb-guide` в `pult--X`, `pult-guide`.
5. Каталоги `plugins/bb--X` и `plugins/bb-guide` получают имена `pult--X` и `pult-guide`.
6. Файл `bb-app-runtime.json` становится `pult-app-runtime.json`.

Пока жив процесс другой сборки, перенос отказывается стартовать и просит закрыть её. Устаревший runtime-файл, чей pid принадлежит чужому процессу, тоже блокирует перенос: удали этот файл.

Откат: закрой Pult, верни резервную копию на место каталога данных и запусти прежнюю сборку. Откат без возврата копии не работает: прежняя сборка не читает `pult.db`.

Исходники Pult распространяются по MIT. См. [LICENSE](../LICENSE).
