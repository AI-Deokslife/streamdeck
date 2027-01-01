//! 휴대폰 리모컨: 같은 와이파이의 휴대폰 브라우저에서 QuickDeck 버튼을 누를 수 있게 하는 작은 웹 서버.
//!
//! - 기본은 꺼짐. 켜면 0.0.0.0:<port> 에서 기다린다 (처음 한 번 Windows 방화벽 허용 창이 뜬다).
//! - 모든 API 는 비밀 열쇠(token)로 암호화해야 동작한다. 열쇠는 QR 주소의 # 뒤에만 있어 네트워크로 나가지 않는다 (remotecrypt.rs).
//! - Wi-Fi 가 없어도 휴대폰 USB 테더링으로 연결할 수 있다 (USB 쪽 주소로 QR 을 따로 만든다).
//! - 휴대폰 페이지는 1.5초마다 버튼 목록이 바뀌었는지 확인한다 (PC 에서 고치면 바로 반영).
use crate::config;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    net::{Ipv4Addr, UdpSocket},
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    thread,
};
use tauri::{AppHandle, Manager};
use tiny_http::{Header, Method, Request, Response, Server};

const DEFAULT_PORT: u16 = 47823;
/// 휴대폰에서 접속할 수 있게 모든 네트워크에서 기다린다. 테스트 때는 이 PC 안에서만 (방화벽 창이 뜨지 않게)
#[cfg(not(test))]
const BIND: &str = "0.0.0.0";
#[cfg(test)]
const BIND: &str = "127.0.0.1";
const PAGE: &str = include_str!("remote.html");
const ICON: &[u8] = include_bytes!("../icons/128x128@2x.png");

/// remote.json (설정 파일과 따로 둔다 — 화면에서 저장하는 config.json 에 덮어써지지 않게)
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSettings {
    pub enabled: bool,
    pub port: u16,
    pub token: String,
    /// 휴대폰에서 받은 파일을 둘 폴더 (비우면 다운로드\QuickDeck)
    #[serde(default)]
    pub save_dir: String,
    /// 받은 사진을 클립보드에도 넣을지
    #[serde(default = "yes")]
    pub clip_image: bool,
}

fn yes() -> bool {
    true
}

impl Default for RemoteSettings {
    fn default() -> Self {
        Self { enabled: false, port: DEFAULT_PORT, token: new_token(), save_dir: String::new(), clip_image: true }
    }
}

#[derive(Default)]
pub struct RemoteState {
    server: Mutex<Option<Arc<Server>>>,
    settings: Mutex<Option<RemoteSettings>>,
    error: Mutex<Option<String>>,
    /// 버튼 설정이 바뀔 때마다 1씩 올린다 (휴대폰이 새로 받아야 하는지 판단)
    version: AtomicU64,
}

/// 화면에 보여줄 상태
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteStatus {
    pub enabled: bool,
    pub running: bool,
    pub url: String,
    pub qr_svg: String,
    /// 휴대폰을 USB 테더링으로 연결했을 때만: 그쪽 주소와 QR
    pub usb_url: Option<String>,
    pub usb_qr_svg: String,
    /// USB 테더링 연결(공용 네트워크)에서 들어오는 접속을 방화벽이 허용하는지
    pub usb_allowed: bool,
    /// 받은 파일을 두는 폴더 (실제 경로)
    pub save_dir: String,
    pub clip_image: bool,
    pub error: Option<String>,
}

// ---------------- 설정 파일 ----------------

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("remote.json"))
}

fn load_settings(app: &AppHandle) -> RemoteSettings {
    let state = app.state::<RemoteState>();
    let mut guard = state.settings.lock().unwrap();
    if let Some(s) = guard.as_ref() {
        return s.clone();
    }
    let s = settings_path(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str::<RemoteSettings>(&t).ok())
        .filter(|s| s.token.len() >= 16)
        .unwrap_or_default();
    *guard = Some(s.clone());
    s
}

fn save_settings(app: &AppHandle, s: &RemoteSettings) {
    *app.state::<RemoteState>().settings.lock().unwrap() = Some(s.clone());
    if let Some(p) = settings_path(app) {
        if let Some(dir) = p.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let _ = fs::write(p, serde_json::to_string_pretty(s).unwrap_or_default());
    }
}

/// 운영체제 난수로 32자리 열쇠 만들기
fn new_token() -> String {
    use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
    let mut buf = [0u8; 16];
    unsafe { BCryptGenRandom(std::ptr::null_mut(), buf.as_mut_ptr(), buf.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

/// 같은 공유기 안에서 이 PC 의 주소 (예: 192.168.0.12). 실제로 패킷을 보내지는 않는다.
fn lan_ip() -> String {
    for probe in ["8.8.8.8:80", "192.168.0.1:80", "10.0.0.1:80"] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(probe).is_ok() {
                if let Ok(addr) = sock.local_addr() {
                    let ip = addr.ip();
                    if !ip.is_loopback() && !ip.is_unspecified() {
                        return ip.to_string();
                    }
                }
            }
        }
    }
    "127.0.0.1".into()
}

/// 이 PC 의 IPv4 주소 하나와 그 네트워크 장치 이름
struct NetAddr {
    ip: Ipv4Addr,
    desc: String,
}

/// 휴대폰 USB 테더링으로 생긴 연결인지 (장치 이름이 우선, 이름이 애매하면 잘 알려진 주소 대역으로)
fn is_usb_tether(desc: &str, ip: Ipv4Addr) -> bool {
    let d = desc.to_lowercase();
    let by_name = d.contains("remote ndis") // 안드로이드 (RNDIS)
        || d.contains("rndis")
        || d.contains("usbncm") // 최신 안드로이드 (NCM)
        || d.contains("ncm host")
        || d.contains("apple mobile device"); // 아이폰
    let o = ip.octets();
    let by_subnet = (o[0] == 172 && o[1] == 20 && o[2] == 10) // 아이폰 개인용 핫스팟
        || (o[0] == 192 && o[1] == 168 && o[2] == 42); // 안드로이드 USB 테더링 기본 대역
    by_name || by_subnet
}

/// 연결되어 있는 모든 네트워크 장치의 IPv4 주소 (루프백·자동 사설 주소 169.254 는 뺀다)
#[cfg(windows)]
fn addresses() -> Vec<NetAddr> {
    use windows_sys::Win32::NetworkManagement::IpHelper::{
        GetAdaptersAddresses, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST,
        IF_TYPE_SOFTWARE_LOOPBACK, IP_ADAPTER_ADDRESSES_LH,
    };
    use windows_sys::Win32::NetworkManagement::Ndis::IfOperStatusUp;
    use windows_sys::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};

    let flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
    let mut size: u32 = 16 * 1024;
    let mut buf: Vec<u64> = Vec::new(); // u64 로 잡아 구조체 정렬을 맞춘다
    let mut ret = 0;
    for _ in 0..3 {
        buf = vec![0u64; (size as usize).div_ceil(8)];
        ret = unsafe {
            GetAdaptersAddresses(AF_INET as u32, flags, std::ptr::null(), buf.as_mut_ptr().cast(), &mut size)
        };
        if ret != 111 {
            break; // 111 = ERROR_BUFFER_OVERFLOW → size 를 키워 다시
        }
    }
    let mut out = Vec::new();
    if ret != 0 {
        return out;
    }
    let wide = |p: *const u16| -> String {
        if p.is_null() {
            return String::new();
        }
        let mut n = 0;
        unsafe {
            while *p.add(n) != 0 {
                n += 1;
            }
            String::from_utf16_lossy(std::slice::from_raw_parts(p, n))
        }
    };
    let mut a = buf.as_ptr() as *const IP_ADAPTER_ADDRESSES_LH;
    while !a.is_null() {
        let ad = unsafe { &*a };
        if ad.OperStatus == IfOperStatusUp && ad.IfType != IF_TYPE_SOFTWARE_LOOPBACK {
            let desc = format!("{} {}", wide(ad.Description), wide(ad.FriendlyName));
            let mut u = ad.FirstUnicastAddress;
            while !u.is_null() {
                let ua = unsafe { &*u };
                let sa = ua.Address.lpSockaddr;
                if !sa.is_null() && unsafe { (*sa).sa_family } == AF_INET {
                    let sin = unsafe { &*(sa as *const SOCKADDR_IN) };
                    let ip = Ipv4Addr::from(u32::from_be(unsafe { sin.sin_addr.S_un.S_addr }));
                    if !ip.is_loopback() && !ip.is_link_local() && !ip.is_unspecified() {
                        out.push(NetAddr { ip, desc: desc.clone() });
                    }
                }
                u = ua.Next;
            }
        }
        a = ad.Next;
    }
    out
}

