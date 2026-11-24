# Пульт

«Пульт» — локальный форк BB для работы с одними и теми же разговорами с Mac и iPhone. Интерфейс, встроенный браузер, терминалы, сервер и запуск Claude Code и Codex основаны на BB (`796cdcc0f`).

В поставку входят два провайдера — Claude Code и Codex.

## Сборка и запуск

Нужны Node.js 22, pnpm 9 и Xcode 26 или новее для компиляции иконки. На Mac с Apple Silicon:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm exec turbo run desktop:build --filter=@bb/desktop
```

Открой `apps/desktop/release/mac-arm64/Pult.app`. Данные по умолчанию лежат в `~/.local/share/pult`. Сервер слушает `127.0.0.1:38986`, daemon — `127.0.0.1:38987`. Для отдельного экземпляра можно задать `PULT_DATA_DIR`, `PULT_SERVER_PORT`, `PULT_HOST_DAEMON_PORT` и `PULT_DESKTOP_USER_DATA_DIR` при запуске.

## iPhone

Подключи Mac и iPhone к одному приватному tailnet и открой «Пульт» на Mac. В **Settings → Tailscale** нажми **Set up** и открой выданный HTTPS-адрес в Safari. Доступ к этому адресу должен быть ограничен доверенными устройствами в ACL tailnet.

То же действие из репозитория:

```sh
corepack pnpm pult:phone setup
corepack pnpm pult:phone status
```

На macOS Пульт автоматически находит отдельную службу userspace Tailscale, если её сокет лежит в `tailscale/tailscaled.sock` внутри каталога данных Пульта. Для службы с другим путём укажи сокет явно:

```sh
BB_TAILSCALE_SOCKET="/path/to/tailscaled.sock" "$HOME/Applications/Pult.app/Contents/MacOS/Pult"
```

Открывай тот же разговор на iPhone и Mac. Сервер хранит историю и очередь, а CLI провайдера выполняется на Mac. Закрытие окна на Mac оставляет приложение запущенным. Выход из приложения останавливает принадлежащий ему сервер. `corepack pnpm pult:phone teardown` отключает маршрут, который создал Пульт.

## Резервная копия

В установленном Пульте можно экспортировать резервную копию работающего сервера и восстановить её в отдельный каталог:

```sh
pult_cli="$HOME/Applications/Pult.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/host-daemon/dist/bb"
BB_SERVER_URL=http://127.0.0.1:38986 "$pult_cli" server export --out "$HOME/pult-backup.tar.gz"
"$pult_cli" server import "$HOME/pult-backup.tar.gz" --data-dir "$HOME/pult-restored"
```

Архив хранит данные в открытом виде. Чтобы открыть восстановленный профиль, закрой Пульт и запусти его с `PULT_DATA_DIR="$HOME/pult-restored"`.

CloudCLI и установленный BB используют собственные профили данных. История CloudCLI требует отдельного переноса.

Исходники BB распространяются по MIT. См. [LICENSE](../LICENSE).
