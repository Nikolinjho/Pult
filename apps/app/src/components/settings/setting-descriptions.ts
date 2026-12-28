import type { AiTask, AiTextTask, FollowUpBehavior } from "@pult/domain";
export const settingDescriptions = {
  "Allow sign-in from other devices":
    "Start a separate sign-in listener for public routes such as Tailscale Funnel. Every request through it needs a signed-in device; this machine keeps working without sign-in.",
  "Sign-in methods":
    "Sign a phone in with the QR code in Settings → iPhone, or set a password here or with pult remote password set. Passkeys are added from a signed-in device.",
  Devices:
    "Allow or deny devices waiting for approval, and revoke devices that should no longer sign in.",
  "Recent activity":
    "Sign-ins, approvals, failed attempts and blocked requests from other devices.",
  "Commits to the default branch":
    "What happens when an agent commits, merges or pushes to this project's default branch. Ask shows a card in the thread. Always create a branch moves the work to a new branch first.",
  "Branch name pattern":
    "Name for branches created instead of committing to the default branch. <type> is the commit type, such as fix or feat. <slug> is the commit description.",
  "Keep the default branch fresh":
    "Fetch origin and fast-forward the default branch in the background. Never touches a checkout with uncommitted changes on the default branch, unpushed commits, or a diverged default branch.",
  "Default branch refresh":
    "How often Pult pulls the default branch. It also pulls right before a new worktree is created.",
  "Collapse finished turns":
    "When a turn finishes, fold its work into one Worked for row and keep the final answer visible. Turn off collapsing to keep every step of a finished turn visible.",
  "Show keyboard hints when holding CMD / Control":
    "Show shortcut badges after holding Command or Control.",
  "Thread title rules":
    "How the title service should name threads: format, length, language. Leave empty for the default style.",
  "File openers":
    "Automatically use matching plugins, or choose a viewer for each file type. Right-click a file link for a one-off choice.",
  Palette:
    "Palettes change Pult's colors, including syntax colors in diffs and file previews. Choose a built-in palette or create one from a prompt.",
  "Favicon color": "Tint browser tabs to tell instances apart.",
  "Default thread followup behavior":
    "What Enter does when you send while the agent is working. Change it for one message with the switch next to Send.",
  "Thread archive confirmation":
    "Ask before archiving a thread with unarchived child threads.",
  "Snooze presets":
    "Times offered by Snooze in a thread's menu. Pick a time… is always last.",
  "Show messages from before a context clear":
    "Earlier messages stay in the thread for you to read. The agent doesn't see them.",
  "Resume interrupted threads after a restart":
    "Resume threads interrupted by an update, crash or restart, and tell the agent what was cut off. Queued messages send afterward.",
  "Tool timeline":
    "How much of each tool call the thread timeline shows. Hidden calls fold into one row you can open. Shell commands at Summary or below get short titles for reads, lists and searches.",
  "Setup guide":
    "Choose agents, plugins and projects again, or take a tour of the workspace and new features.",
  "Automatic sign-in":
    "Pult signs in to these sites by itself when they ask. Passwords are stored in Keychain.",
  "Keep sessions between restarts":
    "Sites where you are already signed in won't ask you to sign in after Pult restarts.",
  "Open links in the in-app browser": "Open web links inside Pult.",
  "Terminal renderer":
    "Open a new terminal tab to use this renderer. Open tabs keep their renderer through reconnects.",
  "Copy on select":
    "Automatically copy selected terminal text and show a notification. Does not affect text elsewhere in the app. Linux middle-click paste uses the primary selection independently.",
  "Streamer mode":
    "Hide the custom models from config.json in every model picker, so a screen share does not show them.",
  "Show diagnostic events":
    "Show provider environment resolution and unhandled provider events for troubleshooting.",
  "Allow faster service tiers":
    "Turn this off to use the default service tier for all new turns, including those from queued messages and automations.",
  "Release idle agent sessions":
    "Stop agents that have been idle this long to free memory. Threads keep their history and pick up on your next message. Checked every 5 minutes.",
  "Source code":
    "Choose automatic activation, Pult's viewer, or a specific plugin on this device.",
  Diffs: "Applies to file diffs in threads, the diff panel, and plugin views.",
  Composer:
    "The prompt box in threads, the New thread screen, and message editors.",
  Navigation:
    "What draws New thread, Plugins, Skills, and plugin pages in the sidebar.",
  "Sidebar thread list": "Which plugin draws your threads in the sidebar.",
  "Show Needs you and Working sections":
    "Threads waiting on your answer or approval rise to the top with a preview of the request, and running threads gather under Working. Other active threads appear under Idle. Pinned threads stay in Pinned.",
  "Badge for new features":
    "Count features added since you last opened What's in Pult on its navigation entry, until you explore them.",
  "Sidebar footer": "Drag to reorder.",
  "Fade inactive splits": "Fade out splits that do not have focus.",
  "Dark palette":
    "Use a different palette while the app is dark. Follows the system light and dark setting.",
  "Palette file":
    "Save the palette as a CSS file, load one, or copy it to edit.",
  "Chat width": "How wide messages and the composer can grow on large screens.",
  Contrast: "Strengthen or soften fills, borders, and surfaces.",
  "Panel animations":
    "How fast the sidebar and side panels open and close. Slide to the left to turn animations off.",
  "Interface language":
    "Applies to all your windows and devices. Agent replies are unchanged.",
  "Interface font":
    "Everything outside code and the terminal. The size scales the whole interface.",
  "Prompt font":
    "Only the box you write prompts in. Auto follows the interface text size.",
  "Monospace font":
    "Code blocks, diffs, file previews, and the terminal. The size applies to code.",
  "Terminal font size":
    "Terminal text, independent from code blocks and diffs.",
  "Wrap code by default":
    "Wrap long lines in code blocks, diffs, and file previews. Each view's wrap button still overrides it.",
  "Font smoothing":
    "On macOS, use thinner grayscale text smoothing instead of the system default.",
  "App links":
    "Pult asks before opening links like linear:// in another app. Approvals stay on this device and aren't synced.",
  "Merge request on thread rows":
    "Badge under the thread title, matched by the environment's branch.",
  "Open comments": "Where a click on a review comment leads.",
  "Refresh interval": "Running pipelines are checked every 30 seconds.",
  "Hidden pipeline stages":
    "Comma-separated stages shown collapsed in the pipeline and left out of watch failures, unless only they failed.",
  "Collapse merge requests older than":
    "Merge requests with no activity for longer go into Older at the end of each application. 0 turns it off.",
  "Confirm runs in stages":
    "Comma-separated stages whose manual jobs ask for confirmation, naming the environment and branch, before they run.",
  "Start thread":
    "When your watched merge request gets a failed pipeline or conflicts and no thread is on its branch, Pult starts one in a new worktree.",
} satisfies Record<string, string>;

