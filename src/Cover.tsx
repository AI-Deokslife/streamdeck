import { L } from "./i18n";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

/** 프로젝터 화면 가리기 창: 까만 화면. 마우스를 움직이면 잠깐 안내가 보이고, 누르면 다시 보인다 */
export default function Cover() {
  const [hint, setHint] = useState(false);
  useEffect(() => {
    document.documentElement.style.background = "#000";
    document.body.style.background = "#000";
    document.body.style.margin = "0";
    let t = 0;
    const move = () => {
      setHint(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => setHint(false), 2000);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") invoke("set_cover", { on: false });
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <div
      onClick={() => invoke("set_cover", { on: false })}
      style={{
        position: "fixed",
        inset: 0,
        background: "#000",
        cursor: hint ? "pointer" : "none",
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
      }}
    >
      <span
        style={{
          marginBottom: 40,
          padding: "8px 16px",
          borderRadius: 99,
          color: "rgba(255,255,255,0.75)",
          background: "rgba(255,255,255,0.08)",
          font: "14px 'Segoe UI', 'Malgun Gothic', sans-serif",
          opacity: hint ? 1 : 0,
          transition: "opacity 0.3s",
          userSelect: "none",
        }}
      >
        {L("화면을 가렸어요 · 누르면 다시 보여요", "Screen blanked · click to show it again")}
      </span>
    </div>
  );
}
