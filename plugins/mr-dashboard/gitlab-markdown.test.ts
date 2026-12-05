import { describe, expect, it } from "vitest";
import {
  buildUploadProxyUrl,
  gitlabMarkdownForAgents,
  gitlabMarkdownToText,
  parseUploadPath,
  parseUploadProxyQuery,
  prepareGitlabMarkdown,
  projectLinksFromMergeRequestUrl,
  type GitlabUpload,
} from "./gitlab-markdown";
import {
  CHECK_BOT_COMMENT,
  LONG_DESCRIPTION,
  REVIEW_BOT_COMMENT,
  SUGGESTION_COMMENT,
} from "./testing/rich-text-fixtures";

const LINKS = {
  hostWebUrl: "https://git.example.test",
  projectWebUrl: "https://git.example.test/acme/storefront",
};

const uploadUrl = (upload: GitlabUpload) =>
  `https://pult.example.test/upload?secret=${upload.secret}&file=${encodeURIComponent(upload.filename)}`;

function prepare(source: string): string {
  return prepareGitlabMarkdown(source, { links: LINKS, uploadUrl });
}

describe("projectLinksFromMergeRequestUrl", () => {
  it("выделяет адрес проекта и хоста из ссылки на MR", () => {
    expect(
      projectLinksFromMergeRequestUrl(
        "https://git.example.test/gitlab/acme/storefront/-/merge_requests/42",
        "acme/storefront",
      ),
    ).toEqual({
      hostWebUrl: "https://git.example.test/gitlab",
      projectWebUrl: "https://git.example.test/gitlab/acme/storefront",
    });
  });

  it("возвращает null, если путь проекта не совпадает со ссылкой", () => {
    expect(
      projectLinksFromMergeRequestUrl(
        "https://git.example.test/other/app/-/merge_requests/1",
        "acme/storefront",
      ),
    ).toBeNull();
    expect(
      projectLinksFromMergeRequestUrl("https://git.example.test/x", "x"),
    ).toBeNull();
  });
});

describe("prepareGitlabMarkdown: ссылки GitLab", () => {
  it("превращает @user, !MR, #issue, чужой проект и SHA в ссылки на сайт", () => {
    const output = prepare(
      "See !41, #7, acme/billing!12, acme/billing#3, 1a2b3c4d and @dev-b.",
    );

    expect(output).toContain(
      '<a href="https://git.example.test/acme/storefront/-/merge_requests/41">!41</a>',
    );
    expect(output).toContain(
      '<a href="https://git.example.test/acme/storefront/-/issues/7">#7</a>',
    );
    expect(output).toContain(
      '<a href="https://git.example.test/acme/billing/-/merge_requests/12">acme/billing!12</a>',
    );
    expect(output).toContain(
      '<a href="https://git.example.test/acme/billing/-/issues/3">acme/billing#3</a>',
    );
    expect(output).toContain(
      '<a href="https://git.example.test/acme/storefront/-/commit/1a2b3c4d">1a2b3c4d</a>',
    );
    expect(output).toContain(
      '<a href="https://git.example.test/dev-b">@dev-b</a>.',
    );
  });

  it("не трогает почту, HTML-сущности, слова из hex-букв, числа и @all", () => {
    const text =
      "Mail dev@example.test, entity &#45;, word deadbeef, number 1234567, ping @all.";

    expect(prepare(text)).toBe(text);
  });

  it("не ставит ссылки внутри кода, ссылок, URL и существующих <a>", () => {
    const text = [
      "`!41 @dev-b`",
      "[see !41](https://example.test/a)",
      "https://example.test/acme/storefront#7",
      '<a href="https://example.test">!41 @dev-b</a>',
      "<code>#7</code>",
      "```",
      "!41 @dev-b :smile:",
      "```",
    ].join("\n");

    expect(prepare(text)).toBe(text);
  });
});

