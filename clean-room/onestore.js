// 원스토어 웹게임 SDK 연결 (onestore-web 브랜치 전용)
// 원스토어 앱 밖(일반 브라우저)에서는 아무 일도 하지 않고 게임이 그대로 실행된다.
import { createSDK } from "https://h5sdk.onestore.net/lib/v1.2.0/onestore-h5-sdk.min.js";

const sdk = createSDK();

// 앱이 보내는 일시정지/재개를 게임이 이미 처리하는 화면 숨김 신호로 바꿔 준다.
function setHidden(hidden) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}

const loaded = document.readyState === "complete"
  ? Promise.resolve()
  : new Promise((done) => window.addEventListener("load", done, { once: true }));

try {
  const info = await sdk.initializeAsync();
  if (info && !info.err) {
    sdk.on("pause", () => setHidden(true));
    sdk.on("resume", () => setHidden(false));
    sdk.setLoadingProgress(30);
    loaded.then(async () => {
      sdk.setLoadingProgress(100);
      await sdk.startGameAsync();
    }).catch((e) => console.warn("원스토어 SDK 시작 실패", e?.reason, e?.message));
  }
} catch (e) {
  console.warn("원스토어 SDK 연결 실패", e?.reason, e?.message);
}
