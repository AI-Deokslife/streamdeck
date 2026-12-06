//! PC → 휴대폰 보내기: PC 에서 고른 파일·글을 잠깐 맡아 두었다가 휴대폰 리모컨이 받아 가게 한다.
//! 맡긴 것은 10분 뒤나 앱을 끄면 사라진다. (끌어다 놓은 파일은 임시 폴더에 복사해 두었다가 지운다)
use serde::Serialize;
use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};

/// 맡겨 두는 시간
pub const TTL: Duration = Duration::from_secs(10 * 60);
/// 파일 하나의 최대 크기 (휴대폰이 암호를 풀 때 메모리에 올리므로)
pub const MAX_BYTES: u64 = 300 * 1024 * 1024;
/// 글 하나의 최대 길이
const MAX_TEXT: usize = 20_000;
/// 한 번에 맡길 수 있는 개수
const MAX_ITEMS: usize = 30;

enum Body {
    /// 원래 자리의 파일 (temp = 끌어다 놓아서 임시로 복사한 파일 → 다 쓰면 지운다)
    File { path: PathBuf, temp: bool },
    Text(String),
}

struct Item {
    id: String,
    name: String,
    size: u64,
    body: Body,
    added: Instant,
}

/// 화면(PC 설정·휴대폰)에 보여 줄 모양
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemView {
    pub id: String,
    /// "file" / "text"
    pub kind: &'static str,
    pub name: String,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// 사라지기까지 남은 초
    pub left: u64,
}

static ITEMS: Mutex<Vec<Item>> = Mutex::new(Vec::new());
/// 목록이 바뀔 때마다 1씩 (휴대폰이 바뀐 것만 다시 받아 가게)
static REV: AtomicU64 = AtomicU64::new(1);

fn bump() {
    REV.fetch_add(1, Ordering::SeqCst);
}

fn drop_item(it: &Item) {
    if let Body::File { path, temp: true } = &it.body {
        let _ = fs::remove_file(path);
    }
}

/// 시간이 지난 것을 치운다
fn prune(items: &mut Vec<Item>) {
    let before = items.len();
    items.retain(|it| {
        let keep = it.added.elapsed() < TTL;
        if !keep {
            drop_item(it);
        }
        keep
    });
    if items.len() != before {
        bump();
    }
}

