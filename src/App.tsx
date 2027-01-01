import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import AppIcon from "./AppIcon";
import { ButtonEditor, PresetPicker, SettingsEditor } from "./Editor";
import { prettyHotkey } from "./HotkeyInput";
import { firstImage, imageToDataUrl } from "./image";
import { IconPatch, allButtons, canAutoIcon, fetchIcon, iconSource } from "./icons";
import { APP_PRESETS, AppPreset, presetFolder, pt } from "./presets";
import { BoardView, boardButtons, boardTitle } from "./Board";
import {
  Path,
  buttonsAt,
  cloneWithNewIds,
  countDeep,
  folderLabels,
  folderOptions,
  inheritedApps,
  isWithin,
  pathToFolder,
  updateAt,
  updateById,
} from "./tree";
import { ChangeEntry, changesSince } from "./changelog";
import { L, setLang } from "./i18n";
import { getVersion } from "@tauri-apps/api/app";
import { AppFocus, Config, DeckButton, STYLE_THEMES, newButton } from "./types";
import { WIDGET_TYPES, WidgetState, formatDate, widgetFace } from "./widgets";
import "./App.css";

/** 아이콘 아래 이름 줄 + 간격 */
const LABEL_SPACE = 23;
const MIN_ICON = 40;

/** 타일에서 아이콘을 뺀 높이 (이름 + 여백). 테마마다 글자 크기와 여백이 달라 실제로 잰다 */
function labelSpace(grid: HTMLElement): number {
  const label = grid.querySelector<HTMLElement>(".tile-label");
  const tile = label?.closest<HTMLElement>(".tile");
  const icon = tile?.querySelector<HTMLElement>(".app-icon");
  return tile && icon && icon.offsetHeight ? Math.max(LABEL_SPACE, tile.offsetHeight - icon.offsetHeight) : LABEL_SPACE;
}
const MAX_ICON = 120;

