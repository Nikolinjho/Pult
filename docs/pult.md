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

Исходники Pult распространяются по MIT. См. [LICENSE](../LICENSE).
