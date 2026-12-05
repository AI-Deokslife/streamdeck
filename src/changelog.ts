// 업데이트 뒤 처음 켤 때 보여 주는 "새로 바뀐 점" (새 버전이 위로)
// 배포할 때마다 맨 위에 한 덩어리씩 더한다. 선생님들이 읽기 쉬운 말로.
export interface ChangeEntry {
  version: string;
  items: string[];
}

export const CHANGELOG: ChangeEntry[] = [
  {
    version: "0.9.24",
    items: [
      "⚙ 설정 버튼이 '편집' 옆으로 따로 나왔어요. 편집 모드에 들어가지 않고 바로 테마·투명도·휴대폰 리모컨(QR)을 바꿀 수 있어요. 바꾼 것은 닫을 때 저장돼요.",
      "트레이 아이콘 메뉴에서도 '설정'을 열 수 있어요.",
    ],
  },
  {
    version: "0.9.23",
    items: ["휴대폰 발표 탭의 ◀ 이전 / 다음 ▶ 버튼을 같은 크기로 맞췄어요.", "휴대폰 리모컨 위쪽 제목이 가운데에 오도록 다듬었어요."],
  },
  {
    version: "0.9.22",
    items: [
      "▶ 휴대폰 리모컨에 '발표' 탭이 생겼어요. 큰 ◀ 이전 / 다음 ▶ 버튼으로 파워포인트·한쇼·PDF를 넘기고, 발표 시간도 재 줘요.",
      "⬛ '프로젝터 화면 가리기' 버튼을 만들 수 있어요. 누르면 QuickDeck이 없는 모니터(프로젝터)만 까맣게 가려서, 선생님 화면은 그대로 두고 학생 화면만 가릴 수 있어요.",
    ],
  },
  {
    version: "0.9.21",
    items: [
      "📤 PC에서 휴대폰으로 파일과 글을 보낼 수 있어요. QuickDeck 창에 파일을 끌어다 놓거나, 설정 → 휴대폰 리모컨의 '휴대폰으로 보내기'를 누르세요.",
      "휴대폰 리모컨 위쪽에 '📥 PC에서 보낸 파일'이 나타나면 눌러서 받으면 돼요.",
      "🎉 업데이트하면 이렇게 무엇이 바뀌었는지 알려 드려요.",
    ],
  },
  {
    version: "0.9.20",
    items: ["'항상 맨 위에 두기'를 바꾸면 창을 내렸다 올리지 않아도 바로 적용돼요."],
  },
  {
    version: "0.9.19",
    items: ["설정에 '항상 맨 위에 두기'가 생겼어요. 끄면 다른 프로그램을 눌렀을 때 QuickDeck이 그 뒤로 가려져요."],
  },
  {
    version: "0.9.18",
    items: ["휴대폰 데스크테리어에서 최저·최고 기온과 바람이 잘 보이게 했어요.", "휴대폰을 가로로 눕혔을 때 폴더 아이콘이 깨지던 문제를 고쳤어요."],
  },
  {
    version: "0.9.17",
    items: ["데스크테리어 화면을 좁혀도 날씨가 잘리지 않아요."],
  },
  {
    version: "0.9.16",
    items: ["날씨 지역을 '시·도 → 시·군·구 → 읍·면·동' 목록에서 고르거나 이름으로 찾을 수 있어요."],
  },
  {
    version: "0.9.15",
    items: ["데스크테리어 화면이 스크롤 없이 휴대폰 화면에 꽉 차게 보여요."],
  },
  {
    version: "0.9.14",
    items: ["휴대폰 리모컨에 데스크테리어 모드가 생겼어요. 책상 위에 세워 두면 시계·날씨·PC 상태를 보여 줘요."],
  },
  {
    version: "0.9.13",
    items: ["휴대폰과 PC 사이의 연결을 QR 코드 속 열쇠로 암호화해요. 같은 와이파이의 다른 사람이 엿볼 수 없어요."],
  },
  {
    version: "0.9.9",
    items: ["웹사이트 버튼마다 열 브라우저(크롬·엣지·웨일 등)를 고를 수 있어요.", "비밀 텍스트 버튼도 휴대폰 리모컨에서 누를 수 있어요(내용은 휴대폰에 보내지 않아요)."],
  },
  {
    version: "0.9.8",
    items: ["비밀번호처럼 남에게 보이면 안 되는 글을 넣는 '비밀 텍스트' 버튼이 생겼어요."],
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
