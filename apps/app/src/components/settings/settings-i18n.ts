import {
  useLanguage,
  english,
  translateRussian,
  type Translate,
} from "@/lib/i18n";
import {
  settingDescriptions,
  FOLLOW_UP_BEHAVIOR_OPTIONS,
} from "./setting-descriptions";

const descriptions: Readonly<Record<string, string>> = {
  [settingDescriptions["Commits to the default branch"]]:
    "Перед коммитом, слиянием или отправкой в основную ветку агент может запросить подтверждение или создать отдельную ветку.",
  [settingDescriptions["Branch name pattern"]]:
    "Шаблон имени новой ветки. <type> обозначает тип коммита, например fix или feat. <slug> обозначает его краткое описание.",
  [settingDescriptions["Keep the default branch fresh"]]:
    "Получать изменения из origin в фоне и обновлять основную ветку без слияния. При локальных изменениях, неотправленных коммитах или расхождении веток обновление пропускается.",
  [settingDescriptions["Default branch refresh"]]:
    "Как часто обновлять основную ветку. Перед созданием worktree ветка обновляется дополнительно.",
  [settingDescriptions["Interface language"]]:
    "Во всех окнах и на всех устройствах. Язык ответов агентов не изменится.",
  [settingDescriptions["Palette"]]:
    "Палитра задаёт цвета интерфейса и подсветку синтаксиса в изменениях и файлах. Выбери готовую или создай свою по описанию.",
  [settingDescriptions["Dark palette"]]:
    "Отдельная палитра для тёмной темы. Учитывает системные настройки.",
  [settingDescriptions["Palette file"]]:
    "Сохрани палитру в CSS, загрузи из файла или создай копию для редактирования.",
  [settingDescriptions["Favicon color"]]:
    "Цвет значка помогает различать вкладки с разными экземплярами Pult.",
  [settingDescriptions["Fade inactive splits"]]:
    "Затемняет панели, которые сейчас не в фокусе.",
  [settingDescriptions["Chat width"]]:
    "Максимальная ширина сообщений и поля ввода на больших экранах.",
  [settingDescriptions["Contrast"]]: "Настрой контраст заливки, границ и фона.",
  [settingDescriptions["Panel animations"]]:
    "Скорость открытия и закрытия боковых панелей. Сдвинь ползунок влево до конца, чтобы выключить анимацию.",
  [settingDescriptions["Navigation"]]:
    "Плагин для навигации по тредам, плагинам и skills в боковой панели.",
  [settingDescriptions["Sidebar thread list"]]:
    "Плагин для отображения тредов в боковой панели.",
  [settingDescriptions["Show Needs you and Working sections"]]:
    "Треды, где нужен ответ или подтверждение, появятся вверху с текстом запроса. Запущенные треды попадут в раздел «В работе», остальные — в «В простое». Закреплённые останутся на месте.",
  [settingDescriptions["Badge for new features"]]:
    "Показывает, сколько функций добавилось с последнего открытия раздела «Что нового в Pult».",
  [settingDescriptions["Source code"]]:
    "Автоматический выбор, встроенный просмотрщик Pult или плагин для этого устройства.",
  [settingDescriptions["Diffs"]]:
    "Для изменений в тредах, на панели изменений и в плагинах.",
  [settingDescriptions["Composer"]]:
    "Поле ввода в тредах, при их создании и редактировании сообщений.",
  [settingDescriptions["Sidebar footer"]]:
    "Перетаскивай элементы, чтобы изменить порядок.",
  [settingDescriptions["Interface font"]]:
    "Весь текст, кроме кода и терминала. Размер влияет на масштаб интерфейса.",
  [settingDescriptions["Prompt font"]]:
    "Только поле ввода. В режиме «Авто» используется размер шрифта интерфейса.",
  [settingDescriptions["Monospace font"]]:
    "Код, изменения, просмотр файлов и терминал. Размер применяется к коду.",
  [settingDescriptions["Terminal font size"]]:
    "Размер текста в терминале задаётся отдельно от кода и изменений.",
  [settingDescriptions["Wrap code by default"]]:
    "Переносить длинные строки в коде, изменениях и файлах. В каждом окне перенос можно переключить отдельно.",
  [settingDescriptions["Font smoothing"]]:
    "Более тонкое сглаживание текста в оттенках серого в macOS.",
  [settingDescriptions["Default thread followup behavior"]]:
    "Что делает Enter, пока агент работает. Для одного сообщения это можно изменить рядом с кнопкой отправки.",
  [settingDescriptions["Thread archive confirmation"]]:
    "Спрашивать перед архивацией треда с незаархивированными дочерними тредами.",
  [settingDescriptions["Snooze presets"]]:
    "Варианты в меню «Отложить». Пункт «Выбрать время» всегда последний.",
  [settingDescriptions["Show messages from before a context clear"]]:
    "Старые сообщения остаются видны тебе. Агент их не видит.",
  [settingDescriptions["Resume interrupted threads after a restart"]]:
    "Возобновить прерванные обновлением или сбоем треды и сообщить агенту, где прервалась работа. Сообщения из очереди отправятся следом.",
  [settingDescriptions["Tool timeline"]]:
    "Выбери объём сведений о вызовах. Скрытые вызовы можно развернуть одной строкой.",
  [settingDescriptions["Setup guide"]]:
    "Заново выбери агентов, плагины и проекты или пройди тур по рабочему экрану и новым возможностям.",
  [settingDescriptions["Automatic sign-in"]]:
    "Pult сам входит на эти сайты, когда они просят логин. Пароли хранятся в Keychain.",
  [settingDescriptions["Keep sessions between restarts"]]:
    "Сайты, где ты уже вошёл, не попросят логин после перезапуска Pult.",
  [settingDescriptions["Open links in the in-app browser"]]:
    "Открывать веб-страницы внутри Pult.",
  [settingDescriptions["Terminal renderer"]]:
    "Изменение применяется к новым вкладкам терминала. Открытые сохраняют свой движок даже после переподключения.",
  [settingDescriptions["Copy on select"]]:
    "Копировать выделенный текст в терминале и показывать уведомление. В Linux вставка средней кнопкой мыши работает независимо.",
  [settingDescriptions["Streamer mode"]]:
    "Скрывать модели из config.json в меню выбора модели при демонстрации экрана.",
  [settingDescriptions["Show diagnostic events"]]:
    "Показывать выбор environment для provider и необработанные события для диагностики.",
  [settingDescriptions["Allow faster service tiers"]]:
    "Выключи, чтобы все новые запросы, включая очередь и автоматизации, использовали стандартный режим.",
  [settingDescriptions["Release idle agent sessions"]]:
    "Останавливать неактивных агентов для экономии памяти. История сохранится, работа продолжится со следующего сообщения. Проверка каждые 5 минут.",
  [settingDescriptions["Collapse finished turns"]]:
    "Сворачивать действия агента в одну строку и оставлять видимым итоговый ответ.",
  [settingDescriptions["Show keyboard hints when holding CMD / Control"]]:
    "Показывать сочетания клавиш, если удерживать Command или Control.",
  [settingDescriptions["Thread title rules"]]:
    "Формат, длина и язык названий. Оставь поле пустым для стандартных правил.",
  [settingDescriptions["File openers"]]:
    "Подбирать плагин автоматически или задать его для каждого типа файлов. Для разового выбора нажми правой кнопкой на ссылку.",
  [settingDescriptions["App links"]]:
    "Pult спрашивает разрешение перед открытием ссылок вроде linear:// в других приложениях. Разрешения действуют только на этом устройстве.",
  [FOLLOW_UP_BEHAVIOR_OPTIONS[0].description]:
    "Enter ставит сообщение в очередь до завершения работы. ⌘Enter (Ctrl+Enter в Windows и Linux) передаёт уточнение сразу.",
  [FOLLOW_UP_BEHAVIOR_OPTIONS[1].description]:
    "Enter передаёт уточнение сразу. ⌘Enter (Ctrl+Enter в Windows и Linux) ставит сообщение в очередь.",
  [FOLLOW_UP_BEHAVIOR_OPTIONS[2].description]:
    "Enter останавливает работу и отправляет сообщение следующим запросом. ⌘Enter (Ctrl+Enter в Windows и Linux) ставит его в очередь.",
};

export const translateRussianSetting: Translate = (text) =>
  Object.hasOwn(descriptions, text)
    ? descriptions[text]
    : translateRussian(text);

export function useSettingsTranslate(): Translate {
  return useLanguage() === "ru" ? translateRussianSetting : english;
}
