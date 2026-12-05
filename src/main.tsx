import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Cover from "./Cover";

// 프로젝터 화면 가리기 창이면 까만 화면만 (cover.rs 가 window.__QD_COVER__ 를 넣는다)
const isCover = !!(window as unknown as { __QD_COVER__?: boolean }).__QD_COVER__;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isCover ? <Cover /> : <App />}</React.StrictMode>,
);
