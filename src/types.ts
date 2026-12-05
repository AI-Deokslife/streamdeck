// Rust의 config.rs 구조와 1:1로 맞춘 타입
export type Action =
  | { type: "launch"; target: string; args: string }
  | { type: "keys"; keys: string; app: string }
  | { type: "url"; url: string; browser?: string }
  | { type: "text"; text: string; app: string; typing?: boolean; secret?: boolean }
  | { type: "script"; command: string }
  | { type: "delay"; ms: number }
  | { type: "multi"; steps: Action[] }
  | { type: "folder"; buttons: DeckButton[]; apps: string[]; launch: string }
  | { type: "toggle"; first: Action; second: Action; altLabel: string; altIcon: string }
  | { type: "clock" }
  | { type: "timer"; minutes: number }
  | { type: "sysInfo" }
  | { type: "window"; mode: WindowMode }
  | { type: "cover" };

export type WindowMode = "left" | "right" | "maximize" | "minimize" | "center" | "nextMonitor";
export const WINDOW_MODES: { mode: WindowMode; label: string; icon: string }[] = [
  { mode: "left", label: "왼쪽 절반", icon: "◧" },
  { mode: "right", label: "오른쪽 절반", icon: "◨" },
  { mode: "maximize", label: "최대화", icon: "⬜" },
  { mode: "minimize", label: "최소화", icon: "➖" },
  { mode: "center", label: "가운데로", icon: "⊡" },
  { mode: "nextMonitor", label: "다음 모니터로", icon: "🖥️" },
];

export type ActionType = Action["type"];

/** 버튼 하나에 바로 지정할 수 있는 동작 (기다리기는 단독으로 의미가 없음) */
export const BUTTON_ACTION_TYPES: ActionType[] = ["folder", "launch", "keys", "url", "text", "script", "multi", "toggle", "window", "cover", "clock", "timer", "sysInfo"];
/** 토글의 처음/다시 누를 때, 길게 누르기에 넣을 수 있는 동작 */
export const PART_ACTION_TYPES: ActionType[] = ["launch", "keys", "url", "text", "script", "multi", "window", "cover"];
/** 멀티 액션의 단계로 넣을 수 있는 동작 */
export const STEP_ACTION_TYPES: ActionType[] = ["launch", "keys", "url", "text", "script", "delay", "window", "cover"];

export interface DeckButton {
  id: string;
  label: string;
  icon: string;
  /** 버튼 이미지 (PNG data URL). 있으면 이모지 대신 보여준다 */
  image?: string;
  /** true면 이미지를 버튼 전체에 꽉 채움 */
  imageFull?: boolean;
  /** true면 프로그램·사이트에서 자동으로 가져온 이미지 (대상이 바뀌면 다시 가져옴) */
  imageAuto?: boolean;
  /** 길게 눌렀을 때 실행할 동작 */
  longAction?: Action | null;
  color: string;
  hotkey: string;
  action: Action;
}

export interface Config {
  toggleHotkey: string;
  columns: number;
  buttons: DeckButton[];
  /** 화면 테마: auto = Windows 설정을 따라감 */
  theme?: Theme;
  /** 창 투명도 20~100 (100 = 불투명) */
  opacity?: number;
  /** 투명도를 낮췄을 때 뒤가 비치는 모양: clear 맑게(기본) / blur 흐린 유리 */
  glass?: "clear" | "blur";
  /** 투명도를 낮추면 버튼·글자도 같이 흐리게 (없으면 켜짐) */
  fadeAll?: boolean;
  /** 마우스를 올렸을 때만 선명하게 */
  clearOnHover?: boolean;
  /** 화면 가장자리에 붙이면 자동으로 숨기기 */
  autoHide?: boolean;
  /** 항상 다른 창보다 위에 (기본 켜짐) */
  alwaysOnTop?: boolean;
}

/** "apple" 은 예전 버전에서 쓰던 값 (지금은 "auto" 로 다룬다) */
export type Theme =
  | "auto"
  | "light"
  | "dark"
  | "apple"
  | "baemin"
  | "kakao"
  | "toss"
  | "line"
  | "chalk"
  | "contrast"
  | "neon"
  | "diary"
  | "pastel"
  | "pixel";

/** 색·모양이 정해진 스타일 테마 (Windows 밝게/어둡게와 상관없이 고정) */
export const STYLE_THEMES: Theme[] = ["baemin", "kakao", "toss", "line", "chalk", "contrast", "neon", "diary", "pastel", "pixel"];