#[cfg(not(windows))]
fn addresses() -> Vec<NetAddr> {
    Vec::new()
}

// ---------------- USB 연결용 방화벽 규칙 ----------------
//
// 휴대폰 USB 테더링 연결은 Windows 가 '공용 네트워크'로 분류한다. 처음 리모컨을 켤 때 뜨는 방화벽 창은
// 보통 '개인 네트워크'만 허용하므로 USB 쪽 접속은 막힌다. 사용자가 버튼을 누르면 관리자 확인을 거쳐
// 아래 규칙 하나를 추가한다: 이 프로그램, 리모컨 포트(TCP)만, 유선(lan) 장치만, 같은 네트워크 안에서만.
// (공용 Wi-Fi 는 무선이라 이 규칙에 해당하지 않는다)

const USB_RULE: &str = "QuickDeck Remote USB";

static USB_RULE_CACHE: Mutex<Option<(std::time::Instant, bool)>> = Mutex::new(None);

/// 규칙이 있는지 (netsh 는 읽기만이라 관리자 권한이 필요 없다). 20초 동안은 기억해 둔 값을 쓴다
fn usb_rule_exists(fresh: bool) -> bool {
    if !fresh {
        if let Some((at, ok)) = *USB_RULE_CACHE.lock().unwrap() {
            if at.elapsed() < std::time::Duration::from_secs(20) {
                return ok;
            }
        }
    }
    let ok = netsh_show_rule();
    *USB_RULE_CACHE.lock().unwrap() = Some((std::time::Instant::now(), ok));
    ok
}

#[cfg(windows)]
fn netsh_show_rule() -> bool {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("netsh")
        .args(["advfirewall", "firewall", "show", "rule"])
        .arg(format!("name={USB_RULE}"))
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[cfg(not(windows))]
fn netsh_show_rule() -> bool {
    true
}

/// netsh 에 넘길 규칙 추가 인자
fn usb_rule_args(exe: &str, port: u16) -> String {
    format!(
        "advfirewall firewall add rule name=\"{USB_RULE}\" dir=in action=allow program=\"{exe}\" \
         protocol=TCP localport={port} profile=public interfacetype=lan remoteip=localsubnet"
    )
}

/// 관리자 확인 창(UAC)을 띄워 규칙을 추가한다. 사용자가 '아니요'를 누르면 Err.
#[cfg(windows)]
pub fn allow_usb(app: &AppHandle) -> Result<RemoteStatus, String> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};

    if usb_rule_exists(true) {
        return Ok(status(app));
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let params = usb_rule_args(&exe.to_string_lossy(), load_settings(app).port);
    let w = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (verb, file, params) = (w("runas"), w("netsh.exe"), w(&params));
    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
    info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
    info.lpVerb = verb.as_ptr();
    info.lpFile = file.as_ptr();
    info.lpParameters = params.as_ptr();
    info.nShow = 0; // SW_HIDE
    if unsafe { ShellExecuteExW(&mut info) } == 0 {
        return Err(crate::i18n::l("관리자 확인을 취소해서 허용하지 못했어요.", "The administrator prompt was canceled, so it wasn't allowed.").into());
    }
    let mut code = 1u32;
    if !info.hProcess.is_null() {
        unsafe {
            WaitForSingleObject(info.hProcess, 30_000);
            GetExitCodeProcess(info.hProcess, &mut code);
            CloseHandle(info.hProcess);
        }
    }
    if code != 0 || !usb_rule_exists(true) {
        return Err(crate::i18n::l("방화벽 규칙을 추가하지 못했어요. 안내대로 USB 네트워크를 '개인'으로 바꿔 보세요.", "Couldn't add the firewall rule. Try setting the USB network to 'Private' as described.").into());
    }
    Ok(status(app))
}

#[cfg(not(windows))]
pub fn allow_usb(app: &AppHandle) -> Result<RemoteStatus, String> {
    Ok(status(app))
}

/// (Wi-Fi·유선 주소, USB 테더링 주소)
fn pick_addresses() -> (String, Option<String>) {
    let all = addresses();
    let usb = all.iter().find(|a| is_usb_tether(&a.desc, a.ip)).map(|a| a.ip.to_string());
    let mut lan = lan_ip();
    // 테더링이 인터넷 기본 경로가 되면 lan_ip 가 USB 주소를 고른다 → 다른 장치 주소로
    if usb.as_deref() == Some(lan.as_str()) || lan == "127.0.0.1" {
        if let Some(other) = all.iter().find(|a| !is_usb_tether(&a.desc, a.ip)) {
            lan = other.ip.to_string();
        } else if let Some(u) = &usb {
            lan = u.clone(); // Wi-Fi 도 유선도 없으면 USB 주소뿐
        }
    }
    (lan, usb)
}

// ---------------- 켜기 / 끄기 / 상태 ----------------

pub fn status(app: &AppHandle) -> RemoteStatus {
    let s = load_settings(app);
    let state = app.state::<RemoteState>();
    let running = state.server.lock().unwrap().is_some();
    let (lan, usb) = pick_addresses();
    let url = format!("http://{}:{}/#k={}", lan, s.port, s.token);
    let qr_svg = if running { qr_svg(&url) } else { String::new() };
    // Wi-Fi·유선이 없으면 두 주소가 같다 (화면에서는 USB 쪽만 보여 준다)
    let usb_url = usb.map(|u| format!("http://{}:{}/#k={}", u, s.port, s.token));
    let usb_qr_svg = match (&usb_url, running) {
        (Some(u), true) => self::qr_svg(u),
        _ => String::new(),
    };
    let usb_allowed = usb_url.is_none() || usb_rule_exists(false);
    RemoteStatus {
        enabled: s.enabled,
        running,
        url,
        qr_svg,
        usb_url,
        usb_qr_svg,
        usb_allowed,
        save_dir: receive_dir(app, &s).display().to_string(),
        clip_image: s.clip_image,
        error: state.error.lock().unwrap().clone(),
    }
}

pub(crate) fn qr_svg(text: &str) -> String {
    use qrcode::{render::svg, QrCode};
    QrCode::new(text.as_bytes())
        .map(|c| {
            c.render::<svg::Color>()
                .min_dimensions(220, 220)
                .dark_color(svg::Color("#111111"))
                .light_color(svg::Color("#ffffff"))
                .build()
        })
        .unwrap_or_default()
}

pub fn set_enabled(app: &AppHandle, enabled: bool) -> RemoteStatus {
    let mut s = load_settings(app);
    s.enabled = enabled;
    save_settings(app, &s);
    stop(app);
    if enabled {
        start(app);
    }
    status(app)
}

// ---------------- 휴대폰에서 받은 파일 ----------------

/// 지금 받고 있는 '한 번에 고른 묶음' (id, 받은 파일들). 여러 개를 보내면 클립보드에 모두 넣기 위해
static RECEIVE_BATCH: Mutex<Option<(String, Vec<PathBuf>)>> = Mutex::new(None);
/// 묶음 클립보드 상태: None = '모두'(파일 묶음 + 웹 문서), Some(i) = '한 장씩'(파일 묶음 + i번째 사진 그림)
static CLIP_POS: Mutex<Option<usize>> = Mutex::new(None);

/// 묶음 속 사진들
fn batch_photos(files: &[PathBuf]) -> Vec<PathBuf> {
    files.iter().filter(|p| crate::receive::is_clip_image(p)).cloned().collect()
}

/// 묶음을 지금 상태(모두 / 한 장씩)대로 클립보드에 넣는다
fn apply_batch_clip(files: &[PathBuf], pos: Option<usize>) -> Result<(), String> {
    let photos = batch_photos(files);
    match pos.and_then(|i| photos.get(i)) {
        Some(photo) => crate::receive::copy_batch_to_clipboard(files, Some(photo), false),
        None => crate::receive::copy_batch_to_clipboard(files, None, true),
    }
}

/// 클립보드 상태를 화면에 알릴 값
fn clip_state(files: &[PathBuf], pos: Option<usize>) -> Value {
    let total = batch_photos(files).len();
    match pos {
        Some(i) => json!({ "ok": true, "mode": "one", "index": i + 1, "total": total, "files": files.len() }),
        None => json!({ "ok": true, "mode": "all", "index": 0, "total": total, "files": files.len() }),
    }
}

