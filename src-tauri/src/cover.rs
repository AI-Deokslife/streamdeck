//! 프로젝터 화면 가리기: QuickDeck 이 있는 모니터를 뺀 나머지 모니터(프로젝터)를 검은 창으로 덮는다.
//! 모니터가 하나뿐이면(복제 모드) 그 화면을 덮고, 화면을 누르면 다시 보인다.
use crate::{config, AppState};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

static ON: AtomicBool = AtomicBool::new(false);
/// 덮개 창 이름 앞부분 (capabilities 의 "cover*" 와 맞춘다)
const PREFIX: &str = "cover";

pub fn is_on() -> bool {
    ON.load(Ordering::SeqCst)
}

pub fn toggle(app: &AppHandle) -> bool {
    set(app, !is_on())
}

pub fn test_screen() -> Option<Vec<i32>> {
    if !cfg!(debug_assertions) {
        return None;
    }
    let r: Vec<i32> = std::env::var("QD_TEST_SCREEN").ok()?.split(',').filter_map(|n| n.trim().parse().ok()).collect();
    (r.len() == 4).then_some(r)
}

/// 덮을 모니터들: (위치, 크기). QuickDeck 이 있는 모니터는 빼고, 남는 게 없으면 전부 (이때 두 번째 값이 true)
pub fn targets(app: &AppHandle) -> (Vec<(PhysicalPosition<i32>, PhysicalSize<u32>)>, bool) {
    // 개발 중 시험용: QD_TEST_SCREEN="x,y,너비,높이" 를 모니터 대신 쓴다 (쓰는 화면을 덮지 않게)
    if let Some(r) = test_screen() {
        return (vec![(PhysicalPosition::new(r[0], r[1]), PhysicalSize::new(r[2] as u32, r[3] as u32))], false);
    }
    let all = app.available_monitors().unwrap_or_default();
    let mine = crate::main_window(app).and_then(|w| w.current_monitor().ok().flatten()).map(|m| *m.position());
    let others: Vec<_> = all.iter().filter(|m| Some(*m.position()) != mine).map(|m| (*m.position(), *m.size())).collect();
    if others.is_empty() {
        (all.iter().map(|m| (*m.position(), *m.size())).collect(), true)
    } else {
        (others, false)
    }
}

/// 켜고 끈다. 돌려주는 값 = 바뀐 뒤 상태
pub fn set(app: &AppHandle, on: bool) -> bool {
    ON.store(on, Ordering::SeqCst);
    let handle = app.clone();
    // 창 만들기는 메인 스레드에서 (명령 처리 중에 만들면 Windows 에서 멈출 수 있다)
    let _ = app.run_on_main_thread(move || {
        for (label, w) in handle.webview_windows() {
            if label.starts_with(PREFIX) {
                let _ = w.destroy();
            }
        }
        if !on {
            return;
        }
        for (i, (pos, size)) in targets(&handle).0.into_iter().enumerate() {
            let built = WebviewWindowBuilder::new(&handle, format!("{PREFIX}{i}"), WebviewUrl::App("index.html".into()))
                .initialization_script("window.__QD_COVER__ = true;")
                .title("QuickDeck 화면 가리기")
                .decorations(false)
                .resizable(false)
                .shadow(false)
                .skip_taskbar(true)
                .always_on_top(true)
                .focused(false)
                .visible(false)
                .background_color(tauri::window::Color(0, 0, 0, 255))
                .build();
            if let Ok(w) = built {
                let _ = w.set_position(pos);
                let _ = w.set_size(size);
                let _ = w.show();
            }
        }
    });
    mark_buttons(app, on);
    on
}

/// '화면 가리기' 버튼들에 켜짐 표시 (PC·휴대폰 버튼 아래 초록 점)
fn mark_buttons(app: &AppHandle, on: bool) {
    let state = app.state::<AppState>();
    let ids = {
        let cfg = state.config.lock().unwrap();
        let mut ids = Vec::new();
        collect(&cfg.buttons, &mut ids);
        ids
    };
    {
        let mut t = state.toggles.lock().unwrap();
        for id in &ids {
            t.insert(id.clone(), on);
        }
    }
    for id in ids {
        let _ = app.emit("toggle-changed", serde_json::json!({ "id": id, "on": on }));
    }
    let _ = app.emit("cover-changed", on);
    crate::remote::bump_version(app);
}

fn collect(list: &[config::Button], out: &mut Vec<String>) {
    for b in list {
        match &b.action {
            config::Action::Cover {} => out.push(b.id.clone()),
            config::Action::Folder { buttons, .. } => collect(buttons, out),
            _ => {}
        }
    }
}

/// 덮개 화면을 누르면 끈다
#[tauri::command]
pub fn set_cover(app: AppHandle, on: bool) -> bool {
    set(&app, on)
}