/** 웹 브라우저 exe → 보여 줄 이름 */
export const BROWSERS: { exe: string; name: string }[] = [
  { exe: "chrome.exe", name: "Chrome" },
  { exe: "msedge.exe", name: "Edge" },
  { exe: "whale.exe", name: "네이버 웨일" },
  { exe: "firefox.exe", name: "Firefox" },
  { exe: "brave.exe", name: "Brave" },
  { exe: "opera.exe", name: "Opera" },
];
export function browserName(exe: string): string {
  const hit = BROWSERS.find((b) => b.exe === exe.toLowerCase());
  return hit ? hit.name : exe.split(/[\\/]/).pop() || exe;
}

export const ACTION_LABELS: Record<ActionType, string> = {
  launch: "프로그램 / 파일 실행",
  keys: "단축키 보내기",
  url: "웹사이트 열기",
  text: "텍스트 입력",
  script: "PowerShell 명령",
  delay: "기다리기",
  multi: "멀티 액션 (여러 동작 순서대로)",
  folder: "폴더 (안에 버튼 넣기)",
  toggle: "토글 (누를 때마다 번갈아)",
  window: "창 배치 (반쪽·최대화·모니터 이동)",
  cover: "프로젝터 화면 가리기",
  clock: "시계",
  timer: "타이머",
  sysInfo: "CPU·메모리",
};

export const ACTION_ICONS: Record<ActionType, string> = {
  launch: "🚀",
  keys: "⌨️",
  url: "🌐",
  text: "📝",
  script: "💻",
  delay: "⏱️",
  multi: "🔗",
  folder: "📂",
  toggle: "🔁",
  window: "🪟",
  cover: "⬛",
  clock: "🕒",
  timer: "⏱",
  sysInfo: "📈",
};

/** 단계 목록에 보여줄 한 줄 요약 */
export function summarizeAction(a: Action): string {
  switch (a.type) {
    case "launch":
      return a.target || "(경로 없음)";
    case "keys":
      return a.keys || "(키 없음)";
    case "url":
      return a.browser ? `${a.url} (${browserName(a.browser)})` : a.url;
    case "text":
      if (a.secret) return a.text ? "🔒 비밀 텍스트" : "🔒 (내용 없음)";
      return a.text ? `"${a.text.slice(0, 20)}${a.text.length > 20 ? "…" : ""}"` : "(내용 없음)";
    case "script":
      return a.command.slice(0, 30) || "(명령 없음)";
    case "delay":
      return `${(a.ms / 1000).toFixed(a.ms % 1000 ? 1 : 0)}초`;
    case "multi":
      return `${a.steps.length}단계`;
    case "folder":
      return `버튼 ${a.buttons.length}개`;
    case "toggle":
      return `${summarizeAction(a.first)} ↔ ${summarizeAction(a.second)}`;
    case "window":
      return WINDOW_MODES.find((m) => m.mode === a.mode)?.label ?? a.mode;
    case "cover":
      return "가리기 ↔ 보이기";
    case "clock":
      return "지금 시각";
    case "timer":
      return `${a.minutes}분`;
    case "sysInfo":
      return "사용률 표시";
  }
}

export function emptyAction(type: ActionType): Action {
  switch (type) {
    case "launch":
      return { type, target: "", args: "" };
    case "keys":
      return { type, keys: "", app: "" };
    case "url":
      return { type, url: "https://" };
    case "text":
      return { type, text: "", app: "" };
    case "script":
      return { type, command: "" };
    case "delay":
      return { type, ms: 500 };
    case "multi":
      return { type, steps: [] };
    case "folder":
      return { type, buttons: [], apps: [], launch: "" };
    case "toggle":
      return { type, first: emptyAction("keys"), second: emptyAction("keys"), altLabel: "", altIcon: "" };
    case "window":
      return { type, mode: "left" };
    case "cover":
      return { type };
    case "clock":
      return { type };
    case "timer":
      return { type, minutes: 5 };
    case "sysInfo":
      return { type };
  }
}

export function newButton(): DeckButton {
  return {
    id: crypto.randomUUID(),
    label: "새 버튼",
    icon: "⭐",
    color: "#0a84ff",
    hotkey: "",
    action: emptyAction("launch"),
  };
}

/** Rust winutil::RunningApp */
export interface RunningApp {
  exe: string;
  path: string;
  title: string;
}

/** Rust AppFocusEvent */
export interface AppFocus {
  exe: string;
  folderId: string | null;
  /** 앞에 있던 프로그램 창이 닫혀서 이 프로그램이 앞에 온 경우 */
  closed?: boolean;
}