/// '다음 사진' 등: step = 1 다음, -1 이전, 0 '모두'로 되돌리기
pub fn clip_step(app: &AppHandle, step: i32) -> Result<Value, String> {
    use tauri::Emitter;
    let files = RECEIVE_BATCH.lock().unwrap().as_ref().map(|(_, f)| f.clone()).unwrap_or_default();
    let total = batch_photos(&files).len();
    if total == 0 {
        return Err(crate::i18n::l("한꺼번에 보낸 사진이 없어요", "No batch of photos was sent").into());
    }
    let mut pos = CLIP_POS.lock().unwrap();
    let next = match (step, *pos) {
        (0, _) => None,
        (_, None) => Some(if step > 0 { 0 } else { total - 1 }), // 처음 누르면 첫 사진(이전이면 마지막)부터
        (_, Some(i)) => Some((i as i64 + step as i64).clamp(0, total as i64 - 1) as usize),
    };
    apply_batch_clip(&files, next)?;
    *pos = next;
    let state = clip_state(&files, next);
    let _ = app.emit("clip-queue", &state);
    Ok(state)
}

/// 받은 파일을 둘 폴더: 정해 둔 곳, 없으면 다운로드\QuickDeck
fn receive_dir(app: &AppHandle, s: &RemoteSettings) -> PathBuf {
    if !s.save_dir.trim().is_empty() {
        return PathBuf::from(s.save_dir.trim());
    }
    app.path()
        .download_dir()
        .unwrap_or_else(|_| std::env::temp_dir())
        .join("QuickDeck")
}

/// 받는 폴더·클립보드 설정 바꾸기 (None 은 그대로)
pub fn set_receive(app: &AppHandle, save_dir: Option<String>, clip_image: Option<bool>) -> RemoteStatus {
    let mut s = load_settings(app);
    if let Some(d) = save_dir {
        s.save_dir = d;
    }
    if let Some(c) = clip_image {
        s.clip_image = c;
    }
    save_settings(app, &s);
    status(app)
}

/// 받는 폴더 (없으면 만든다)
pub fn receive_dir_now(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = receive_dir(app, &load_settings(app));
    fs::create_dir_all(&dir).map_err(|e| crate::tr!("폴더를 만들지 못했어요: {e}", "Couldn't create the folder: {e}"))?;
    Ok(dir)
}

/// 열쇠를 새로 만든다 (이전에 연결한 휴대폰은 더 이상 조작할 수 없다)
pub fn regenerate(app: &AppHandle) -> RemoteStatus {
    let mut s = load_settings(app);
    s.token = new_token();
    save_settings(app, &s);
    status(app)
}

/// 앱 시작 시: 켜져 있었으면 다시 켠다
pub fn start_if_enabled(app: &AppHandle) {
    if load_settings(app).enabled {
        start(app);
    }
}

/// 버튼 설정이 바뀌었음을 휴대폰에 알린다
pub fn bump_version(app: &AppHandle) {
    app.state::<RemoteState>().version.fetch_add(1, Ordering::SeqCst);
}

fn stop(app: &AppHandle) {
    if let Some(server) = app.state::<RemoteState>().server.lock().unwrap().take() {
        server.unblock();
    }
}

fn start(app: &AppHandle) {
    let mut s = load_settings(app);
    let state = app.state::<RemoteState>();
    // 정해진 포트가 쓰이고 있으면 다음 번호들을 시도하고, 성공한 번호를 기억한다
    let mut last_err = String::new();
    for port in s.port..s.port.saturating_add(10) {
        match Server::http((BIND, port)) {
            Ok(server) => {
                if port != s.port {
                    s.port = port;
                    save_settings(app, &s);
                }
                let server = Arc::new(server);
                *state.server.lock().unwrap() = Some(server.clone());
                *state.error.lock().unwrap() = None;
                let host: Arc<dyn Host> = Arc::new(AppHost(app.clone()));
                thread::spawn(move || serve(host, server));
                return;
            }
            Err(e) => last_err = e.to_string(),
        }
    }
    *state.error.lock().unwrap() = Some(crate::tr!("휴대폰 리모컨을 켜지 못했어요: {last_err}", "Couldn't turn on the phone remote: {last_err}"));
}

// ---------------- 요청 처리 ----------------

/// 서버가 앱에서 필요한 것 (테스트에서는 가짜로 바꿔 끼운다)
trait Host: Send + Sync + 'static {
    fn token(&self) -> String;
    fn version(&self) -> u64;
    fn deck(&self, version: u64) -> Value;
    fn press(&self, id: &str, long: bool) -> Result<(), String>;
    /// 지금 PC 에서 앞에 있는 프로그램에 연결된 폴더 (휴대폰도 따라서 자동 전환)
    fn active_folder(&self) -> Option<String>;
    /// 트랙패드·키보드 탭 조작
    fn control(&self, c: Control) -> Result<(), String>;
    /// 음악 탭: 지금 재생 중인 곡과 볼륨
    fn media(&self) -> Value;
    /// 위젯 버튼 값 (CPU·메모리·타이머)
    fn widgets(&self) -> Value;
    /// '보내기' 탭에서 올린 파일 저장 (batch = 한 번에 고른 묶음의 id 와 전체 개수)
    fn receive(&self, name: &str, batch: Option<(String, u32)>, body: &mut dyn Read) -> Result<Value, String>;
    /// 묶음 클립보드: 다음(1) / 이전(-1) / 모두(0)
    fn clip_step(&self, step: i32) -> Result<Value, String>;
    /// PC 에서 휴대폰으로 보내려고 맡겨 둔 것: 목록 번호(바뀌면 커진다)와 목록
    fn outbox_rev(&self) -> u64;
    /// 프로젝터 화면을 가리고 있는지
    fn cover_on(&self) -> bool;
    /// 큰 화면에 떠 있는 선생님 도구 (없으면 null)
    fn board(&self) -> Value {
        Value::Null
    }
    fn outbox(&self) -> Value;
    /// 휴대폰이 받아 갈 파일: (이름, 크기, 내용)
    fn outbox_file(&self, id: &str) -> Option<(String, u64, Box<dyn Read + Send>)>;
}

