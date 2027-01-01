import { L } from "./i18n";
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
  | { type: "timer"; minutes: number; /** 프로젝터에 크게 */ big?: boolean }
  | { type: "pick"; min: number; max: number; /** 뺄 번호 (예: "3, 7") */ skip: string }
  | { type: "qr"; /** 비면 복사해 둔 웹 주소 */ text: string }
  | { type: "notice"; text: string }
  | { type: "sysInfo" }
  | { type: "window"; mode: WindowMode }
  | { type: "cover" };

export type WindowMode = "left" | "right" | "maximize" | "minimize" | "center" | "nextMonitor";
export const WINDOW_MODES: { mode: WindowMode; label: string; icon: string }[] = [
  { mode: "left", get label() { return L("왼쪽 절반", "Left half"); }, icon: "◧" },
  { mode: "right", get label() { return L("오른쪽 절반", "Right half"); }, icon: "◨" },
  { mode: "maximize", get label() { return L("최대화", "Maximize"); }, icon: "⬜" },
  { mode: "minimize", get label() { return L("최소화", "Minimize"); }, icon: "➖" },
  { mode: "center", get label() { return L("가운데로", "Center"); }, icon: "⊡" },
  { mode: "nextMonitor", get label() { return L("다음 모니터로", "Next monitor"); }, icon: "🖥️" },
];

export type ActionType = Action["type"];

/** 버튼 하나에 바로 지정할 수 있는 동작 (기다리기는 단독으로 의미가 없음) */
export const BUTTON_ACTION_TYPES: ActionType[] = ["folder", "launch", "keys", "url", "text", "script", "multi", "toggle", "window", "timer", "pick", "qr", "notice", "cover", "clock", "sysInfo"];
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
  /** 화면 언어: auto(Windows 언어) / ko / en */
  language?: "auto" | "ko" | "en";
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
  { exe: "whale.exe", get name() { return L("네이버 웨일", "Naver Whale"); } },
  { exe: "firefox.exe", name: "Firefox" },
  { exe: "brave.exe", name: "Brave" },
  { exe: "opera.exe", name: "Opera" },
];
export function browserName(exe: string): string {
  const hit = BROWSERS.find((b) => b.exe === exe.toLowerCase());
  return hit ? hit.name : exe.split(/[\\/]/).pop() || exe;
}

export const ACTION_LABELS: Record<ActionType, string> = {
  get launch() { return L("프로그램 / 파일 실행", "Open program / file"); },
  get keys() { return L("단축키 보내기", "Send shortcut keys"); },
  get url() { return L("웹사이트 열기", "Open website"); },
  get text() { return L("텍스트 입력", "Type text"); },
  get script() { return L("PowerShell 명령", "PowerShell command"); },
  get delay() { return L("기다리기", "Wait"); },
  get multi() { return L("멀티 액션 (여러 동작 순서대로)", "Multi-action (steps in order)"); },
  get folder() { return L("폴더 (안에 버튼 넣기)", "Folder (buttons inside)"); },
  get toggle() { return L("토글 (누를 때마다 번갈아)", "Toggle (alternate on each press)"); },
  get window() { return L("창 배치 (반쪽·최대화·모니터 이동)", "Window layout (half, maximize, move monitor)"); },
  get cover() { return L("프로젝터 화면 가리기", "Blank the projector"); },
  get pick() { return L("번호 뽑기 (큰 화면)", "Pick a number (big screen)"); },
  get qr() { return L("QR 코드 크게 (큰 화면)", "Big QR code (big screen)"); },
  get notice() { return L("안내판 (큰 화면)", "Notice (big screen)"); },
  get clock() { return L("시계", "Clock"); },
  get timer() { return L("타이머", "Timer"); },
  get sysInfo() { return L("CPU·메모리", "CPU & memory"); },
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
  pick: "🎲",
  qr: "📱",
  notice: "📢",
  clock: "🕒",
  timer: "⏱",
  sysInfo: "📈",
};

/** 단계 목록에 보여줄 한 줄 요약 */
export function summarizeAction(a: Action): string {
  switch (a.type) {
    case "launch":
      return a.target || L("(경로 없음)", "(no path)");
    case "keys":
      return a.keys || L("(키 없음)", "(no keys)");
    case "url":
      return a.browser ? `${a.url} (${browserName(a.browser)})` : a.url;
    case "text":
      if (a.secret) return a.text ? L("🔒 비밀 텍스트", "🔒 Secret text") : L("🔒 (내용 없음)", "🔒 (empty)");
      return a.text ? `"${a.text.slice(0, 20)}${a.text.length > 20 ? "…" : ""}"` : L("(내용 없음)", "(empty)");
    case "script":
      return a.command.slice(0, 30) || L("(명령 없음)", "(no command)");
    case "delay":
      return `${(a.ms / 1000).toFixed(a.ms % 1000 ? 1 : 0)}${L("초", "s")}`;
    case "multi":
      return L(`${a.steps.length}단계`, `${a.steps.length} steps`);
    case "folder":
      return L(`버튼 ${a.buttons.length}개`, `${a.buttons.length} buttons`);
    case "toggle":
      return `${summarizeAction(a.first)} ↔ ${summarizeAction(a.second)}`;
    case "window":
      return WINDOW_MODES.find((m) => m.mode === a.mode)?.label ?? a.mode;
    case "cover":
      return L("가리기 ↔ 보이기", "Blank ↔ Show");
    case "pick":
      return `${a.min}–${a.max}`;
    case "qr":
      return a.text || L("복사한 주소", "Copied address");
    case "notice":
      return a.text.slice(0, 20);
    case "clock":
      return L("지금 시각", "Current time");
    case "timer":
      return L(`${a.minutes}분`, `${a.minutes} min`);
    case "sysInfo":
      return L("사용률 표시", "Shows usage");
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
    case "pick":
      return { type, min: 1, max: 30, skip: "" };
    case "qr":
      return { type, text: "" };
    case "notice":
      return { type, text: "" };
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
    label: L("새 버튼", "New button"),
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
