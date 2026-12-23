import type { InterfaceLanguage } from "@pult/domain";

export interface CommitDay<Commit> {
  key: string;
  label: string;
  isToday: boolean;
  commits: Commit[];
}

const commitPlural = new Intl.PluralRules("ru");

export function formatCommitCount(
  count: number,
  language: InterfaceLanguage,
): string {
  if (language !== "ru") return `${count} commit${count === 1 ? "" : "s"}`;
  const form = commitPlural.select(count);
  return `${count} ${form === "one" ? "коммит" : form === "few" ? "коммита" : "коммитов"}`;
}

export function formatCommitTime(
  timestamp: number,
  language: InterfaceLanguage,
): string {
  return new Date(timestamp).toLocaleTimeString(
    language === "ru" ? "ru" : undefined,
    { hour: "numeric", minute: "2-digit" },
  );
}

function formatDay(
  date: Date,
  now: Date,
  language: InterfaceLanguage,
  month: "long" | "short",
): string {
  return date.toLocaleDateString(language, {
    month,
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

export function formatCommitDate(
  timestamp: number,
  language: InterfaceLanguage,
): string {
  const day = formatDay(new Date(timestamp), new Date(), language, "short");
  return `${day}, ${formatCommitTime(timestamp, language)}`;
}

function startOfDay(date: Date, dayOffset = 0): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + dayOffset,
  ).getTime();
}

export function groupCommitsByDay<Commit extends { authoredAt: number }>(
  commits: readonly Commit[],
  now: number,
  language: InterfaceLanguage,
): CommitDay<Commit>[] {
  const nowDate = new Date(now);
  const today = startOfDay(nowDate);
  const yesterday = startOfDay(nowDate, -1);
  const byDay = new Map<number, Commit[]>();
  for (const commit of commits) {
    const day = startOfDay(new Date(commit.authoredAt));
    const existing = byDay.get(day);
    if (existing === undefined) byDay.set(day, [commit]);
    else existing.push(commit);
  }
  const ru = language === "ru";
  return [...byDay]
    .sort(([left], [right]) => right - left)
    .map(([day, dayCommits]) => {
      const date = formatDay(new Date(day), nowDate, language, "long");
      const relative =
        day === today
          ? ru
            ? "Сегодня"
            : "Today"
          : day === yesterday
            ? ru
              ? "Вчера"
              : "Yesterday"
            : null;
      return {
        key: String(day),
        label: relative === null ? date : `${relative}, ${date}`,
        isToday: day === today,
        commits: dayCommits,
      };
    });
}
