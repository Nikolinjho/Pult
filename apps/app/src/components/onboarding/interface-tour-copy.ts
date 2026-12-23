import { useLanguage } from "@/lib/i18n";

const english = {
  label: "Interface tour",
  featuresLabel: "New features",
  showFeatures: "What’s new",
  back: "Back",
  next: "Next",
  skip: "Skip",
  finish: "Finish",
  close: "Close tour",
  progress: (step: number, total: number) => `Step ${step} of ${total}`,
  hint: "Select the highlight or Next to move on. The tour won’t send anything.",
  replay: "Replay this tour in Settings → General.",
  waiting: "Finding controls…",
  unavailable: "No controls are visible here",
  start: {
    title: "Start a thread",
    body: "Use New thread for a separate task. It opens a draft. The thread starts when you send your first message.",
  },
  project: {
    title: "Choose where the agent works",
    body: "Pick the project with the files you need. For a question that doesn’t need a repository, choose No project.",
  },
  prompt: {
    title: "Describe the task",
    body: "Type a goal and say how to check the result. Try “Find the failing test and explain why it fails.” Send the message to start a thread.",
  },
  followUp: {
    title: "Continue the conversation",
    body: "Add details or ask for a change here. The agent can use the earlier messages in this thread.",
  },
  model: {
    title: "Choose a model",
    body: "Open this menu to pick a model for your agent. Some models also let you adjust the reasoning effort.",
  },
  threads: {
    title: "Return to a task",
    body: "Open a thread here to read the reply or continue working. You can switch tasks while an agent is running.",
  },
  sidebar: {
    title: "Open the sidebar",
    body: "Use this button to see your navigation shortcuts and return to other tasks.",
  },
  plugins: {
    title: "Explore plugins",
    body: "Open Plugins to find tools and turn them on or off. You can change the choices you made during setup.",
  },
  mr: {
    title: "Review a merge request",
    body: "Open the MR dashboard and pick a merge request. Check the pipeline status and read the changes before reviewing.",
  },
  diff: {
    title: "Check what changed",
    body: "Open Diff and pick a changed file. Review the added and removed lines before committing.",
  },
  files: {
    title: "Find a file",
    body: "Open Files to browse the workspace tree. Search by name and select a file to preview it beside the conversation.",
  },
  tools: {
    title: "Open the right panel",
    body: "Use tools beside your conversation. In a thread, the Git and Files plugins add Diff for changed lines and Files for the workspace tree.",
  },
  tab: {
    title: "Open another tool",
    body: "Use the plus button to open a tool. In a thread with the Git and Files plugins, Diff shows changed lines and Files shows the workspace tree.",
  },
  environment: {
    title: "Keep tasks apart",
    body: "Pick a project, then run each task in its own Git worktree. That way, agents won’t change each other’s files.",
  },
  permissions: {
    title: "Decide when the agent asks",
    body: "Choose what the agent does on its own and when it needs your approval. With Full Access, it never asks.",
  },
  actions: {
    title: "Add more to a request",
    body: "Use the plus button to attach files, pick a skill, ask for a plan first or set up an automation.",
  },
  menu: {
    title: "Find more in the sidebar",
    body: "Open Automations to run tasks on a schedule and What’s in Pult to see every feature. In Settings → Concurrency limit, choose how many threads and git pushes run at once.",
  },
  automations: {
    title: "Run tasks on a schedule",
    body: "Open Automations to run a prompt or a script at the times you choose. You don’t need to start each thread yourself.",
  },
  phone: {
    title: "Continue on your phone",
    body: "Connect your phone here. You can read replies, answer the agent’s questions and start tasks away from your computer.",
  },
  limits: {
    title: "Keep your computer responsive",
    body: "When too many threads or git pushes run at once, the rest wait. The limits depend on this computer’s memory. Change them in Settings → Concurrency limit.",
  },
  features: {
    title: "Find everything else",
    body: "What’s in Pult lists the features and marks new ones. Open a feature and select Show me to go to it.",
  },
};

