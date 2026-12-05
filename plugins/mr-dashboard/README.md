# MR dashboard

Merge request'ы приложений пользователя в Pult: дашборд, настройки источников, CLI `pult mr`. Плагин встроенный (Pult Official), id `pult--mr-dashboard`.

## Устройство

- `contract.ts` — типизированный RPC-контракт и нормализованная модель MR, не зависящая от источника. `read-contract.ts` — id плагина, теги инвалидации, каналы realtime и лёгкий контракт `environmentMergeRequests` без zod для чтения из других плагинов.
- `server.ts` — сборка: хранилища, движок синхронизации, планировщик, RPC, CLI, фоновый сервис `sync`. Зависимости (`fetch`, запуск команд, платформа, часы) передаются в `createMrDashboardPlugin`, чтобы тесты подменяли их.
- `server/gitlab-client.ts` — REST v4: таймаут на каждый запрос, ограниченная пагинация, хвост лога, виды ошибок `unreachable`, `unauthorized`, `forbidden`, `not_found`, `other`. `server/gitlab-api.ts` — запросы и разбор ответов GitLab.
- `server/credentials.ts` — токен в файле 0600 в каталоге плагина или Keychain через `security find-generic-password`; токен не попадает в аргументы, логи и клиент. Ошибка чтения — вид `credentials`.
- `server/config-store.ts` — источники, настройки приложений, дополнительные пути и Display в kv; значения по умолчанию заполняются один раз при чтении.
- `server/applications.ts` — приложения из проектов Pult (хост ремоута совпадает с хостом источника), дополнительных путей и всех проектов GitLab, у которых есть MR в кэше (`origin: "discovered"`). Группы Other нет.
- `merge-request-view.ts` — общее для сервера и UI: одобрения `✓ N` / `N/M`, сортировка, порог Older, разбиение заданий пайплайна (скрытые стадии, manual/skipped/created) и упавшие задания для сообщений наблюдения.
- `server/job-log.ts` — очистка лога задания GitLab: метки времени и флаги потока раннера, ANSI, маркеры секций, перезаписи через возврат каретки; поиск строк ошибок.
- `server/cache.ts` — кэш MR в базе плагина; запись только изменённых строк, список изменений с прошлым и новым состоянием.
- `server/sync.ts` — синхронизация отношений `authored` (открытые и влитые за 7 дней), `review`, `assigned`, обогащение (пайплайн, конфликты, апрувы, нерешённые обсуждения), быстрое обновление запущенных пайплайнов. `onChange` — точка подключения для наблюдения (watch).
- `server/scheduler.ts` — полная синхронизация раз в интервал (2/5/15 минут), запущенные пайплайны раз в 30 секунд, ручной запуск.
- `server/service.ts` — операции, общие для RPC и CLI. `server/cli.ts` — `pult mr`. `server/watch-store.ts` — состояние наблюдения и последние известные факты (`watch-facts:<key>`: последний упавший пайплайн, последний id комментария, конфликты, слияние).
- `server/watch-engine.ts` — наблюдение: на каждое изменение из `onChange` сравнивает новое состояние MR с фактами и отправляет одно сообщение в тред (`threads.send`, `queue-if-active`). Тред — явно указанный или самый свежий корневой тред на ветке MR в проекте приложения (`server/thread-finder.ts`); «Watch by default» применяется, только если такой тред есть. Текст — `server/watch-message.ts`.
- `server/mentions.ts` — провайдер упоминаний на `!`: поиск по кэшу, при отправке — свежие данные MR, при недоступном источнике — кэш.
- `server/agent-links.ts` — связь MR с тредом: самый свежий неархивный тред проекта приложения, чьё активное окружение на исходной ветке MR; отправка задачи агенту (старт, обсуждение, упавшее задание) или запуск треда; патч файла окружения через RPC `diff` плагина Git (`server/git-diff.ts`). Тексты задач — `server/agent-prompts.ts`. Команды `approve`, `retry`, `reply`, `resolve`, `linked-thread`, `ask` — `server/cli-actions.ts`.
- `gitlab-markdown.ts` — общее для UI и сервера: подготовка GitLab Markdown к рендеру Pult (ссылки `@user`, `!12`, `#3`, `group/project!12`, SHA; относительные адреса и `/uploads/` от адреса проекта; эмодзи из `gitlab-emoji.ts`; блок `suggestion` как дифф), плоский текст для CLI и Markdown для агентов (HTML → Markdown/текст), ссылка на прокси загрузок. Код в бэктиках и блоках не трогается. Санитизацию HTML делает компонент `Markdown` хоста (rehype-sanitize): плагин своих правил не добавляет.
- `server/upload-proxy.ts` — маршрут `GET /api/v1/plugins/pult--mr-dashboard/http/upload?source&project&secret&file` (auth `local`): только проекты известных приложений, сначала API `projects/:id/uploads/:secret/:file`, при 404 — путь сайта; токен уходит только на хост источника (после редиректа на чужой адрес — без токена); только `image/*` до 10 МБ; кэш в памяти на час (до 48 МБ), промахи — на минуту; одновременные запросы объединяются; ответ с CSP `sandbox` и `nosniff`.
- `ui/settings/*` — разделы Sources, Applications, Display в Settings → MR dashboard.
- `ui/panel/*` — панель навигации (вариант A): фильтр отношений, фильтр приложений и сортировка (`ListToolbar.tsx`, UI-настройка `pluginPanels.listViews`), группы по приложениям с подгруппой Older (свёрнутые хранятся в `pluginPanels.collapsedGroups`), строка с чипами, панель деталей с перетаскиваемой границей (`PaneResizeHandle.tsx`, ширина в `pluginPanels.paneWidths`). Тулбар принадлежит колонке списка и стоит только над ней, панель деталей и граница идут во всю высоту панели; на узкой панели выбранный MR заменяет список вместе с тулбаром. `route.ts` — пути `mr/<key>`, `discussion/<id|first>/<key>`, `job/<id>/<key>`. `DiscussionView.tsx` — обсуждение в диффе окружения (`experimental_Diff` с `experimental_lineComments`), `JobLogView.tsx` — хвост лога задания. `GitlabMarkdown.tsx` — тексты GitLab через `Markdown` хоста: в панели деталей на шаг мельче сообщений треда, длинные тела сворачиваются после 12 строк (Show more).
- `ui/row/*` — бейдж MR на строке треда (`experimental_threadRowMetadata`), сегмент над композером с переключателем Watch и строка во вкладке Info. MR ищется по ветке окружения треда в его приложении (`environmentMergeRequests`). Сервер подписан на `environment:changed` и сбрасывает строку окружения при смене ветки; данные идут из кэша на сервере Pult, машины не будятся.
- `ui/dashboard-route.ts` — путь панели к MR: `mr/<key>`; `mergeRequestKeyFromSubPath` разбирает `subPath` панели.

## Проверки

```sh
pnpm exec turbo run typecheck lint lint:type-aware test --filter=pult-plugin-pult--mr-dashboard
```

Тесты поднимают фейковый GitLab (`testing/fake-gitlab.ts`) на локальном порту.
