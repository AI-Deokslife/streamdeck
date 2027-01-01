// 업데이트 뒤 처음 켤 때 보여 주는 "새로 바뀐 점" (새 버전이 위로)
// 배포할 때마다 맨 위에 한 덩어리씩 더한다. 선생님들이 읽기 쉬운 말로.
export interface ChangeEntry {
  version: string;
  items: string[];
  /** 영어판 (없으면 한국어로 보여 준다) */
  en?: string[];
}

export const CHANGELOG: ChangeEntry[] = [
  {
    version: "0.9.31",
    items: [
      "🍎 선생님 도구가 생겼어요. 교실 큰 화면(프로젝터)에 가득 띄우고, 휴대폰으로도 조종할 수 있어요.",
      "⏱ 큰 화면 타이머: 1분 남으면 색이 바뀌고, 끝나면 소리가 나요. 이미 쓰던 타이머 버튼도 편집에서 '큰 화면으로 보기'를 켜면 돼요.",
      "🎲 번호 뽑기: 나온 번호는 빼고 뽑고, 결석한 번호도 뺄 수 있어요.",
      "📱 QR 크게: 복사한 사이트 주소를 QR 코드로 띄워요. 📢 안내판: 적어 둔 글을 크게 보여 줘요.",
    ],
    en: [
      "🍎 New teacher tools fill the classroom screen (projector), and you can control them from your phone.",
      "⏱ Big timer: changes color with 1 minute left and plays a sound at the end. For an existing timer button, turn on 'Show on the big screen' in Edit.",
      "🎲 Pick a number: never repeats, and you can leave out absent numbers.",
      "📱 Big QR code: shows a copied site address as a QR code. 📢 Notice: shows your text in large letters.",
    ],
  },
  {
    version: "0.9.30",
    items: [
      "⚙ 설정을 휴대폰 · 모양 · 창 · 도움말·백업 메뉴로 나눠서 찾기 쉬워졌어요.",
      "휴대폰 연결이 쉬워졌어요. '📱 휴대폰 연결하기'를 누르면 순서대로 알려 주고, 안 될 때 확인할 것도 볼 수 있어요.",
      "프로그램별 버튼을 한꺼번에 만드는 기능(프리셋)은 '🧩 버튼 묶음'으로 이름을 바꾸고 편집 화면으로 옮겼어요.",
      "'윈도우를 켤 때 자동 실행'과 '새 버전 확인'을 설정에서도 할 수 있어요.",
    ],
    en: [
      "⚙ Settings is now split into Phone, Look, Window and Help & backup, so things are easier to find.",
      "Connecting a phone is easier: press '📱 Connect a phone' for step-by-step help, including what to check if it doesn't work.",
      "Program presets are now called '🧩 Button set' and have moved to the Edit screen.",
      "'Start with Windows' and 'Check for updates' are now in Settings too.",
    ],
  },
  {
    version: "0.9.29",
    items: ["윈도우를 켤 때 QuickDeck이 자동으로 실행된 경우, 메모장·계산기·작업 관리자 같은 기본 프로그램 버튼이 오류가 나던 문제를 고쳤어요."],
    en: ["Fixed an error when pressing Notepad, Calculator, Task Manager and similar buttons after QuickDeck had started automatically with Windows."],
  },
  {
    version: "0.9.28",
    items: [
      "버튼 만들기가 쉬워졌어요. 프로그램은 '📄 파일 고르기'나 '🪟 실행 중인 프로그램'에서 고르면 되고, 이름과 아이콘이 저절로 들어가요.",
      "사이트 주소는 naver.com처럼 짧게 적어도 열려요.",
      "설정 맨 위에 '📱 휴대폰 연결'과 '📖 사용설명서' 버튼이 생겼어요.",
      "버튼이 늘어도 마지막 줄이 잘리지 않고, 단축키가 겹칠 때의 알림도 알아보기 쉽게 바꿨어요.",
    ],
    en: [
      "Making buttons is easier: pick a program with '📄 Choose file' or '🪟 Running programs', and its name and icon are filled in for you.",
      "Short site addresses like google.com now work.",
      "Settings now starts with '📱 Connect phone' and '📖 User manual' buttons.",
      "The last row is no longer cut off as you add buttons, and hotkey conflict notices are easier to read.",
    ],
  },
  {
    version: "0.9.27",
    items: ["휴대폰을 가로로 눕혀도 보내기 탭이 한 화면에 다 보여요. 이제 모든 탭이 가로 화면에 맞아요."],
    en: ["With the phone turned sideways, the Send tab now fits on one screen too, so every tab fits in landscape."],
  },
  {
    version: "0.9.26",
    items: ["휴대폰을 가로로 눕혀도 발표·키보드·음악 탭이 잘리지 않고 한 화면에 다 보여요."],
    en: ["With the phone turned sideways, the Present, Keyboard and Music tabs now fit on one screen."],
  },
  {
    version: "0.9.25",
    items: ["🌐 메뉴를 영어로 볼 수 있어요. ⚙ 설정 맨 위의 '언어 / Language'에서 고르세요 (자동은 Windows 언어를 따라요). 휴대폰 리모컨도 같이 바뀌어요."],
    en: ["🌐 Menus can now be shown in English. Choose 언어 / Language at the top of ⚙ Settings (Auto follows the Windows language). The phone remote follows it too."],
  },
  {
    version: "0.9.24",
    items: [
      "⚙ 설정 버튼이 '편집' 옆으로 따로 나왔어요. 편집 모드에 들어가지 않고 바로 테마·투명도·휴대폰 리모컨(QR)을 바꿀 수 있어요. 바꾼 것은 닫을 때 저장돼요.",
      "트레이 아이콘 메뉴에서도 '설정'을 열 수 있어요.",
    ],
    en: ["⚙ Settings now has its own button next to 'Edit'. Change the theme, opacity or phone remote (QR) without entering edit mode. Changes are saved when you close.", "Settings can also be opened from the tray icon menu."],
  },
  {
    version: "0.9.23",
    items: ["휴대폰 발표 탭의 ◀ 이전 / 다음 ▶ 버튼을 같은 크기로 맞췄어요.", "휴대폰 리모컨 위쪽 제목이 가운데에 오도록 다듬었어요."],
    en: ["The ◀ Prev / Next ▶ buttons in the phone's Present tab are now the same size.", "The phone remote's title now sits in the middle of the top bar."],
  },
  {
    version: "0.9.22",
    items: [
      "▶ 휴대폰 리모컨에 '발표' 탭이 생겼어요. 큰 ◀ 이전 / 다음 ▶ 버튼으로 파워포인트·한쇼·PDF를 넘기고, 발표 시간도 재 줘요.",
      "⬛ '프로젝터 화면 가리기' 버튼을 만들 수 있어요. 누르면 QuickDeck이 없는 모니터(프로젝터)만 까맣게 가려서, 선생님 화면은 그대로 두고 학생 화면만 가릴 수 있어요.",
    ],
    en: ["▶ The phone remote has a new 'Present' tab: big ◀ Prev / Next ▶ buttons for PowerPoint and PDFs, plus a talk timer.", "⬛ New 'Blank the projector' button: blacks out only the monitors without QuickDeck, so the class can't see your screen while you get ready."],
  },
  {
    version: "0.9.21",
    items: [
      "📤 PC에서 휴대폰으로 파일과 글을 보낼 수 있어요. QuickDeck 창에 파일을 끌어다 놓거나, 설정 → 휴대폰 리모컨의 '휴대폰으로 보내기'를 누르세요.",
      "휴대폰 리모컨 위쪽에 '📥 PC에서 보낸 파일'이 나타나면 눌러서 받으면 돼요.",
      "🎉 업데이트하면 이렇게 무엇이 바뀌었는지 알려 드려요.",
    ],
    en: ["📤 Send files and text from the PC to your phone: drop files on the QuickDeck window, or use 'Send to your phone' in Settings → Phone remote.", "When '📥' appears at the top of the phone remote, tap it to pick them up.", "🎉 After an update, this window tells you what changed."],
  },
  {
    version: "0.9.20",
    items: ["'항상 맨 위에 두기'를 바꾸면 창을 내렸다 올리지 않아도 바로 적용돼요."],
    en: ["Changing 'Always on top' now applies right away."],
  },
  {
    version: "0.9.19",
    items: ["설정에 '항상 맨 위에 두기'가 생겼어요. 끄면 다른 프로그램을 눌렀을 때 QuickDeck이 그 뒤로 가려져요."],
    en: ["New 'Always on top' setting. Turn it off and QuickDeck goes behind other windows when you click them."],
  },
  {
    version: "0.9.18",
    items: ["휴대폰 데스크테리어에서 최저·최고 기온과 바람이 잘 보이게 했어요.", "휴대폰을 가로로 눕혔을 때 폴더 아이콘이 깨지던 문제를 고쳤어요."],
    en: ["The phone's desk view now shows the low/high temperature and wind.", "Fixed broken folder icons when the phone is turned sideways."],
  },
  {
    version: "0.9.17",
    items: ["데스크테리어 화면을 좁혀도 날씨가 잘리지 않아요."],
    en: ["The desk view's weather no longer gets cut off on narrow screens."],
  },
  {
    version: "0.9.16",
    items: ["날씨 지역을 '시·도 → 시·군·구 → 읍·면·동' 목록에서 고르거나 이름으로 찾을 수 있어요."],
    en: ["Pick the weather location from a province → city → town list, or search by name."],
  },
  {
    version: "0.9.15",
    items: ["데스크테리어 화면이 스크롤 없이 휴대폰 화면에 꽉 차게 보여요."],
    en: ["The desk view now fits the phone screen without scrolling."],
  },
  {
    version: "0.9.14",
    items: ["휴대폰 리모컨에 데스크테리어 모드가 생겼어요. 책상 위에 세워 두면 시계·날씨·PC 상태를 보여 줘요."],
    en: ["New desk view for the phone remote: stand it on your desk to see the clock, weather and PC status."],
  },
  {
    version: "0.9.13",
    items: ["휴대폰과 PC 사이의 연결을 QR 코드 속 열쇠로 암호화해요. 같은 와이파이의 다른 사람이 엿볼 수 없어요."],
    en: ["The connection between the phone and PC is now encrypted with the key in the QR code, so others on the same Wi-Fi can't snoop."],
  },
  {
    version: "0.9.9",
    items: ["웹사이트 버튼마다 열 브라우저(크롬·엣지·웨일 등)를 고를 수 있어요.", "비밀 텍스트 버튼도 휴대폰 리모컨에서 누를 수 있어요(내용은 휴대폰에 보내지 않아요)."],
    en: ["Each website button can open in its own browser (Chrome, Edge, Whale and more).", "Secret text buttons can be pressed from the phone remote too (their content is never sent to the phone)."],
  },
  {
    version: "0.9.8",
    items: ["비밀번호처럼 남에게 보이면 안 되는 글을 넣는 '비밀 텍스트' 버튼이 생겼어요."],
    en: ["New 'Secret text' button for passwords and other things others shouldn't see."],
  },
];

/** "0.9.20" 끼리 크기 비교 */
export function compareVersion(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** prev 보다 새롭고 current 까지인 항목 (새 버전이 위로, 너무 많으면 최근 6개) */
export function changesSince(prev: string, current: string): ChangeEntry[] {
  return CHANGELOG.filter((e) => compareVersion(e.version, prev) > 0 && compareVersion(e.version, current) <= 0).slice(0, 6);
}