/// 휴대폰 트랙패드·키보드 탭에서 오는 조작
#[derive(Debug, PartialEq)]
pub enum Control {
    Move(i32, i32),
    Click(&'static str),
    Scroll(i32),
    /// 끌어 놓기: true = 왼쪽 버튼 누른 채로, false = 놓기
    Drag(bool),
    Type(String),
    Key(String),
    /// "toggle" / "next" / "prev"
    Media(&'static str),
    Volume(i32),
    Mute,
    /// 프로젝터 화면 가리기 켜기/끄기 (None = 바꾸기)
    Cover(Option<bool>),
    /// 큰 화면(선생님 도구) 단추
    Board(&'static str),
}

/// 쿼리/본문 → 조작. 값이 이상하면 None
fn parse_control(op: &str, get: &dyn Fn(&str) -> Option<String>, body: &str) -> Option<Control> {
    let num = |k: &str| get(k).and_then(|v| v.parse::<i32>().ok()).map(|v| v.clamp(-2000, 2000));
    match op {
        "move" => Some(Control::Move(num("dx")?, num("dy")?)),
        "click" => match get("btn").as_deref() {
            Some("right") => Some(Control::Click("right")),
            Some("middle") => Some(Control::Click("middle")),
            Some("double") => Some(Control::Click("double")),
            _ => Some(Control::Click("left")),
        },
        "scroll" => Some(Control::Scroll(num("dy")?)),
        "drag" => Some(Control::Drag(get("on").as_deref() == Some("1"))),
        "type" if !body.is_empty() => Some(Control::Type(body.chars().take(5000).collect())),
        // 키 이름은 단축키 버튼과 같은 형식 (enter, ctrl+c ...). 글자·숫자·+·공백만 허용
        "key" => get("k").filter(|k| !k.is_empty() && k.len() <= 40 && k.chars().all(|c| c.is_ascii_alphanumeric() || "+ ".contains(c))).map(Control::Key),
        "media" => Some(Control::Media(match get("cmd").as_deref() {
            Some("next") => "next",
            Some("prev") => "prev",
            _ => "toggle",
        })),
        "volume" => num("v").map(|v| Control::Volume(v.clamp(0, 100))),
        "mute" => Some(Control::Mute),
        "board" => ["main", "plus", "reset", "close"].into_iter().find(|c| get("cmd").as_deref() == Some(*c)).map(Control::Board),
        "cover" => Some(Control::Cover(match get("on").as_deref() {
            Some("1") => Some(true),
            Some("0") => Some(false),
            _ => None,
        })),
        _ => None,
    }
}

struct AppHost(AppHandle);

impl Host for AppHost {
    fn token(&self) -> String {
        load_settings(&self.0).token
    }
    fn version(&self) -> u64 {
        self.0.state::<RemoteState>().version.load(Ordering::SeqCst)
    }
    fn deck(&self, version: u64) -> Value {
        let state = self.0.state::<crate::AppState>();
        let cfg = state.config.lock().unwrap().clone();
        let toggles = state.toggles.lock().unwrap().clone();
        deck_json(&cfg, version, &toggles)
    }
    fn press(&self, id: &str, long: bool) -> Result<(), String> {
        crate::press_from_remote(&self.0, id, long)
    }
    fn active_folder(&self) -> Option<String> {
        // 프로그램을 닫아서 뒤 창이 앞에 온 것이면 그 창의 폴더로 따라가지 않는다
        if crate::winutil::last_switch_was_close() {
            return None;
        }
        let exe = crate::winutil::last_app();
        let state = self.0.state::<crate::AppState>();
        let cfg = state.config.lock().unwrap();
        config::folder_for_app(&cfg.buttons, &exe)
    }
    fn control(&self, c: Control) -> Result<(), String> {
        use crate::actions;
        match c {
            Control::Move(dx, dy) => actions::mouse_move(dx, dy),
            Control::Click(b) => actions::mouse_click(b),
            Control::Scroll(dy) => actions::mouse_scroll(dy),
            Control::Drag(on) => actions::mouse_drag(on),
            Control::Type(text) => actions::type_from_remote(&text),
            Control::Key(k) => actions::send_keys(&k),
            Control::Media(cmd) => crate::media::media_command(cmd),
            Control::Volume(v) => crate::media::set_volume(v),
            Control::Mute => crate::media::toggle_mute(),
            Control::Board(op) => {
                crate::board::act(&self.0, op);
                Ok(())
            }
            Control::Cover(on) => {
                match on {
                    Some(v) => crate::cover::set(&self.0, v),
                    None => crate::cover::toggle(&self.0),
                };
                Ok(())
            }
        }
    }
    fn widgets(&self) -> Value {
        json!(crate::widgets::snapshot())
    }
    fn receive(&self, name: &str, batch: Option<(String, u32)>, body: &mut dyn Read) -> Result<Value, String> {
        use crate::receive;
        use tauri::Emitter;
        let s = load_settings(&self.0);
        let dir = receive_dir(&self.0, &s);
        let path = receive::save_stream(&dir, &receive::safe_name(name, &receive::stamp_now()), body)?;
        let saved = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();

        // 클립보드: 한 장이면 사진 그대로, 여러 개를 한 번에 보내면 그 묶음 전체를 '파일 묶음'으로
        let (clip_kind, clip_count) = match batch.filter(|(_, total)| *total > 1) {
            Some((id, total)) => {
                let files = {
                    let mut b = RECEIVE_BATCH.lock().unwrap();
                    if b.as_ref().map(|(bid, _)| bid != &id).unwrap_or(true) {
                        *b = Some((id, Vec::new()));
                    }
                    let list = &mut b.as_mut().unwrap().1;
                    list.push(path.clone());
                    list.clone()
                };
                // 새 묶음은 '모두' 상태로 시작 (한글·메신저에는 한 번에 모두 붙는다)
                *CLIP_POS.lock().unwrap() = None;
                let ok = s.clip_image && apply_batch_clip(&files, None).is_ok();
                let _ = total;
                if ok {
                    let _ = self.0.emit("clip-queue", clip_state(&files, None));
                    ("files", files.len())
                } else {
                    ("", 0)
                }
            }
            None => {
                // 한 장만 보내면 묶음은 끝 (PC 의 '다음 사진' 표시도 닫힌다)
                *RECEIVE_BATCH.lock().unwrap() = None;
                *CLIP_POS.lock().unwrap() = None;
                let _ = self.0.emit("clip-queue", json!({ "mode": "none" }));
                let ok = s.clip_image && receive::is_clip_image(&path) && receive::copy_image_to_clipboard(&path).is_ok();
                if ok { ("image", 1) } else { ("", 0) }
            }
        };
        let photo_count = RECEIVE_BATCH.lock().unwrap().as_ref().map(|(_, f)| batch_photos(f).len()).unwrap_or(0);
        let info = json!({
            "ok": true, "name": saved, "path": path.display().to_string(), "dir": dir.display().to_string(),
            "clipboard": !clip_kind.is_empty(), "clipKind": clip_kind, "clipCount": clip_count,
            "photoCount": photo_count,
        });
        let _ = self.0.emit("file-received", &info);
        Ok(info)
    }
    fn clip_step(&self, step: i32) -> Result<Value, String> {
        clip_step(&self.0, step)
    }
    fn outbox_rev(&self) -> u64 {
        crate::outbox::rev()
    }
    fn cover_on(&self) -> bool {
        crate::cover::is_on()
    }
    fn board(&self) -> Value {
        crate::board::brief()
    }
    fn outbox(&self) -> Value {
        json!({ "items": crate::outbox::list() })
    }
    fn outbox_file(&self, id: &str) -> Option<(String, u64, Box<dyn Read + Send>)> {
        use tauri::Emitter;
        let (name, size, path) = crate::outbox::file_for(id)?;
        let f = std::fs::File::open(path).ok()?;
        let _ = self.0.emit("outbox-taken", &name);
        Some((name, size, Box::new(f)))
    }
    fn media(&self) -> Value {
        let (volume, muted) = crate::media::volume().unwrap_or((0, false));
        json!({ "now": crate::media::now_playing(), "volume": volume, "muted": muted })
    }
}

fn serve(host: Arc<dyn Host>, server: Arc<Server>) {
    for req in server.incoming_requests() {
        let host = host.clone();
        // 버튼 동작(멀티 액션의 기다리기 등)이 다른 요청을 막지 않도록 요청마다 따로 처리
        thread::spawn(move || handle(&*host, req));
    }
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("올바른 헤더")
}

fn query(url: &str) -> Vec<(String, String)> {
    url.split_once('?')
        .map(|(_, q)| {
            q.split('&')
                .filter_map(|kv| kv.split_once('='))
                .map(|(k, v)| (k.to_string(), percent_decode(v)))
                .collect()
        })
        .unwrap_or_default()
}

pub fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn respond_json(req: Request, status: u16, body: Value) {
    let _ = req.respond(
        Response::from_string(body.to_string())
            .with_status_code(status)
            .with_header(header("Content-Type", "application/json; charset=utf-8"))
            .with_header(header("Cache-Control", "no-store")),
    );
}

const NACL_JS: &str = include_str!("nacl-fast.min.js");
/// 데스크테리어 날씨 지역 고르기용: 국토교통부 법정동 목록 + 시·군·구 좌표 (공개 자료라 열쇠 없이 준다)
const REGIONS_JSON: &str = include_str!("regions.json");

fn handle(host: &dyn Host, mut req: Request) {
    let url = req.url().to_string();
    let path = url.split('?').next().unwrap_or("/").to_string();
    let q = query(&url);
    let get = |k: &str| q.iter().find(|(key, _)| key == k).map(|(_, v)| v.as_str());

    match (req.method(), path.as_str()) {
        // 페이지·암호 라이브러리·아이콘은 열쇠 없이 받을 수 있다 (안에 비밀이 없다)
        (Method::Get, "/") => {
            let _ = req.respond(
                Response::from_string(PAGE)
                    .with_header(header("Content-Type", "text/html; charset=utf-8"))
                    .with_header(header("Cache-Control", "no-store"))
                    // 32KB 를 넘으면 조각(chunked)으로 보내는데, 한 번에 길이를 알려 보내는 편이 단순하다
                    .with_chunked_threshold(usize::MAX),
            );
            return;
        }
        (Method::Get, "/nacl.js") => {
            let _ = req.respond(
                Response::from_string(NACL_JS)
                    .with_header(header("Content-Type", "text/javascript; charset=utf-8"))
                    .with_chunked_threshold(usize::MAX),
            );
            return;
        }
        (Method::Get, "/regions.json") => {
            let _ = req.respond(
                Response::from_string(REGIONS_JSON)
                    .with_header(header("Content-Type", "application/json; charset=utf-8"))
                    .with_header(header("Cache-Control", "max-age=86400"))
                    .with_chunked_threshold(usize::MAX),
            );
            return;
        }
        (Method::Get, "/icon.png") => {
            let _ = req.respond(Response::from_data(ICON).with_header(header("Content-Type", "image/png")));
            return;
        }
        (Method::Get, "/manifest.json") => {
            // 열쇠는 휴대폰에 저장해 두고 주소에는 넣지 않는다
            let manifest = json!({
                "name": "QuickDeck 리모컨", "short_name": "QuickDeck",
                "start_url": "/", "display": "standalone",
                "background_color": "#000000", "theme_color": "#000000",
                "icons": [{ "src": "/icon.png", "sizes": "256x256", "type": "image/png" }]
            });
            respond_json(req, 200, manifest);
            return;
        }
        _ => {}
    }

    let cipher = crate::remotecrypt::cipher(&host.token());
    let deny = |req: Request, msg: &str| respond_json(req, 403, json!({ "ok": false, "error": msg }));
    let wrong_key = crate::i18n::l("열쇠가 맞지 않아요. PC 의 QR 코드를 다시 찍어 주세요", "The key doesn't match. Scan the QR code on the PC again");

    match (req.method(), path.as_str()) {
        // 암호화된 요청: 본문 = base64(nonce + 암호문{m, p, b, ts})
        (Method::Post, "/api/x") => {
            let mut text = String::new();
            let _ = req.as_reader().take(4 * 1024 * 1024).read_to_string(&mut text);
            let Some((nonce, plain)) = crate::remotecrypt::open(&cipher, &text) else {
                return deny(req, wrong_key);
            };
            let Ok(msg) = serde_json::from_slice::<Value>(&plain) else {
                return deny(req, wrong_key);
            };
            let ts = msg.get("ts").and_then(Value::as_u64).unwrap_or(0);
            if let Err(e) = crate::remotecrypt::check_fresh(nonce, ts) {
                return deny(req, e);
            }
            let method = if msg.get("m").and_then(Value::as_str) == Some("GET") { Method::Get } else { Method::Post };
            let inner = msg.get("p").and_then(Value::as_str).unwrap_or("").to_string();
            let body = msg.get("b").and_then(Value::as_str).unwrap_or("").to_string();
            let (status, value) = route(host, &method, &inner, &mut body.as_bytes());
            respond_sealed(req, &cipher, status, value);
        }
        // 암호화된 파일 보내기: h = 머리(이름·크기 등), 본문 = 암호화된 조각들
        (Method::Post, "/api/xu") => {
            let Some((nonce, plain)) = get("h").and_then(|h| crate::remotecrypt::open(&cipher, h)) else {
                return deny(req, wrong_key);
            };
            let Ok(head) = serde_json::from_slice::<Value>(&plain) else {
                return deny(req, wrong_key);
            };
            let ts = head.get("ts").and_then(Value::as_u64).unwrap_or(0);
            if let Err(e) = crate::remotecrypt::check_fresh(nonce, ts) {
                return deny(req, e);
            }
            let size = head.get("size").and_then(Value::as_u64).unwrap_or(0);
            if size > crate::receive::MAX_BYTES {
                let mb = crate::receive::MAX_BYTES / 1024 / 1024;
                return respond_sealed(req, &cipher, 413, json!({ "ok": false, "error": crate::tr!("파일이 너무 커요 (최대 {mb}MB)", "The file is too large (max {mb} MB)") }));
            }
            let name = head.get("name").and_then(Value::as_str).unwrap_or("").to_string();
            let batch = head
                .get("batch")
                .and_then(Value::as_str)
                .filter(|b| !b.is_empty() && b.len() <= 40)
                .map(|b| (b.to_string(), head.get("of").and_then(Value::as_u64).unwrap_or(1) as u32));
            let result = {
                let mut reader = crate::remotecrypt::FrameReader::new(req.as_reader(), &cipher, nonce, size);
                host.receive(&name, batch, &mut reader)
            };
            match result {
                Ok(v) => respond_sealed(req, &cipher, 200, v),
                Err(e) => respond_sealed(req, &cipher, 200, json!({ "ok": false, "error": e })),
            }
        }
        // PC → 휴대폰 파일 받기: 본문 = 암호화된 {id, ts}, 답 = 머리 nonce + 암호화된 조각들
        (Method::Post, "/api/xd") => {
            let mut text = String::new();
            let _ = req.as_reader().take(64 * 1024).read_to_string(&mut text);
            let Some((nonce, plain)) = crate::remotecrypt::open(&cipher, &text) else {
                return deny(req, wrong_key);
            };
            let Ok(msg) = serde_json::from_slice::<Value>(&plain) else {
                return deny(req, wrong_key);
            };
            let ts = msg.get("ts").and_then(Value::as_u64).unwrap_or(0);
            if let Err(e) = crate::remotecrypt::check_fresh(nonce, ts) {
                return deny(req, e);
            }
            let id = msg.get("id").and_then(Value::as_str).unwrap_or("");
            let Some((_name, size, file)) = host.outbox_file(id) else {
                return respond_sealed(req, &cipher, 404, json!({ "ok": false, "error": crate::i18n::l("PC 에서 지웠거나 시간이 지나서 사라졌어요", "It was removed on the PC or has expired") }));
            };
            let len = crate::remotecrypt::FrameEncoder::<Box<dyn Read + Send>>::total_len(size);
            let reader = crate::remotecrypt::FrameEncoder::new(file, cipher, size);
            let _ = req.respond(Response::new(
                tiny_http::StatusCode(200),
                vec![header("Content-Type", "application/octet-stream"), header("Cache-Control", "no-store")],
                reader,
                Some(len as usize),
                None,
            )
            // 길이를 미리 알려 주고 그대로 보낸다 (휴대폰이 진행률을 알 수 있게)
            .with_chunked_threshold(usize::MAX));
        }
        // 예전 방식(열쇠를 주소에 그대로 싣는 요청)은 더 이상 받지 않는다
        (_, p) if p.starts_with("/api/") => deny(req, wrong_key),
        _ => respond_json(req, 404, json!({ "ok": false, "error": crate::i18n::l("없는 주소예요", "Not found") })),
    }
}

/// 응답을 같은 열쇠로 암호화해서 보낸다: base64(nonce + 암호문{s: 상태, j: 내용})
fn respond_sealed(req: Request, cipher: &crypto_secretbox::XSalsa20Poly1305, status: u16, body: Value) {
    let sealed = crate::remotecrypt::seal(cipher, json!({ "s": status, "j": body }).to_string().as_bytes());
    let _ = req.respond(
        Response::from_string(sealed)
            .with_header(header("Content-Type", "text/plain; charset=utf-8"))
            .with_header(header("Cache-Control", "no-store"))
            .with_chunked_threshold(usize::MAX),
    );
}

/// 암호를 푼 요청 하나를 처리한다 (inner = "/api/deck?v=3" 처럼 경로+조건)
fn route(host: &dyn Host, method: &Method, inner: &str, body: &mut dyn Read) -> (u16, Value) {
    let path = inner.split('?').next().unwrap_or("");
    let q = query(inner);
    let get = |k: &str| q.iter().find(|(key, _)| key == k).map(|(_, v)| v.as_str());
    match (method, path) {
        (Method::Get, "/api/deck") => {
            let version = host.version();
            let active = host.active_folder();
            let out = host.outbox_rev();
            let cover = host.cover_on();
            if get("v").and_then(|v| v.parse::<u64>().ok()) == Some(version) {
                return (200, json!({ "changed": false, "version": version, "activeFolder": active, "out": out, "cover": cover, "board": host.board(), "lang": crate::i18n::code() }));
            }
            let mut deck = host.deck(version);
            deck["activeFolder"] = json!(active);
            deck["out"] = json!(out);
            deck["cover"] = json!(cover);
            deck["board"] = host.board();
            deck["lang"] = json!(crate::i18n::code());
            (200, deck)
        }
        (Method::Post, "/api/press") => {
            let Some(id) = get("id") else {
                return (400, json!({ "ok": false, "error": crate::i18n::l("버튼 id 가 없어요", "Missing button id") }));
            };
            match host.press(id, get("long") == Some("1")) {
                Ok(()) => (200, json!({ "ok": true })),
                Err(e) => (200, json!({ "ok": false, "error": e })),
            }
        }
        (Method::Post, "/api/clip") => {
            let step = get("step").and_then(|v| v.parse::<i32>().ok()).unwrap_or(1).clamp(-1, 1);
            match host.clip_step(step) {
                Ok(v) => (200, v),
                Err(e) => (200, json!({ "ok": false, "error": e })),
            }
        }
        (Method::Get, "/api/media") => (200, host.media()),
        (Method::Get, "/api/widgets") => (200, host.widgets()),
        (Method::Get, "/api/outbox") => (200, host.outbox()),
        (Method::Post, "/api/control") => {
            let mut text = String::new();
            let _ = body.take(20_000).read_to_string(&mut text);
            let getter = |k: &str| get(k).map(str::to_string);
            let Some(c) = parse_control(get("op").unwrap_or(""), &getter, &text) else {
                return (400, json!({ "ok": false, "error": crate::i18n::l("알 수 없는 조작이에요", "Unknown control") }));
            };
            match host.control(c) {
                Ok(()) => (200, json!({ "ok": true })),
                Err(e) => (200, json!({ "ok": false, "error": e })),
            }
        }
        _ => (404, json!({ "ok": false, "error": crate::i18n::l("없는 주소예요", "Not found") })),
    }
}

/// 휴대폰에 보낼 버튼 목록. 실행 경로·단축키·명령 같은 내용은 빼고 모양만 보낸다.
fn deck_json(cfg: &config::Config, version: u64, toggles: &std::collections::HashMap<String, bool>) -> Value {
    fn strip(list: &[config::Button], toggles: &std::collections::HashMap<String, bool>) -> Vec<Value> {
        list.iter()
            .map(|b| {
                let (kind, children) = match &b.action {
                    config::Action::Folder { buttons, .. } => ("folder", strip(buttons, toggles)),
                    config::Action::Multi { .. } => ("multi", vec![]),
                    config::Action::Toggle { .. } => ("toggle", vec![]),
                    config::Action::Clock {} => ("clock", vec![]),
                    config::Action::Timer { .. } => ("timer", vec![]),
                    config::Action::SysInfo {} => ("sysinfo", vec![]),
                    config::Action::Cover {} => ("cover", vec![]),
                    _ => ("button", vec![]),
                };
                let (alt_label, alt_icon) = match &b.action {
                    config::Action::Toggle { alt_label, alt_icon, .. } => (alt_label.as_str(), alt_icon.as_str()),
                    _ => ("", ""),
                };
                json!({
                    "id": b.id, "label": b.label, "icon": b.icon, "color": b.color,
                    "image": b.image, "imageFull": b.image_full, "kind": kind, "children": children,
                    "on": toggles.get(&b.id).copied().unwrap_or(false),
                    "altLabel": alt_label, "altIcon": alt_icon,
                    "hasLong": b.long_action.is_some() || matches!(b.action, config::Action::Timer { .. }),
                    "minutes": match &b.action { config::Action::Timer { minutes, .. } => *minutes, _ => 0 },
                })
            })
            .collect()
    }
    json!({
        "changed": true,
        "version": version,
        "columns": cfg.columns,
        "theme": cfg.theme,
        "buttons": strip(&cfg.buttons, toggles),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_random_hex() {
        let a = new_token();
        let b = new_token();
        assert_eq!(a.len(), 32);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
    }

    #[test]
    fn parses_drag() {
        let on = |v: &'static str| move |k: &str| (k == "on").then(|| v.to_string());
        assert_eq!(parse_control("drag", &on("1"), ""), Some(Control::Drag(true)));
        assert_eq!(parse_control("drag", &on("0"), ""), Some(Control::Drag(false)));
    }

    #[test]
    fn parses_query() {
        let q = query("/api/press?t=abc&id=b%201&x=a+b");
        assert_eq!(q[0], ("t".into(), "abc".into()));
        assert_eq!(q[1], ("id".into(), "b 1".into()));
        assert_eq!(q[2], ("x".into(), "a b".into()));
        assert!(query("/").is_empty());
    }

    #[test]
    fn regions_list_is_complete() {
        // 데스크테리어 지역 목록: 시·도 → [시·군·구, 위도, 경도, [읍·면·동...]]
        let v: Value = serde_json::from_str(REGIONS_JSON).unwrap();
        let sidos = v["s"].as_array().unwrap();
        assert!(sidos.len() >= 16);
        let gg = sidos.iter().find(|x| x[0] == "경기도").unwrap();
        let giheung = gg[1].as_array().unwrap().iter().find(|x| x[0] == "용인시 기흥구").unwrap();
        let (lat, lon) = (giheung[1].as_f64().unwrap(), giheung[2].as_f64().unwrap());
        assert!((37.0..37.5).contains(&lat) && (126.9..127.4).contains(&lon), "기흥구 좌표 {lat},{lon}");
        assert!(giheung[3].as_array().unwrap().iter().any(|d| d == "보라동"));
        // 모든 시·군·구가 한국 안의 좌표를 가진다
        for sido in sidos {
            for sgg in sido[1].as_array().unwrap() {
                let (la, lo) = (sgg[1].as_f64().unwrap(), sgg[2].as_f64().unwrap());
                assert!((33.0..38.7).contains(&la) && (124.5..131.0).contains(&lo), "{} {} 좌표가 이상함", sido[0], sgg[0]);
            }
        }
    }

    #[test]
    fn deck_hides_commands() {
        let cfg: config::Config = serde_json::from_str(
            r#"{"toggleHotkey":"","columns":4,"buttons":[
                {"id":"s","label":"비밀","action":{"type":"script","command":"secret-command"}},
                {"id":"f","label":"폴더","action":{"type":"folder","apps":["Hwp.exe"],"buttons":[
                    {"id":"k","label":"저장","action":{"type":"keys","keys":"alt+s"}}]}}]}"#,
        )
        .unwrap();
        let text = deck_json(&cfg, 3, &Default::default()).to_string();
        assert!(!text.contains("secret-command"), "명령 내용이 휴대폰으로 가면 안 됨");
        assert!(!text.contains("alt+s"));
        assert!(!text.contains("Hwp.exe"));
        assert!(text.contains("\"kind\":\"folder\""));
        assert!(text.contains("저장"));
    }

    #[test]
    fn deck_shows_secret_buttons_without_text() {
        let cfg: config::Config = serde_json::from_str(
            r#"{"toggleHotkey":"","columns":4,"buttons":[
                {"id":"pw","label":"비번버튼","action":{"type":"text","text":"x","secret":true}},
                {"id":"f","label":"폴더","action":{"type":"folder","buttons":[
                    {"id":"m","label":"로그인버튼","action":{"type":"multi","steps":[{"type":"text","text":"y","secret":true}]}},
                    {"id":"l","label":"길게버튼","action":{"type":"keys","keys":"a"},"longAction":{"type":"text","text":"z","secret":true}},
                    {"id":"ok","label":"보통버튼","action":{"type":"text","text":"hello"}}]}}]}"#,
        )
        .unwrap();
        let text = deck_json(&cfg, 1, &Default::default()).to_string();
        // 휴대폰에서도 누를 수 있게 버튼은 보이지만, 비밀 텍스트 내용은 휴대폰으로 가지 않는다
        assert!(text.contains("비번버튼") && text.contains("로그인버튼") && text.contains("길게버튼"));
        assert!(!text.contains("\"x\"") && !text.contains("\"y\"") && !text.contains("\"z\""));
        assert!(!text.contains("hello"), "텍스트 내용은 원래도 휴대폰으로 가지 않는다");
    }

    /// 실제로 서버를 켜고 HTTP 로 확인 (이 PC 안에서만 접속, 방화벽 창 없음)
    #[test]
    fn server_end_to_end() {
        use std::io::{Read as _, Write as _};
        use std::net::TcpStream;

        struct TestHost {
            token: String,
            version: AtomicU64,
            cfg: config::Config,
            controls: Mutex<Vec<String>>,
        }
        impl Host for TestHost {
            fn token(&self) -> String {
                self.token.clone()
            }
            fn version(&self) -> u64 {
                self.version.load(Ordering::SeqCst)
            }
            fn deck(&self, version: u64) -> Value {
                deck_json(&self.cfg, version, &Default::default())
            }
            fn press(&self, id: &str, _long: bool) -> Result<(), String> {
                if id == "f" { Ok(()) } else { Err("버튼을 찾을 수 없어요".into()) }
            }
            fn active_folder(&self) -> Option<String> {
                Some("f".into())
            }
            fn receive(&self, name: &str, _batch: Option<(String, u32)>, body: &mut dyn Read) -> Result<Value, String> {
                let mut data = String::new();
                body.read_to_string(&mut data).map_err(|e| e.to_string())?;
                self.controls.lock().unwrap().push(format!("receive {name} {data}"));
                Ok(json!({ "ok": true, "name": name }))
            }
            fn clip_step(&self, step: i32) -> Result<Value, String> {
                self.controls.lock().unwrap().push(format!("clip {step}"));
                Ok(json!({ "ok": true, "mode": "one", "index": 1, "total": 2 }))
            }
            fn outbox_rev(&self) -> u64 {
                7
            }
            fn cover_on(&self) -> bool {
                true
            }
            fn outbox(&self) -> Value {
                json!({ "items": [{ "id": "abc", "kind": "file", "name": "자료.txt", "size": 2_100_000, "left": 500 }] })
            }
            fn outbox_file(&self, id: &str) -> Option<(String, u64, Box<dyn Read + Send>)> {
                let data: Vec<u8> = (0..2_100_000u32).map(|i| (i % 249) as u8).collect();
                (id == "abc").then(|| ("자료.txt".to_string(), data.len() as u64, Box::new(std::io::Cursor::new(data)) as Box<dyn Read + Send>))
            }
            fn control(&self, c: Control) -> Result<(), String> {
                self.controls.lock().unwrap().push(format!("{c:?}"));
                Ok(())
            }
            fn widgets(&self) -> Value {
                json!({ "cpu": 37, "memory": 48, "timers": { "t": { "remainingMs": 183_000, "running": true, "done": false } } })
            }
            fn media(&self) -> Value {
                json!({ "now": { "title": "테스트 곡", "artist": "가수", "playing": true, "source": "x", "art": "" }, "volume": 40, "muted": false })
            }
        }
        let cfg: config::Config = serde_json::from_str(
            r##"{"toggleHotkey":"","columns":3,"theme":"toss","buttons":[
                {"id":"f","label":"폴더","action":{"type":"folder","buttons":[
                    {"id":"k","label":"저장","action":{"type":"keys","keys":"alt+s"}},
                    {"id":"c","label":"","color":"#1c1c1e","action":{"type":"clock"}},
                    {"id":"t","label":"라면","color":"#ff9f0a","action":{"type":"timer","minutes":5}},
                    {"id":"s","label":"PC 상태","color":"#5e5ce6","action":{"type":"sysInfo"}},
                    {"id":"w","label":"왼쪽 절반","icon":"◧","action":{"type":"window","mode":"left"}}]}}]}"##,
        )
        .unwrap();
        let token = new_token();
        let host = Arc::new(TestHost { token: token.clone(), version: AtomicU64::new(0), cfg, controls: Mutex::new(vec![]) });
        let (server, port) = (47900..47950)
            .find_map(|p| Server::http((BIND, p)).ok().map(|s| (Arc::new(s), p)))
            .expect("테스트 포트를 열지 못함");
        {
            let host: Arc<dyn Host> = host.clone();
            let server = server.clone();
            thread::spawn(move || serve(host, server));
        }

