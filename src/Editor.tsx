import { L } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { firstImage, imageToDataUrl } from "./image";
import { IconPatch, IconSource, canAutoIcon, fetchIcon, iconSource, sourceKey } from "./icons";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import HotkeyInput from "./HotkeyInput";
import { APP_PRESETS, AppPreset, PRESET_GROUPS, pt } from "./presets";
import { FolderOption, Path, countDeep } from "./tree";
import {
  ACTION_ICONS,
  ACTION_LABELS,
  Action,
  ActionType,
  BROWSERS,
  BUTTON_ACTION_TYPES,
  Config,
  DeckButton,
  PART_ACTION_TYPES,
  RunningApp,
  Theme,
  STEP_ACTION_TYPES,
  WINDOW_MODES,
  emptyAction,
  summarizeAction,
} from "./types";

/** iOS 시스템 색상 (blue, green, indigo, orange, pink, purple, red, teal, yellow, mint, gray, graphite) */
const COLORS = [
  "#0a84ff", "#30d158", "#5e5ce6", "#ff9f0a", "#ff375f", "#bf5af2",
  "#ff453a", "#40c8e0", "#ffd60a", "#63e6e2", "#8e8e93", "#1c1c1e",
];

const KEY_PRESETS: [string, string][] = [
  ["볼륨 +|Volume +", "volumeup"],
  ["볼륨 -|Volume -", "volumedown"],
  ["음소거|Mute", "mute"],
  ["재생/정지|Play/Pause", "playpause"],
  ["다음 곡|Next track", "next"],
  ["이전 곡|Previous track", "prev"],
  ["복사|Copy", "ctrl+c"],
  ["붙여넣기|Paste", "ctrl+v"],
  ["화면 캡처|Screenshot", "win+shift+s"],
  ["바탕화면|Desktop", "win+d"],
];

// ---------------- 실행 중인 프로그램 고르기 ----------------

/** [실행 중인 프로그램에서 선택] 버튼 → 목록에서 고르면 onPick */
function AppPicker({ onPick, label = L("실행 중인 프로그램에서 선택", "Pick from running programs") }: { onPick: (a: RunningApp) => void; label?: string }) {
  const [apps, setApps] = useState<RunningApp[] | null>(null);
  if (!apps) {
    return (
      <button
        type="button"
        className="small"
        onClick={() => invoke<RunningApp[]>("list_running_apps").then(setApps).catch(() => setApps([]))}
      >
        {label}
      </button>
    );
  }
  return (
    <select
      autoFocus
      defaultValue=""
      onChange={(e) => {
        const a = apps.find((x) => x.exe === e.target.value);
        if (a) onPick(a);
        setApps(null);
      }}
      onBlur={() => setApps(null)}
    >
      <option value="" disabled>
        {apps.length ? L("프로그램을 고르세요", "Choose a program") : L("열린 창이 없어요", "No open windows")}
      </option>
      {apps.map((a) => (
        <option key={a.exe} value={a.exe}>
          {a.exe} — {a.title.slice(0, 40)}
        </option>
      ))}
    </select>
  );
}

/** 키/텍스트를 보낼 프로그램 */
/** 이 PC에 설치된 브라우저 목록 (한 번만 물어본다) */
let browsersCache: Promise<string[]> | null = null;
function useInstalledBrowsers(): string[] | null {
  const [list, setList] = useState<string[] | null>(null);
  useEffect(() => {
    browsersCache ??= invoke<string[]>("installed_browsers").catch(() => []);
    let alive = true;
    browsersCache.then((l) => alive && setList(l));
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

/** 웹사이트를 열 브라우저 고르기: 기본 브라우저 / 설치된 브라우저 / 다른 프로그램(직접 입력) */
function BrowserField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const installed = useInstalledBrowsers();
  const known = BROWSERS.some((b) => b.exe === value.toLowerCase());
  const [custom, setCustom] = useState(!!value && !known);
  const options = BROWSERS.filter((b) => installed?.includes(b.exe) || b.exe === value.toLowerCase());
  const selectValue = custom ? "__custom" : value.toLowerCase();
  return (
    <>
      <label>
        {L("열 브라우저", "Browser to use")}
        <select
          value={selectValue}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "__custom") {
              setCustom(true);
              if (known) onChange("");
            } else {
              setCustom(false);
              onChange(v);
            }
          }}
        >
          <option value="">{L("Windows 기본 브라우저", "Windows default browser")}</option>
          {options.map((b) => (
            <option key={b.exe} value={b.exe}>
              {b.name}
              {installed && !installed.includes(b.exe) ? L(" (설치 안 됨)", " (not installed)") : ""}
            </option>
          ))}
          <option value="__custom">{L("다른 브라우저 (직접 입력)…", "Other browser (type it)…")}</option>
        </select>
      </label>
      {custom && (
        <label>
          {L("브라우저 프로그램", "Browser program")}
          <input value={value} placeholder={L("예: chrome.exe", "e.g. chrome.exe")} onChange={(e) => onChange(e.target.value)} />
        </label>
      )}
      <p className="hint">{L("업무포털은 Edge, 유튜브는 Chrome처럼 사이트마다 다른 브라우저로 열 수 있어요.", "Each site can open in a different browser, e.g. your work portal in Edge and YouTube in Chrome.")}</p>
    </>
  );
}

/** 비밀 텍스트 입력: ●●● 로 가리고, 눈 버튼을 누르는 동안만 보여준다 */
function SecretTextField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return (
    <label>
      {L("비밀 텍스트", "Secret text")}
      <span className="secret-field">
        <input
          type={show ? "text" : "password"}
          value={value}
          autoComplete="off"
          spellCheck={false}
          placeholder={L("비밀번호 등", "Password, etc.")}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="secret-eye"
          aria-label={show ? L("가리기", "Hide") : L("보기", "Show")}
          title={show ? L("가리기", "Hide") : L("보기", "Show")}
          onClick={(e) => {
            e.preventDefault();
            setShow((v) => !v);
          }}
        >
          {show ? "🙈" : "👁"}
        </button>
      </span>
    </label>
  );
}

function TargetAppField({
  value,
  inherited,
  onChange,
}: {
  value: string;
  inherited?: string[];
  onChange: (v: string) => void;
}) {
  return (
    <label>
      {L("보낼 프로그램 (선택)", "Send to program (optional)")}
      <div className="row">
        <input
          className="grow"
          value={value}
          placeholder={
            inherited?.length
              ? L(`비우면 폴더에 연결된 ${inherited.join(" / ")} 중 열려 있는 창으로`, `Leave empty to send to whichever of ${inherited.join(" / ")} (linked to the folder) is open`)
              : L("비우면 지금 활성화된 창으로", "Leave empty to send to the active window")
          }
          onChange={(e) => onChange(e.target.value)}
        />
        <AppPicker label={L("선택", "Pick")} onPick={(a) => onChange(a.exe)} />
      </div>
    </label>
  );
}

/** 열 프로그램·파일·폴더를 경로를 외우지 않고 고르기 */
function LaunchPicker({ onPick }: { onPick: (target: string) => void }) {
  const [error, setError] = useState("");
  const pick = (folder: boolean) =>
    invoke<string | null>("pick_launch_target", { folder })
      .then((t) => {
        setError("");
        if (t) onPick(t);
      })
      .catch((e) => setError(String(e)));
  return (
    <>
      <div className="row launch-pick">
        <button type="button" className="small" onClick={() => pick(false)}>
          {L("📄 파일 고르기", "📄 Choose file")}
        </button>
        <button type="button" className="small" onClick={() => pick(true)}>
          {L("📁 폴더 고르기", "📁 Choose folder")}
        </button>
        <AppPicker label={L("🪟 실행 중인 프로그램", "🪟 Running programs")} onPick={(r) => onPick(r.path || r.exe)} />
      </div>
      {error && <p className="hint">{error}</p>}
    </>
  );
}

// ---------------- 동작 하나의 입력 필드 ----------------