describe("prepareGitlabMarkdown: адреса картинок и ссылок", () => {
  it("ведёт загрузки /uploads через прокси, а прочие относительные пути — на сайт", () => {
    const output = prepare(
      [
        "![shot](/uploads/0123456789abcdef0123456789abcdef/a%20b(1).png)",
        "[log](/uploads/0123456789abcdef0123456789abcdef/build.log)",
        "[docs](docs/readme.md) and [root](/acme/other) and [anchor](#top)",
        '<img src="/uploads/fedcba9876543210fedcba9876543210/after.png" width="320">',
        '<a href="/acme/storefront/-/pipelines/9">pipeline</a>',
      ].join("\n"),
    );

    expect(output).toContain(
      "![shot](https://pult.example.test/upload?secret=0123456789abcdef0123456789abcdef&file=a%20b%281%29.png)",
    );
    expect(output).toContain(
      "[log](https://git.example.test/acme/storefront/uploads/0123456789abcdef0123456789abcdef/build.log)",
    );
    expect(output).toContain(
      "[docs](https://git.example.test/acme/storefront/-/blob/HEAD/docs/readme.md)",
    );
    expect(output).toContain("[root](https://git.example.test/acme/other)");
    expect(output).toContain("[anchor](#top)");
    expect(output).toContain(
      '<img src="https://pult.example.test/upload?secret=fedcba9876543210fedcba9876543210&amp;file=after.png" width="320">',
    );
    expect(output).toContain(
      '<a href="https://git.example.test/acme/storefront/-/pipelines/9">pipeline</a>',
    );
  });

  it("без адреса проекта оставляет пути как есть", () => {
    const text = "![shot](/uploads/0123456789abcdef0123456789abcdef/a.png) !41";

    expect(prepareGitlabMarkdown(text, { links: null, uploadUrl: null })).toBe(
      text,
    );
  });

  it("не меняет javascript-ссылки: их вырезает санитайзер Pult", () => {
    expect(prepare("[x](javascript:alert(1))")).toBe(
      "[x](javascript:alert(1))",
    );
  });
});

describe("prepareGitlabMarkdown: эмодзи и предложения правок", () => {
  it("заменяет известные шорткоды, неизвестные оставляет", () => {
    expect(
      prepare(":thumbsup: :+1: :no_entry_sign: :not_an_emoji: 10:30:45"),
    ).toBe("👍 👍 🚫 :not_an_emoji: 10:30:45");
  });

  it("показывает блок suggestion как дифф с добавленными строками", () => {
    const output = prepare(SUGGESTION_COMMENT);

    expect(output).toContain(
      "**Suggested change**\n\n```diff\n+  const label = formatPrice(total, currency);\n```",
    );
    expect(output).not.toContain("```suggestion");
  });

  it("пустой suggestion описывает удаление строки", () => {
    expect(prepare("```suggestion:-0+0\n```")).toBe(
      "**Suggested change:** remove the line",
    );
  });

  it("сохраняет префикс цитаты у suggestion внутри цитаты", () => {
    expect(prepare("> ```suggestion\n> fixed();\n> ```")).toBe(
      "> **Suggested change**\n>\n> ```diff\n> +fixed();\n> ```",
    );
  });

  it("незакрытый блок кода остаётся кодом до конца текста", () => {
    const text = "```ts\nconst a = '!41 :smile:';";

    expect(prepare(text)).toBe(text);
  });
});

describe("prepareGitlabMarkdown: комментарии ботов", () => {
  it("сохраняет HTML бота, меняя только эмодзи и ссылки", () => {
    const output = prepare(CHECK_BOT_COMMENT);

    expect(output).toContain("<td>🚫</td>");
    expect(output).toContain(
      '<th width="100%" data-danger-table="true">Fails</th>',
    );
    expect(output).toContain("<!--\n  1 failure");
    expect(output).toContain(
      'against <a href="https://git.example.test/acme/storefront/-/commit/3f9a2c1d0e8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f">3f9a2c1d0e8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f</a>',
    );
  });

  it("не добавляет обработчиков и не трогает script", () => {
    const output = prepare(REVIEW_BOT_COMMENT);

    expect(output).toContain('<script>alert("boom")</script>');
    expect(output).toContain("<details>\n<summary>Type errors (2)</summary>");
  });
});