        let raw = |method: &str, path: &str, body: &[u8], len: usize| -> (u16, String) {
            let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
            write!(s, "{method} {path} HTTP/1.1\r\nHost: x\r\nContent-Length: {len}\r\nConnection: close\r\n\r\n").unwrap();
            s.write_all(body).unwrap();
            // 보낼 것은 다 보냈다고 알린다 (본문이 모자란 요청에서 서버가 기다리지 않게)
            let _ = s.shutdown(std::net::Shutdown::Write);
            let mut out = String::new();
            let _ = s.read_to_string(&mut out);
            let code = out.split_whitespace().nth(1).unwrap_or("0").parse().unwrap_or(0);
            (code, out.split("\r\n\r\n").nth(1).unwrap_or("").to_string())
        };
        let call = |method: &str, path: &str| raw(method, path, b"", 0);
        let cipher = crate::remotecrypt::cipher(&token);
        // 휴대폰처럼 암호화해서 보내고, 암호화된 응답을 풀어서 (상태, JSON 글자) 로 돌려준다
        let x = |method: &str, inner: &str| -> (u16, String) {
            let msg = json!({ "m": method, "p": inner, "b": "", "ts": crate::remotecrypt::now_secs() }).to_string();
            let sealed = crate::remotecrypt::seal(&cipher, msg.as_bytes());
            let (code, body) = raw("POST", "/api/x", sealed.as_bytes(), sealed.len());
            assert_eq!(code, 200, "{body}");
            assert!(!body.trim_start().starts_with('{'), "응답도 암호화돼 있어야 함");
            let (_, plain) = crate::remotecrypt::open(&cipher, &body).expect("응답을 풀 수 있어야 함");
            let v: Value = serde_json::from_slice(&plain).unwrap();
            (v["s"].as_u64().unwrap() as u16, v["j"].to_string())
        };