export const PROJECT_GIT_SETTING_LABELS = [
  "Commits to the default branch",
  "Branch name pattern",
  "Keep the default branch fresh",
  "Default branch refresh",
] as const;

export function settingDescription(label: string): string {
  const descriptions: Readonly<Record<string, string>> = settingDescriptions;
  return descriptions[label] ?? "";
}

export const FOLLOW_UP_BEHAVIOR_OPTIONS = [
  {
    value: "queue",
    label: "Queue",
    description:
      "Enter adds a follow-up. It runs when the agent stops. Command+Enter (Ctrl+Enter on Windows and Linux) steers the run.",
  },
  {
    value: "steer",
    label: "Steer",
    description:
      "Enter steers the run now. Command+Enter (Ctrl+Enter on Windows and Linux) adds a follow-up for later.",
  },
  {
    value: "interrupt",
    label: "Interrupt",
    description:
      "Enter stops the run and sends the message as the next turn. Command+Enter (Ctrl+Enter on Windows and Linux) adds a follow-up for later.",
  },
] as const satisfies readonly {
  value: FollowUpBehavior;
  label: string;
  description: string;
}[];

export function followUpBehaviorLabel(value: FollowUpBehavior): string {
  return (
    FOLLOW_UP_BEHAVIOR_OPTIONS.find((option) => option.value === value)
      ?.label ?? value
  );
}

export const TERMINAL_RENDERERS = {
  xterm: {
    key: "xterm",
    title: "xterm.js",
    description: "Default on all devices.",
  },
  ghostty: {
    key: "ghostty",
    title: "Ghostty (experimental)",
    description: "Available in Pult Desktop for macOS.",
  },
} as const;

export interface AiTaskRow {
  task: AiTask;
  label: string;
  hint: string;
  offDescription: string;
  testTask: AiTextTask | null;
}

export const AI_TASK_ROWS: readonly AiTaskRow[] = [
  {
    task: "thread-title",
    label: "Thread titles",
    hint: "Branch names follow the title.",
    offDescription: "Titles use the start of the prompt.",
    testTask: "thread-title",
  },
  {
    task: "commit-message",
    label: "Commit messages",
    hint: "Written when you use the Commit action.",
    offDescription: "Commits say “pult: automated commit”.",
    testTask: "commit-message",
  },
  {
    task: "voice",
    label: "Voice input",
    hint: "Transcribes the microphone in the composer.",
    offDescription: "Hides the microphone.",
    testTask: null,
  },
  {
    task: "history-search",
    label: "History search",
    hint: "Indexes messages so Search history finds threads by meaning.",
    offDescription: "Search history matches keywords only.",
    testTask: null,
  },
];