function ActionFields({
  action: a,
  onChange,
  inherited,
}: {
  action: Action;
  onChange: (a: Action) => void;
  /** 상위 폴더에 연결된 프로그램 */
  inherited?: string[];
}) {
  const set = (patch: Partial<Action>) => onChange({ ...a, ...patch } as Action);

  switch (a.type) {
    case "launch":
      return (
        <>
          <label>
            {L("무엇을 열까요?", "What should it open?")}
            <input
              value={a.target}
              placeholder={L("아래에서 고르거나 직접 입력하세요 (예: notepad.exe)", "Pick below, or type it (e.g. notepad.exe)")}
              onChange={(e) => set({ target: e.target.value })}
            />
          </label>
          <LaunchPicker onPick={(target) => set({ target })} />
          <label>
            {L("실행할 때 덧붙일 값 (고급 · 비워 두어도 돼요)", "Arguments (advanced, optional)")}
            <input value={a.args} onChange={(e) => set({ args: e.target.value })} />
          </label>
        </>
      );
    case "keys":
      return (
        <>
          <label>{L("보낼 키 (공백으로 구분하면 순서대로 여러 번)", "Keys to send (separate with spaces to send several in order)")}</label>
          <HotkeyInput mode="send" value={a.keys} onChange={(v) => set({ keys: v })} placeholder={L("예: ctrl+shift+esc", "e.g. ctrl+shift+esc")} />
          <div className="chips">
            {KEY_PRESETS.map(([name, keys]) => (
              <button key={keys} type="button" className="chip" onClick={() => set({ keys })}>
                {L(name.split("|")[0], name.split("|")[1] ?? name)}
              </button>
            ))}
          </div>
          <TargetAppField value={a.app} inherited={inherited} onChange={(app) => set({ app })} />
        </>
      );
    case "url":
      return (
        <>
          <label>
            {L("주소", "Address")}
            <input value={a.url} placeholder={L("예: naver.com", "e.g. google.com")} onChange={(e) => set({ url: e.target.value })} />
          </label>
          <BrowserField value={a.browser || ""} onChange={(browser) => set({ browser })} />
        </>
      );
    case "text":
      return (
        <>
          {a.secret ? (
            <SecretTextField value={a.text} onChange={(text) => set({ text })} />
          ) : (
            <label>
              {L("입력할 텍스트", "Text to type")}
              <textarea rows={3} value={a.text} onChange={(e) => set({ text: e.target.value })} />
            </label>
          )}
          <label className="check">
            <input type="checkbox" checked={!!a.secret} onChange={(e) => set({ secret: e.target.checked })} />
            {L("비밀 텍스트 (비밀번호용)", "Secret text (for passwords)")}
          </label>
          {a.secret && (
            <p className="hint">
              {L(<>🔒 설정 파일·백업·내보내기 파일에는 이 PC의 Windows 계정으로만 풀 수 있게 잠가서 저장해요. 붙여넣을 때도 클립보드 기록(Win+V)과 동기화에 남지 않아요. 휴대폰 리모컨에서도 누를 수 있지만 내용은 휴대폰으로 보내지 않아요. 다른 PC로 설정을 옮기면 비밀 텍스트는 다시 입력해야 해요.</>, <>🔒 In the settings file, backups and exports it's locked so only this Windows account on this PC can read it. When pasted, it stays out of clipboard history (Win+V) and sync. You can press it from the phone remote, but its content is never sent to the phone. After moving settings to another PC, type secret texts again.</>)}
            </p>
          )}
          <label className="check">
            <input type="checkbox" checked={!!a.typing} onChange={(e) => set({ typing: e.target.checked })} />
            {L("한 글자씩 입력하기 (붙여넣기가 막힌 프로그램용)", "Type one character at a time (for programs that block pasting)")}
          </label>
          <p className="hint">
            {L("기본은 붙여넣기 방식이라 한글·긴 글도 깨지지 않아요. 원래 복사해 둔 내용은 입력 후 그대로 돌려놓습니다.", "By default the text is pasted, so long text and any language stay intact. Your clipboard is restored afterwards.")}
          </p>
          <TargetAppField value={a.app} inherited={inherited} onChange={(app) => set({ app })} />
        </>
      );
    case "script":
      return (
        <label>
          {L("PowerShell 명령", "PowerShell command")}
          <textarea
            rows={3}
            value={a.command}
            placeholder={L('예: Start-Process "https://youtube.com"', 'e.g. Start-Process "https://youtube.com"')}
            onChange={(e) => set({ command: e.target.value })}
          />
        </label>
      );
    case "delay":
      return (
        <label>
          {L("기다릴 시간", "Wait time")}: {(a.ms / 1000).toFixed(1)}{L("초", "s")}
          <div className="row">
            <input
              type="range"
              className="grow"
              min={100}
              max={10000}
              step={100}
              value={a.ms}
              onChange={(e) => set({ ms: Number(e.target.value) })}
            />
            <input
              type="number"
              style={{ width: 80 }}
              min={0}
              max={60000}
              step={100}
              value={a.ms}
              onChange={(e) => set({ ms: Math.max(0, Math.min(60000, Number(e.target.value) || 0)) })}
            />
            <span className="unit">ms</span>
          </div>
        </label>
      );
    case "multi":
      return <StepList steps={a.steps} inherited={inherited} onChange={(steps) => set({ steps })} />;
    case "folder":
      return null; // 폴더는 ButtonEditor에서 따로 표시
    case "toggle":
      return <ToggleFields action={a} inherited={inherited} onChange={onChange} />;
    case "window":
      return (
        <>
          <label>{L("창을 어떻게 놓을까요?", "Where should the window go?")}</label>
          <div className="chips">
            {WINDOW_MODES.map((m) => (
              <button
                key={m.mode}
                type="button"
                className={"chip" + (a.mode === m.mode ? " on" : "")}
                onClick={() => set({ mode: m.mode })}
              >
                {m.icon} {m.label}
              </button>
            ))}
          </div>
          <p className="hint">{L("지금 앞에 있는 창(이 프로그램 바로 전에 쓰던 창)을 옮겨요.", "Moves the window in front (the one you used just before QuickDeck).")}</p>
        </>
      );
    case "cover":
      return (
        <p className="hint">
          {L(<>누를 때마다 <b>QuickDeck이 없는 모니터(프로젝터)</b>를 까맣게 가렸다가 다시 보여 줘요. 선생님 화면은 그대로라서 정답이나 다른 창을 학생들에게 보여 주지 않고 준비할 수 있어요. 모니터가 하나뿐이면 그 화면을 가리고, 가린 화면을 누르면 돌아와요.</>, <>Each press blanks <b>the monitors without QuickDeck (the projector)</b> and shows them again. Your own screen stays as is, so you can get things ready without the class seeing answers or other windows. With only one monitor, that screen is blanked; click the black screen to bring it back.</>)}
        </p>
      );
    case "pick": {
      const num = (key: "min" | "max", name: string) => (
        <label className="grow">
          {name}
          <input
            type="number"
            min={1}
            max={9999}
            value={a[key] || ""}
            onChange={(e) => set({ [key]: Math.max(0, Math.min(9999, Math.floor(Number(e.target.value)) || 0)) })}
          />
        </label>
      );
      return (
        <>
          <div className="row">
            {num("min", L("처음 번호", "From"))}
            {num("max", L("끝 번호", "To"))}
          </div>
          <label>
            {L("뺄 번호 (결석·전학 등)", "Numbers to leave out (absent, moved…)")}
            <input value={a.skip} placeholder={L("예: 3, 7, 12-14", "e.g. 3, 7, 12-14")} onChange={(e) => set({ skip: e.target.value })} />
          </label>
          <p className="hint">
            {L("누를 때마다 한 명씩, 나온 번호는 빼고 뽑아요. 반마다 버튼을 하나씩 만들면 따로 기억해요. QuickDeck을 끄면 처음부터 다시예요.", "Each press picks one number that hasn't come up yet. Make one button per class and each keeps its own record. Quitting QuickDeck starts over.")}
          </p>
        </>
      );
    }
    case "qr":
      return (
        <>
          <label>
            {L("보여 줄 주소 (비워 두면 복사한 주소)", "Address to show (empty = the copied address)")}
            <input value={a.text} placeholder="https://" onChange={(e) => set({ text: e.target.value })} />
          </label>
          <p className="hint">
            {L("비워 두면 주소창에서 Ctrl+C로 복사한 주소를 QR 코드로 크게 띄워요. 웹 주소가 아닌 글은 띄우지 않아요. 한 번 더 누르면 닫혀요.", "When empty, the address you copied with Ctrl+C is shown as a big QR code. Anything that isn't a web address is never shown. Press again to close.")}
          </p>
        </>
      );
    case "notice":
      return (
        <>
          <label>
            {L("큰 화면에 보여 줄 글", "Text to show on the big screen")}
            <textarea rows={4} value={a.text} placeholder={L("예: 3교시는 과학실에서 해요", "e.g. Period 3 is in the science lab")} onChange={(e) => set({ text: e.target.value })} />
          </label>
          <p className="hint">{L("글자 크기는 화면에 꽉 차게 저절로 맞춰져요. 한 번 더 누르면 닫혀요.", "The text is sized to fill the screen. Press again to close.")}</p>
        </>
      );
    case "clock":
      return <p className="hint">{L("버튼에 지금 시각이 크게 보이고, 이름 자리에 날짜가 나와요.", "Shows the time in large digits, with the date as its name.")}</p>;
    case "sysInfo":
      return <p className="hint">{L("버튼에 CPU와 메모리 사용률이 1초마다 바뀌어 보여요.", "Shows CPU and memory usage, updated every second.")}</p>;
    case "timer":
      return (
        <>
          <label>
            {L("시간 (분)", "Time (minutes)")}
            <div className="row">
              <input
                type="number"
                style={{ width: 90 }}
                min={1}
                max={1440}
                value={a.minutes}
                onChange={(e) => set({ minutes: Math.max(1, Math.min(1440, Number(e.target.value) || 1)) })}
              />
              <span className="unit">{L("분", "min")}</span>
            </div>
          </label>
          <div className="chips">
            {[1, 3, 5, 10, 25, 50].map((m) => (
              <button key={m} type="button" className={"chip" + (a.minutes === m ? " on" : "")} onClick={() => set({ minutes: m })}>
                {m}{L("분", " min")}
              </button>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={!!a.big} onChange={(e) => set({ big: e.target.checked })} />
            {L("큰 화면(프로젝터)으로 보기", "Show on the big screen (projector)")}
          </label>
          <p className="hint">{L("누르면 시작·일시정지, 길게 누르면 처음으로 돌아가요. 끝나면 소리와 알림이 나와요.", "Press to start or pause, hold to reset. A sound and a notice play when it ends.")}</p>
        </>
      );
  }
}

function TypeSelect({
  value,
  types,
  onChange,
}: {
  value: ActionType;
  types: ActionType[];
  onChange: (t: ActionType) => void;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as ActionType)}>
      {types.map((t) => (
        <option key={t} value={t}>
          {ACTION_ICONS[t]} {ACTION_LABELS[t]}
        </option>
      ))}
    </select>
  );
}

// ---------------- 토글: 처음 누를 때 / 다시 누를 때 ----------------

function ToggleFields({
  action: a,
  onChange,
  inherited,
}: {
  action: Extract<Action, { type: "toggle" }>;
  onChange: (a: Action) => void;
  inherited?: string[];
}) {
  const part = (key: "first" | "second", title: string) => (
    <div className="steps">
      <label>{title}</label>
      <TypeSelect
        value={a[key].type}
        types={PART_ACTION_TYPES}
        onChange={(t) => onChange({ ...a, [key]: emptyAction(t) })}
      />
      <ActionFields action={a[key]} inherited={inherited} onChange={(x) => onChange({ ...a, [key]: x })} />
    </div>
  );
  return (
    <>
      {part("first", L("① 처음 누를 때 (꺼짐 → 켜짐)", "① First press (off → on)"))}
      {part("second", L("② 다시 누를 때 (켜짐 → 꺼짐)", "② Next press (on → off)"))}
      <div className="row">
        <label className="grow">
          {L("켜진 상태 이름", "Name while on")}
          <input value={a.altLabel} placeholder={L("예: 마이크 켜기", "e.g. Mic on")} onChange={(e) => onChange({ ...a, altLabel: e.target.value })} />
        </label>
        <label style={{ width: 90 }}>
          {L("켜진 아이콘", "Icon while on")}
          <input className="center" value={a.altIcon} placeholder="🎙" onChange={(e) => onChange({ ...a, altIcon: e.target.value })} />
        </label>
      </div>
      <p className="hint">{L("누를 때마다 ①과 ②를 번갈아 실행하고, 켜진 동안은 위 이름과 아이콘으로 바뀌어요.", "Each press alternates ① and ②; while on, the button shows the name and icon above.")}</p>
    </>
  );
}

// ---------------- 길게 누르기 ----------------

function LongPressFields({
  button,
  onChange,
  inherited,
}: {
  button: DeckButton;
  onChange: (p: Partial<DeckButton>) => void;
  inherited: string[];
}) {
  const la = button.longAction ?? null;
  return (
    <>
      <label>
        {L("길게 누르면 (선택)", "On long press (optional)")}
        <select
          value={la?.type ?? ""}
          onChange={(e) =>
            onChange({ longAction: e.target.value ? emptyAction(e.target.value as ActionType) : null })
          }
        >
          <option value="">{L("없음", "None")}</option>
          {PART_ACTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {ACTION_ICONS[t]} {ACTION_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      {la && (
        <div className="steps">
          <ActionFields action={la} inherited={inherited} onChange={(x) => onChange({ longAction: x })} />
          <p className="hint">{L("버튼을 0.5초 이상 누르고 있으면 실행돼요. 휴대폰 리모컨에서도 똑같이 돼요.", "Runs when you hold the button for 0.5 s or more. Works on the phone remote too.")}</p>
        </div>
      )}
    </>
  );
}

// ---------------- 멀티 액션 단계 목록 ----------------

function StepList({
  steps,
  onChange,
  inherited,
}: {
  steps: Action[];
  onChange: (s: Action[]) => void;
  inherited?: string[];
}) {
  const [open, setOpen] = useState<number | null>(null);

  const update = (i: number, a: Action) => onChange(steps.map((s, j) => (j === i ? a : s)));
  const remove = (i: number) => {
    onChange(steps.filter((_, j) => j !== i));
    setOpen(null);
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= steps.length) return;
    const list = [...steps];
    [list[i], list[j]] = [list[j], list[i]];
    onChange(list);
    if (open === i) setOpen(j);
  };
  const add = (t: ActionType) => {
    onChange([...steps, emptyAction(t)]);
    setOpen(steps.length);
  };

  return (
    <div className="steps">
      <label>{L(`단계 (${steps.length}) — 위에서부터 순서대로 실행돼요`, `Steps (${steps.length}) — run top to bottom`)}</label>
      {steps.length === 0 && <p className="hint">{L("아래에서 단계를 추가하세요.", "Add steps below.")}</p>}
      {steps.map((s, i) => (
        <div key={i} className={"step" + (open === i ? " open" : "")}>
          <div className="step-head" onClick={() => setOpen(open === i ? null : i)}>
            <span className="step-no">{i + 1}</span>
            <span className="step-icon">{ACTION_ICONS[s.type]}</span>
            <span className="step-summary">
              <b>{ACTION_LABELS[s.type]}</b> {summarizeAction(s)}
            </span>
            <span className="step-tools" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="icon" disabled={i === 0} onClick={() => move(i, -1)} title={L("위로", "Move up")}>
                ▲
              </button>
              <button
                type="button"
                className="icon"
                disabled={i === steps.length - 1}
                onClick={() => move(i, 1)}
                title={L("아래로", "Move down")}
              >
                ▼
              </button>
              <button type="button" className="icon" onClick={() => remove(i)} title={L("단계 삭제", "Delete step")}>
                ✕
              </button>
            </span>
          </div>
          {open === i && (
            <div className="step-body">
              <TypeSelect value={s.type} types={STEP_ACTION_TYPES} onChange={(t) => update(i, emptyAction(t))} />
              <ActionFields action={s} inherited={inherited} onChange={(a) => update(i, a)} />
            </div>
          )}
        </div>
      ))}
      <div className="chips">
        {STEP_ACTION_TYPES.map((t) => (
          <button key={t} type="button" className="chip" onClick={() => add(t)}>
            + {ACTION_ICONS[t]} {ACTION_LABELS[t]}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------- 버튼 아이콘 / 이미지 ----------------

/** [아이콘 가져오기] 버튼이 쓸 대상: 프로그램/폴더/웹사이트, 그리고 단축키·텍스트 버튼은 보낼 프로그램 */
function manualIconSource(a: Action, inherited: string[]): IconSource | null {
  const auto = iconSource(a);
  if (auto) return auto;
  if (a.type === "keys" || a.type === "text") {
    const t = (a.app || inherited[0] || "").trim();
    return t ? { kind: "program", target: t } : null;
  }
  return null;
}

function IconPicker({
  button,
  onChange,
  source,
  autoBusy,
}: {
  button: DeckButton;
  onChange: (p: Partial<DeckButton>) => void;
  /** 아이콘을 가져올 수 있는 프로그램/사이트 */
  source: IconSource | null;
  /** 자동 아이콘을 가져오는 중 */
  autoBusy: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState("");

  async function applyImage(file: Blob | null) {
    if (!file) return;
    setError("");
    try {
      onChange({ image: await imageToDataUrl(file), imageAuto: false });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function useSourceIcon() {
    if (!source) return;
    setBusy(true);
    setError("");
    try {
      onChange(await fetchIcon(source));
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  }

  /** Windows 캡처 도구로 화면 일부를 잘라 버튼 이미지로 (캡처하는 동안 QuickDeck 창은 잠깐 숨음) */
  async function captureScreen() {
    setCapturing(true);
    setError("");
    try {
      const dataUrl = await invoke<string>("capture_screen");
      const blob = await (await fetch(dataUrl)).blob();
      // 캡처는 보통 그림이므로 버튼 전체를 채우는 쪽이 자연스럽다
      onChange({ image: await imageToDataUrl(blob), imageFull: true, imageAuto: false });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setCapturing(false);
  }

  return (
    <div className="icon-picker">
      <label>{L("아이콘", "Icon")}</label>
      <div className="row">
        <div
          className="icon-preview"
          style={{ background: button.color }}
          tabIndex={0}
          title={L("이미지를 끌어다 놓거나, 클릭 후 Ctrl+V로 붙여넣기", "Drop an image here, or click and paste with Ctrl+V")}
          onPaste={(e) => {
            const f = firstImage(e.clipboardData);
            if (f) {
              e.preventDefault();
              applyImage(f);
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            applyImage(firstImage(e.dataTransfer));
          }}
        >
          {button.image ? (
            <img className={button.imageFull ? "full" : ""} src={button.image} alt="" />
          ) : (
            <span>{button.icon || "?"}</span>
          )}
        </div>
        <div className="icon-controls">
          <div className="row">
            <input
              className="emoji-input"
              value={button.icon}
              placeholder={L("이모지", "Emoji")}
              title={L("이미지가 없을 때 보이는 이모지/글자", "Emoji or text shown when there's no image")}
              onChange={(e) => onChange({ icon: e.target.value })}
            />
            <button type="button" className="small" onClick={() => fileRef.current?.click()}>
              {L("🖼 이미지 선택", "🖼 Choose image")}
            </button>
            {capturing ? (
              <button type="button" className="small primary" onClick={() => invoke("cancel_capture")}>
                {L("캡처 취소", "Cancel capture")}
              </button>
            ) : (
              <button type="button" className="small" onClick={captureScreen} title={L("화면에서 영역을 드래그해서 잘라 넣기", "Drag over part of the screen to use it")}>
                {L("✂ 화면 캡처", "✂ Screen capture")}
              </button>
            )}
            {source && (
              <button
                type="button"
                className="small"
                disabled={busy || autoBusy}
                onClick={useSourceIcon}
                title={source.kind === "program" ? source.target : source.url}
              >
                {busy || autoBusy ? L("가져오는 중…", "Fetching…") : source.kind === "site" ? L("🌐 사이트 아이콘", "🌐 Site icon") : L("📦 프로그램 아이콘", "📦 Program icon")}
              </button>
            )}
          </div>
          {button.image ? (
            <div className="row">
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!button.imageFull}
                  onChange={(e) => onChange({ imageFull: e.target.checked })}
                />
                {L("버튼 전체에 꽉 채우기", "Fill the whole button")}
              </label>
              <button type="button" className="small ghost" onClick={() => onChange({ image: "", imageFull: false, imageAuto: false })}>
                {L("이미지 빼기", "Remove image")}
              </button>
            </div>
          ) : (
            <span className="hint">{L("왼쪽 칸에 이미지를 끌어 놓거나, 클릭하고 Ctrl+V로 붙여넣어도 돼요", "You can also drop an image on the box at left, or click it and press Ctrl+V")}</span>
          )}
          {capturing && (
            <span className="keycap-hint">{L("캡처할 영역을 마우스로 드래그하세요. Esc를 누르면 캡처 도구가 닫혀요.", "Drag over the area to capture. Press Esc to close the capture tool.")}</span>
          )}
          {error && <span className="keycap-hint warn">{error}</span>}
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          applyImage(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
    </div>
  );
}

// ---------------- 선택된 버튼 편집 ----------------

interface ButtonEditorProps {
  button: DeckButton;
  onChange: (b: DeckButton) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onTest: () => void;
  onOpenFolder: () => void;
  /** 옮길 수 있는 폴더 목록 (현재 위치 포함) */
  folders: FolderOption[];
  currentPath: Path;
  onMove: (to: Path) => void;
  /** 상위 폴더에 연결된 프로그램 */
  inherited: string[];
  /** 자동으로 가져온 아이콘을 최신 편집 상태에 반영 */
  onAutoIcon: (id: string, patch: IconPatch) => void;
  /** 이름이 아직 `from` 그대로면 `name` 으로 바꾼다 */
  onAutoName: (id: string, from: string, name: string) => void;
}

const DEFAULT_NAMES = ["새 버튼", "New button"];

/** 새 버튼에서 프로그램·사이트를 정하면 이름을 자동으로 넣는다. 사용자가 이름을 고치면 더는 건드리지 않는다 */
function useAutoName(button: DeckButton, onAutoName: ButtonEditorProps["onAutoName"]) {
  const a = button.action;
  const source = a.type === "launch" || a.type === "url" ? iconSource(a) : null;
  const key = sourceKey(source);
  const given = useRef(DEFAULT_NAMES.includes(button.label) ? button.label : null);
  const latest = useRef(button);
  latest.current = button;
  useEffect(() => {
    if (!source || given.current === null || latest.current.label !== given.current) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const target = source.kind === "program" ? source.target : source.url;
      const name = await invoke<string | null>("suggest_name", { kind: source.kind, target }).catch(() => null);
      if (cancelled || !name || given.current === null || latest.current.label !== given.current) return;
      const from = given.current;
      given.current = name;
      onAutoName(latest.current.id, from, name);
    }, 700);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // 대상(key)이 바뀔 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** 실행할 프로그램·폴더 연결·웹 주소를 정하면 (입력이 멈추고 잠시 뒤) 아이콘을 자동으로 가져온다.
 *  직접 넣은 이미지는 건드리지 않고, 처음 열 때 이미 이미지가 있으면 다시 가져오지 않는다. */
function useAutoIcon(button: DeckButton, onAutoIcon: (id: string, patch: IconPatch) => void) {
  const source = iconSource(button.action);
  const key = sourceKey(source);
  const [busy, setBusy] = useState(false);
  const first = useRef(true);
  const latest = useRef(button);
  latest.current = button;

  useEffect(() => {
    const isFirst = first.current;
    first.current = false;
    if (!source || !canAutoIcon(latest.current)) return;
    if (isFirst && latest.current.image) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const patch = await fetchIcon(source);
        if (!cancelled) onAutoIcon(latest.current.id, patch);
      } catch {
        // 못 찾으면 조용히 넘어간다 (아이콘 칸의 버튼으로 다시 시도 가능)
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, 700);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setBusy(false);
    };
    // 대상(key)이 바뀔 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return busy;
}

export function ButtonEditor({
  button,
  onChange,
  onDelete,
  onDuplicate,
  onCopy,
  onTest,
  onOpenFolder,
  folders,
  currentPath,
  onMove,
  inherited,
  onAutoIcon,
  onAutoName,
}: ButtonEditorProps) {
  const set = (patch: Partial<DeckButton>) => onChange({ ...button, ...patch });
  const a = button.action;
  const autoBusy = useAutoIcon(button, onAutoIcon);
  useAutoName(button, onAutoName);
  const currentKey = currentPath.join("/");

  function changeType(t: ActionType) {
    if (a.type === "folder" && a.buttons.length > 0) {
      const n = countDeep(a.buttons);
      if (!window.confirm(L(`폴더 안의 버튼 ${n}개가 함께 사라집니다. 계속할까요?`, `The ${n} buttons inside the folder will be removed too. Continue?`))) return;
    }
    if (t === "multi" && a.type !== "multi" && a.type !== "folder") {
      // 기존 동작을 첫 단계로 옮겨서 이어서 편집할 수 있게
      set({ action: { type: "multi", steps: [button.action] } });
    } else {
      set({ action: emptyAction(t) });
    }
  }

  return (
    <div className="editor">
      <label>
        {L("무엇을 하는 버튼인가요?", "What should this button do?")}
        <TypeSelect value={button.action.type} types={BUTTON_ACTION_TYPES} onChange={changeType} />
      </label>

      {a.type === "folder" ? (
        <div className="folder-info">
          <span>
            {L(`📂 안에 버튼 ${a.buttons.length}개`, `📂 ${a.buttons.length} buttons inside`)}
            {countDeep(a.buttons) > a.buttons.length && L(` (하위 폴더 포함 ${countDeep(a.buttons)}개)`, ` (${countDeep(a.buttons)} with subfolders)`)}
          </span>
          <button type="button" className="primary" onClick={onOpenFolder}>
            {L("폴더 열어서 편집 →", "Open folder to edit →")}
          </button>
        </div>
      ) : (
        <ActionFields action={a} inherited={inherited} onChange={(action) => set({ action })} />
      )}

      <label>
        {L("이름", "Name")}
        <input value={button.label} onChange={(e) => set({ label: e.target.value })} />
      </label>

      <IconPicker button={button} onChange={set} source={manualIconSource(a, inherited)} autoBusy={autoBusy} />

      <label>{L("색상", "Color")}</label>
      <div className="colors">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={"swatch" + (button.color === c ? " active" : "")}
            style={{ background: c }}
            onClick={() => set({ color: c })}
          />
        ))}
        <input type="color" value={button.color} onChange={(e) => set({ color: e.target.value })} />
      </div>

      <LongPressFields button={button} onChange={set} inherited={inherited} />

      {a.type === "folder" && (
        <FolderAppFields
          apps={a.apps}
          launch={a.launch}
          onChange={(patch) => set({ action: { ...a, ...patch } })}
        />
      )}

      <label>
        {a.type === "folder" ? L("이 폴더를 바로 여는 전역 단축키 (선택)", "Global hotkey to open this folder (optional)") : L("이 버튼의 전역 단축키 (선택)", "Global hotkey for this button (optional)")}
      </label>
      <HotkeyInput mode="global" value={button.hotkey} onChange={(v) => set({ hotkey: v })} placeholder={L("없음", "None")} />

      {folders.length > 1 && (
        <label>
          {L("위치 (다른 폴더로 옮기기)", "Location (move to another folder)")}
          <select
            value={currentKey}
            onChange={(e) => {
              const target = folders.find((f) => f.path.join("/") === e.target.value);
              if (target) onMove(target.path);
            }}
          >
            {folders.map((f) => (
              <option key={f.path.join("/")} value={f.path.join("/")}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="row end">
        <button type="button" className="danger" onClick={onDelete}>
          {L("삭제", "Delete")}
        </button>
        <span className="grow" />
        <button type="button" onClick={onCopy} title={L("복사해서 다른 폴더에 붙여넣기 (Ctrl+C)", "Copy to paste in another folder (Ctrl+C)")}>
          {L("복사", "Copy")}
        </button>
        <button type="button" onClick={onDuplicate} title={L("바로 옆에 복사본 만들기 (Ctrl+D)", "Make a copy right next to it (Ctrl+D)")}>
          {L("복제", "Duplicate")}
        </button>
        {a.type !== "folder" && (
          <button type="button" onClick={onTest} title={L("지금 설정으로 한 번 실행해 봅니다", "Run it once with the current settings")}>
            {L("테스트 실행", "Test run")}
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------- 폴더 ↔ 프로그램 연결 (스마트 프로필) ----------------

function FolderAppFields({
  apps,
  launch,
  onChange,
}: {
  apps: string[];
  launch: string;
  onChange: (p: { apps?: string[]; launch?: string }) => void;
}) {
  const [typed, setTyped] = useState("");
  const [finding, setFinding] = useState(false);
  const withApp =(exe: string) => {
    const name = exe.trim();
    return !name || apps.some((x) => x.toLowerCase() === name.toLowerCase()) ? apps : [...apps, name];
  };
  const addTyped = () => {
    onChange({ apps: withApp(typed) });
    setTyped("");
  };

  return (
    <div className="link-box">
      <label>{L("연결된 프로그램", "Linked programs")}</label>
      <p className="hint">
        {L(<>이 프로그램이 앞에 오면 폴더가 자동으로 열리고, 다른 프로그램으로 가면 원래 화면으로 돌아가요. 폴더 안의 단축키 버튼은 이 프로그램 창으로 보내집니다.</>, <>When this program comes to the front the folder opens automatically, and it goes back when you switch programs. Shortcut buttons in the folder are sent to this program's window.</>)}
      </p>
      <div className="chips">
        {apps.map((exe) => (
          <span key={exe} className="chip on">
            🔗 {exe}
            <button
              type="button"
              className="chip-x"
              title={L("연결 해제", "Unlink")}
              onClick={() => onChange({ apps: apps.filter((x) => x !== exe) })}
            >
              ✕
            </button>
          </span>
        ))}
        {apps.length === 0 && <span className="hint">{L("연결 없음", "None linked")}</span>}
      </div>
      <div className="row">
        <input
          className="grow"
          value={typed}
          placeholder={L("실행 파일 이름 (예: Hwp.exe)", "Program file name (e.g. EXCEL.EXE)")}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addTyped()}
        />
        <button type="button" className="small" onClick={addTyped}>
          {L("추가", "Add")}
        </button>
        <AppPicker
          label={L("실행 중에서 선택", "Pick running")}
          onPick={(a) => onChange({ apps: withApp(a.exe), launch: launch || a.path })}
        />
      </div>
      <label>
        {L("폴더를 누르면 실행할 프로그램", "Program to open when the folder is pressed")}
        <div className="row">
          <input
            className="grow"
            value={launch}
            placeholder={L("비워 두면 연결된 프로그램의 설치 위치를 자동으로 찾아요", "Leave empty to find the linked program's install location automatically")}
            onChange={(e) => onChange({ launch: e.target.value })}
          />
          <button
            type="button"
            className="small"
            disabled={!apps.length || finding}
            onClick={async () => {
              setFinding(true);
              for (const exe of apps) {
                const found = await invoke<string | null>("resolve_app_path", { exe }).catch(() => null);
                if (found) {
                  onChange({ launch: found });
                  setFinding(false);
                  return;
                }
              }
              setFinding(false);
              window.alert(L(`${apps.join(", ")} 설치 위치를 찾지 못했어요. 경로를 직접 입력해 주세요.`, `Couldn't find where ${apps.join(", ")} is installed. Please enter the path yourself.`));
            }}
          >
            {finding ? L("찾는 중…", "Searching…") : L("자동으로 찾기", "Find automatically")}
          </button>
        </div>
      </label>
      <p className="hint">{L("이미 실행 중이면 새로 띄우지 않고 그 창을 앞으로 가져와요.", "If it's already running, its window comes to the front instead of opening a new one.")}</p>
    </div>
  );
}

// ---------------- 휴대폰 리모컨 ----------------

interface RemoteStatus {
  enabled: boolean;
  running: boolean;
  url: string;
  qrSvg: string;
  /** 휴대폰을 USB 테더링으로 연결했을 때만 */
  usbUrl: string | null;
  usbQrSvg: string;
  /** USB 연결(공용 네트워크)에서 오는 접속을 방화벽이 허용하는지 */
  usbAllowed: boolean;
  /** 휴대폰에서 받은 파일을 두는 폴더 */
  saveDir: string;
  clipImage: boolean;
  error: string | null;
}

type RemoteVia = "wifi" | "usb";

/** 휴대폰 리모컨 켜기/끄기와 QR 코드. 저장(완료)과 상관없이 바로 적용된다. */
function RemoteSection({ onNotice }: { onNotice: (text: string, kind?: "error" | "info") => void }) {
  const [st, setSt] = useState<RemoteStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [via, setVia] = useState<RemoteVia>("wifi");
  const hadUsb = useRef(false);

  useEffect(() => {
    invoke<RemoteStatus>("remote_status").then(setSt).catch(() => {});
  }, []);

  // 켜져 있는 동안 3초마다 다시 확인 → USB 케이블을 꽂고 테더링을 켜면 USB QR 이 저절로 나타난다
  const running = !!st?.running;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      invoke<RemoteStatus>("remote_status").then(setSt).catch(() => {});
    }, 3000);
    return () => window.clearInterval(t);
  }, [running]);

  // USB 연결이 새로 생기면 USB 탭으로, 끊기면 Wi-Fi 탭으로
  const hasUsb = !!st?.usbUrl;
  useEffect(() => {
    if (hasUsb && !hadUsb.current) setVia("usb");
    if (!hasUsb && hadUsb.current) setVia("wifi");
    hadUsb.current = hasUsb;
  }, [hasUsb]);

  async function toggle(on: boolean) {
    setBusy(true);
    try {
      const next = await invoke<RemoteStatus>("set_remote", { enabled: on });
      setSt(next);
      if (next.error) onNotice(next.error);
    } catch (e) {
      onNotice(String(e));
    }
    setBusy(false);
  }

  async function allowUsb() {
    setBusy(true);
    try {
      setSt(await invoke<RemoteStatus>("allow_usb_remote"));
      onNotice(L("USB 연결을 허용했어요. 휴대폰에서 QR 코드를 다시 찍어 보세요", "USB connection allowed. Scan the QR code again on your phone"), "info");
    } catch (e) {
      onNotice(String(e));
    }
    setBusy(false);
  }

  async function regenerate() {
    if (!window.confirm(L("열쇠를 새로 만들면 지금까지 연결한 휴대폰은 더 이상 조작할 수 없어요. 새 QR 코드를 다시 찍어야 합니다. 계속할까요?", "With a new key, phones connected so far can no longer control this PC and must scan the new QR code. Continue?"))) return;
    setSt(await invoke<RemoteStatus>("regenerate_remote_key"));
    onNotice(L("새 열쇠를 만들었어요. QR 코드를 다시 찍어 주세요", "New key created. Scan the QR code again"), "info");
  }

  if (!st) return null;
  // Wi-Fi·유선 연결이 없으면 두 주소가 같다
  const wifiOnlyUsb = !!st.usbUrl && st.url === st.usbUrl;
  const shownUrl = via === "usb" ? st.usbUrl : wifiOnlyUsb ? null : st.url;
  const shownQr = via === "usb" ? st.usbQrSvg : wifiOnlyUsb ? "" : st.qrSvg;

  const title = <h3 className="set-title">{L("휴대폰(패드) 리모컨", "Phone (tablet) remote")}</h3>;
  const firewall = (
    <p className="set-callout">
      {L(<>처음 한 번 Windows가 <b>허용할지 물으면 ‘허용’</b>을 눌러 주세요.</>, <>The first time Windows asks, press <b>Allow</b>.</>)}
    </p>
  );

  if (!st.enabled) {
    return (
      <>
        {title}
        <p className="hint">{L("휴대폰이나 패드에서 이 PC의 버튼을 누를 수 있어요. 앱을 설치하지 않아도 돼요.", "Press this PC's buttons from your phone or tablet. No app to install.")}</p>
        <button type="button" className="primary big-start" disabled={busy} onClick={() => toggle(true)}>
          {L("📱 휴대폰 연결하기", "📱 Connect a phone")}
        </button>
        {firewall}
        {st.error && <span className="keycap-hint warn">{st.error}</span>}
      </>
    );
  }

  return (
    <>
      {title}
      <p className="hint">{L("이 메뉴에서 바꾼 것은 바로 적용돼요.", "Changes in this menu apply right away.")}</p>
      {st.error && <span className="keycap-hint warn">{st.error}</span>}
      {st.running && st.qrSvg && (
        <>
          <div className="segmented remote-via" role="tablist">
            <button type="button" role="tab" aria-selected={via === "wifi"} className={via === "wifi" ? "on" : ""} onClick={() => setVia("wifi")}>
              {L("📶 와이파이로", "📶 Over Wi-Fi")}
            </button>
            <button type="button" role="tab" aria-selected={via === "usb"} className={via === "usb" ? "on" : ""} onClick={() => setVia("usb")}>
              {L("🔌 USB 케이블로", "🔌 Over USB")}{hasUsb && <span className="via-dot" />}
            </button>
          </div>
          {shownUrl && shownQr ? (
            <>
              <div className="remote-qr">
                <div className="qr" dangerouslySetInnerHTML={{ __html: shownQr }} />
                <ol className="qr-steps">
                  <li>{via === "usb" ? L("휴대폰을 USB 케이블로 PC에 연결해요", "Connect the phone to the PC with a USB cable") : L(<>PC와 <b>같은 와이파이</b>에 연결해요</>, <>Join <b>the same Wi-Fi</b> as the PC</>)}</li>
                  <li>{L(<>휴대폰 <b>카메라로 QR 코드</b>를 찍어요</>, <>Scan the <b>QR code with the camera</b></>)}</li>
                  <li>{L("화면에 뜨는 주소를 눌러요", "Tap the address that appears")}</li>
                </ol>
              </div>
              {via === "usb" && !st.usbAllowed ? (
                      <div className="usb-allow">
                        <p>
                          {L(<><b>처음 한 번 허용이 필요해요.</b> Windows가 USB 연결을 ‘공용 네트워크’로 보고 휴대폰 접속을 막아요.</>, <><b>This needs to be allowed once.</b> Windows treats the USB connection as a 'public network' and blocks the phone.</>)}
                        </p>
                        <button type="button" className="small" disabled={busy} onClick={allowUsb}>
                          {L("🛡️ USB 연결 허용하기", "🛡️ Allow USB connection")}
                        </button>
                        <span className="hint">{L("관리자 확인 창에서 ‘예’를 누르세요. 이 프로그램의 리모컨 연결만, USB·유선 연결에서만 허용해요.", "Click 'Yes' in the administrator prompt. It allows only this program's remote, and only over USB or wired connections.")}</span>
                      </div>
              ) : (
                firewall
              )}
            </>
          ) : via === "usb" ? (
              <div className="remote-steps">
                {L(<><b>휴대폰을 USB 케이블로 PC에 꽂고 테더링을 켜 주세요.</b></>, <><b>Plug the phone into the PC with a USB cable and turn on tethering.</b></>)}
                <ul>
                  <li>
                    {L(<><b>안드로이드</b>: 설정 → 연결 → 모바일 핫스팟 및 테더링 → <b>USB 테더링</b> 켜기</>, <><b>Android</b>: Settings → Connections → Mobile Hotspot and Tethering → turn on <b>USB tethering</b></>)}
                  </li>
                  <li>
                    {L(<><b>아이폰</b>: 설정 → <b>개인용 핫스팟</b> 켜기 → 케이블 연결 후 ‘이 컴퓨터를 신뢰’ 허용</>, <><b>iPhone</b>: Settings → turn on <b>Personal Hotspot</b> → connect the cable and tap 'Trust This Computer'</>)}
                  </li>
                </ul>
                <span className="hint">{L("연결되면 몇 초 안에 여기에 USB용 QR 코드가 저절로 나타나요.", "Once connected, a QR code for USB appears here within a few seconds.")}</span>
              </div>
          ) : (
            <p className="hint">
              {L(<>Wi-Fi·유선 연결을 찾지 못했어요. 지금은 <b>USB로 연결</b> 탭의 QR 코드를 쓰세요.</>, <>No Wi-Fi or wired connection found. Use the QR code on the <b>Connect over USB</b> tab for now.</>)}
            </p>
          )}
          <details className="more">
            <summary>{L("연결이 안 되나요?", "Can't connect?")}</summary>
            <ol>
              <li>{L(<>PC와 휴대폰이 <b>같은 와이파이</b>인지 보세요. 휴대폰의 LTE·5G로는 안 돼요.</>, <>Check both are on <b>the same Wi-Fi</b>. Mobile data won't work.</>)}</li>
              <li>{L(<>Windows가 물었을 때 <b>취소</b>를 눌렀다면, Windows 검색에서 <b>방화벽에서 앱 허용</b>을 열어 QuickDeck의 ‘개인’과 ‘공용’을 체크하세요.</>, <>If you pressed <b>Cancel</b> when Windows asked, search Windows for <b>Allow an app through the firewall</b> and tick Private and Public for QuickDeck.</>)}</li>
              <li>{L(<>학교나 회사 와이파이는 기기끼리의 연결을 막아 둔 곳이 많아요. 그럴 때는 위의 <b>USB 케이블로</b>를 쓰세요.</>, <>School and office Wi-Fi often blocks devices from reaching each other. Use <b>Over USB</b> above instead.</>)}</li>
            </ol>
          </details>
        </>
      )}

      <OutboxBox onNotice={onNotice} />
      <div className="recv-box">
        <div className="recv-title">{L("📥 휴대폰에서 받은 파일", "📥 Files from your phone")}</div>
        <div className="recv-dir" title={st.saveDir}>
          {st.saveDir}
        </div>
        <div className="row wrap">
          <button type="button" className="small" onClick={() => invoke("open_receive_dir").catch((e) => onNotice(String(e)))}>
            {L("폴더 열기", "Open folder")}
          </button>
        </div>
      </div>

      <details className="more">
        <summary>{L("자세한 설정", "More settings")}</summary>
        <label>{L("받은 파일을 둘 폴더", "Folder for received files")}</label>
        <div className="row wrap">
          <button type="button" className="small" onClick={() => invoke<RemoteStatus>("pick_receive_dir").then(setSt).catch((e) => onNotice(String(e)))}>
            {L("다른 폴더로", "Change folder")}
          </button>
          <button
            type="button"
            className="small ghost"
            onClick={() => invoke<RemoteStatus>("set_remote_receive", { resetDir: true }).then(setSt)}
            title={L("다운로드\\QuickDeck 폴더로 되돌리기", "Back to the Downloads\\QuickDeck folder")}
          >
            {L("기본 폴더", "Default folder")}
          </button>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={st.clipImage}
            onChange={(e) => invoke<RemoteStatus>("set_remote_receive", { clipImage: e.target.checked }).then(setSt)}
          />
          {L("받은 파일을 바로 붙여넣을 수 있게 복사해 두기", "Copy received files so you can paste them right away")}
        </label>
        <label>{L("연결 주소와 열쇠", "Address and key")}</label>
        <p className="hint">{L("휴대폰을 잃어버렸거나 주소가 남에게 알려졌으면 열쇠를 새로 만드세요.", "If a phone is lost or the address leaked, make a new key.")}</p>
        <div className="row wrap">
          {shownUrl && (
            <button
              type="button"
              className="small"
              onClick={() => navigator.clipboard.writeText(shownUrl).then(() => onNotice(L("주소를 복사했어요", "Address copied"), "info"))}
            >
              {L("주소 복사", "Copy address")}
            </button>
          )}
          <button type="button" className="small ghost" onClick={regenerate}>
            {L("열쇠 새로 만들기", "Make a new key")}
          </button>
        </div>
      </details>

      <div className="row">
        <button type="button" className="small ghost" disabled={busy} onClick={() => toggle(false)}>
          {L("리모컨 끄기", "Turn off the remote")}
        </button>
      </div>
    </>
  );
}

/** Rust outbox::ItemView */
interface OutItem {
  id: string;
  kind: "file" | "text";
  name: string;
  size: number;
  text?: string;
  left: number;
}

export function fmtBytes(n: number): string {
  if (n >= 1048576) return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + "MB";
  if (n >= 1024) return Math.round(n / 1024) + "KB";
  return n + "B";
}

/** PC → 휴대폰 보내기: 맡겨 둔 파일·글 목록 */
function OutboxBox({ onNotice }: { onNotice: (text: string, kind?: "error" | "info") => void }) {
  const [items, setRawItems] = useState<OutItem[]>([]);
  const setItems = (v: OutItem[] | null | undefined) => setRawItems(Array.isArray(v) ? v : []);
  useEffect(() => {
    const load = () => invoke<OutItem[]>("outbox_list").then(setItems).catch(() => {});
    load();
    // 창에 끌어다 놓은 것·남은 시간도 보이게
    const t = window.setInterval(load, 3000);
    return () => window.clearInterval(t);
  }, []);
  const pick = () =>
    invoke<OutItem[]>("outbox_pick")
      .then(setItems)
      .catch((e) => onNotice(String(e)));
  const sendText = () =>
    invoke<OutItem>("outbox_text")
      .then(() => invoke<OutItem[]>("outbox_list").then(setItems))
      .then(() => onNotice(L("복사해 둔 글을 휴대폰으로 보냈어요", "Sent the copied text to your phone"), "info"))
      .catch((e) => onNotice(String(e)));
  const remove = (id?: string) => invoke<OutItem[]>("outbox_remove", { id: id ?? null }).then(setItems);
  return (
    <div className="recv-box">
      <div className="recv-title">{L("📤 휴대폰으로 보내기", "📤 Send to your phone")}</div>
      <p className="hint">
        {L(<>고른 파일·글은 휴대폰 리모컨 위쪽의 <b>📥</b>에 나타나요. QuickDeck 창에 파일을 <b>끌어다 놓아도</b> 돼요. 10분 뒤 사라져요.</>, <>Chosen files and text appear under <b>📥</b> at the top of the phone remote. You can also <b>drop files</b> on the QuickDeck window. They disappear after 10 minutes.</>)}
      </p>
      <div className="row">
        <button type="button" className="small" onClick={pick}>
          {L("파일 고르기", "Choose files")}
        </button>
        <button type="button" className="small ghost" onClick={sendText} title={L("Ctrl+C로 복사해 둔 글을 휴대폰으로", "Send the text you copied with Ctrl+C to your phone")}>
          {L("복사한 글 보내기", "Send copied text")}
        </button>
        {items.length > 1 && (
          <button type="button" className="small ghost" onClick={() => remove()}>
            {L("모두 지우기", "Clear all")}
          </button>
        )}
      </div>
      {items.length > 0 && (
        <ul className="out-list">
          {items.map((it) => (
            <li key={it.id}>
              <span className="out-ico">{it.kind === "text" ? "📝" : "📄"}</span>
              <span className="out-name" title={it.text ?? it.name}>
                {it.name}
              </span>
              <small>
                {it.kind === "text" ? L("글", "Text") : fmtBytes(it.size)} · {Math.max(1, Math.ceil(it.left / 60))}{L("분", " min")}
              </small>
              <button type="button" className="out-x" onClick={() => remove(it.id)} title={L("보내지 않기", "Don't send")}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------- 테마 고르기 ----------------

/** 테마 고르기 카드: 미리보기 색(바 / 바탕 / 포인트 / 아이콘)과 설명 */
const THEME_CARDS: { value: Theme; name: string; bar: string; bg: string; accent: string; tile: string; desc: string }[] = [
  { value: "auto", get name() { return L("자동", "Auto"); }, bar: "linear-gradient(90deg,#ffffff 50%,#1c1c1c 50%)", bg: "linear-gradient(90deg,#eef1f6 50%,#202020 50%)", accent: "#0067c0", tile: "#8a8a8a", get desc() { return L("Windows 11 스타일이에요. Windows의 밝게/어둡게 설정을 따라가요.", "Windows 11 style. Follows the Windows light/dark setting."); } },
  { value: "light", get name() { return L("밝게", "Light"); }, bar: "#ffffff", bg: "#eef1f6", accent: "#005fb8", tile: "#e5e5e5", get desc() { return L("Windows 11 스타일의 밝은 화면이에요. 차분한 바탕에 살짝 둥근 네모 버튼이에요.", "Light Windows 11 style: calm background with slightly rounded square buttons."); } },
  { value: "dark", get name() { return L("어둡게", "Dark"); }, bar: "#1c1c1c", bg: "#202020", accent: "#4cc2ff", tile: "#3a3a3a", get desc() { return L("Windows 11 스타일의 어두운 화면이에요.", "Dark Windows 11 style."); } },
  { value: "chalk", get name() { return L("칠판", "Chalkboard"); }, bar: "#7a5431", bg: "#26392e", accent: "#ffe27a", tile: "#f4f1e8", get desc() { return L("초록 칠판 바탕에 나무 테두리, 분필로 그린 듯한 버튼이에요. 교실 화면에 잘 어울려요.", "Green chalkboard with a wooden frame and chalk-drawn buttons. Great on a classroom screen."); } },
  { value: "contrast", get name() { return L("고대비", "High contrast"); }, bar: "#000000", bg: "#000000", accent: "#ffd400", tile: "#ffffff", get desc() { return L("검은 바탕에 굵은 흰 테두리와 큰 글씨로, 멀리서도 또렷하게 보여요. 프로젝터나 큰 화면에 좋아요.", "Black background, thick white borders and large text that read clearly from afar. Good for projectors and big screens."); } },
  { value: "neon", get name() { return L("네온", "Neon"); }, bar: "#14142b", bg: "linear-gradient(135deg,#2a1450,#07071a 60%,#06283a)", accent: "#22e5ff", tile: "#ff4d8d", get desc() { return L("어두운 밤하늘에 버튼이 은은하게 빛나는 테마예요. 방송·게임·발표 무대에 어울려요.", "Buttons glow softly against a night sky. Suits streaming, gaming and stage presentations."); } },
  { value: "diary", get name() { return L("다이어리", "Diary"); }, bar: "repeating-linear-gradient(45deg,#f6d3c5 0 4px,#f2c6b4 4px 8px)", bg: "repeating-linear-gradient(180deg,#fbf7ee 0 7px,#d9e3ee 7px 8px)", accent: "#b5573b", tile: "#ffffff", get desc() { return L("줄 노트 위에 스티커를 붙인 듯한, 따뜻한 종이 느낌의 테마예요.", "Warm paper look, like stickers on lined notebook paper."); } },
  { value: "pastel", get name() { return L("파스텔", "Pastel"); }, bar: "linear-gradient(90deg,#ffd6e8,#e3d9ff,#d4f3ef)", bg: "linear-gradient(135deg,#ffe3ef,#e6e0ff 50%,#dff6f1)", accent: "#8b6fd6", tile: "#ffffff", get desc() { return L("연분홍·연보라·민트의 부드러운 색과 동글동글한 버튼이에요.", "Soft pink, lavender and mint with round buttons."); } },
  { value: "pixel", get name() { return L("레트로 픽셀", "Retro pixel"); }, bar: "#29366f", bg: "#1a1c2c", accent: "#ffcd75", tile: "#38b764", get desc() { return L("옛날 게임기처럼 모서리가 각진 픽셀 버튼과 입체 단추의 테마예요.", "Square pixel buttons and raised keys, like an old game console."); } },
  { value: "baemin", get name() { return L("배민", "Mint"); }, bar: "#2ac1bc", bg: "#ffffff", accent: "#2ac1bc", tile: "#e4f7f6", get desc() { return L("민트색 한 가지와 재치 있는 말투의 테마예요.", "A single mint color (with playful Korean wording)."); } },
  { value: "kakao", get name() { return L("카톡", "Yellow chat"); }, bar: "#fee500", bg: "#b2c7da", accent: "#3c1e1e", tile: "#ffffff", get desc() { return L("노란 바와 하늘색 대화방 바탕의 테마예요.", "Yellow bar on a sky-blue chat background."); } },
  { value: "toss", get name() { return L("토스", "Blue card"); }, bar: "#ffffff", bg: "#f2f4f6", accent: "#3182f6", tile: "#ffffff", get desc() { return L("파란 포인트와 흰 카드로 깔끔한 테마예요.", "Clean white cards with blue accents."); } },
  { value: "line", get name() { return L("라인", "Green"); }, bar: "#06c755", bg: "#ffffff", accent: "#06c755", tile: "#e7f8ee", get desc() { return L("초록 바와 흰 바탕의 산뜻한 테마예요.", "Fresh green bar on a white background."); } },
];

// ---------------- 전체 설정 ----------------

interface SettingsProps {
  config: Config;
  onChange: (c: Config) => void;
  /** 알림 띄우기 */
  onNotice: (text: string, kind?: "error" | "info") => void;
  /** 설정을 닫고 새 버전 확인 (결과가 첫 화면에 나오므로) */
  onCheckUpdate: () => void;
  /** 투명도 슬라이더를 움직이는 동안 미리 보기 (null = 미리 보기 끝) */
  onPreviewOpacity: (v: number | null) => void;
}

/** 비어 있는 비밀 텍스트 개수 (가져온 설정에서 풀지 못한 것) */
function countEmptySecrets(buttons: DeckButton[]): number {
  const count = (a: Action | null | undefined): number => {
    if (!a) return 0;
    if (a.type === "text") return a.secret && !a.text ? 1 : 0;
    if (a.type === "multi") return a.steps.reduce((n, s) => n + count(s), 0);
    if (a.type === "toggle") return count(a.first) + count(a.second);
    if (a.type === "folder") return countEmptySecrets(a.buttons);
    return 0;
  };
  return buttons.reduce((n, b) => n + count(b.action) + count(b.longAction), 0);
}

export function SettingsEditor({
  config,
  onChange,
  onNotice,
  onPreviewOpacity,
  onCheckUpdate,
}: SettingsProps) {
  // 늘 휴대폰부터: 설정을 여는 가장 흔한 까닭이 QR 코드라서
  const [tab, setTab] = useState<"phone" | "look" | "window" | "help">("phone");
  const tabs = [
    ["phone", "📱", L("휴대폰", "Phone")],
    ["look", "🎨", L("모양", "Look")],
    ["window", "🪟", L("창", "Window")],
    ["help", "💡", L("도움말·백업", "Help & backup")],
  ] as const;
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    rootRef.current?.closest(".modal-body")?.scrollTo(0, 0);
  }, [tab]);
  async function exportConfig() {
    try {
      const path = await invoke<string | null>("export_config", { cfg: config });
      if (path) onNotice(L(`내보냈어요: ${path}`, `Exported: ${path}`), "info");
    } catch (e) {
      onNotice(String(e));
    }
  }

  async function importConfig() {
    try {
      const cfg = await invoke<Config | null>("import_config");
      if (!cfg) return;
      onChange(cfg);
      const lost = countEmptySecrets(cfg.buttons);
      onNotice(
        lost
          ? L(
              `설정을 불러왔어요. 다른 PC·계정에서 만든 비밀 텍스트 ${lost}개는 풀 수 없어서 비워 두었어요. 다시 입력한 뒤 닫으면 저장돼요`,
              `Settings loaded. ${lost} secret texts made on another PC or account couldn't be unlocked and were left empty. Type them again; closing saves`,
            )
          : L("설정을 불러왔어요. 확인하고 닫으면 저장돼요 (위의 취소를 누르면 원래대로)", "Settings loaded. Check them and close to save (Cancel at the top keeps the old ones)"),
        lost ? "error" : "info",
      );
    } catch (e) {
      onNotice(String(e));
    }
  }

  return (
    <div className="editor settings" ref={rootRef}>
      <nav className="set-tabs" role="tablist" aria-label={L("설정 메뉴", "Settings menu")}>
        {tabs.map(([id, icon, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={"set-tab" + (tab === id ? " on" : "")} onClick={() => setTab(id)}>
            <span aria-hidden="true">{icon}</span>
            {name}
          </button>
        ))}
      </nav>

      {tab === "phone" && <RemoteSection onNotice={onNotice} />}

      {tab === "look" && (
        <>
          <p className="hint">{L("닫으면 저장되고, 취소를 누르면 원래대로 돌아가요.", "Closing saves your changes; Cancel puts them back.")}</p>
          <label>
            {L("한 줄에 버튼 수", "Buttons per row")}: {config.columns}
            <input
              type="range"
              min={2}
              max={8}
              value={config.columns}
              onChange={(e) => onChange({ ...config, columns: Number(e.target.value) })}
            />
          </label>

          <label>
            {L("창 투명도", "Window opacity")}: {config.opacity ?? 100}%
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={config.opacity ?? 100}
              onChange={(e) => {
                const v = Number(e.target.value);
                onChange({ ...config, opacity: v });
                onPreviewOpacity(v);
              }}
              onPointerUp={() => onPreviewOpacity(null)}
              onKeyUp={() => onPreviewOpacity(null)}
              onBlur={() => onPreviewOpacity(null)}
            />
          </label>
          {/* 불투명(100%)하면 켜도 달라지는 게 없어서 낮췄을 때만 보여 준다 */}
          {(config.opacity ?? 100) < 100 && (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={config.fadeAll ?? true}
                  onChange={(e) => onChange({ ...config, fadeAll: e.target.checked })}
                />
                {L("버튼과 글자도 같이 흐리게 (주변 사람에게 잘 안 보이게)", "Fade buttons and text too (harder for others to read)")}
              </label>
              <label>{L("뒤가 비치는 모양", "See-through style")}</label>
              <div className="segmented" role="radiogroup" aria-label={L("뒤가 비치는 모양", "See-through style")}>
                {(
                  [
                    ["clear", L("맑게", "Clear")],
                    ["blur", L("흐린 유리", "Frosted glass")],
                  ] as const
                ).map(([v, name]) => {
                  const on = (config.glass ?? "clear") === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className={on ? "on" : ""}
                      onClick={() => onChange({ ...config, glass: v })}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              <p className="hint">
                {(config.glass ?? "clear") === "blur"
                  ? L("뒤에 있는 화면이 뿌옇게 흐려져 비쳐요 (Windows 설정의 '투명 효과'가 켜져 있어야 해요). 투명도를 낮출수록 더 많이 비쳐요.", "What's behind shows through blurred (Windows 'Transparency effects' must be on). Lower opacity shows more.")
                  : L("뒤에 있는 화면이 또렷하게 비쳐요. 투명도를 낮출수록 더 많이 비쳐요.", "What's behind shows through clearly. Lower opacity shows more.")}
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!config.clearOnHover}
                  onChange={(e) => onChange({ ...config, clearOnHover: e.target.checked })}
                />
                {L("마우스를 올리면 선명하게", "Solid when the mouse is over it")}
              </label>
              <p className="hint">
                {L("평소엔 뒤가 비치다가 마우스를 올리면 불투명해져요.", "See-through normally, solid while the mouse is over it.")}
              </p>
            </>
          )}

          <label>{L("화면 테마", "Theme")}</label>
          <div className="theme-grid" role="radiogroup" aria-label={L("화면 테마", "Theme")}>
            {THEME_CARDS.map((c) => {
              const on = (!config.theme || config.theme === "apple" ? "auto" : config.theme) === c.value;
              return (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={"theme-card" + (on ? " on" : "")}
                  onClick={() => onChange({ ...config, theme: c.value })}
                  title={c.desc}
                >
                  <span className="theme-preview" style={{ background: c.bg }}>
                    <span className="tp-bar" style={{ background: c.bar }} />
                    <span className="tp-dots">
                      <i style={{ background: c.accent }} />
                      <i style={{ background: c.tile }} />
                      <i style={{ background: c.tile }} />
                    </span>
                  </span>
                  <span className="theme-name">{c.name}</span>
                </button>
              );
            })}
          </div>
          <p className="hint">
            {THEME_CARDS.find((c) => c.value === (!config.theme || config.theme === "apple" ? "auto" : config.theme))?.desc}
          </p>
        </>
      )}

      {tab === "window" && (
        <>
          <p className="hint">{L("닫으면 저장되고, 취소를 누르면 원래대로 돌아가요.", "Closing saves your changes; Cancel puts them back.")}</p>
          <AutostartCheck onNotice={onNotice} />
          <label className="check">
            <input
              type="checkbox"
              checked={config.alwaysOnTop ?? true}
              onChange={(e) => onChange({ ...config, alwaysOnTop: e.target.checked })}
            />
            {L("항상 맨 위에 두기", "Always on top")}
          </label>
          <p className="hint">
            {L("끄면 보통 프로그램처럼 다른 창에 가려져요. 단축키를 누르면 다시 나와요.", "When off, other windows can cover it. Press the hotkey to bring it back.")}
          </p>

          <label className="check">
            <input
              type="checkbox"
              checked={!!config.autoHide}
              onChange={(e) => onChange({ ...config, autoHide: e.target.checked })}
            />
            {L("화면 가장자리에 붙이면 자동으로 숨기기", "Auto-hide when docked at a screen edge")}
          </label>
          <p className="hint">
            {L("창을 화면 끝으로 끌어다 붙이면 숨고, 마우스를 그 끝에 대면 나와요.", "Drag the window to a screen edge and it hides; move the mouse there to bring it back.")}
          </p>

          <label>{L("창 보이기 / 숨기기 단축키", "Show / hide window hotkey")}</label>
          <HotkeyInput
            mode="global"
            value={config.toggleHotkey}
            onChange={(v) => onChange({ ...config, toggleHotkey: v })}
          />
        </>
      )}

      {tab === "help" && (
        <>
          <label>{L("도움말", "Help")}</label>
          <div className="row wrap">
            <button type="button" className="small" onClick={() => invoke("open_manual").catch((e) => onNotice(String(e)))}>
              {L("📖 사용설명서", "📖 User manual (Korean)")}
            </button>
            <button type="button" className="small" onClick={onCheckUpdate}>
              {L("🔄 새 버전 확인", "🔄 Check for updates")}
            </button>
          </div>

          <label>{L("버튼과 설정 백업", "Back up buttons and settings")}</label>
          <p className="hint">
            {L("저장할 때마다 자동으로 백업돼요 (최근 30개). 다른 PC로 옮길 때는 내보내기 한 파일을 그 PC에서 가져오세요.", "Backed up automatically on every save (last 30). To move to another PC, export here and import there.")}
          </p>
          <div className="row wrap">
            <button type="button" className="small" onClick={exportConfig}>
              {L("내보내기", "Export")}
            </button>
            <button type="button" className="small" onClick={importConfig}>
              {L("가져오기 / 백업에서 복원", "Import / restore from backup")}
            </button>
            <button type="button" className="small ghost" onClick={() => invoke("open_backup_folder")}>
              {L("백업 폴더 열기", "Open backup folder")}
            </button>
          </div>

          <AboutLine />
        </>
      )}
    </div>
  );
}

/** 편집 화면의 '버튼 묶음': 프로그램을 고르면 자주 쓰는 버튼이 담긴 폴더를 만든다 */
export function PresetPicker({ onAddPreset, onApplyAllIcons }: { onAddPreset: (p: AppPreset) => void; onApplyAllIcons: () => Promise<void> }) {
  const [applying, setApplying] = useState(false);
  return (
    <div className="editor">
      <p className="hint">
        {L("고르면 그 프로그램에서 자주 쓰는 명령이 담긴 폴더가 이 화면에 만들어지고, 그 프로그램이 앞에 오면 자동으로 열려요.", "Creates a folder of that program's common commands here; it opens automatically when the program comes to the front.")}
      </p>
      {PRESET_GROUPS.map((g) => (
        <div key={g} className="preset-group">
          <div className="preset-group-name">{pt(g)}</div>
          <div className="chips">
            {APP_PRESETS.filter((p) => p.group === g).map((p) => (
              <button key={p.id} type="button" className="chip preset" onClick={() => onAddPreset(p)}>
                <span className="preset-icon" style={{ background: p.color }}>
                  {p.icon}
                </span>
                {pt(p.name)}
              </button>
            ))}
          </div>
        </div>
      ))}

      <label>{L("아이콘", "Icon")}</label>
      <p className="hint">
        {L("프로그램 실행·폴더 버튼은 프로그램 아이콘을, 웹사이트 버튼은 사이트 아이콘을 넣어요. 직접 넣은 이미지는 그대로 둡니다.", "Program and folder buttons get the program's icon, website buttons get the site's icon. Images you added yourself are kept.")}
      </p>
      <div className="row">
        <button
          type="button"
          className="small"
          disabled={applying}
          onClick={async () => {
            setApplying(true);
            await onApplyAllIcons();
            setApplying(false);
          }}
        >
          {applying ? L("가져오는 중…", "Fetching…") : L("✨ 모든 버튼에 아이콘 넣기", "✨ Add icons to all buttons")}
        </button>
      </div>
    </div>
  );
}

/** 윈도우를 켤 때 자동 실행 (바로 적용된다) */
function AutostartCheck({ onNotice }: { onNotice: (text: string, kind?: "error" | "info") => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    invoke<boolean>("get_autostart").then(setOn).catch(() => {});
  }, []);
  async function toggle(want: boolean) {
    const now = await invoke<boolean>("set_autostart", { on: want }).catch(() => !want);
    setOn(now);
    if (now !== want) onNotice(L("바꾸지 못했어요. Windows 설정 → 앱 → 시작 프로그램에서 QuickDeck을 확인해 주세요", "Couldn't change it. Check QuickDeck in Windows Settings → Apps → Startup"));
  }
  return (
    <label className="check">
      <input type="checkbox" checked={!!on} disabled={on === null} onChange={(e) => toggle(e.target.checked)} />
      {L("윈도우를 켤 때 자동 실행", "Start with Windows")}
    </label>
  );
}


/** 설정 맨 아래: 지금 버전과 만든 사람 */
function AboutLine() {
  const [version, setVersion] = useState("");
  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
  }, []);
  return (
    <div className="about">
      <b>QuickDeck</b> {version && <span className="about-ver">v{version}</span>}
      <div>{L("제작", "Made by")} · Lee EunDeok</div>
    </div>
  );
}