        // 페이지와 암호 라이브러리는 열쇠 없이도 받는다
        let (code, page) = call("GET", "/");
        assert_eq!(code, 200);
        assert!(page.contains("QuickDeck 리모컨"));
        assert!(call("GET", "/nacl.js").1.contains("secretbox"));
        // 예전 방식(주소에 열쇠)·틀린 열쇠·엿본 요청 다시 보내기는 모두 거절
        assert_eq!(call("GET", &format!("/api/deck?t={token}")).0, 403);
        assert_eq!(call("POST", &format!("/api/press?t={token}&id=f")).0, 403);
        let wrong = crate::remotecrypt::seal(&crate::remotecrypt::cipher("wrong"), br#"{"m":"GET","p":"/api/deck","ts":0}"#);
        assert_eq!(raw("POST", "/api/x", wrong.as_bytes(), wrong.len()).0, 403);
        let once = crate::remotecrypt::seal(
            &cipher,
            json!({ "m": "POST", "p": "/api/press?id=f", "ts": crate::remotecrypt::now_secs() }).to_string().as_bytes(),
        );
        assert_eq!(raw("POST", "/api/x", once.as_bytes(), once.len()).0, 200);
        assert_eq!(raw("POST", "/api/x", once.as_bytes(), once.len()).0, 403, "같은 요청을 다시 보내면 거절");
        let old = crate::remotecrypt::seal(&cipher, br#"{"m":"GET","p":"/api/deck","ts":1000}"#);
        assert_eq!(raw("POST", "/api/x", old.as_bytes(), old.len()).0, 403, "오래된 요청은 거절");
        // 맞는 열쇠면 버튼 목록 (명령 내용은 없음)
        let (code, body) = x("GET", "/api/deck");
        assert_eq!(code, 200);
        assert!(body.contains("\"theme\":\"toss\"") && body.contains("저장"));
        assert!(!body.contains("alt+s"));
        let v: Value = serde_json::from_str(&body).unwrap();
        let ver = v["version"].as_u64().unwrap();
        // 바뀐 게 없으면 changed:false, 설정이 바뀌면 다시 받음
        assert!(x("GET", &format!("/api/deck?v={ver}")).1.contains("\"changed\":false"));
        host.version.fetch_add(1, Ordering::SeqCst);
        assert!(x("GET", &format!("/api/deck?v={ver}")).1.contains("\"changed\":true"));
        // 버튼 누르기: 폴더(연결 프로그램 없음)는 아무 일 없이 성공, 없는 버튼은 오류
        assert!(x("POST", "/api/press?id=f").1.contains("\"ok\":true"));
        assert!(x("POST", "/api/press?id=nope").1.contains("\"ok\":false"));

        // 자동 전환: 바뀐 게 없어도 지금 폴더는 알려줌
        assert!(x("GET", "/api/deck?v=999999").1.contains("\"activeFolder\""));
        // 트랙패드·키보드 조작
        assert!(x("POST", "/api/control?op=move&dx=5&dy=-3").1.contains("\"ok\":true"));
        assert!(x("POST", "/api/control?op=click&btn=right").1.contains("\"ok\":true"));
        assert!(x("POST", "/api/control?op=key&k=ctrl%2Bc").1.contains("\"ok\":true"));
        assert_eq!(x("POST", "/api/control?op=key&k=%3Cscript%3E").0, 400, "이상한 키 이름은 거절");
        assert_eq!(x("POST", "/api/control?op=nope").0, 400);

        // 보내기 탭: 암호화된 조각으로 받는다
        let upload = |name: &str, data: &[u8], size: u64| -> (u16, String) {
            let head = json!({ "name": name, "size": size, "ts": crate::remotecrypt::now_secs() }).to_string();
            let h = crate::remotecrypt::seal(&cipher, head.as_bytes());
            let (nonce, _) = crate::remotecrypt::open(&cipher, &h).unwrap();
            let body = crate::remotecrypt::tests::frames(&cipher, nonce, data, 3);
            let h = h.replace('+', "%2B").replace('/', "%2F").replace('=', "%3D");
            let (code, out) = raw("POST", &format!("/api/xu?h={h}"), &body, body.len());
            match crate::remotecrypt::open(&cipher, &out) {
                Some((_, plain)) => {
                    let v: Value = serde_json::from_slice(&plain).unwrap();
                    (v["s"].as_u64().unwrap() as u16, v["j"].to_string())
                }
                None => (code, out),
            }
        };
        let (code, body) = upload("메모.txt", b"hello", 5);
        assert_eq!(code, 200);
        assert!(body.contains("\"ok\":true"), "{body}");
        assert!(host.controls.lock().unwrap().iter().any(|c| c == "receive 메모.txt hello"));
        assert_eq!(upload("big.mp4", b"", 600 * 1024 * 1024).0, 413);
        assert_eq!(raw("POST", "/api/upload?t=wrong&name=a.txt", b"x", 1).0, 403, "예전 방식으로는 못 올림");
        let (code, body) = x("POST", "/api/clip?step=1");
        assert_eq!(code, 200);
        assert!(body.contains("\"mode\":\"one\""), "{body}");
        host.controls.lock().unwrap().retain(|c| !c.starts_with("receive") && !c.starts_with("clip"));
        assert!(x("POST", "/api/control?op=media&cmd=next").1.contains("\"ok\":true"));
        assert!(x("POST", "/api/control?op=volume&v=150").1.contains("\"ok\":true"));
        assert!(x("POST", "/api/control?op=mute").1.contains("\"ok\":true"));
        assert!(x("POST", "/api/control?op=cover&on=1").1.contains("\"ok\":true"));
        assert!(x("GET", "/api/deck?v=999999").1.contains("\"cover\":true"));
        let got = host.controls.lock().unwrap().clone();
        assert_eq!(
            got,
            ["Move(5, -3)", "Click(\"right\")", "Key(\"ctrl+c\")", "Media(\"next\")", "Volume(100)", "Mute", "Cover(Some(true))"],
            "볼륨은 100 을 넘지 않게"
        );
        assert_eq!(call("GET", "/api/media").0, 403);
        assert!(x("GET", "/api/media").1.contains("테스트 곡"));
        // 위젯: 열쇠 필요, 타이머는 길게 누르기(처음으로)가 있다고 알려줌
        assert_eq!(call("GET", "/api/widgets").0, 403);
        assert!(x("GET", "/api/widgets").1.contains("\"cpu\":37"));
        let deck: Value = serde_json::from_str(&x("GET", "/api/deck").1).unwrap();
        let kids = deck["buttons"][0]["children"].as_array().unwrap();
        let kinds: Vec<&str> = kids.iter().map(|b| b["kind"].as_str().unwrap()).collect();
        assert_eq!(kinds, ["button", "clock", "timer", "sysinfo", "button"]);
        assert_eq!(kids[2]["minutes"], 5);
        assert_eq!(kids[2]["hasLong"], true);
        assert!(!deck.to_string().contains("\"left\""), "창 배치 방법도 감춤");

        // PC → 휴대폰: 목록 번호는 버튼 목록 응답에 실려 오고, 파일은 암호화된 조각으로 받는다
        assert!(x("GET", "/api/deck?v=999999").1.contains("\"out\":7"));
        assert!(x("GET", "/api/outbox").1.contains("자료.txt"));
        let down = |id: &str| -> (u16, Vec<u8>) {
            let req = crate::remotecrypt::seal(&cipher, json!({ "id": id, "ts": crate::remotecrypt::now_secs() }).to_string().as_bytes());
            let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
            write!(s, "POST /api/xd HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{req}", req.len()).unwrap();
            let mut out = Vec::new();
            let _ = s.read_to_end(&mut out);
            let split = out.windows(4).position(|w| w == b"\r\n\r\n").unwrap() + 4;
            let head = String::from_utf8_lossy(&out[..split]).to_string();
            (head.split_whitespace().nth(1).unwrap().parse().unwrap(), out[split..].to_vec())
        };
        let (code, body) = down("abc");
        assert_eq!(code, 200);
        let mut head = [0u8; 24];
        head.copy_from_slice(&body[..24]);
        let mut got = Vec::new();
        crate::remotecrypt::FrameReader::new(&body[24..], &cipher, head, 2_100_000).read_to_end(&mut got).unwrap();
        assert_eq!(got.len(), 2_100_000);
        assert!(got.iter().enumerate().all(|(i, b)| *b == (i % 249) as u8));
        let (_, gone) = down("zzz");
        let (_, plain) = crate::remotecrypt::open(&cipher, std::str::from_utf8(&gone).unwrap()).unwrap();
        assert!(String::from_utf8_lossy(&plain).contains("사라졌어요"));
        assert_eq!(raw("POST", "/api/xd", b"nope", 4).0, 403);

        // 휴대폰 화면 스크린샷 (QD_PHONE_SHOT=저장경로 를 주면) — 실제 서버에 붙어서 그린다
        if let Ok(dir) = std::env::var("QD_PHONE_SHOT") {
            let edge = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";
            for tab in ["grid", "pad", "keys", "music"] {
                let shot = format!("{dir}/phone-{tab}.png");
                let prof = std::env::temp_dir().join(format!("qd-phone-{}-{tab}", std::process::id()));
                let _ = std::process::Command::new(edge)
                    .args([
                        "--headless=new", "--disable-gpu", "--hide-scrollbars",
                        &format!("--user-data-dir={}", prof.display()),
                        "--window-size=500,900", "--force-device-scale-factor=1.5", "--virtual-time-budget=4000",
                        &format!("--screenshot={shot}"),
                        &format!("http://127.0.0.1:{port}/?t={token}&tab={tab}"),
                    ])
                    .output();
                assert!(std::path::Path::new(&shot).exists(), "스크린샷 실패: {tab}");
            }
        }

        server.unblock();
    }

    #[test]
    fn usb_tether_detection() {
        let ip = |s: &str| s.parse::<Ipv4Addr>().unwrap();
        assert!(is_usb_tether("Remote NDIS based Internet Sharing Device 이더넷 2", ip("10.155.3.20")));
        assert!(is_usb_tether("UsbNcm Host Device", ip("192.168.97.5")));
        assert!(is_usb_tether("Apple Mobile Device Ethernet", ip("10.0.0.2")));
        assert!(is_usb_tether("이더넷 3", ip("172.20.10.2")));
        assert!(is_usb_tether("이더넷 3", ip("192.168.42.129")));
        // 일반 Wi-Fi, 유선, USB 랜 어댑터는 아니다
        assert!(!is_usb_tether("Intel(R) Wi-Fi 6 AX201 Wi-Fi", ip("192.168.0.12")));
        assert!(!is_usb_tether("Realtek USB GbE Family Controller 이더넷", ip("10.1.2.3")));
        // 이 PC 에서 실제 주소 읽기가 깨지지 않는지
        eprintln!("이 PC 주소: {:?}", pick_addresses());
        let args = usb_rule_args(r"C:\Users\a b\quickdeck.exe", 47823);
        assert!(args.contains(r#"program="C:\Users\a b\quickdeck.exe""#));
        assert!(args.contains("localport=47823") && args.contains("profile=public") && args.contains("interfacetype=lan"));
    }

    #[test]
    fn qr_code_renders() {
        let svg = qr_svg("http://192.168.0.2:47823/?t=0123456789abcdef0123456789abcdef");
        assert!(svg.starts_with("<?xml") || svg.contains("<svg"));
    }
}
