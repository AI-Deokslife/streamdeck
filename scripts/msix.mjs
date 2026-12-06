// 마이크로소프트 스토어에 올릴 MSIX 패키지 만들기
//   npm run msix          → store/identity.json 의 값으로 (스토어 업로드용)
//   npm run msix -- --test → 임시 값으로 (패키지가 잘 만들어지는지만 확인)
// 결과: src-tauri/target/msix/QuickDeck_<버전>_x64.msix  (서명은 스토어가 한다)
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const test = process.argv.includes("--test");
const skipBuild = process.argv.includes("--no-build");

const conf = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8"));
// MSIX 버전은 네 자리, 스토어는 마지막 자리가 0 이어야 한다
const version = `${conf.version}.0`;

let id = JSON.parse(readFileSync(join(root, "store", "identity.json"), "utf8"));
if (test) {
  id = { name: "QuickDeck.Test", publisher: "CN=QuickDeck Test", publisherDisplayName: "QuickDeck Test" };
} else if (!id.publisher?.startsWith("CN=") || id.name.includes("여기에")) {
  console.error("store/identity.json 에 Partner Center 의 '제품 ID' 값 세 개를 먼저 넣어 주세요. (확인만 하려면 --test)");
  process.exit(1);
}

// makeappx.exe 찾기 (Windows SDK)
function findMakeAppx() {
  const base = "C:\\Program Files (x86)\\Windows Kits\\10\\bin";
  const vers = existsSync(base) ? readdirSync(base).filter((d) => /^10\./.test(d)).sort().reverse() : [];
  for (const v of vers) {
    const p = join(base, v, "x64", "makeappx.exe");
    if (existsSync(p)) return p;
  }
  throw new Error("makeappx.exe 를 찾지 못했어요. Windows SDK 를 설치해 주세요.");
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

if (!skipBuild) {
  console.log("▶ QuickDeck 빌드 (설치 파일 없이 프로그램만)…");
  execFileSync("npx", ["tauri", "build", "--no-bundle"], { cwd: root, stdio: "inherit", shell: true });
}

const out = join(root, "src-tauri", "target", "msix");
const layout = join(out, "layout");
rmSync(layout, { recursive: true, force: true });
mkdirSync(join(layout, "Assets"), { recursive: true });

copyFileSync(join(root, "src-tauri", "target", "release", "quickdeck.exe"), join(layout, "QuickDeck.exe"));
const icons = join(root, "src-tauri", "icons");
for (const f of ["StoreLogo.png", "Square44x44Logo.png", "Square71x71Logo.png", "Square150x150Logo.png"]) {
  copyFileSync(join(icons, f), join(layout, "Assets", f));
}

const manifest = readFileSync(join(root, "store", "AppxManifest.xml"), "utf8")
  .replace("{{NAME}}", esc(id.name))
  .replace("{{PUBLISHER}}", esc(id.publisher))
  .replace("{{PUBLISHER_DISPLAY_NAME}}", esc(id.publisherDisplayName))
  .replace("{{VERSION}}", version);
writeFileSync(join(layout, "AppxManifest.xml"), manifest);

const msix = join(out, `QuickDeck_${version}_x64${test ? "_test" : ""}.msix`);
console.log("▶ MSIX 묶기…");
execFileSync(findMakeAppx(), ["pack", "/o", "/d", layout, "/p", msix], { stdio: "inherit" });
console.log(`\n✓ ${msix}\n  Partner Center → 앱 → 제출 → 패키지 에 이 파일을 올리세요.`);
