//! 새 버튼 이름 자동으로 짓기: 프로그램은 파일에 적힌 제품 이름, 웹사이트는 사이트 이름.
use std::{ffi::c_void, path::Path};
use windows::{
    core::{HSTRING, PCWSTR},
    Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW},
};

/// 버튼 아래에 잘리지 않고 들어가는 길이
const MAX_SITE: usize = 14;
const MAX_PROGRAM: usize = 24;

/// 프로그램·파일·폴더 경로 → 이름. 프로그램이면 "Microsoft Excel" 같은 설명, 없으면 파일 이름
pub fn program(target: &str) -> Option<String> {
    let t = target.trim().trim_matches('"');
    let path = if crate::apppath::is_full_path(t) { t.to_string() } else { crate::apppath::resolve(t)? };
    let p = Path::new(&path);
    if p.is_dir() {
        return p.file_name().map(|n| n.to_string_lossy().into_owned());
    }
    let stem = p.file_stem()?.to_string_lossy().into_owned();
    if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe")) {
        if let Some(d) = file_description(&path).filter(|d| d.chars().count() <= MAX_PROGRAM) {
            return Some(d.trim_end_matches(".exe").to_string());
        }
    }
    Some(stem)
}

/// exe 의 버전 정보에 적힌 '파일 설명'
fn file_description(path: &str) -> Option<String> {
    let file = HSTRING::from(path);
    unsafe {
        let size = GetFileVersionInfoSizeW(&file, None);
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        GetFileVersionInfoW(&file, None, size, data.as_mut_ptr() as *mut c_void).ok()?;
        let query = |name: &str| -> Option<(*const u16, usize)> {
            let key = HSTRING::from(name);
            let (mut ptr, mut len) = (std::ptr::null_mut::<c_void>(), 0u32);
            let ok = VerQueryValueW(data.as_ptr() as *const c_void, PCWSTR(key.as_ptr()), &mut ptr, &mut len);
            (ok.as_bool() && !ptr.is_null() && len > 0).then_some((ptr as *const u16, len as usize))
        };
        // 번역 표의 첫 언어 (언어 2바이트 + 문자표 2바이트)
        let (tr, bytes) = query(r"\VarFileInfo\Translation")?;
        if bytes < 4 {
            return None;
        }
        let (lang, page) = (tr.read_unaligned(), tr.add(1).read_unaligned());
        let (s, len) = query(&format!(r"\StringFileInfo\{lang:04x}{page:04x}\FileDescription"))?;
        let text: Vec<u16> = (0..len).map(|i| s.add(i).read_unaligned()).take_while(|c| *c != 0).collect();
        let text = String::from_utf16_lossy(&text).trim().to_string();
        (!text.is_empty()).then_some(text)
    }
}

/// 웹페이지 HTML 과 주소 → 사이트 이름. 짧은 이름을 못 찾으면 주소(www. 뺀 것)
pub fn site(html: &str, host: &str) -> String {
    let fits = |s: &str| {
        let s = unescape(s.trim());
        let n = s.chars().count();
        ((1..=MAX_SITE).contains(&n) && !s.contains('\u{fffd}')).then_some(s)
    };
    if let Some(name) = og_site_name(html).as_deref().and_then(fits) {
        return name;
    }
    if let Some(title) = title(html) {
        let cut = title.replace(" - ", "|").replace(" – ", "|").replace(" : ", "|").replace("::", "|").replace(" · ", "|");
        if let Some(name) = cut.split('|').find_map(fits) {
            return name;
        }
    }
    host.trim_start_matches("www.").to_string()
}

fn title(html: &str) -> Option<String> {
    let low = html.to_ascii_lowercase();
    let start = low.find("<title")?;
    let open = start + low[start..].find('>')? + 1;
    let end = open + low[open..].find("</title")?;
    Some(html[open..end].split_whitespace().collect::<Vec<_>>().join(" "))
}

fn og_site_name(html: &str) -> Option<String> {
    let low = html.to_ascii_lowercase();
    let at = low.find("og:site_name")?;
    let start = low[..at].rfind('<')?;
    let end = at + low[at..].find('>')?;
    let (tag, tag_low) = (&html[start..end], &low[start..end]);
    let c = tag_low.find("content=")? + "content=".len();
    let quote = tag[c..].chars().next().filter(|q| matches!(q, '"' | '\''))?;
    let rest = &tag[c + 1..];
    Some(rest[..rest.find(quote)?].to_string())
}

fn unescape(s: &str) -> String {
    s.replace("&nbsp;", " ").replace("&quot;", "\"").replace("&#39;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&").trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn site_names() {
        assert_eq!(site("<html><title>NAVER</title>", "www.naver.com"), "NAVER");
        assert_eq!(site("<TITLE lang=ko>\n 오늘의 소식 | 우리학교 </TITLE>", "x.kr"), "오늘의 소식");
        assert_eq!(site(r#"<meta property="og:site_name" content="나무위키"><title>대문</title>"#, "namu.wiki"), "나무위키");
        assert_eq!(site(r#"<meta content='A&amp;B' property='og:site_name'>"#, "ab.com"), "A&B");
        // 너무 길거나 글자가 깨졌거나 제목이 없으면 주소로
        assert_eq!(site("<title>아주아주아주아주아주아주 긴 제목입니다</title>", "www.long.kr"), "long.kr");
        assert_eq!(site("<title>\u{fffd}\u{fffd}</title>", "old.kr"), "old.kr");
        assert_eq!(site("", "www.none.com"), "none.com");
    }

    #[test]
    fn program_names() {
        let name = program("notepad.exe").expect("메모장은 늘 있다");
        assert!(!name.is_empty() && !name.ends_with(".exe"), "{name}");
        assert_eq!(program(r"C:\Windows").as_deref(), Some("Windows"));
        assert!(program("이런프로그램은없다.exe").is_none());
    }
}
