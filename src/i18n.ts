// 화면 언어 (한국어 / English).
// 글마다 L("한국어", "English") 처럼 두 말을 나란히 적는다 (글자·JSX 모두 가능).
// 설정이 바뀌면 App 이 setLang 을 부르고 화면 전체를 다시 그린다.
export type Lang = "ko" | "en";
export type LangSetting = "auto" | "ko" | "en";

let current: Lang = detect("auto");

/** 설정 값 → 실제 언어 ("auto" 면 Windows·브라우저 언어를 따른다) */
export function detect(setting: LangSetting | string | undefined): Lang {
  if (setting === "ko" || setting === "en") return setting;
  const nav = (navigator.languages?.[0] || navigator.language || "ko").toLowerCase();
  return nav.startsWith("ko") ? "ko" : "en";
}

export function setLang(setting: LangSetting | string | undefined) {
  current = detect(setting);
  document.documentElement.lang = current;
}

export function lang(): Lang {
  return current;
}

export const isEn = () => current === "en";

/** 지금 언어의 글 */
export function L<T>(ko: T, en: T): T {
  return current === "en" ? en : ko;
}