fn new_id() -> String {
    let mut b = [0u8; 9];
    getrandom(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn getrandom(buf: &mut [u8]) {
    use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
    unsafe { BCryptGenRandom(std::ptr::null_mut(), buf.as_mut_ptr(), buf.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
}

fn push(name: String, size: u64, body: Body) -> Result<ItemView, String> {
    let mut items = ITEMS.lock().unwrap();
    prune(&mut items);
    if items.len() >= MAX_ITEMS {
        // 가장 오래된 것부터 비운다
        let old = items.remove(0);
        drop_item(&old);
    }
    let it = Item { id: new_id(), name, size, body, added: Instant::now() };
    let view = view(&it);
    items.push(it);
    bump();
    Ok(view)
}

fn view(it: &Item) -> ItemView {
    ItemView {
        id: it.id.clone(),
        kind: if matches!(it.body, Body::Text(_)) { "text" } else { "file" },
        name: it.name.clone(),
        size: it.size,
        text: match &it.body {
            Body::Text(t) => Some(t.clone()),
            _ => None,
        },
        left: TTL.saturating_sub(it.added.elapsed()).as_secs(),
    }
}

fn too_big(size: u64) -> String {
    crate::tr!("파일이 너무 커요 ({}MB, 한 번에 최대 {}MB)", "The file is too large ({} MB, max {} MB)", size / 1024 / 1024, MAX_BYTES / 1024 / 1024)
}

/// PC 의 파일을 맡긴다 (파일 고르기 창에서 고른 것)
pub fn add_file(path: PathBuf) -> Result<ItemView, String> {
    let meta = fs::metadata(&path).map_err(|e| crate::tr!("파일을 열 수 없어요: {e}", "Couldn't open the file: {e}"))?;
    if !meta.is_file() {
        return Err(crate::i18n::l("폴더는 보낼 수 없어요. 파일을 골라 주세요", "Folders can't be sent. Please choose files").into());
    }
    if meta.len() > MAX_BYTES {
        return Err(too_big(meta.len()));
    }
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| crate::i18n::l("파일", "File").into());
    push(name, meta.len(), Body::File { path, temp: false })
}

/// 임시 폴더 (%TEMP%\QuickDeck-send)
fn temp_dir() -> PathBuf {
    std::env::temp_dir().join("QuickDeck-send")
}

/// 앱을 켤 때: 지난번에 남은 임시 파일을 지운다
pub fn clear_temp() {
    let _ = fs::remove_dir_all(temp_dir());
}

/// 파일 이름에서 위험한 글자를 뺀다
fn safe_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let clean: String = base.chars().map(|c| if r#"<>:"|?*"#.contains(c) || c.is_control() { '_' } else { c }).collect();
    let clean = clean.trim_matches(|c| c == '.' || c == ' ').to_string();
    if clean.is_empty() {
        crate::i18n::l("파일", "File").into()
    } else {
        clean.chars().take(120).collect()
    }
}

/// 창에 끌어다 놓은 파일의 내용을 맡긴다 (임시 폴더에 저장)
pub fn add_bytes(name: &str, bytes: &[u8]) -> Result<ItemView, String> {
    if bytes.len() as u64 > MAX_BYTES {
        return Err(too_big(bytes.len() as u64));
    }
    let name = safe_name(name);
    let dir = temp_dir().join(new_id());
    fs::create_dir_all(&dir).map_err(|e| crate::tr!("임시 폴더를 만들지 못했어요: {e}", "Couldn't create a temporary folder: {e}"))?;
    let path = dir.join(&name);
    fs::write(&path, bytes).map_err(|e| crate::tr!("파일을 저장하지 못했어요: {e}", "Couldn't save the file: {e}"))?;
    push(name, bytes.len() as u64, Body::File { path, temp: true })
}

/// 글을 맡긴다
pub fn add_text(text: &str) -> Result<ItemView, String> {
    let text = text.trim();
    if text.is_empty() {
        return Err(crate::i18n::l("보낼 글이 없어요. 먼저 글을 복사(Ctrl+C)해 주세요", "No text to send. Copy some text first (Ctrl+C)").into());
    }
    if text.chars().count() > MAX_TEXT {
        return Err(crate::tr!("글이 너무 길어요 (최대 {MAX_TEXT}자)", "The text is too long (max {MAX_TEXT} characters)"));
    }
    let first: String = text.lines().next().unwrap_or("").chars().take(40).collect();
    push(first, text.len() as u64, Body::Text(text.to_string()))
}

pub fn remove(id: &str) {
    let mut items = ITEMS.lock().unwrap();
    if let Some(i) = items.iter().position(|it| it.id == id) {
        let it = items.remove(i);
        drop_item(&it);
        bump();
    }
}

pub fn clear() {
    let mut items = ITEMS.lock().unwrap();
    for it in items.iter() {
        drop_item(it);
    }
    if !items.is_empty() {
        items.clear();
        bump();
    }
}

pub fn list() -> Vec<ItemView> {
    let mut items = ITEMS.lock().unwrap();
    prune(&mut items);
    items.iter().rev().map(view).collect()
}

/// 목록 번호 (바뀌었는지만 보면 된다). 오래된 것을 치우는 일도 여기서 한다
pub fn rev() -> u64 {
    prune(&mut ITEMS.lock().unwrap());
    REV.load(Ordering::SeqCst)
}

/// 휴대폰이 받아 갈 파일: (이름, 크기, 경로)
pub fn file_for(id: &str) -> Option<(String, u64, PathBuf)> {
    let mut items = ITEMS.lock().unwrap();
    prune(&mut items);
    items.iter().find(|it| it.id == id).and_then(|it| match &it.body {
        Body::File { path, .. } => Some((it.name.clone(), it.size, path.clone())),
        Body::Text(_) => None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_made_safe() {
        assert_eq!(safe_name(r"..\..\Windows\evil.exe"), "evil.exe");
        assert_eq!(safe_name("a<b>:c?.txt"), "a_b__c_.txt");
        assert_eq!(safe_name("..."), "파일");
        assert_eq!(safe_name("사진 1.jpg"), "사진 1.jpg");
    }

    #[test]
    fn add_list_remove() {
        clear();
        let r0 = rev();
        let t = add_text("  안녕하세요\n둘째 줄 ").unwrap();
        assert_eq!(t.kind, "text");
        assert_eq!(t.name, "안녕하세요");
        assert_eq!(t.text.as_deref(), Some("안녕하세요\n둘째 줄"));
        assert!(add_text("   ").is_err());
        let f = add_bytes("../a.txt", b"hello").unwrap();
        assert_eq!((f.kind, f.name.as_str(), f.size), ("file", "a.txt", 5));
        let (_, size, path) = file_for(&f.id).unwrap();
        assert_eq!(size, 5);
        assert_eq!(fs::read(&path).unwrap(), b"hello");
        assert!(file_for(&t.id).is_none(), "글은 파일로 받을 수 없다");
        assert!(rev() > r0);
        let l = list();
        assert_eq!(l[0].id, f.id, "새것이 위로");
        remove(&f.id);
        assert!(!path.exists(), "임시 파일은 지운다");
        assert!(file_for(&f.id).is_none());
        clear();
        assert!(list().is_empty());
    }
}
