//! 화면 언어 (한국어 / English). 설정의 language: "auto"(Windows 언어를 따름) / "ko" / "en"
use std::sync::atomic::{AtomicBool, Ordering};

static EN: AtomicBool = AtomicBool::new(false);

/// 설정이 바뀔 때마다 부른다
pub fn set(language: &str) {
    let en = match language {
        "en" => true,
        "ko" => false,
        _ => !windows_is_korean(),
    };
    EN.store(en, Ordering::SeqCst);
}

/// 지금 영어로 보여 주는지
pub fn en() -> bool {
    EN.load(Ordering::SeqCst)
}

/// "ko" / "en" (휴대폰 리모컨에도 알려 준다)
pub fn code() -> &'static str {
    if en() {
        "en"
    } else {
        "ko"
    }
}

/// 한국어·영어 중 지금 언어의 글
pub fn l<'a>(ko: &'a str, en_text: &'a str) -> &'a str {
    if en() {
        en_text
    } else {
        ko
    }
}

/// format! 의 두 언어판: tr!("한국어 {x}", "English {x}", 인자...)
#[macro_export]
macro_rules! tr {
    ($ko:literal, $en:literal $(, $arg:expr)* $(,)?) => {
        if $crate::i18n::en() { format!($en $(, $arg)*) } else { format!($ko $(, $arg)*) }
    };
}

/// Windows 표시 언어가 한국어인지
fn windows_is_korean() -> bool {
    let id = unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() };
    id & 0x3ff == 0x12 // LANG_KOREAN
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn korean_by_default_in_tests() {
        // 다른 테스트가 한국어 문구를 확인하므로 여기서 언어를 바꾸지 않는다
        assert_eq!((code(), l("가", "A")), ("ko", "가"));
        assert_eq!(crate::tr!("{}개", "{} items", 3), "3개");
    }
}