export default function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Config | null>(null);
  /** 지금 열려 있는 폴더 경로 (빈 배열 = 처음 화면) */
  const [path, setPath] = useState<Path>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pressedId, setPressedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; kind: "error" | "info" } | null>(null);
  const dragId = useRef<string | null>(null);
  /** 편집 중 복사해 둔 버튼 (다른 폴더에 붙여넣기용) */
  const [copied, setCopied] = useState<DeckButton | null>(null);
  /** 토글 버튼 상태 (버튼 id → 켜짐) */
  const [toggles, setToggles] = useState<Record<string, boolean>>({});
  /** 길게 누르기: 타이머와, 길게 누르기가 실행돼서 이어지는 클릭을 무시해야 하는지 */
  const longTimer = useRef<number>(undefined);
  const longFired = useRef(false);
  useEffect(() => {
    invoke<Record<string, boolean>>("get_toggles").then(setToggles).catch(() => {});
    const un = listen<{ id: string; on: boolean }>("toggle-changed", (e) =>
      setToggles((t) => ({ ...t, [e.payload.id]: e.payload.on })),
    );
    return () => {
      un.then((f) => f());
    };
  }, []);
  /** 새 버전 알림과 내려받는 중 진행률 */
  const [update, setUpdate] = useState<{ version: string; current: string; notes: string; headline: string } | null>(null);
  const [dropOver, setDropOver] = useState(false);
  const [whatsNew, setWhatsNew] = useState<{ version: string; entries: ChangeEntry[] } | null>(null);
  const [updating, setUpdating] = useState<{ got: number; total: number | null } | null>(null);
  // 휴대폰에서 한꺼번에 받은 사진: 클립보드 '모두' / '한 장씩' 상태
  type ClipQueue = { mode: "all" | "one" | "none"; index: number; total: number };
  const [clipQ, setClipQ] = useState<ClipQueue | null>(null);
  function clipStep(step: number) {
    invoke<ClipQueue>("clip_step", { step })
      .then(setClipQ)
      .catch((e) => showToast(String(e)));
  }
  /** 위젯 버튼 값 (CPU·메모리, 타이머)과 시계용 현재 시각 */
  const [widgets, setWidgets] = useState<WidgetState | null>(null);
  const [now, setNow] = useState(() => new Date());
  const toastTimer = useRef<number>(undefined);
  /** 큰 화면에 떠 있는 선생님 도구. 타이머 시간이 흐르므로 떠 있는 동안 다시 읽는다 */
  const [board, setBoard] = useState<BoardView | null>(null);
  const boardOpen = !!board;
  useEffect(() => {
    const un = listen<BoardView | null>("board-changed", (e) => setBoard(e.payload));
    return () => {
      un.then((f) => f());
    };
  }, []);
  useEffect(() => {
    if (!boardOpen) return;
    const t = window.setInterval(() => invoke<BoardView | null>("board_state").then(setBoard).catch(() => {}), 500);
    return () => window.clearInterval(t);
  }, [boardOpen]);
  /** 연결 프로그램 때문에 자동으로 연 폴더 (스마트 프로필) */
  const [autoApp, setAutoApp] = useState<string | null>(null);
  const auto = useRef<{ folderPath: Path; returnPath: Path } | null>(null);
  // 이벤트 핸들러에서 최신 값을 읽기 위한 ref
  const pathRef = useRef<Path>([]);
  const configRef = useRef<Config | null>(null);
  const editingRef = useRef(false);
  pathRef.current = path;
  configRef.current = config;
  editingRef.current = editing;

  /** 앞에 온 프로그램에 맞춰 화면 전환. 편집 중에는 쉰다 (Stream Deck과 같음) */
  const applyFocus = useCallback((ev: AppFocus) => {
    const cfg = configRef.current;
    if (!cfg || editingRef.current) return;
    // 프로그램을 닫아서 뒤에 있던 창(예: 탐색기)이 앞에 온 것이면, 그 창의 폴더로 가지 않고 처음 화면으로
    const target = ev.folderId && !ev.closed ? pathToFolder(cfg.buttons, ev.folderId) : null;
    const now = pathRef.current;

    if (target) {
      if (auto.current && isWithin(now, auto.current.folderPath) && auto.current.folderPath.join("/") === target.join("/")) {
        return; // 이미 그 폴더(또는 하위)에 있음
      }
      const returnPath = auto.current ? auto.current.returnPath : now;
      auto.current = { folderPath: target, returnPath };
      setAutoApp(ev.exe);
      if (!isWithin(now, target)) {
        setPath(target);
        setSelectedId(null);
      }
    } else if (auto.current) {
      // 연결 없는 프로그램으로 갔으면, 사용자가 그 폴더 안에 머물러 있던 경우에만 원래 화면으로
      if (isWithin(now, auto.current.folderPath)) setPath(auto.current.returnPath);
      auto.current = null;
      setAutoApp(null);
    }
  }, []);

  const syncCurrentApp = useCallback(() => {
    invoke<AppFocus>("current_app").then(applyFocus).catch(() => {});
  }, [applyFocus]);

  useEffect(() => {
    const un = listen<AppFocus>("app-focus", (e) => applyFocus(e.payload));
    return () => {
      un.then((f) => f());
    };
  }, [applyFocus]);

  const showToast = useCallback((text: string, kind: "error" | "info" = "error", ms = 4000) => {
    setToast({ text, kind });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const startEdit = useCallback(async (cfg: Config) => {
    await invoke("set_edit_mode", { on: true });
    setDraft(structuredClone(cfg));
    setSelectedId(null);
    setEditing(true);
  }, []);

  useEffect(() => {
    invoke<Config>("get_config")
      .then((cfg) => {
        configRef.current = cfg;
        setConfig(cfg);
        syncCurrentApp();
      })
      .catch((e) => showToast(String(e)));
    // 단축키 등록 실패/자동 변경 같은 시작 알림은 오래 보여준다 (클릭하면 닫힘)
    invoke<string[]>("take_startup_notices").then((notices) => {
      if (notices.length) showToast(notices.join("\n"), "error", 12000);
    });
    const unErr = listen<string>("action-error", (e) => showToast(e.payload));
    return () => {
      unErr.then((f) => f());
    };
  }, [showToast, syncCurrentApp]);

  // 트레이 메뉴의 "버튼 편집" · "설정"
  useEffect(() => {
    const un = listen("open-editor", () => {
      if (config && !editing) startEdit(config);
    });
    const un2 = listen("open-settings", () => {
      if (config && !editing) openSettings();
    });
    return () => {
      un.then((f) => f());
      un2.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, editing, startEdit]);

  // 폴더 전역 단축키 → 그 폴더 열기
  useEffect(() => {
    const un = listen<string>("open-folder", (e) => {
      const tree = (editing && draft ? draft : config)?.buttons ?? [];
      const p = pathToFolder(tree, e.payload);
      if (p) {
        setPath(p);
        setSelectedId(null);
      }
    });
    return () => {
      un.then((f) => f());
    };
  }, [config, draft, editing]);

  const view = editing && draft ? draft : config;
  // 화면 언어: 설정 창에서 바꾸는 즉시 보이게 (편집 중이면 draft 기준)
  setLang(view?.language);
  const current = view ? buttonsAt(view.buttons, path) : null;

  // 위젯 버튼이 하나라도 보이면 1초마다 값 갱신
  const showsWidgets = !!current?.some((b) => WIDGET_TYPES.includes(b.action.type));
  useEffect(() => {
    if (!showsWidgets) return;
    const tick = () => {
      setNow(new Date());
      invoke<WidgetState>("get_widgets").then(setWidgets).catch(() => {});
    };
    tick();
    const h = window.setInterval(tick, 1000);
    return () => window.clearInterval(h);
  }, [showsWidgets]);

  // 업데이트 뒤 처음 켰을 때: 무엇이 바뀌었는지 한 번 보여 준다
  useEffect(() => {
    (async () => {
      const prev = await invoke<string | null>("whats_new").catch(() => null);
      if (!prev) return;
      const version = await getVersion();
      const entries = changesSince(prev, version);
      if (entries.length) setWhatsNew({ version, entries });
    })();
  }, []);

  // 창에 파일을 끌어다 놓으면 휴대폰으로 보낼 목록에 넣는다 (휴대폰 리모컨이 켜져 있을 때)
  useEffect(() => {
    let depth = 0;
    // 편집 중에는 끌어다 놓은 그림이 버튼 이미지가 된다 → 보내기는 하지 않는다
    const hasFiles = (e: DragEvent) =>
      !editingRef.current && !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDropOver(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDropOver(false);
    };
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDropOver(false);
      const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.size > 0 || f.type);
      if (!files.length) {
        showToast(L("폴더는 보낼 수 없어요. 파일을 끌어다 놓아 주세요", "Folders can't be sent. Drop files instead"));
        return;
      }
      const st = await invoke<{ enabled: boolean }>("remote_status").catch(() => null);
      if (!st?.enabled) {
        showToast(L("휴대폰으로 보내려면 먼저 설정에서 '휴대폰 리모컨'을 켜 주세요", "To send to your phone, first turn on 'Phone remote' in Settings"));
        return;
      }
      let ok = 0;
      for (const f of files) {
        if (f.size > 300 * 1024 * 1024) {
          showToast(L(`'${f.name}'은(는) 너무 커요 (한 번에 최대 300MB)`, `'${f.name}' is too large (300 MB max)`));
          continue;
        }
        try {
          const data = new Uint8Array(await f.arrayBuffer());
          await invoke("outbox_drop", data, { headers: { "x-name": encodeURIComponent(f.name) } });
          ok++;
        } catch (err) {
          showToast(String(err));
        }
      }
      if (ok)
        showToast(
          L(
            `📤 ${ok === 1 ? `'${files[0].name}'` : `${ok}개`}를 휴대폰으로 보낼게요 — 휴대폰 리모컨 위쪽 📥에서 받으세요`,
            `📤 ${ok === 1 ? `'${files[0].name}'` : `${ok} files`} ready for your phone — tap 📥 at the top of the phone remote`,
          ),
          "info",
          5000,
        );
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [showToast]);

  // 자동 업데이트 알림
  useEffect(() => {
    const uns = [
      listen<{ version: string; current: string; notes: string; headline: string }>("update-available", (e) => setUpdate(e.payload)),
      listen<{ text: string; kind: "info" | "error" }>("update-status", (e) => showToast(e.payload.text, e.payload.kind, 5000)),
      // 휴대폰 '보내기' 탭에서 파일이 왔을 때
      listen<{ name: string; dir: string; clipKind: string; clipCount: number }>("file-received", (e) => {
        const { name, clipKind, clipCount } = e.payload;
        const clip =
          clipKind === "image"
            ? L("\n클립보드에도 넣었어요 — Ctrl+V로 붙여 넣으세요", "\nAlso copied to the clipboard — paste with Ctrl+V")
            : clipKind === "files"
              ? L(`\n클립보드에 ${clipCount}개 모두 넣었어요 — 한글·메신저에 Ctrl+V (카톡은 아래 '한 장씩')`, `\nAll ${clipCount} copied to the clipboard — paste with Ctrl+V (use 'One by one' below for apps that take one)`)
              : "";
        showToast(L(`📥 '${name}' 받았어요`, `📥 Received '${name}'`) + clip, "info", 5000);
      }),
      listen<string>("outbox-taken", (e) => showToast(L(`📱 휴대폰이 '${e.payload}'를 받았어요`, `📱 Your phone received '${e.payload}'`), "info", 3500)),
      listen<{ got: number; total: number | null }>("update-progress", (e) => setUpdating(e.payload)),
      listen<ClipQueue>("clip-queue", (e) => setClipQ(e.payload.mode === "none" ? null : e.payload)),
    ];
    return () => {
      uns.forEach((u) => u.then((f) => f()));
    };
  }, [showToast]);

  async function installUpdate() {
    setUpdating({ got: 0, total: null });
    try {
      await invoke("install_update"); // 성공하면 설치 후 다시 시작해서 여기로 돌아오지 않음
    } catch (e) {
      setUpdating(null);
      showToast(String(e), "error", 8000);
    }
  }

  // 타이머가 끝나면 알림
  useEffect(() => {
    const un = listen<string>("timer-done", (e) => {
      const b = configRef.current && allButtons(configRef.current.buttons).find((x) => x.id === e.payload);
      showToast(L(`⏰ ${b?.label || "타이머"} 끝났어요!`, `⏰ ${b?.label || "Timer"} is done!`), "info", 8000);
      invoke<WidgetState>("get_widgets").then(setWidgets).catch(() => {});
    });
    return () => {
      un.then((f) => f());
    };
  }, [showToast]);

  // 투명도: 마우스가 창 위에 있는지, 설정에서 슬라이더를 끄는 중인지(미리보기)
  const [hovered, setHovered] = useState(false);
  const [previewOpacity, setPreviewOpacity] = useState<number | null>(null);
  useEffect(() => {
    // 들어올 때는 화면 이벤트로 바로 반응하고, 나갔는지는 PC 가 실제 마우스 위치로 알려 준다
    // (창이 단축키·자동 숨김으로 사라지면 mouseleave 가 오지 않아 선명한 채로 멈추던 문제)
    const root = document.documentElement;
    const enter = () => setHovered(true);
    const leave = () => setHovered(false);
    root.addEventListener("mouseenter", enter);
    root.addEventListener("mouseleave", leave);
    const un = listen<boolean>("mouse-inside", (e) => setHovered(e.payload));
    return () => {
      root.removeEventListener("mouseenter", enter);
      root.removeEventListener("mouseleave", leave);
      un.then((f) => f());
    };
  }, []);

  // 테마: 편집 중에는 고르는 즉시 미리 보이게 draft 기준. 자동이면 Windows 설정이 바뀔 때도 따라간다
  // 애플 테마는 없어졌다: 예전 설정이면 자동으로
  const theme = !view?.theme || view.theme === "apple" ? "auto" : view.theme;
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      const el = document.documentElement;
      if (STYLE_THEMES.includes(theme)) {
        el.dataset.theme = theme;
        delete el.dataset.style;
        return;
      }
      // 자동·밝게·어둡게 = Windows 11 스타일 (자동은 Windows 밝게/어둡게 설정을 따라감)
      const light = theme === "light" || (theme === "auto" && media.matches);
      el.dataset.theme = light ? "light" : "dark";
      el.dataset.style = "fluent";
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  /** 배민 스타일 테마에서는 말투도 재치 있게 바꾼다: t(기본 문구, 배민 문구) */
  // 영어일 때는 en 문구 (재치 있는 말투는 한국어에만)
  const fun = theme === "baemin";
  const t = (plain: string, funny: string, en: string) => L(fun ? funny : plain, en);

  // 폴더가 삭제됐거나 편집 취소로 사라지면 처음 화면으로
  useEffect(() => {
    if (view && current === null) setPath([]);
  }, [view, current]);

  // 아이콘 크기: 창 너비만 보고 키우면 아래가 잘리므로, 모든 줄이 창 높이 안에 들어오는 크기로 맞춘다
  const gridRef = useRef<HTMLElement>(null);
  const [iconSize, setIconSize] = useState(60);

  // 미니 모드: 창을 아주 작게 줄이면 머리줄을 얇게, 이름을 숨겨서 아이콘만 띠처럼 보여 준다
  const [winSize, setWinSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setWinSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const mini = !editing && (winSize.h < 170 || winSize.w < 230);

  // 편집 팝업: 버튼을 누르면 그 버튼 편집
  // 설정(⚙)은 편집과 따로 연다: 안에서는 편집 모드와 같은 준비(창 키우기·단축키 잠시 해제)를 하고, 닫으면 저장한다
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsOnly, setSettingsOnly] = useState(false);
  /** 편집 화면의 '버튼 묶음' 고르기 */
  const [presetsOpen, setPresetsOpen] = useState(false);
  async function openSettings() {
    if (!config || editing) return;
    await startEdit(config);
    setSettingsOnly(true);
    setSettingsOpen(true);
  }
  function closeModal() {
    if (settingsOnly) {
      // 바뀐 게 없으면 '저장했어요' 알림 없이 닫는다
      finishEdit(JSON.stringify(draft) !== JSON.stringify(config));
      return;
    }
    setSelectedId(null);
    setSettingsOpen(false);
    setPresetsOpen(false);
  }
  const tileCount =
    (current ?? view?.buttons ?? []).length + (path.length > 0 ? 1 : 0) + (editing ? 2 : 0) + (editing && copied ? 1 : 0);
  // 미니 모드에서는 창 모양에 맞춰 칸 수를 바꾼다: 가로로 긴 띠면 한두 줄에 모두, 세로로 긴 띠면 한두 칸
  const MINI_CELL = 40;
  const columns = mini
    ? Math.max(1, winSize.w >= winSize.h
        ? Math.ceil(tileCount / Math.max(1, Math.floor((winSize.h - 26) / MINI_CELL)))
        : Math.floor(winSize.w / MINI_CELL))
    : (view?.columns ?? 4);
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const colGap = parseFloat(cs.columnGap) || 0;
      const rowGap = parseFloat(cs.rowGap) || 0;
      const colWidth = (el.clientWidth - padX - colGap * (columns - 1)) / columns;
      const byWidth = colWidth * 0.84;
      let size = byWidth;
      if (!editing) {
        // 편집 중이 아닐 때는 높이도 고려: 아이콘 + 이름(약 19px) 이 모든 줄에 들어가야 함
        const rows = Math.max(1, Math.ceil(tileCount / columns));
        const byHeight = Math.floor((el.clientHeight - padY - rowGap * (rows - 1)) / rows - (mini ? 0 : labelSpace(el)));
        size = Math.min(byWidth, byHeight);
      }
      // 너무 작으면 글자가 안 보이므로 하한을 두고(그땐 스크롤), 너무 커도 어색하므로 상한 (미니 모드는 이름이 없어 더 작게까지)
      setIconSize(Math.round(Math.max(mini ? 22 : MIN_ICON, Math.min(MAX_ICON, editing ? Math.min(size, 64) : size))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tileCount, columns, editing, mini]);

  // 편집 중 단축키 (Ctrl+C 복사, Ctrl+V 붙여넣기, Ctrl+D 복제). 핸들러는 매 렌더마다 최신으로 바꿔 끼운다
  const editKeys = useRef<(e: KeyboardEvent) => void>(undefined);
  const modalOpen = editing && (!!selectedId || settingsOpen || presetsOpen);
  // Esc 는 늘 지금의 closeModal 을 부른다 (설정을 닫을 때 바꾼 내용까지 저장되도록)
  const closeModalRef = useRef(closeModal);
  closeModalRef.current = closeModal;
  useEffect(() => {
    if (!modalOpen) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModalRef.current();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [modalOpen]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => editKeys.current?.(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // ---------- 편집 되돌리기 (Ctrl+Z / 다시 실행 Ctrl+Y) ----------
  const history = useRef<{ past: Config[]; future: Config[]; last: Config | null; lastAt: number; skip: boolean }>({
    past: [],
    future: [],
    last: null,
    lastAt: 0,
    skip: false,
  });
  useEffect(() => {
    const h = history.current;
    if (!editing || !draft) {
      Object.assign(h, { past: [], future: [], last: null, lastAt: 0, skip: false });
      return;
    }
    if (h.skip) {
      h.skip = false;
    } else if (h.last && h.last !== draft) {
      // 글자를 연달아 칠 때는 한 번으로 묶는다
      const now = Date.now();
      if (now - h.lastAt > 700 || !h.past.length) h.past.push(h.last);
      if (h.past.length > 100) h.past.shift();
      h.future = [];
      h.lastAt = now;
    }
    h.last = draft;
  }, [draft, editing]);

  // 뒤가 비치는 모양: 흐린 유리면 Windows 아크릴 효과를 창 뒤에 깐다 (편집 중에는 고르는 즉시 미리 보이게 draft 기준)
  const glassBlur = view?.glass === "blur";
  useEffect(() => {
    invoke("set_window_glass", { blur: glassBlur }).catch(() => {});
  }, [glassBlur]);

  if (!config || !view) return <div className="loading">{L("불러오는 중…", "Loading…")}</div>;

  const buttons = current ?? view.buttons;
  const selected = editing ? buttons.find((b) => b.id === selectedId) ?? null : null;
  const crumbs = folderLabels(view.buttons, path);

  // 실제로 적용할 투명도: 편집 중엔 항상 선명(슬라이더 미리보기만 예외), 평소엔 설정값,
  // '마우스를 올리면 선명하게'가 켜져 있으면 마우스가 올라와 있을 때 100%
  const baseOpacity = Math.min(100, Math.max(20, view.opacity ?? 100)) / 100;
  const appOpacity =
    previewOpacity !== null
      ? previewOpacity / 100
      : editing || (view.clearOnHover && hovered)
        ? 1
        : baseOpacity;

  const fadeAll = view.fadeAll ?? true;

  function undo(redo = false) {
    const h = history.current;
    const from = redo ? h.future : h.past;
    const to = redo ? h.past : h.future;
    const next = from.pop();
    if (!next || !draft) {
      showToast(redo ? L("다시 실행할 게 없어요", "Nothing to redo") : L("더 되돌릴 게 없어요", "Nothing to undo"), "info", 1500);
      return;
    }
    to.push(draft);
    h.skip = true;
    h.lastAt = 0;
    setDraft(next);
    showToast(redo ? L("다시 실행했어요", "Redone") : L("되돌렸어요 (다시 실행: Ctrl+Y)", "Undone (redo: Ctrl+Y)"), "info", 1500);
  }

  editKeys.current = (e) => {
    if (!editing || !e.ctrlKey || e.altKey) return;
    // 글자 입력 칸이나 단축키 녹화 칸에서는 원래 동작 그대로
    const t = e.target as HTMLElement | null;
    if (t?.closest("input, textarea, select, [contenteditable], .keycap-box, .icon-preview")) return;
    const k = e.code;
    if (k === "KeyZ" || k === "KeyY") {
      e.preventDefault();
      undo(k === "KeyY" || e.shiftKey);
      return;
    }
    if (e.shiftKey) return;
    if (k === "KeyC" && selected) copyButton(selected);
    else if (k === "KeyV" && copied) pasteButton();
    else if (k === "KeyD" && selected) duplicateButton(selected);
    else return;
    e.preventDefault();
  };

  function openFolder(id: string) {
    setPath((p) => [...p, id]);
    setSelectedId(null);
  }

  function goTo(depth: number) {
    setPath((p) => p.slice(0, depth));
    setSelectedId(null);
  }

  /** 길게 누르기 시작 (편집 중이 아니고 길게 누르기 동작이 있을 때만) */
  function pressStart(b: DeckButton) {
    longFired.current = false;
    window.clearTimeout(longTimer.current);
    if (editing || (!b.longAction && b.action.type !== "timer")) return;
    longTimer.current = window.setTimeout(async () => {
      longFired.current = true;
      setPressedId(b.id);
      setTimeout(() => setPressedId(null), 250);
      try {
        await invoke("run_button", { id: b.id, long: true });
      } catch (e) {
        showToast(String(e));
      }
    }, 550);
  }
  function pressCancel() {
    window.clearTimeout(longTimer.current);
  }

  async function press(b: DeckButton) {
    if (longFired.current) {
      longFired.current = false; // 길게 누르기가 이미 실행됨
      return;
    }
    if (editing) {
      setSettingsOpen(false);
      setSelectedId(b.id);
      return;
    }
    if (b.action.type === "folder") {
      const { apps, launch } = b.action;
      if (apps.length) {
        // 직접 연 폴더도 "연결 프로그램에서 벗어나면 원래 화면으로" 규칙을 따르게
        auto.current = { folderPath: [...path, b.id], returnPath: path };
        setAutoApp(b.label);
      }
      openFolder(b.id);
      // 연결 프로그램을 앞으로 가져오고, 실행 중이 아니면 실행 (경로가 비면 설치 위치를 자동으로 찾음)
      if (launch || apps.length) {
        invoke<"focused" | "launched" | "starting">("activate_app", { apps, launch })
          .then((r) => {
            if (r === "launched") showToast(t(`${b.label} 실행 중…`, `${b.label} 출동! 🚀`, `Starting ${b.label}…`), "info", 2500);
            if (r === "starting") showToast(L(`${b.label}이(가) 아직 뜨는 중이에요. 잠시만 기다려 주세요`, `${b.label} is still starting. Please wait a moment`), "info", 2500);
          })
          .catch((e) => showToast(String(e), "error", 8000));
      }
      return;
    }
    setPressedId(b.id);
    setTimeout(() => setPressedId(null), 150);
    try {
      await invoke("run_button", { id: b.id });
    } catch (e) {
      showToast(String(e));
    }
  }

  async function finishEdit(save: boolean) {
    if (save && draft) {
      try {
        const warnings = await invoke<string[]>("save_config", { cfg: draft });
        setConfig(draft);
        configRef.current = draft;
        if (warnings.length) showToast(warnings.join("\n"));
        else showToast(t("저장했어요", "저장 완료! 오늘도 한 건 했네요 😎", "Saved"), "info");
      } catch (e) {
        showToast(String(e));
        return;
      }
    }
    // 버튼을 늘렸으면 첫 화면의 모든 줄이 보일 만큼 창을 키운다 (이미 충분하면 그대로)
    let minHeight: number | null = null;
    const grid = gridRef.current;
    if (save && draft && config && grid && draft.buttons.length > config.buttons.length) {
      const cs = getComputedStyle(grid);
      const rows = Math.ceil(draft.buttons.length / Math.max(1, draft.columns));
      const head = document.querySelector<HTMLElement>(".app > header")?.offsetHeight ?? 46;
      minHeight = Math.ceil(
        head + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + rows * (MIN_ICON + labelSpace(grid)) + (rows - 1) * (parseFloat(cs.rowGap) || 0) + 4,
      );
    }
    await invoke("set_edit_mode", { on: false, minHeight });
    setEditing(false);
    setDraft(null);
    setSelectedId(null);
    setSettingsOpen(false);
    setPresetsOpen(false);
    setSettingsOnly(false);
    // 편집하는 동안 쉬었던 자동 전환을 지금 앞에 있는 프로그램 기준으로 다시 맞춘다
    editingRef.current = false;
    auto.current = null;
    setAutoApp(null);
    syncCurrentApp();
  }

  /** '바뀐 점' 창에서: 첫 화면에 선생님 도구 폴더를 만들고 편집 화면으로 */
  async function addTeacherTools() {
    setWhatsNew(null);
    const p = APP_PRESETS.find((x) => x.id === "teacher");
    if (!p || !config || editing) return;
    setPath([]);
    await startEdit(config);
    await addPreset(p, []);
  }

  async function addPreset(p: AppPreset, at: Path = path) {
    // 설치 경로를 찾아서 "폴더를 누르면 실행"에 넣어 둔다
    let launch = "";
    for (const exe of p.apps) {
      const found = await invoke<string | null>("resolve_app_path", { exe }).catch(() => null);
      if (found) {
        launch = found;
        break;
      }
    }
    // 설치된 프로그램의 아이콘을 폴더 이미지로
    const image = launch ? await invoke<string>("get_app_icon", { target: launch }).catch(() => "") : "";
    const folder = presetFolder(p, launch, image);
    setDraft((d) => d && { ...d, buttons: updateAt(d.buttons, at, (list) => [...list, folder]) });
    setPresetsOpen(false);
    setSelectedId(folder.id);
    // 연결 프로그램이 없는 프리셋(유튜브·Windows 기본)은 설치 위치를 찾을 필요가 없다
    const general = p.apps.length === 0;
    const base = general
      ? L(`'${pt(p.name)}' 폴더를 만들었어요.`, `Created the '${pt(p.name)}' folder.`)
      : launch
        ? L(`'${pt(p.name)}' 폴더를 만들었어요. 누르면 ${pt(p.name)}이(가) 실행돼요.`, `Created the '${pt(p.name)}' folder. Pressing it opens ${pt(p.name)}.`)
        : L(
            `'${pt(p.name)}' 폴더를 만들었어요. 설치 위치를 못 찾았으니 '폴더를 누르면 실행할 프로그램'에 경로를 넣어 주세요.`,
            `Created the '${pt(p.name)}' folder. Couldn't find where it's installed, so add its path under 'Program to open when the folder is pressed'.`,
          );
    showToast(p.note ? `${base}\n${pt(p.note)}` : base, general || launch ? "info" : "error", p.note ? 9000 : 5000);
  }

  /** 현재 폴더의 버튼 목록을 바꾼다 */
  function editHere(fn: (list: DeckButton[]) => DeckButton[]) {
    setDraft((d) => d && { ...d, buttons: updateAt(d.buttons, path, fn) });
  }

  function updateButton(b: DeckButton) {
    editHere((list) => list.map((x) => (x.id === b.id ? b : x)));
  }

  /** 비동기 작업(아이콘 가져오기) 뒤에 최신 편집 상태에 일부만 반영. 그새 사용자가 직접 이미지를 넣었으면 건드리지 않음 */
  function patchAutoIcon(id: string, patch: IconPatch) {
    setDraft((d) => d && { ...d, buttons: updateById(d.buttons, id, (b) => (canAutoIcon(b) ? { ...b, ...patch } : b)) });
  }

  /** 모든 버튼(폴더 안 포함)에 프로그램·사이트 아이콘 넣기. 직접 넣은 이미지는 그대로 둔다 */
  async function applyAllIcons() {
    if (!draft) return;
    const targets = allButtons(draft.buttons).filter((b) => canAutoIcon(b) && iconSource(b.action));
    if (!targets.length) {
      showToast(L("아이콘을 넣을 버튼이 없어요 (프로그램 실행·폴더·웹사이트 버튼만, 직접 넣은 이미지는 제외)", "No buttons need icons (only program, folder and website buttons without your own image)"), "info", 4000);
      return;
    }
    showToast(L(`아이콘 가져오는 중… (${targets.length}개)`, `Fetching icons… (${targets.length})`), "info", 30000);
    let ok = 0;
    const queue = [...targets];
    // 사이트 아이콘은 네트워크라 몇 개씩 동시에
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let b = queue.shift(); b; b = queue.shift()) {
          const src = iconSource(b.action);
          if (!src) continue;
          try {
            patchAutoIcon(b.id, await fetchIcon(src));
            ok++;
          } catch {
            /* 실패한 버튼은 그대로 둔다 */
          }
        }
      }),
    );
    const fail = targets.length - ok;
    showToast(
      L(
        `아이콘 ${ok}개를 넣었어요${fail ? ` · ${fail}개는 찾지 못했어요` : ""}. 확인 후 '완료'를 누르면 저장돼요`,
        `Added ${ok} icons${fail ? ` · ${fail} not found` : ""}. Press 'Done' to save them`,
      ),
      "info",
      5000,
    );
  }

  function addButton() {
    const b = newButton();
    editHere((list) => [...list, b]);
    setSelectedId(b.id);
  }

  /** 바로 옆에 복사본 만들기 (폴더면 안의 버튼까지) */
  function duplicateButton(b: DeckButton) {
    const copy = cloneWithNewIds(b);
    copy.label = b.label ? L(`${b.label} 복사본`, `${b.label} copy`) : "";
    editHere((list) => {
      const i = list.findIndex((x) => x.id === b.id);
      const next = [...list];
      next.splice(i + 1, 0, copy);
      return next;
    });
    setSelectedId(copy.id);
  }

  function copyButton(b: DeckButton) {
    setCopied(structuredClone(b));
    showToast(L(`'${b.label}'을(를) 복사했어요. 다른 폴더에서 '붙여넣기' 칸이나 Ctrl+V로 넣으세요`, `Copied '${b.label}'. Paste it in another folder with the 'Paste' tile or Ctrl+V`), "info", 3000);
  }

  function pasteButton() {
    if (!copied) return;
    const b = cloneWithNewIds(copied);
    editHere((list) => [...list, b]);
    setSelectedId(b.id);
  }

  function deleteButton(b: DeckButton) {
    if (b.action.type === "folder" && b.action.buttons.length > 0) {
      const n = countDeep(b.action.buttons);
      if (!window.confirm(L(`'${b.label}' 폴더와 안의 버튼 ${n}개를 모두 삭제할까요?`, `Delete the '${b.label}' folder and the ${n} buttons inside?`))) return;
    }
    editHere((list) => list.filter((x) => x.id !== b.id));
    setSelectedId(null);
  }

  function moveToFolder(b: DeckButton, to: Path) {
    if (to.join("/") === path.join("/")) return;
    setDraft((d) => {
      if (!d) return d;
      const removed = updateAt(d.buttons, path, (list) => list.filter((x) => x.id !== b.id));
      return { ...d, buttons: updateAt(removed, to, (list) => [...list, b]) };
    });
    setSelectedId(null);
    showToast(L(`'${b.label}'을(를) 옮겼어요`, `Moved '${b.label}'`), "info", 2000);
  }

  function reorder(fromId: string, toId: string) {
    if (fromId === toId) return;
    editHere((list) => {
      const next = [...list];
      const from = next.findIndex((x) => x.id === fromId);
      const to = next.findIndex((x) => x.id === toId);
      if (from < 0 || to < 0) return list;
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  }

  return (
    <div
      className={"app" + (editing ? " editing" : "") + (mini ? " mini" : "") + (appOpacity < 1 && !fadeAll ? " see-through" : "")}
      // '버튼·글자도 같이 흐리게'(기본): 창 전체를 흐리게 → 주변에서 잘 안 보이게
      // 끄면 바탕만 비치고 버튼·글자는 또렷하게 (App.css 의 .app::before)
      style={(fadeAll ? { opacity: appOpacity } : { "--bg-alpha": appOpacity }) as React.CSSProperties}
      // '항상 위' 를 껐을 때: QuickDeck 을 누르면 다른 창들 앞으로 나온다 (포커스는 그대로)
      onPointerDownCapture={() => {
        if ((config?.alwaysOnTop ?? true) === false) invoke("raise_window").catch(() => {});
      }}
    >
      {/* iOS 내비게이션 바: 왼쪽 뒤로/취소, 가운데 제목, 오른쪽 편집/완료 */}
      <header className="navbar" data-tauri-drag-region>
        <div className="nav-side left" data-tauri-drag-region>
          {editing ? (
            <button className="nav-btn" onClick={() => finishEdit(false)}>
              {t("취소", "안 할래요", "Cancel")}
            </button>
          ) : (
            path.length > 0 && (
              <button className="nav-back" onClick={() => goTo(path.length - 1)} title={L("상위 폴더로", "Up one folder")}>
                <span className="chev">‹</span>
                {crumbs.length > 1 ? crumbs[crumbs.length - 2] : L("홈", "Home")}
              </button>
            )
          )}
        </div>
        <div className="nav-title" data-tauri-drag-region>
          <span className="nav-title-text" data-tauri-drag-region>
            {path.length > 0 ? crumbs[crumbs.length - 1] : editing ? t("편집", "꾸미는 중", "Edit") : "QuickDeck"}
          </span>
          <span className="nav-subtitle" data-tauri-drag-region>
            {editing ? (
              <span title={L("편집하는 동안은 프로그램별 자동 전환이 멈춰요", "Switching folders by program is paused while editing")}>
                {t("자동 전환 일시정지", "자동 전환은 잠깐 쉬는 중", "Auto-switch paused")}
              </span>
            ) : autoApp ? (
              <span className="auto-pill" title={L(`${autoApp}에 연결된 폴더 — 다른 프로그램으로 가면 돌아가요`, `Folder linked to ${autoApp} — goes back when you switch programs`)}>
                ● {autoApp.replace(/\.exe$/i, "")}
              </span>
            ) : path.length > 1 ? (
              <button className="nav-home" onClick={() => goTo(0)}>
                {L("홈으로", "Home")}
              </button>
            ) : (
              t(prettyHotkey(config.toggleHotkey), `${prettyHotkey(config.toggleHotkey)} 누르면 짠!`, prettyHotkey(config.toggleHotkey))
            )}
          </span>
        </div>
        <div className="nav-side right" data-tauri-drag-region>
          {editing ? (
            <>
              <button className="nav-btn bold" onClick={() => finishEdit(true)}>
                {t("완료", "다 했어요", "Done")}
              </button>
            </>
          ) : (
            <>
              <button className="nav-btn" title={L("버튼 편집", "Edit buttons")} onClick={() => startEdit(config)}>
                {L("편집", "Edit")}
              </button>
              <button
                className="nav-icon gear"
                title={L("설정 (휴대폰 연결, 모양, 창, 도움말·백업)", "Settings (phone, look, window, help & backup)")}
                aria-label={L("설정", "Settings")}
                onClick={openSettings}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M19.14 12.94a7.07 7.07 0 0 0 .06-.94 7.07 7.07 0 0 0-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.5.5 0 0 0-.6.22L2.67 8.84a.5.5 0 0 0 .12.64l2.03 1.58a7.07 7.07 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.49.38 1.03.7 1.62.94l.36 2.54a.5.5 0 0 0 .5.42h3.84a.5.5 0 0 0 .5-.42l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z"
                  />
                </svg>
              </button>
              <button className="nav-icon" title={L("숨기기 (트레이에 남아 있어요)", "Hide (stays in the tray)")} onClick={() => invoke("hide_window")}>
                <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                  <path d="M2 6h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </>
          )}
        </div>
      </header>

      <main
        ref={gridRef}
        className="grid"
        style={
          {
            gridTemplateColumns: `repeat(${columns}, 1fr)`,
            "--icon-size": `${iconSize}px`,
          } as React.CSSProperties
        }
      >
        {path.length > 0 && (
          <button
            className="tile back"
            onClick={() => goTo(path.length - 1)}
            title={editing ? L("상위 폴더로 (버튼을 여기로 끌어 놓으면 상위 폴더로 옮겨져요)", "Up one folder (drop a button here to move it up)") : L("상위 폴더로", "Up one folder")}
            onDragOver={(e) => editing && e.preventDefault()}
            onDrop={() => {
              const b = buttons.find((x) => x.id === dragId.current);
              if (b) moveToFolder(b, path.slice(0, -1));
            }}
          >
            <span className="app-icon glass">
              <span className="glyph chevron">‹</span>
            </span>
            <span className="tile-label">{t("뒤로", "돌아가기", "Back")}</span>
          </button>
        )}
        {buttons.map((b) => {
          const isFolder = b.action.type === "folder";
          return (
            <button
              key={b.id}
              className={
                "tile" +
                (isFolder ? " folder" : "") +
                (pressedId === b.id ? " pressed" : "") +
                (selectedId === b.id ? " selected" : "")
              }
              onClick={() => press(b)}
              onPointerDown={() => pressStart(b)}
              onPointerUp={pressCancel}
              onPointerLeave={pressCancel}
              onContextMenu={(e) => b.longAction && e.preventDefault()}
              onDoubleClick={() => editing && isFolder && openFolder(b.id)}
              title={b.hotkey ? `${b.label} (${prettyHotkey(b.hotkey)})` : b.label}
              draggable={editing}
              onDragStart={() => (dragId.current = b.id)}
              onDragOver={(e) => editing && e.preventDefault()}
              onDrop={(e) => {
                if (!editing) return;
                // 탐색기에서 이미지 파일을 버튼 위에 끌어 놓으면 그 버튼 이미지로
                const file = firstImage(e.dataTransfer);
                if (file) {
                  e.preventDefault();
                  imageToDataUrl(file)
                    .then((image) => updateButton({ ...b, image, imageAuto: false }))
                    .catch((err) => showToast(String(err.message ?? err)));
                  return;
                }
                if (dragId.current) reorder(dragId.current, b.id);
              }}
            >
              <AppIcon b={b} on={!!toggles[b.id]} face={widgetFace(b, now, widgets)} />
              {(b.label || b.action.type === "clock") && (
                <span className="tile-label">
                  {b.action.type === "clock"
                    ? formatDate(now)
                    : toggles[b.id] && b.action.type === "toggle"
                      ? b.action.altLabel || b.label
                      : b.label}
                </span>
              )}
              {editing && (
                <span
                  className="del-badge"
                  role="button"
                  title={L("삭제", "Delete")}
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteButton(b);
                  }}
                >
                  <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
                    <path d="M2 5h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </span>
              )}
            </button>
          );
        })}
        {editing && (
          <button className="tile add" onClick={addButton} title={L("이 화면에 버튼 추가", "Add a button here")}>
            <span className="app-icon dashed">
              <span className="glyph plus">+</span>
            </span>
            <span className="tile-label">{t("추가", "하나 더!", "Add")}</span>
          </button>
        )}
        {editing && (
          <button
            className="tile add"
            onClick={() => {
              setSelectedId(null);
              setPresetsOpen(true);
            }}
            title={L("프로그램을 고르면 자주 쓰는 버튼을 한꺼번에 만들어요", "Pick a program to add its common buttons at once")}
          >
            <span className="app-icon dashed">
              <span className="glyph">🧩</span>
            </span>
            <span className="tile-label">{L("버튼 묶음", "Button set")}</span>
          </button>
        )}
        {editing && copied && (
          <button className="tile add" onClick={pasteButton} title={L(`'${copied.label}' 붙여넣기 (Ctrl+V)`, `Paste '${copied.label}' (Ctrl+V)`)}>
            <span className="app-icon dashed">
              <span className="glyph">📋</span>
            </span>
            <span className="tile-label">{L("붙여넣기", "Paste")}</span>
          </button>
        )}
      </main>

      {editing && (
        <p className="edit-hint">
          {L("버튼을 누르면 편집 창이 열려요 · 끌어서 순서 바꾸기 · 폴더는 더블클릭하면 안으로", "Click a button to edit it · drag to reorder · double-click a folder to open it")}
        </p>
      )}

      {editing && draft && (selected || settingsOpen || presetsOpen) && (
        <div
          className="modal-bg"
          onMouseDown={(e) => {
            // 바깥(어두운 곳)을 누르면 닫는다. 팝업 안에서 끌다가 밖에서 놓은 경우는 제외
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <section className={"modal" + (settingsOpen && !selected ? " steady" : "")} role="dialog" aria-modal="true" aria-label={selected ? L("버튼 편집", "Edit button") : presetsOpen ? L("버튼 묶음 추가", "Add a button set") : L("설정", "Settings")}>
            <header className="modal-head">
              <span className="modal-title">
                {selected ? (
                  <>
                    <span className="modal-kicker">{L("버튼 편집", "Edit button")}</span>
                    {selected.label || L("이름 없는 버튼", "Untitled button")}
                  </>
                ) : presetsOpen ? (
                  L("버튼 묶음 추가", "Add a button set")
                ) : (
                  L("설정", "Settings")
                )}
              </span>
              {settingsOpen && (
                <select
                  className="lang-pick"
                  aria-label="언어 / Language"
                  title="언어 / Language"
                  value={draft.language ?? "auto"}
                  onChange={(e) => setDraft({ ...draft, language: e.target.value as Config["language"] })}
                >
                  <option value="auto">🌐 {L("자동", "Auto")}</option>
                  <option value="ko">🌐 한국어</option>
                  <option value="en">🌐 English</option>
                </select>
              )}
              {settingsOnly && (
                <button type="button" className="modal-close ghost" onClick={() => finishEdit(false)} title={L("바꾼 것을 저장하지 않고 닫기", "Close without saving changes")}>
                  {L("취소", "Cancel")}
                </button>
              )}
              <button type="button" className="modal-close" onClick={closeModal} title={L("닫기 (Esc)", "Close (Esc)")}>
                {L("닫기", "Close")}
              </button>
            </header>
            <div className="modal-body">
          {selected ? (
            <ButtonEditor
              key={selected.id}
              button={selected}
              onChange={updateButton}
              onDelete={() => deleteButton(selected)}
              onDuplicate={() => duplicateButton(selected)}
              onCopy={() => copyButton(selected)}
              onTest={() =>
                invoke("test_action", {
                  action: selected.action,
                  inheritedApps: inheritedApps(draft.buttons, path),
                }).catch((e) => showToast(String(e)))
              }
              onOpenFolder={() => openFolder(selected.id)}
              folders={folderOptions(draft.buttons, selected.id)}
              currentPath={path}
              inherited={inheritedApps(draft.buttons, path)}
              onMove={(to) => moveToFolder(selected, to)}
              onAutoIcon={patchAutoIcon}
              onAutoName={(id, from, name) =>
                setDraft((d) => d && { ...d, buttons: updateById(d.buttons, id, (b) => (b.label === from ? { ...b, label: name } : b)) })
              }
            />
          ) : presetsOpen ? (
            <PresetPicker onAddPreset={addPreset} onApplyAllIcons={applyAllIcons} />
          ) : (
            <SettingsEditor
              config={draft}
              onChange={setDraft}
              onNotice={(t, k) => showToast(t, k ?? "error", 5000)}
              onPreviewOpacity={setPreviewOpacity}
              onCheckUpdate={() => {
                closeModal();
                invoke("check_updates").catch((e) => showToast(String(e)));
              }}
            />
          )}
            </div>
          </section>
        </div>
      )}

      {board && !editing && (
        <div className="clip-pill board-pill" role="group" aria-label={L("큰 화면", "Big screen")}>
          <span className="grow">{boardTitle(board)}</span>
          {boardButtons(board).map(([op, name, main]) => (
            <button key={op} className={"small " + (main ? "primary" : "ghost")} onClick={() => invoke("board_action", { op }).catch((e) => showToast(String(e)))}>
              {name}
            </button>
          ))}
          <button className="small ghost" onClick={() => invoke("board_action", { op: "close" })} title={L("큰 화면 닫기", "Close the big screen")}>
            ✕
          </button>
        </div>
      )}

      {clipQ && clipQ.total > 1 && !editing && !update && !board && (
        <div className="clip-pill" role="group" aria-label={L("받은 사진 붙여 넣기", "Paste received photos")}>
          <span className="grow">
            📋{" "}
            {clipQ.mode === "all" ? (
              <>
                {L(<>받은 사진 <b>{clipQ.total}장 모두</b> 클립보드에</>, <>All <b>{clipQ.total} photos</b> on the clipboard</>)}
              </>
            ) : (
              <>
                {L("한 장씩", "One by one")} <b>{clipQ.index}</b>/{clipQ.total}
              </>
            )}
          </span>
          <button className="small ghost" disabled={clipQ.mode === "all" || clipQ.index <= 1} onClick={() => clipStep(-1)} title={L("이전 사진", "Previous photo")}>
            ◀
          </button>
          <button
            className="small primary"
            disabled={clipQ.mode === "one" && clipQ.index >= clipQ.total}
            onClick={() => clipStep(1)}
            title={L("카카오톡처럼 한 장씩만 붙는 곳에: 다음 사진을 클립보드에", "For apps that take one photo at a time: put the next photo on the clipboard")}
          >
            {clipQ.mode === "all" ? L("한 장씩", "One by one") : L("다음 ▶", "Next ▶")}
          </button>
          {clipQ.mode === "one" && (
            <button className="small ghost" onClick={() => clipStep(0)} title={L("다시 모든 사진을 클립보드에", "Put all photos on the clipboard again")}>
              {L("모두", "All")}
            </button>
          )}
          <button className="small ghost" onClick={() => setClipQ(null)} title={L("닫기 (클립보드는 그대로)", "Close (clipboard stays as is)")}>
            ✕
          </button>
        </div>
      )}

      {update && !editing && (
        <div className="update-bar">
          {updating ? (
            <>
              <span className="grow">
                {L("내려받는 중…", "Downloading…")}{" "}
                {updating.total ? `${Math.round((updating.got / updating.total) * 100)}%` : `${(updating.got / 1048576).toFixed(1)}MB`}
              </span>
            </>
          ) : (
            <>
              <span className="grow" title={update.notes || undefined}>
                🎉 {L("새 버전", "New version")} <b>v{update.version}</b>
                {update.headline && <small className="update-what">{update.headline}</small>}
              </span>
              <button className="update-go" onClick={installUpdate}>
                {L("지금 업데이트", "Update now")}
              </button>
              <button
                className="update-x"
                onClick={() => {
                  invoke("snooze_update", { version: update.version }).catch(() => {});
                  setUpdate(null);
                }}
                title={L("나중에 (하루 동안 다시 묻지 않아요)", "Later (won't ask again for a day)")}
              >
                ✕
              </button>
            </>
          )}
        </div>
      )}

      {dropOver && (
        <div className="drop-send">
          <div>
            {L("📤 놓으면 휴대폰으로 보내요", "📤 Drop to send to your phone")}
            <small>{L("휴대폰 리모컨 위쪽 📥에서 받아요", "Pick it up from 📥 at the top of the phone remote")}</small>
          </div>
        </div>
      )}

      {whatsNew && (
        <div
          className="modal-bg"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setWhatsNew(null);
          }}
        >
          <section className="modal whatsnew" role="dialog" aria-modal="true" aria-label={L("새로 바뀐 점", "What's new")}>
            <header className="modal-head">
              <span className="modal-title">
                <span className="modal-kicker">{L("업데이트 완료", "Update complete")}</span>
                {L(`🎉 v${whatsNew.version}에서 바뀐 점`, `🎉 What's new in v${whatsNew.version}`)}
              </span>
            </header>
            <div className="modal-body whatsnew-body">
              {whatsNew.entries.map((e) => (
                <div key={e.version} className="whatsnew-ver">
                  <div className="whatsnew-tag">v{e.version}</div>
                  <ul>
                    {L(e.items, e.en ?? e.items).map((it, i) => (
                      <li key={i}>{it}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <footer className="whatsnew-foot">
              {whatsNew.entries.some((e) => e.version === "0.9.31") && !allButtons(config.buttons).some((b) => b.action.type === "pick") && (
                <button type="button" className="small" onClick={addTeacherTools}>
                  {L("🍎 선생님 도구 추가하기", "🍎 Add teacher tools")}
                </button>
              )}
              <button type="button" className="update-go" autoFocus onClick={() => setWhatsNew(null)}>
                {L("확인", "OK")}
              </button>
            </footer>
          </section>
        </div>
      )}

      {toast && (
        <div className={"toast " + toast.kind} onClick={() => setToast(null)} title={L("클릭해서 닫기", "Click to close")}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