const russian: typeof english = {
  label: "Тур по интерфейсу",
  featuresLabel: "Новые возможности",
  showFeatures: "Что нового",
  back: "Назад",
  next: "Далее",
  skip: "Пропустить",
  finish: "Готово",
  close: "Закрыть тур",
  progress: (step, total) => `Шаг ${step} из ${total}`,
  hint: "Нажимай на подсветку или «Далее». Во время тура ничего не отправится.",
  replay: "Повторить тур можно в настройках → Основные.",
  waiting: "Ищем элементы интерфейса…",
  unavailable: "На этом экране пока нечего показать",
  start: {
    title: "Начни новый тред",
    body: "Для отдельной задачи нажми «Новый тред». Откроется черновик. Тред появится после отправки первого сообщения.",
  },
  project: {
    title: "Выбери, где будет работать агент",
    body: "Выбери проект с нужными файлами. Если для вопроса не нужен репозиторий, выбери «Без проекта».",
  },
  prompt: {
    title: "Опиши задачу",
    body: "Напиши, что сделать и как проверить результат. Например, «Найди упавший тест и объясни причину ошибки». Чтобы начать тред, отправь сообщение.",
  },
  followUp: {
    title: "Продолжи разговор",
    body: "Добавь детали или попроси изменить результат. Агент может опираться на предыдущие сообщения в этом треде.",
  },
  model: {
    title: "Выбери модель",
    body: "Открой меню и выбери модель для своего агента. У некоторых моделей можно настроить уровень reasoning.",
  },
  threads: {
    title: "Вернись к задаче",
    body: "Открой тред из списка, чтобы прочитать ответ или продолжить работу. Пока агент занят, можно переключиться на другую задачу.",
  },
  sidebar: {
    title: "Открой боковую панель",
    body: "Нажми здесь, чтобы открыть навигацию и вернуться к другим задачам.",
  },
  plugins: {
    title: "Найди нужные плагины",
    body: "Перейди в «Плагины», чтобы найти инструменты и включить или отключить их. Здесь можно изменить выбор, сделанный при первом запуске.",
  },
  mr: {
    title: "Проверь merge request",
    body: "Открой панель MR и выбери merge request. Перед ревью проверь статус pipeline и посмотри изменения.",
  },
  diff: {
    title: "Проверь изменения",
    body: "Открой Diff и выбери изменённый файл. Перед коммитом проверь, какие строки агент добавил и удалил.",
  },
  files: {
    title: "Найди файл в проекте",
    body: "Открой «Файлы» и найди файл в дереве или по имени. Выбери его, чтобы посмотреть содержимое рядом с чатом.",
  },
  tools: {
    title: "Разверни правую панель",
    body: "Здесь инструменты открываются рядом с чатом. Если включены плагины Git и «Файлы», в треде открой Diff для проверки изменённых строк, а «Файлы» — для просмотра дерева проекта.",
  },
  tab: {
    title: "Открой ещё один инструмент",
    body: "Нажми на плюс и выбери инструмент. В треде с плагинами Git и «Файлы» вкладка Diff покажет изменённые строки, а «Файлы» — дерево проекта.",
  },
  environment: {
    title: "Не смешивай задачи",
    body: "Выбери проект и запускай каждую задачу в отдельном Git worktree. Тогда агенты не будут менять файлы друг друга.",
  },
  permissions: {
    title: "Реши, когда агенту спрашивать",
    body: "Выбери, что агент делает сам, а на что просит разрешение. С полным доступом он не спрашивает ничего.",
  },
  actions: {
    title: "Добавь к запросу больше",
    body: "Нажми на плюс, чтобы прикрепить файлы, выбрать skill, попросить сначала план или настроить автоматизацию.",
  },
  menu: {
    title: "Остальное – в боковой панели",
    body: "В «Автоматизациях» можно запускать задачи по расписанию, а в What’s in Pult – посмотреть все функции. В настройках → Concurrency limit задаётся, сколько тредов и git push идут одновременно.",
  },
  automations: {
    title: "Запускай задачи по расписанию",
    body: "В «Автоматизациях» можно выбрать, когда запускать запрос или скрипт. Начинать каждый тред вручную не придётся.",
  },
  phone: {
    title: "Продолжи с телефона",
    body: "Подключи здесь телефон. С него можно читать ответы, отвечать на вопросы агента и запускать задачи, когда ты не за компьютером.",
  },
  limits: {
    title: "Не перегружай компьютер",
    body: "Когда тредов или git push слишком много, лишние ждут. Лимиты зависят от памяти компьютера. Изменить их можно в настройках → Concurrency limit.",
  },
  features: {
    title: "Посмотри остальное",
    body: "В What’s in Pult собраны функции, новые отмечены New. Открой нужную и нажми Show me, чтобы перейти к ней.",
  },
};

export function useInterfaceTourCopy() {
  return useLanguage() === "ru" ? russian : english;
}
