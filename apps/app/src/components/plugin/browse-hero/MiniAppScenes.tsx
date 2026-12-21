import { useLanguage } from "@/lib/i18n";
import type { ShowcaseScenes } from "@/components/showcase-hero/showcase-archetype";
import {
  Bar,
  SceneCard,
  SceneLabel,
} from "@/components/showcase-hero/scene-primitives";
import {
  accentInk,
  accentTint,
  neutral,
} from "@/components/showcase-hero/showcase-tokens";

interface SceneProps {
  accentToken: string;
}

function KanbanScene({ accentToken }: SceneProps) {
  const ru = useLanguage() === "ru";
  const columns = [
    { label: ru ? "План" : "Todo", cards: 3 },
    { label: ru ? "В работе" : "In progress", cards: 2, active: true },
    { label: ru ? "Проверка" : "Review", cards: 2 },
  ];
  return (
    <div className="grid h-full grid-cols-3 gap-1.5 p-2">
      {columns.map((column) => (
        <div key={column.label} className="flex min-w-0 flex-col gap-1.5">
          <div className="flex items-center gap-1">
            <SceneLabel>{column.label}</SceneLabel>
            <span className="text-2xs tabular-nums text-muted-foreground">
              {column.cards}
            </span>
          </div>
          {Array.from({ length: column.cards }, (_, index) => {
            const highlighted = column.active === true && index === 0;
            return (
              <SceneCard
                key={index}
                className="flex flex-col gap-1"
                style={
                  highlighted
                    ? {
                        background: accentTint(accentToken, 10),
                      }
                    : undefined
                }
              >
                <Bar width={index % 2 === 0 ? "82%" : "64%"} strength={16} />
                <div className="flex items-center gap-1">
                  <div
                    className="size-1.5 rounded-full"
                    style={{
                      background: highlighted
                        ? `var(${accentToken})`
                        : neutral(18),
                    }}
                  />
                  <Bar width="38%" strength={9} />
                </div>
              </SceneCard>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function DashboardScene({ accentToken }: SceneProps) {
  const ru = useLanguage() === "ru";
  const bars = [42, 61, 38, 78, 55, 88, 70];
  const stats = [
    { label: ru ? "Деплои" : "Deploys", value: "18" },
    { label: ru ? "Открытые PR" : "Open PRs", value: "7" },
    { label: ru ? "CI без ошибок" : "CI pass", value: "96%" },
  ];
  return (
    <div className="flex h-full flex-col gap-2 p-2">
      <div className="grid grid-cols-3 gap-1.5">
        {stats.map((stat, index) => (
          <SceneCard
            key={stat.label}
            className="flex flex-col gap-0.5"
            style={
              index === 2
                ? {
                    background: accentTint(accentToken, 10),
                  }
                : undefined
            }
          >
            <SceneLabel>{stat.label}</SceneLabel>
            <span
              className="text-xs font-semibold tabular-nums"
              style={{
                color: index === 2 ? accentInk(accentToken) : neutral(72),
              }}
            >
              {stat.value}
            </span>
          </SceneCard>
        ))}
      </div>
      <SceneCard className="flex min-h-0 flex-1 flex-col gap-1.5">
        <SceneLabel>{ru ? "Динамика" : "Throughput"}</SceneLabel>
        <div className="flex min-h-0 flex-1 items-end gap-1">
          {bars.map((height, index) => (
            <div
              key={index}
              className="flex-1 rounded-sm"
              style={{
                height: `${height}%`,
                background:
                  index === bars.length - 2
                    ? `var(${accentToken})`
                    : accentTint(accentToken, 26),
              }}
            />
          ))}
        </div>
      </SceneCard>
    </div>
  );
}

function VideoEditorScene({ accentToken }: SceneProps) {
  const ru = useLanguage() === "ru";
  const tracks = [
    {
      kind: "video",
      label: ru ? "Видео" : "Video",
      height: "h-3.5",
      clips: [
        { width: "24%", active: false },
        { width: "34%", active: true },
        { width: "18%", active: false },
      ],
    },
    {
      kind: "audio",
      label: ru ? "Звук" : "Audio",
      height: "h-2",
      clips: [
        { width: "42%", active: false },
        { width: "30%", active: false },
        { width: "16%", active: false },
      ],
    },
    {
      kind: "captions",
      label: ru ? "Титры" : "Captions",
      height: "h-1.5",
      clips: [
        { width: "16%", active: false },
        { width: "13%", active: false },
        { width: "19%", active: false },
        { width: "12%", active: false },
      ],
    },
  ];
  return (
    <div className="flex h-full flex-col gap-1.5 p-2">
      <div className="flex items-center gap-1">
        <SceneLabel>{ru ? "Презентация" : "Launch video"}</SceneLabel>
        <span
          className="ml-auto rounded-full px-1.5 py-0.5 font-mono text-2xs font-medium tabular-nums"
          style={{
            background: accentTint(accentToken, 16),
            color: accentInk(accentToken),
          }}
        >
          {ru ? "Черновик · 00:42" : "first cut · 00:42"}
        </span>
      </div>
      <SceneCard className="relative flex min-h-0 flex-1 flex-col justify-center gap-2">
        <div
          className="pointer-events-none absolute inset-y-1 left-[52%] w-px"
          style={{ background: `var(${accentToken})` }}
          aria-hidden
        />
        {tracks.map((track) => (
          <div
            key={track.kind}
            className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-1.5"
          >
            <span className="text-2xs font-medium text-muted-foreground">
              {track.label}
            </span>
            <div className={`flex ${track.height} items-stretch gap-0.5`}>
              {track.clips.map((clip, index) => (
                <span
                  key={index}
                  className="rounded-sm"
                  style={{
                    width: clip.width,
                    background:
                      track.kind === "audio"
                        ? accentTint("--success", 30)
                        : clip.active
                          ? accentTint(accentToken, 36)
                          : neutral(track.kind === "captions" ? 16 : 12),
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </SceneCard>
      <div
        className="flex items-center gap-1.5 rounded-md px-1.5 py-1"
        style={{ background: accentTint(accentToken, 7) }}
      >
        <span className="text-2xs text-muted-foreground">
          {ru ? "Титры и музыка добавлены" : "captions and music added"}
        </span>
        <span
          className="text-2xs font-medium"
          style={{ color: accentInk(accentToken) }}
        >
          {ru ? "Идёт монтаж" : "Rendering first cut"}
        </span>
      </div>
    </div>
  );
}

function ChiefOfStaffScene({ accentToken }: SceneProps) {
  const ru = useLanguage() === "ru";
  const lanes = [
    { worktree: "feat/billing", agents: 4, progress: 72, blocked: false },
    { worktree: "fix/auth", agents: 3, progress: 45, blocked: true },
    { worktree: "chore/deps", agents: 5, progress: 88, blocked: false },
  ];
  return (
    <div className="flex h-full flex-col gap-1.5 p-2">
      <div className="flex items-center justify-between">
        <SceneLabel>{ru ? "Задачи агентов" : "Working for you"}</SceneLabel>
        <span
          className="rounded-full px-1.5 py-0.5 text-2xs font-medium tabular-nums"
          style={{
            background: accentTint(accentToken, 14),
            color: accentInk(accentToken),
          }}
        >
          {ru ? "12 в работе" : "12 running"}
        </span>
      </div>
      {lanes.map((lane) => (
        <SceneCard key={lane.worktree} className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <span className="font-mono text-2xs text-muted-foreground">
              {lane.worktree}
            </span>
            {lane.blocked ? (
              <span
                className="ml-auto rounded-sm px-1 text-2xs font-medium"
                style={{
                  background: accentTint("--warning", 18),
                  color: accentInk("--warning"),
                }}
              >
                {ru ? "Нужно решение" : "needs you"}
              </span>
            ) : (
              <span className="ml-auto text-2xs tabular-nums text-muted-foreground">
                {ru ? `Агентов: ${lane.agents}` : `${lane.agents} agents`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-0.5">
            {Array.from({ length: lane.agents }, (_, index) => (
              <div
                key={index}
                className="h-1.5 flex-1 overflow-hidden rounded-full"
                style={{ background: neutral(8) }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(18, (lane.progress + index * 9) % 100)}%`,
                    background:
                      index === 0
                        ? `var(${accentToken})`
                        : accentTint(accentToken, 34),
                  }}
                />
              </div>
            ))}
          </div>
        </SceneCard>
      ))}
    </div>
  );
}

function PrototypingLabScene({ accentToken }: SceneProps) {
  const ru = useLanguage() === "ru";
  const prototypes = [
    { name: ru ? "По шагам" : "Guided", state: "ready" },
    { name: ru ? "Один экран" : "One page", state: "ready" },
    { name: ru ? "Экспресс" : "Express", state: "building" },
  ];
  return (
    <div className="flex h-full flex-col gap-1.5 p-2">
      <div className="flex items-center gap-1.5">
        <SceneLabel>{ru ? "Оформление заказа" : "Checkout flow"}</SceneLabel>
        <span
          className="ml-auto rounded-full px-1.5 py-0.5 text-2xs font-medium"
          style={{
            background: accentTint(accentToken, 14),
            color: accentInk(accentToken),
          }}
        >
          {ru ? "3 прототипа" : "3 prototypes"}
        </span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-3 gap-1">
        {prototypes.map((prototype, index) => {
          const ready = prototype.state === "ready";
          return (
            <SceneCard
              key={prototype.name}
              className="flex min-h-0 flex-col gap-1 p-1.5"
              style={
                ready
                  ? {
                      background: accentTint(accentToken, 10),
                    }
                  : undefined
              }
            >
              <div className="flex items-center gap-1">
                <span
                  className="size-1.5 rounded-full"
                  style={{
                    background: ready ? `var(${accentToken})` : neutral(24),
                  }}
                />
                <span
                  className="text-2xs font-medium"
                  style={{
                    color: ready
                      ? accentInk(accentToken)
                      : "var(--muted-foreground)",
                  }}
                >
                  {prototype.name}
                </span>
              </div>
              <SceneLabel>
                {ru ? (ready ? "готов" : "в работе") : prototype.state}
              </SceneLabel>
              <Bar width={index % 2 === 0 ? "78%" : "62%"} strength={14} />
              <Bar width={index % 2 === 0 ? "58%" : "74%"} strength={10} />
              <div className="mt-auto flex min-h-0 flex-1 flex-col gap-1 p-1">
                <Bar width="72%" strength={12} />
                <Bar width="48%" strength={8} />
              </div>
              <div
                className="h-1 overflow-hidden rounded-full"
                style={{ background: neutral(8) }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: ready ? "100%" : "58%",
                    background: ready
                      ? `var(${accentToken})`
                      : accentTint(accentToken, 34),
                  }}
                />
              </div>
            </SceneCard>
          );
        })}
      </div>

      <div
        className="flex items-center gap-1.5 rounded-md px-1.5 py-1"
        style={{ background: accentTint(accentToken, 7) }}
      >
        <span className="text-2xs text-muted-foreground">
          {ru ? "Готовы 2 прототипа" : "2 prototypes ready"}
        </span>
        <span
          className="text-2xs font-medium"
          style={{ color: accentInk(accentToken) }}
        >
          {ru ? "Сравнить рядом" : "Compare side by side"}
        </span>
      </div>
    </div>
  );
}

function InboxScene({ accentToken }: SceneProps) {
  const ru = useLanguage() === "ru";
  const rows = [
    { width: "76%", kind: "bug", cluster: "×4", active: true },
    { width: "58%", kind: "question", cluster: null, active: false },
    { width: "68%", kind: "bug", cluster: "×2", active: false },
  ];
  return (
    <div className="flex h-full flex-col gap-1.5 p-2">
      <div className="flex items-center gap-1">
        <SceneLabel>{ru ? "Входящие" : "Inbox"}</SceneLabel>
        <span
          className="ml-auto rounded-full px-1.5 py-0.5 text-2xs font-medium tabular-nums"
          style={{
            background: accentTint(accentToken, 14),
            color: accentInk(accentToken),
          }}
        >
          {ru ? "Открыто 9" : "9 open"}
        </span>
      </div>
      {rows.map((row, index) => (
        <SceneCard
          key={index}
          className="flex items-center gap-1.5"
          style={
            row.active
              ? {
                  background: accentTint(accentToken, 10),
                }
              : undefined
          }
        >
          <span
            className="rounded-sm px-1 py-0.5 text-2xs font-medium"
            style={
              row.kind === "bug"
                ? {
                    background: accentTint(accentToken, 18),
                    color: accentInk(accentToken),
                  }
                : { background: neutral(7), color: "var(--muted-foreground)" }
            }
          >
            {ru ? (row.kind === "bug" ? "ошибка" : "вопрос") : row.kind}
          </span>
          <Bar width={row.width} strength={row.active ? 22 : 14} />
          {row.cluster !== null ? (
            <span className="ml-auto shrink-0 text-2xs tabular-nums text-muted-foreground">
              {row.cluster}
            </span>
          ) : null}
        </SceneCard>
      ))}
      <div
        className="mt-auto flex items-center gap-1.5 rounded-md px-1.5 py-1"
        style={{ background: accentTint(accentToken, 7) }}
      >
        <span className="font-mono text-2xs text-muted-foreground">
          {ru ? "Ответ подготовлен" : "reply drafted"}
        </span>
        <span
          className="text-2xs font-medium"
          style={{ color: accentInk(accentToken) }}
        >
          {ru ? "Открыт тред для исправления" : "Fix thread opened"}
        </span>
      </div>
    </div>
  );
}

export const MINI_APP_SCENES: ShowcaseScenes = {
  "kanban-board": KanbanScene,
  "live-dashboard": DashboardScene,
  "chief-of-staff": ChiefOfStaffScene,
  "video-editor": VideoEditorScene,
  "prototyping-lab": PrototypingLabScene,
  "support-inbox": InboxScene,
};