describe("gitlabMarkdownToText", () => {
  it("снимает HTML с комментария бота и оставляет читаемый текст", () => {
    const text = gitlabMarkdownToText(CHECK_BOT_COMMENT, LINKS);

    expect(text).not.toMatch(/<[a-z/!]/i);
    expect(text).toContain("🚫");
    expect(text).toContain(
      "The description has no screenshot or video of the change.",
    );
    expect(text).toContain(
      "Rule from ops/checks (https://gitlab.example.test/acme/ops/checks).",
    );
    expect(text).toContain(
      "Generated by 🚫 checkbot (https://checks.example.test/js)",
    );
    expect(text).not.toContain("DangerID");
  });

  it("собирает ячейки таблицы через | и не ломает Markdown-таблицы", () => {
    expect(
      gitlabMarkdownToText(
        "<table><tr><td>A</td><td>B</td></tr></table>\n\n| x | y |\n| - | - |",
        LINKS,
      ),
    ).toBe("A | B\n\n| x | y |\n| - | - |");
  });

  it("показывает картинки подписью, suggestion — строками с плюсом, код оставляет", () => {
    const text = gitlabMarkdownToText(SUGGESTION_COMMENT, LINKS);

    expect(text).toContain(
      "Suggested change:\n+  const label = formatPrice(total, currency);",
    );
    expect(text).toContain("[image: cart total]");
    expect(text).toContain("Ctrl + S saves, H2O and x2.");
    expect(gitlabMarkdownToText("`<slug>` and <slug>", LINKS)).toBe(
      "`<slug>` and",
    );
  });

  it("вырезает содержимое script и style и раскрывает сущности", () => {
    expect(
      gitlabMarkdownToText(
        "a<script>alert(1)</script>b<style>p{}</style> &amp; &lt;tag&gt; &#x1F680;",
        null,
      ),
    ).toBe("ab & <tag> 🚀");
  });
});

describe("gitlabMarkdownForAgents", () => {
  it("переводит HTML в Markdown и делает загрузки абсолютными", () => {
    const markdown = gitlabMarkdownForAgents(LONG_DESCRIPTION, LINKS);

    expect(markdown).toContain("**Screenshots**");
    expect(markdown).toContain(
      "![Cart after the fix](https://git.example.test/acme/storefront/uploads/fedcba9876543210fedcba9876543210/after.png)",
    );
    expect(markdown).toContain("| Coupon | 10 USD → 10 EUR | 10 USD |");
    expect(markdown).toContain("Closes #12. Follows up on !38 by @dev-c.");
    expect(markdown).not.toMatch(/<\/?(details|summary|img)/);
  });

  it("сохраняет ссылки и выделение из HTML", () => {
    expect(
      gitlabMarkdownForAgents(
        '<p>Run <a href="/acme/storefront/-/jobs/5">job</a>, <b>now</b><br>please</p>',
        LINKS,
      ),
    ).toBe(
      "Run [job](https://git.example.test/acme/storefront/-/jobs/5), **now**\nplease",
    );
  });
});

describe("ссылка на прокси загрузок", () => {
  it("кодирует путь проекта и имя файла и разбирается обратно", () => {
    const url = buildUploadProxyUrl(
      { origin: "http://127.0.0.1:5000", pluginId: "pult--mr-dashboard" },
      {
        sourceId: "src_abc",
        projectPath: "acme/storefront",
        upload: {
          secret: "0123456789abcdef0123456789abcdef",
          filename: "a b&c.png",
        },
      },
    );

    expect(
      url.startsWith(
        "http://127.0.0.1:5000/api/v1/plugins/pult--mr-dashboard/http/upload?",
      ),
    ).toBe(true);
    expect(parseUploadProxyQuery(new URL(url).searchParams)).toEqual({
      sourceId: "src_abc",
      projectPath: "acme/storefront",
      upload: {
        secret: "0123456789abcdef0123456789abcdef",
        filename: "a b&c.png",
      },
    });
  });

  it.each([
    ["source=src&project=acme/app&secret=zz&file=a.png", "секрет не hex"],
    [
      "source=src&project=acme/app&secret=0123456789abcdef&file=../a",
      "файл с путём",
    ],
    [
      "source=src&project=../etc&secret=0123456789abcdef&file=a.png",
      "проект с ../",
    ],
    [
      "source=src&project=app&secret=0123456789abcdef&file=a.png",
      "проект без группы",
    ],
    [
      "source=s%2Fx&project=acme/app&secret=0123456789abcdef&file=a.png",
      "источник со слэшем",
    ],
    ["project=acme/app&secret=0123456789abcdef&file=a.png", "нет источника"],
  ])("отклоняет запрос %s (%s)", (query) => {
    expect(parseUploadProxyQuery(new URLSearchParams(query))).toBeNull();
  });

  it("разбирает оба формата пути загрузки GitLab", () => {
    expect(
      parseUploadPath("/uploads/0123456789abcdef/screen%20shot.png"),
    ).toEqual({ secret: "0123456789abcdef", filename: "screen shot.png" });
    expect(
      parseUploadPath("/-/project/12/uploads/0123456789abcdef/a.png"),
    ).toEqual({ secret: "0123456789abcdef", filename: "a.png" });
    expect(parseUploadPath("/uploads/0123456789abcdef/%2e%2e")).toBeNull();
    expect(parseUploadPath("/uploads/short/a.png")).toBeNull();
  });
});
