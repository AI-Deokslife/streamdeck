//! 큰 화면(선생님 도구): 타이머·번호 뽑기·QR·안내판을 프로젝터에 가득 띄운다.
//! 창은 화면 가리기(cover.rs)와 같은 모니터에 뜨고, 내용은 창이 board_state 를 물어서 그린다.
//! 한 번에 하나만 띄운다. 다른 도구를 누르면 같은 창의 내용만 바뀐다.
use crate::{config::Action, widgets};
use serde_json::{json, Value};
use std::{
    collections::{BTreeSet, HashMap},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// 창 이름 앞부분 (capabilities 의 "board*" 와 맞춘다)
const PREFIX: &str = "board";
/// 번호 뽑기에서 한 번에 다룰 수 있는 번호 개수
const MAX_SPAN: u32 = 1000;

#[derive(Clone)]
enum Kind {
    Timer { minutes: u32 },
    Pick { pool: Vec<u32> },
    Qr { svg: String, text: String },
    Notice { text: String },
}

#[derive(Clone)]
struct Open {
    id: String,
    label: String,
    kind: Kind,
}

/// 번호 뽑기 기록 (버튼마다 따로. QuickDeck 을 끄면 지워진다)
#[derive(Default, Clone)]
struct Picks {
    drawn: Vec<u32>,
    /// 뽑을 때마다 커진다 (화면이 새로 뽑았는지 알아채는 용도)
    seq: u64,
    /// 다 뽑은 뒤에 한 번 더 눌러서 '모두 뽑았어요'를 보여 준 상태
    over: bool,
}

static OPEN: Mutex<Option<Open>> = Mutex::new(None);
static PICKS: Mutex<Option<HashMap<String, Picks>>> = Mutex::new(None);

fn with_picks<R>(id: &str, f: impl FnOnce(&mut Picks) -> R) -> R {
    let mut g = PICKS.lock().unwrap();
    f(g.get_or_insert_with(HashMap::new).entry(id.to_string()).or_default())
}

fn current() -> Option<Open> {
    OPEN.lock().unwrap().clone()
}

fn showing(app: &AppHandle, id: &str) -> bool {
    current().is_some_and(|o| o.id == id) && app.webview_windows().keys().any(|l| l.starts_with(PREFIX))
}

/// 큰 화면을 쓰는 동작인지
pub fn handles(action: &Action) -> bool {
    matches!(action, Action::Timer { big: true, .. } | Action::Pick { .. } | Action::Qr { .. } | Action::Notice { .. })
}

/// 버튼을 눌렀을 때
pub fn press(app: &AppHandle, id: &str, label: &str, action: &Action) -> Result<(), String> {
    let on = showing(app, id);
    let kind = match action {
        Action::Timer { minutes, .. } => {
            // 화면을 닫아 둔 사이에도 가고 있었으면 멈추지 말고 다시 보여 주기만 한다
            if on || !widgets::timer_running(id) {
                widgets::timer_press(id, *minutes);
                stop_alarm();
            }
            Kind::Timer { minutes: *minutes }
        }
        Action::Pick { min, max, skip } => {
            let pool = pool(*min, *max, skip);
            if pool.is_empty() {
                return Err(crate::i18n::l("뽑을 번호가 없어요. 버튼 편집에서 번호를 확인해 주세요", "No numbers to pick. Check the numbers in the button settings").into());
            }
            with_picks(id, |p| draw(p, &pool));
            Kind::Pick { pool }
        }
        Action::Qr { .. } | Action::Notice { .. } if on => {
            close(app);
            return Ok(());
        }
        Action::Qr { text } => {
            let text = if text.trim().is_empty() { copied_address()? } else { crate::actions::normalize_url(text) };
            let svg = crate::remote::qr_svg(&text);
            if svg.is_empty() {
                return Err(crate::i18n::l("주소가 너무 길어서 QR 코드로 만들 수 없어요", "The address is too long for a QR code").into());
            }
            Kind::Qr { svg, text }
        }
        Action::Notice { text } => {
            if text.trim().is_empty() {
                return Err(crate::i18n::l("안내판에 쓸 글이 비어 있어요. 버튼 편집에서 넣어 주세요", "The notice is empty. Add text in the button settings").into());
            }
            Kind::Notice { text: text.trim().to_string() }
        }
        _ => return Ok(()),
    };
    *OPEN.lock().unwrap() = Some(Open { id: id.to_string(), label: label.to_string(), kind });
    sync(app);
    changed(app);
    Ok(())
}

/// 큰 화면·PC 막대·휴대폰의 단추: main(멈춤/다음 번호) · plus(+1분) · reset(처음부터) · close
pub fn act(app: &AppHandle, op: &str) {
    let Some(o) = current() else { return };
    match (op, &o.kind) {
        ("close", _) => return close(app),
        ("main", Kind::Timer { minutes }) => {
            stop_alarm();
            widgets::timer_press(&o.id, *minutes);
        }
        ("plus", Kind::Timer { .. }) => {
            stop_alarm();
            widgets::timer_add(&o.id, 60);
        }
        ("reset", Kind::Timer { .. }) => {
            stop_alarm();
            widgets::timer_reset(&o.id);
        }
        ("main", Kind::Pick { pool }) => with_picks(&o.id, |p| draw(p, pool)),
        ("reset", Kind::Pick { .. }) => with_picks(&o.id, |p| *p = Picks { seq: p.seq, ..Default::default() }),
        _ => return,
    }
    changed(app);
}

pub fn close(app: &AppHandle) {
    *OPEN.lock().unwrap() = None;
    stop_alarm();
    sync(app);
    changed(app);
}

/// 이 버튼의 화면이 떠 있으면 닫는다 (타이머를 길게 눌러 처음으로 되돌릴 때)
pub fn close_if(app: &AppHandle, id: &str) {
    if current().is_some_and(|o| o.id == id) {
        close(app);
    }
}

fn changed(app: &AppHandle) {
    let _ = app.emit("board-changed", view());
}

/// 지금 상태에 맞게 창을 만들거나 없앤다
fn sync(app: &AppHandle) {
    let handle = app.clone();
    // 창 만들기는 메인 스레드에서 (명령 처리 중에 만들면 Windows 에서 멈출 수 있다)
    let _ = app.run_on_main_thread(move || {
        let mine: Vec<_> = handle.webview_windows().into_iter().filter(|(l, _)| l.starts_with(PREFIX)).collect();
        if current().is_none() {
            for (_, w) in mine {
                let _ = w.destroy();
            }
            return;
        }
        if !mine.is_empty() {
            return;
        }
        let (targets, alone) = crate::cover::targets(&handle);
        for (i, (pos, size)) in targets.into_iter().enumerate() {
            // 모니터가 하나면 QuickDeck 도 덮이므로 단추를 늘 보여 준다
            let script = format!("window.__QD_BOARD__ = {{ alone: {alone} }};");
            let built = WebviewWindowBuilder::new(&handle, format!("{PREFIX}{i}"), WebviewUrl::App("index.html".into()))
                .initialization_script(&script)
                .title("QuickDeck 큰 화면")
                .decorations(false)
                .resizable(false)
                .shadow(false)
                .skip_taskbar(true)
                .always_on_top(true)
                .focused(false)
                .visible(false)
                .background_color(tauri::window::Color(16, 24, 40, 255))
                .build();
            if let Ok(w) = built {
                let _ = w.set_position(pos);
                let _ = w.set_size(size);
                let _ = w.show();
            }
        }
    });
}

/// 큰 화면에 그릴 내용 (없으면 null)
pub fn view() -> Value {
    let Some(o) = current() else { return Value::Null };
    let mut v = match &o.kind {
        Kind::Timer { minutes } => {
            let total = u64::from(*minutes) * 60_000;
            let t = widgets::timer_view(&o.id);
            json!({
                "kind": "timer", "totalMs": total,
                "remainingMs": t.as_ref().map_or(total, |t| t.remaining_ms),
                "running": t.as_ref().is_some_and(|t| t.running),
                "done": t.as_ref().is_some_and(|t| t.done),
            })
        }
        Kind::Pick { pool } => with_picks(&o.id, |p| {
            let left = pool.iter().filter(|n| !p.drawn.contains(n)).count();
            json!({ "kind": "pick", "current": p.drawn.last(), "drawn": p.drawn, "left": left, "seq": p.seq, "over": p.over })
        }),
        Kind::Qr { svg, text } => json!({ "kind": "qr", "svg": svg, "text": text }),
        Kind::Notice { text } => json!({ "kind": "notice", "text": text }),
    };
    v["id"] = json!(o.id);
    v["label"] = json!(o.label);
    v["lang"] = json!(crate::i18n::code());
    v
}

/// 휴대폰에 보낼 것: 단추를 그리는 데 필요한 것만 (안내판 글·QR 주소는 빼고)
pub fn brief() -> Value {
    let mut v = view();
    if let Some(m) = v.as_object_mut() {
        for k in ["svg", "text", "drawn", "lang"] {
            m.remove(k);
        }
    }
    v
}

// ---------------- 번호 뽑기 ----------------

/// "3, 7, 12-14" → {3, 7, 12, 13, 14}
fn parse_skip(s: &str) -> BTreeSet<u32> {
    let mut out = BTreeSet::new();
    let s = s.replace('~', "-").replace(" -", "-").replace("- ", "-");
    for part in s.split(|c: char| !(c.is_ascii_digit() || c == '-')).filter(|p| !p.is_empty()) {
        match part.split_once('-') {
            Some((a, b)) => {
                if let (Ok(a), Ok(b)) = (a.parse::<u32>(), b.parse::<u32>()) {
                    out.extend((a.min(b)..=a.max(b)).take(MAX_SPAN as usize));
                }
            }
            None => out.extend(part.parse::<u32>().ok()),
        }
    }
    out
}

fn pool(min: u32, max: u32, skip: &str) -> Vec<u32> {
    let (lo, hi) = (min.min(max), min.max(max));
    let skip = parse_skip(skip);
    (lo..=hi.min(lo.saturating_add(MAX_SPAN - 1))).filter(|n| !skip.contains(n)).collect()
}

/// 안 나온 번호 가운데 하나. 다 나왔으면 먼저 알려 주고, 그다음에 누르면 처음부터 다시 뽑는다
fn draw(p: &mut Picks, pool: &[u32]) {
    let mut left: Vec<u32> = pool.iter().copied().filter(|n| !p.drawn.contains(n)).collect();
    if left.is_empty() {
        if !p.over {
            p.over = true;
            return;
        }
        p.drawn.clear();
        left = pool.to_vec();
    }
    p.over = false;
    p.seq += 1;
    p.drawn.push(left[random_below(left.len())]);
}

fn random_below(n: usize) -> usize {
    use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
    let mut buf = [0u8; 8];
    unsafe { BCryptGenRandom(std::ptr::null_mut(), buf.as_mut_ptr(), 8, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    (u64::from_le_bytes(buf) % n.max(1) as u64) as usize
}

// ---------------- QR ----------------

/// 복사해 둔 것이 웹 주소일 때만 돌려준다. 비밀번호 같은 다른 글이 프로젝터에 뜨면 안 되므로 그 밖은 모두 거절
fn copied_address() -> Result<String, String> {
    let text = arboard::Clipboard::new().and_then(|mut c| c.get_text()).unwrap_or_default();
    web_address(&text)
        .ok_or_else(|| crate::i18n::l("먼저 보여 줄 사이트의 주소를 복사해 주세요 (주소창에서 Ctrl+C)", "First copy the address of the site to show (Ctrl+C in the address bar)").into())
}

fn web_address(text: &str) -> Option<String> {
    let t = text.trim();
    let low = t.to_ascii_lowercase();
    let host = ["https://", "http://", "www."].iter().find_map(|p| low.strip_prefix(p))?;
    (!host.is_empty() && !t.contains(char::is_whitespace)).then(|| crate::actions::normalize_url(t))
}

// ---------------- 끝나는 소리 ----------------

/// 타이머가 끝났을 때: 큰 화면에 떠 있으면 교실에서 들리게 알람을, 아니면 짧은 알림음
pub fn timer_done(app: &AppHandle, id: &str) {
    use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_FILENAME, SND_NODEFAULT};
    let mut ok = crate::cover::test_screen().is_some(); // 시험 중에는 소리를 내지 않는다
    if showing(app, id) {
        let path = format!("{}\\Media\\Alarm01.wav", std::env::var("WINDIR").unwrap_or_else(|_| "C:\\Windows".into()));
        if !ok && std::path::Path::new(&path).exists() {
            let wide: Vec<u16> = path.encode_utf16().chain([0]).collect();
            ok = unsafe { PlaySoundW(wide.as_ptr(), std::ptr::null_mut(), SND_FILENAME | SND_ASYNC | SND_NODEFAULT) } != 0;
        }
        changed(app);
    }
    if !ok {
        unsafe { windows_sys::Win32::System::Diagnostics::Debug::MessageBeep(0x40) };
    }
}

fn stop_alarm() {
    unsafe { windows_sys::Win32::Media::Audio::PlaySoundW(std::ptr::null(), std::ptr::null_mut(), 0) };
}

/// 큰 화면이 떠 있는 동안 화면 보호기·절전으로 꺼지지 않게 (몇백 ms 마다 불린다)
pub fn keep_awake() {
    use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED};
    if OPEN.lock().unwrap().is_some() {
        unsafe { SetThreadExecutionState(ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED) };
    }
}

#[tauri::command]
pub fn board_state() -> Value {
    view()
}

#[tauri::command]
pub fn board_action(app: AppHandle, op: String) {
    act(&app, &op);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skip_numbers() {
        assert_eq!(parse_skip("3, 7 12-14").into_iter().collect::<Vec<_>>(), [3, 7, 12, 13, 14]);
        assert_eq!(parse_skip("5번, 9번, 20 ~ 21").into_iter().collect::<Vec<_>>(), [5, 9, 20, 21]);
        assert!(parse_skip("없음").is_empty());
        assert_eq!(pool(1, 5, "2"), [1, 3, 4, 5]);
        assert_eq!(pool(5, 1, ""), [1, 2, 3, 4, 5]);
        assert!(pool(1, 2, "1-2").is_empty());
        assert_eq!(pool(1, u32::MAX, "").len(), MAX_SPAN as usize);
    }

    #[test]
    fn picks_without_repeats_then_restarts() {
        let pool = pool(1, 30, "4, 9");
        let mut p = Picks::default();
        for _ in 0..28 {
            draw(&mut p, &pool);
        }
        let mut all = p.drawn.clone();
        all.sort();
        assert_eq!(all, pool, "빠진 번호 없이, 겹치지 않게, 결석 번호는 빼고");
        draw(&mut p, &pool);
        assert!(p.over && p.drawn.len() == 28, "다 뽑으면 먼저 알려 준다");
        draw(&mut p, &pool);
        assert!(!p.over && p.drawn.len() == 1, "그다음에는 처음부터");
    }

    #[test]
    fn only_web_addresses_become_qr() {
        assert_eq!(web_address(" https://naver.me/abc ").as_deref(), Some("https://naver.me/abc"));
        assert_eq!(web_address("www.ebs.co.kr").as_deref(), Some("https://www.ebs.co.kr"));
        for bad in ["P@ss.word1", "안녕하세요", "https://", "https://a.com 그리고 글", "", "file:///C:/a.txt"] {
            assert_eq!(web_address(bad), None, "{bad}");
        }
    }
}
