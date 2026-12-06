//! 마이크로소프트 스토어(MSIX)로 설치됐을 때의 차이.
//! - 업데이트는 스토어가 하므로 QuickDeck 자체 업데이트는 쓰지 않는다
//! - 'Windows 시작 시 자동 실행'은 레지스트리 대신 MSIX 의 StartupTask 로 (AppxManifest 의 TaskId 와 같아야 한다)
use std::sync::OnceLock;

/// AppxManifest.xml 의 StartupTask TaskId
const STARTUP_TASK: &str = "QuickDeckStartup";

/// MSIX 패키지 안에서 실행 중인지
pub fn packaged() -> bool {
    static P: OnceLock<bool> = OnceLock::new();
    *P.get_or_init(|| {
        use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;
        let mut len = 0u32;
        // 패키지가 없으면 APPMODEL_ERROR_NO_PACKAGE(15700), 있으면 버퍼가 작다는 오류(122)
        let r = unsafe { GetCurrentPackageFullName(&mut len, None) };
        r.0 != 15700
    })
}

fn task() -> Option<windows::ApplicationModel::StartupTask> {
    windows::ApplicationModel::StartupTask::GetAsync(&windows::core::HSTRING::from(STARTUP_TASK)).ok()?.get().ok()
}

/// 스토어판: 시작 시 자동 실행이 켜져 있는지
pub fn autostart_enabled() -> bool {
    use windows::ApplicationModel::StartupTaskState as S;
    task().and_then(|t| t.State().ok()).is_some_and(|s| s == S::Enabled || s == S::EnabledByPolicy)
}

/// 스토어판: 켜기/끄기. Windows 설정에서 사용자가 꺼 두었으면 켤 수 없다 (설정 → 앱 → 시작 프로그램)
pub fn set_autostart(on: bool) -> bool {
    let Some(t) = task() else { return false };
    if on {
        let _ = t.RequestEnableAsync().and_then(|op| op.get());
    } else {
        let _ = t.Disable();
    }
    autostart_enabled()
}
