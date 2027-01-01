import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { L, lang, setLang } from "./i18n";
import { formatRemaining } from "./widgets";
import "./Board.css";

/** Rust board::view() */
export type BoardView = { id: string; label: string; lang: string } & (
  | { kind: "timer"; totalMs: number; remainingMs: number; running: boolean; done: boolean }
  | { kind: "pick"; current: number | null; drawn: number[]; left: number; seq: number; over: boolean }
  | { kind: "qr"; svg: string; text: string }
  | { kind: "notice"; text: string }
);

/** QuickDeck 창 아래 막대에 쓸 한 줄 */
export function boardTitle(b: BoardView): string {
  switch (b.kind) {
    case "timer":
      return b.done ? L("⏰ 끝!", "⏰ Done!") : "⏱ " + formatRemaining(b.remainingMs);
    case "pick":
      return b.over ? L("모두 뽑았어요", "All picked") : b.current ? L(`🎲 ${b.current}번`, `🎲 No. ${b.current}`) : "🎲";
    default:
      return b.label || L("큰 화면", "Big screen");
  }
}

/** 단추: [동작, 이름, 으뜸 단추인지] (닫기는 따로) */
export function boardButtons(b: BoardView): [op: string, name: string, main: boolean][] {
  if (b.kind === "timer")
    return [
      ["main", b.running ? L("멈춤", "Pause") : b.done ? L("다시", "Again") : L("시작", "Start"), true],
      ["plus", L("+1분", "+1 min"), false],
    ];
  if (b.kind === "pick") return [["main", b.over ? L("처음부터", "Start over") : L("다음 번호", "Next"), true]];
  return [];
}

const act = (op: string) => invoke("board_action", { op }).catch(() => {});

/** 큰 화면 창. alone = 모니터가 하나라 QuickDeck 을 덮고 있음 → 단추를 늘 보여 준다 */
export default function Board({ alone }: { alone: boolean }) {
  const [view, setView] = useState<BoardView | null>(null);
  const [moved, setMoved] = useState(false);
  const last = useRef("");

  useEffect(() => {
    const load = () =>
      invoke<BoardView | null>("board_state")
        .then((v) => {
          const key = JSON.stringify(v);
          if (!v || key === last.current) return;
          last.current = key;
          if (v.lang !== lang()) setLang(v.lang);
          setView(v);
        })
        .catch(() => {});
    load();
    const t = window.setInterval(load, 150);
    let hide = 0;
    const move = () => {
      setMoved(true);
      window.clearTimeout(hide);
      hide = window.setTimeout(() => setMoved(false), 2500);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") act("close");
      else if (e.key === " " || e.key === "Enter") {
        e.preventDefault(); // 눌러 둔 단추가 한 번 더 눌리지 않게
        act("main");
      }
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("keydown", key);
    return () => {
      window.clearInterval(t);
      window.clearTimeout(hide);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("keydown", key);
    };
  }, []);

  if (!view) return <div className="bd" />;
  const show = alone || moved;
  return (
    <div className={`bd bd-${view.kind} ${tone(view)}`} style={{ cursor: show ? "default" : "none" }}>
      {view.kind === "timer" && <Timer v={view} />}
      {view.kind === "pick" && <Pick v={view} />}
      {view.kind === "qr" && (
        <>
          <div className="bd-qr" dangerouslySetInnerHTML={{ __html: view.svg }} />
          <div className="bd-url">{view.text}</div>
        </>
      )}
      {view.kind === "notice" && <Notice text={view.text} />}
      <div className={"bd-ctl" + (show ? " on" : "")}>
        {boardButtons(view).map(([op, name, main]) => (
          <button key={op} className={main ? "main" : ""} onClick={() => act(op)}>
            {name}
          </button>
        ))}
        {(view.kind === "timer" || view.kind === "pick") && <button onClick={() => act("reset")}>{L("처음부터 다시", "Reset")}</button>}
        <button onClick={() => act("close")}>{L("닫기 (Esc)", "Close (Esc)")}</button>
      </div>
    </div>
  );
}

/** 타이머 바탕색: 1분(짧은 타이머는 10초) 남으면 주황, 10초부터 빨강, 끝나면 깜빡임 */
function tone(v: BoardView): string {
  if (v.kind !== "timer") return "";
  if (v.done) return "done";
  if (v.remainingMs <= 10_000) return "last";
  return v.totalMs > 60_000 && v.remainingMs <= 60_000 ? "soon" : "";
}

function Timer({ v }: { v: Extract<BoardView, { kind: "timer" }> }) {
  const text = v.done ? L("끝!", "Time's up!") : formatRemaining(v.remainingMs);
  return (
    <>
      <div className={"bd-time" + (text.length > 5 ? " long" : "") + (!v.running && !v.done ? " paused" : "")}>{text}</div>
      <div className="bd-bar">
        <i style={{ width: `${Math.min(100, (v.remainingMs / v.totalMs) * 100)}%` }} />
      </div>
      <div className="bd-sub">{!v.running && !v.done ? L("멈춤", "Paused") : "\u00a0"}</div>
    </>
  );
}

/** 새로 뽑으면 숫자가 잠깐 돌다가 멈춘다 */
function Pick({ v }: { v: Extract<BoardView, { kind: "pick" }> }) {
  const [roll, setRoll] = useState<number | null>(null);
  useEffect(() => {
    if (!v.current) return;
    const top = Math.max(...v.drawn, v.left + v.drawn.length);
    const started = Date.now();
    let t = 0;
    const step = () => {
      const gone = Date.now() - started;
      if (gone > 1200) return setRoll(null);
      setRoll(1 + Math.floor(Math.random() * top));
      t = window.setTimeout(step, 50 + gone / 9);
    };
    step();
    return () => window.clearTimeout(t);
  }, [v.seq]);
  const rolling = roll !== null;
  const before = rolling ? v.drawn.slice(0, -1) : v.drawn;
  return (
    <>
      {v.over ? (
        <div className="bd-msg">{L("모두 뽑았어요", "Everyone's been picked")}</div>
      ) : (
        <div key={rolling ? "r" : v.seq} className={"bd-num" + (rolling ? " rolling" : v.current ? " land" : "")}>
          {rolling ? roll : (v.current ?? "?")}
        </div>
      )}
      <div className="bd-drawn">
        {before.slice(-40).map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
      <div className="bd-sub">{rolling ? "\u00a0" : L(`남은 번호 ${v.left}개`, `${v.left} left`)}</div>
    </>
  );
}

/** 글자를 화면에 꽉 차는 가장 큰 크기로 */
function Notice({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [winKey, setWinKey] = useState("");
  useEffect(() => {
    const h = () => setWinKey(`${window.innerWidth}x${window.innerHeight}`);
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    const inner = el?.firstElementChild as HTMLElement | null;
    if (!el || !inner) return;
    const largest = (wrap: boolean) => {
      inner.style.whiteSpace = wrap ? "pre-wrap" : "pre";
      let lo = 12;
      let hi = Math.round(window.innerHeight * 0.4);
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        inner.style.fontSize = mid + "px";
        if (inner.scrollHeight <= el.clientHeight && inner.scrollWidth <= el.clientWidth) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    // 적은 대로의 줄이 훨씬 작아지지 않으면 그대로, 아니면 줄을 바꿔서 크게
    const asIs = largest(false);
    const wrapped = largest(true);
    const keep = asIs >= wrapped * 0.75;
    inner.style.whiteSpace = keep ? "pre" : "pre-wrap";
    inner.style.fontSize = (keep ? asIs : wrapped) + "px";
  }, [text, winKey]);
  return (
    <div className="bd-notice" ref={box}>
      <div>{text}</div>
    </div>
  );
}
