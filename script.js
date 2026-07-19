const screens = document.querySelectorAll(".screen");
const toast = document.getElementById("toast");
const phoneEl = document.getElementById("phoneEl");
const phoneScreen = document.getElementById("phoneScreen");
const controlCenter = document.getElementById("controlCenter");
const scrim = document.getElementById("scrim");
const flashOverlay = document.getElementById("flashOverlay");

let currentScreen = "lock";
let screenBeforeCamera = "home";

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/* Screens can register enter/leave hooks (camera start/stop, game loops, etc.) */
const screenHooks = {};
function onScreenEnter(name, fn) { (screenHooks[name] ||= {}).enter = fn; }
function onScreenLeave(name, fn) { (screenHooks[name] ||= {}).leave = fn; }

function showScreen(name) {
  if (name === currentScreen) return;
  screenHooks[currentScreen]?.leave?.();
  screens.forEach((s) => (s.hidden = s.dataset.screen !== name));
  currentScreen = name;
  screenHooks[name]?.enter?.();
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove("show"), 1800);
}

function vibrate(ms) {
  navigator.vibrate?.(ms);
}

const dripSound = document.getElementById("dripSound");
function playDrip() {
  if (!dripSound) return;
  dripSound.currentTime = 0;
  dripSound.play().catch(() => {});
}

/* Capture phase so this fires on every tap inside the phone, even when a
   handler further down calls stopPropagation (games, chat send, etc.) */
phoneScreen.addEventListener("click", playDrip, true);

/* ===== Basic navigation ===== */
document.querySelector('[data-action="unlock"]').addEventListener("click", () => showScreen("home"));
document.querySelector(".lock-screen").addEventListener("click", () => showScreen("home"));

document.querySelectorAll("[data-open]").forEach((el) => {
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    closeControlCenter();
    vibrate(8);
    showScreen(el.dataset.open);
  });
});

document.querySelectorAll('[data-action="home"]').forEach((el) => {
  el.addEventListener("click", () => showScreen("home"));
});

document.querySelectorAll("[data-back]").forEach((el) => {
  el.addEventListener("click", () => showScreen(el.dataset.back));
});

document.querySelectorAll("[data-toast]:not(.cc-toggle):not(.cc-shortcut)").forEach((el) => {
  el.addEventListener("click", () => {
    vibrate(10);
    showToast(el.dataset.toast);
  });
});

const walletAddress = document.getElementById("walletAddress");
const copyHint = document.getElementById("copyHint");
if (walletAddress) {
  walletAddress.addEventListener("click", () => {
    navigator.clipboard?.writeText("0xAPP1E00000H00D42").catch(() => {});
    vibrate(10);
    showToast("Address copied!");
    walletAddress.classList.add("copied");
    if (copyHint) copyHint.textContent = "Copied ✓";
    copyHint?.classList.add("copied");
    clearTimeout(walletAddress._t);
    walletAddress._t = setTimeout(() => {
      walletAddress.classList.remove("copied");
      copyHint?.classList.remove("copied");
      if (copyHint) copyHint.textContent = "tap to copy";
    }, 1600);
  });
}

/* Swap: flip icon spins, the two sides swap places with a little pop */
const swapDivider = document.querySelector('[data-action="flip"]');
const swapBoxes = document.querySelectorAll(".swap-box");
if (swapDivider && swapBoxes.length === 2) {
  swapDivider.addEventListener("click", () => {
    vibrate(10);
    swapDivider.classList.toggle("flipped");
    const [a, b] = swapBoxes;
    const aRow = a.querySelector(".swap-row span:first-child");
    const bRow = b.querySelector(".swap-row span:first-child");
    const aToken = a.querySelector(".swap-token");
    const bToken = b.querySelector(".swap-token");
    const aInput = a.querySelector(".swap-input");
    const bInput = b.querySelector(".swap-input");
    [aRow.textContent, bRow.textContent] = [bRow.textContent, aRow.textContent];
    [aToken.innerHTML, bToken.innerHTML] = [bToken.innerHTML, aToken.innerHTML];
    [aInput.value, bInput.value] = [bInput.value, aInput.value];
    [aInput.readOnly, bInput.readOnly] = [bInput.readOnly, aInput.readOnly];
    swapBoxes.forEach((box) => {
      box.classList.remove("pop");
      void box.offsetWidth;
      box.classList.add("pop");
    });
    showToast("Swap direction reversed.");
  });
}

/* ===== Real-time Ethereum (ETH) price, live from CoinGecko — drives the
   home widget AND the Memecoin app screen (same real price everywhere). */
const ethPriceEls = document.querySelectorAll(".js-eth-price");
const ethChangeEls = document.querySelectorAll(".js-eth-change");
const ethChartLines = document.querySelectorAll(".js-eth-chart");
let ethHistory = [];
let lastEthPrice = null;

function renderEthWidget(price, changePct, up) {
  lastEthPrice = price;
  const text = "$" + price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  ethPriceEls.forEach((el) => {
    el.textContent = text;
    el.classList.remove("flash-up", "flash-down");
    void el.offsetWidth;
    el.classList.add(up ? "flash-up" : "flash-down");
  });

  const pct = Number.isFinite(changePct) ? changePct : 0;
  ethChangeEls.forEach((el) => {
    el.textContent = (pct >= 0 ? "▲ " : "▼ ") + Math.abs(pct).toFixed(2) + "% (24h)";
    el.classList.toggle("up", pct >= 0);
    el.classList.toggle("down", pct < 0);
  });

  if (ethHistory.length > 1) {
    const min = Math.min(...ethHistory);
    const max = Math.max(...ethHistory);
    const span = max - min || 1;
    ethChartLines.forEach((line) => {
      const vb = line.closest("svg")?.viewBox?.baseVal;
      const w = vb?.width || 200;
      const h = vb?.height || 50;
      const pts = ethHistory
        .map((v, i) => `${(i / (ethHistory.length - 1)) * w},${h - 2 - ((v - min) / span) * (h - 8)}`)
        .join(" ");
      line.setAttribute("points", pts);
    });
  }
}

async function seedEthHistory() {
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/coins/ethereum/market_chart?vs_currency=usd&days=1");
    const data = await res.json();
    const prices = (data.prices || []).map((p) => p[1]);
    const step = Math.max(1, Math.floor(prices.length / 14));
    ethHistory = prices.filter((_, i) => i % step === 0).slice(-14);
  } catch (err) {
    /* API unreachable — live polling below will still seed the chart */
  }
}

async function pollEthPrice() {
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd&include_24hr_change=true");
    const data = await res.json();
    const price = data?.ethereum?.usd;
    if (!Number.isFinite(price)) throw new Error("no price");
    const changePct = data.ethereum.usd_24h_change;
    const prevPrice = ethHistory[ethHistory.length - 1];
    const up = prevPrice === undefined ? changePct >= 0 : price >= prevPrice;
    ethHistory.push(price);
    if (ethHistory.length > 14) ethHistory.shift();
    renderEthWidget(price, changePct, up);
  } catch (err) {
    ethPriceEls.forEach((el) => {
      if (el.textContent === "loading…" || el.textContent === "unavailable") el.textContent = "unavailable";
    });
  }
}

seedEthHistory().then(pollEthPrice);
setInterval(pollEthPrice, 30000);

/* ===== Coin / reward particle effects ===== */
function spawnCoins(x, y) {
  for (let i = 0; i < 7; i++) {
    const el = document.createElement("span");
    el.className = "coin-particle";
    el.textContent = "🪙";
    el.style.left = x + "px";
    el.style.top = y + "px";
    el.style.setProperty("--dx", Math.random() * 90 - 45 + "px");
    el.style.animationDelay = Math.random() * 0.15 + "s";
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1150);
  }
}

function spawnReward(x, y, text) {
  const el = document.createElement("span");
  el.className = "reward-float";
  el.textContent = text;
  el.style.left = x + "px";
  el.style.top = y + "px";
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1150);
}

const meeBuyBtn = document.getElementById("meeBuyBtn");
if (meeBuyBtn) {
  meeBuyBtn.addEventListener("click", () => {
    const r = meeBuyBtn.getBoundingClientRect();
    spawnCoins(r.left + r.width / 2, r.top);
    vibrate([10, 30, 10]);
  });
}

const stakeBtn = document.getElementById("stakeBtn");
if (stakeBtn) {
  stakeBtn.addEventListener("click", () => {
    const r = stakeBtn.getBoundingClientRect();
    spawnReward(r.left + r.width / 2 - 30, r.top, "+140 MEME 🌱");
    stakeBtn.classList.remove("stake-btn-pulse");
    void stakeBtn.offsetWidth;
    stakeBtn.classList.add("stake-btn-pulse");
    vibrate([10, 30, 10]);
  });
}

/* Staking APY ring fills in every time the screen is opened */
const stakeRing = document.getElementById("stakeRing");
onScreenEnter("staking", () => {
  if (!stakeRing) return;
  const circumference = 2 * Math.PI * 38;
  const apy = 0.184;
  stakeRing.style.strokeDasharray = String(circumference);
  stakeRing.style.strokeDashoffset = String(circumference);
  void stakeRing.getBoundingClientRect();
  stakeRing.style.strokeDashoffset = String(circumference * (1 - apy));
});

/* ===== Wallet: balance counts up each time you open the app ===== */
const walletBalanceEl = document.getElementById("walletBalanceEl");
function countUp(el, target, { duration = 900, suffix = "" } = {}) {
  const start = performance.now();
  function frame(now) {
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(target * eased).toLocaleString("en-US") + suffix;
    if (p < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
onScreenEnter("wallet", () => {
  if (walletBalanceEl) countUp(walletBalanceEl, 128450, { suffix: " MEME" });
});

/* ===== Clock ===== */
function updateClock() {
  const now = new Date();
  const time = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  document.querySelectorAll(".js-time, .js-time-big").forEach((el) => (el.textContent = time));
  const date = now.toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long" });
  document.querySelectorAll(".js-date").forEach((el) => (el.textContent = date.charAt(0).toUpperCase() + date.slice(1)));
}
updateClock();
setInterval(updateClock, 1000 * 30);

const blockEl = document.querySelector(".js-block");
if (blockEl) {
  let block = 8204115;
  setInterval(() => {
    block += Math.floor(Math.random() * 3) + 1;
    blockEl.textContent = "#" + block.toLocaleString("en-US");
    blockEl.classList.remove("block-pulse");
    void blockEl.offsetWidth;
    blockEl.classList.add("block-pulse");
    const pulseDot = document.querySelector(".chain-pulse");
    if (pulseDot) {
      pulseDot.style.transform = "scale(1.4)";
      setTimeout(() => (pulseDot.style.transform = "scale(1)"), 180);
    }
  }, 2500);
}

/* ===== Control Center (swipe down from top) ===== */
function openControlCenter() {
  controlCenter.classList.add("open");
  scrim.classList.add("open");
}
function closeControlCenter() {
  controlCenter.classList.remove("open");
  scrim.classList.remove("open");
}
scrim.addEventListener("click", closeControlCenter);

document.querySelectorAll(".cc-toggle").forEach((btn) => {
  btn.addEventListener("click", () => {
    vibrate(12);
    btn.classList.toggle("active");
    const isOn = btn.classList.contains("active");
    if (btn.dataset.toggle === "flash") {
      flashOverlay.classList.toggle("torch-on", isOn);
      showToast(isOn ? "Flashlight turned on" : "Flashlight turned off");
    } else if (btn.dataset.toggle === "airplane") {
      document.querySelectorAll(".status-icons").forEach((s) => s.classList.toggle("airplane", isOn));
      showToast(isOn ? "Airplane mode turned on ✈️" : "Airplane mode turned off");
    } else {
      showToast((isOn ? "Turned on: " : "Turned off: ") + btn.querySelector("span:last-child").textContent);
    }
  });
});

const brightnessRange = document.getElementById("brightnessRange");
brightnessRange.addEventListener("input", () => {
  phoneScreen.style.filter = `brightness(${brightnessRange.value}%)`;
});

/* Swipe down from top edge opens Control Center, from anywhere in the phone */
let gesture = null;
const EDGE = 34;

phoneScreen.addEventListener("pointerdown", (e) => {
  const rect = phoneScreen.getBoundingClientRect();
  const y = e.clientY - rect.top;
  const x = e.clientX - rect.left;
  if (controlCenter.classList.contains("open")) {
    gesture = { type: "cc-close", startY: e.clientY };
  } else if (y < EDGE) {
    gesture = { type: "cc-open", startY: e.clientY, startX: e.clientX };
  } else if (y > rect.height - 26 && currentScreen !== "lock" && currentScreen !== "home" && currentScreen !== "camera") {
    gesture = { type: "go-home", startY: e.clientY };
  } else if (currentScreen === "lock") {
    gesture = { type: "unlock", startY: e.clientY };
  }
});

phoneScreen.addEventListener("pointermove", (e) => {
  if (!gesture) return;
  const dy = e.clientY - gesture.startY;
  if (gesture.type === "cc-open" && dy > 26) {
    openControlCenter();
    gesture = null;
  } else if (gesture.type === "cc-close" && dy < -20) {
    closeControlCenter();
    gesture = null;
  } else if (gesture.type === "go-home" && dy < -30) {
    showScreen("home");
    gesture = null;
  } else if (gesture.type === "unlock" && dy < -50) {
    showScreen("home");
    gesture = null;
  }
});

window.addEventListener("pointerup", () => (gesture = null));

/* Reliable click fallbacks (mouse users / precision issues) */
document.getElementById("dynamicIsland").addEventListener("click", (e) => {
  e.stopPropagation();
  controlCenter.classList.contains("open") ? closeControlCenter() : openControlCenter();
});

/* ===== Phone / Calls ===== */
const CONTACTS = [
  { name: "Launch", img: "assets/contacts/launch.png" },
  { name: "CASHCAT", img: "assets/contacts/cashcat.png" },
  { name: "VISTA", img: "assets/contacts/vista.png" },
  { name: "FOX", img: "assets/contacts/fox.png" },
  { name: "WALLET", img: "assets/contacts/wallet.png" },
  { name: "PONS", img: "assets/contacts/pons.png" },
  { name: "SAFEMOONPONS", img: "assets/contacts/safemoonpons.png" },
  { name: "NINEHOOD", img: "assets/contacts/ninehood.png" },
  { name: "ETH", img: "assets/contacts/eth.png" },
];

const phoneContactList = document.getElementById("phoneContactList");
const callAvatar = document.getElementById("callAvatar");
const callName = document.getElementById("callName");
const callStatus = document.getElementById("callStatus");
const hangupBtn = document.getElementById("hangupBtn");
let callRingTimer = null;
let callTimer = null;
let callSeconds = 0;

function formatCallTime(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function startCall(contact) {
  callAvatar.src = contact.img;
  callName.textContent = contact.name;
  callStatus.textContent = "Calling…";
  callStatus.classList.remove("connected");
  callSeconds = 0;
  clearTimeout(callRingTimer);
  clearInterval(callTimer);
  vibrate([10, 30, 10]);
  showScreen("calling");
  callRingTimer = setTimeout(() => {
    if (currentScreen !== "calling") return;
    callStatus.textContent = "Connected";
    callStatus.classList.add("connected");
    callTimer = setInterval(() => {
      callSeconds++;
      callStatus.textContent = formatCallTime(callSeconds);
    }, 1000);
  }, 2600);
}

if (phoneContactList) {
  CONTACTS.forEach((contact) => {
    const btn = document.createElement("button");
    btn.className = "contact-row";
    btn.innerHTML = `<img src="${contact.img}" alt="" class="contact-avatar" /><span>${contact.name}</span><svg class="glyph call-glyph" viewBox="0 0 24 24" fill="currentColor"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24 11.36 11.36 0 0 0 3.57.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1 11.36 11.36 0 0 0 .57 3.57 1 1 0 0 1-.25 1.01z"/></svg>`;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      startCall(contact);
    });
    phoneContactList.appendChild(btn);
  });
}

if (hangupBtn) {
  hangupBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    vibrate(15);
    clearTimeout(callRingTimer);
    clearInterval(callTimer);
    showScreen("phone");
  });
}

onScreenLeave("calling", () => {
  clearTimeout(callRingTimer);
  clearInterval(callTimer);
});

/* ===== Camera (open on rotate, or via app icon) ===== */
const cameraVideo = document.getElementById("cameraVideo");
const cameraFallback = document.getElementById("cameraFallback");
const cameraShot = document.getElementById("cameraShot");
const cameraCanvas = document.getElementById("cameraCanvas");
let cameraStream = null;
let facingMode = "user";

async function startCamera() {
  cameraShot.hidden = true;
  cameraVideo.hidden = false;
  cameraFallback.hidden = true;
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode },
      audio: false,
    });
    cameraVideo.srcObject = cameraStream;
  } catch (err) {
    cameraVideo.hidden = true;
    cameraFallback.hidden = false;
  }
}

function stopCamera() {
  cameraStream?.getTracks().forEach((t) => t.stop());
  cameraStream = null;
}

onScreenEnter("camera", startCamera);
onScreenLeave("camera", stopCamera);

document.getElementById("closeCamera").addEventListener("click", () => {
  showScreen(screenBeforeCamera === "camera" ? "home" : screenBeforeCamera);
});

document.getElementById("flipCamera").addEventListener("click", async () => {
  facingMode = facingMode === "user" ? "environment" : "user";
  stopCamera();
  await startCamera();
  showToast("Camera switched 🔄");
});

document.getElementById("shutterBtn").addEventListener("click", () => {
  vibrate(15);
  flashOverlay.classList.remove("flashing");
  void flashOverlay.offsetWidth;
  flashOverlay.classList.add("flashing");

  if (cameraVideo.videoWidth) {
    cameraCanvas.width = cameraVideo.videoWidth;
    cameraCanvas.height = cameraVideo.videoHeight;
    const ctx = cameraCanvas.getContext("2d");
    ctx.translate(cameraCanvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(cameraVideo, 0, 0);
    cameraShot.src = cameraCanvas.toDataURL("image/png");
    cameraShot.hidden = false;
    setTimeout(() => (cameraShot.hidden = true), 1200);
  }
  showToast("Photo captured — Applehood style 🍏");
});

/* Real device rotation */
const landscapeQuery = window.matchMedia("(orientation: landscape)");
function handleOrientation(e) {
  if (window.innerWidth > 900) return; // ignore desktop wide windows
  if (e.matches) {
    if (currentScreen !== "camera") {
      screenBeforeCamera = currentScreen;
      showScreen("camera");
    }
  } else if (currentScreen === "camera") {
    showScreen(screenBeforeCamera);
  }
}
landscapeQuery.addEventListener("change", handleOrientation);

/* Grab either physical edge of the phone and drag to turn it over in real
   3D, like actually picking it up and flipping it around. Drag past the
   halfway point and it settles on the back (green RobinPhone logo); drag
   back and it settles on the front again. */
const phoneEdges = [document.getElementById("edgeLeft"), document.getElementById("edgeRight")];
let drag = null;
let phoneRotY = 0;
let phoneRotX = 0;
let phoneFlipped = false;

phoneEdges.forEach((edge) => {
  edge.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    edge.setPointerCapture(e.pointerId);
    phoneEl.classList.add("dragging");
    edge.classList.add("grabbing");
    drag = { x: e.clientX, y: e.clientY, edge, startRotY: phoneRotY };
  });

  edge.addEventListener("pointermove", (e) => {
    if (!drag || drag.edge !== edge) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    phoneRotY = clamp(drag.startRotY + dx / 2.2, -195, 195);
    phoneRotX = clamp(-dy / 3.5, -18, 18);
    phoneEl.style.transform = `rotateX(${phoneRotX}deg) rotateY(${phoneRotY}deg)`;
  });

  function endDrag(e) {
    if (!drag || drag.edge !== edge) return;
    drag = null;
    phoneEl.classList.remove("dragging");
    edge.classList.remove("grabbing");
    const wasFlipped = phoneFlipped;
    phoneFlipped = Math.abs(phoneRotY) > 90;
    phoneRotY = phoneFlipped ? (phoneRotY > 0 ? 180 : -180) : 0;
    phoneRotX = 0;
    phoneEl.style.transform = `rotateY(${phoneRotY}deg)`;
    if (phoneFlipped !== wasFlipped) vibrate(15);
  }
  edge.addEventListener("pointerup", endDrag);
  edge.addEventListener("pointercancel", endDrag);
});

/* ===== Game: Flappy Frog ===== */
const flappyCanvas = document.getElementById("flappyCanvas");
const flappyCtx = flappyCanvas.getContext("2d");
const flappyOverlay = document.getElementById("flappyOverlay");
const flappyStartBtn = document.getElementById("flappyStartBtn");
const flappyBestEl = document.getElementById("flappyBest");

const FROG_R = 15, GAP = 145, PIPE_W = 54, GRAVITY = 0.4;
let flappyRAF = null;
let flappyState = "idle"; // idle | playing | over
let flappyBest = Number(localStorage.getItem("applehood_flappy_best") || 0);
const flappy = { y: 0, vy: 0, pipes: [], score: 0, t: 0 };

function flappySize() {
  const rect = flappyCanvas.getBoundingClientRect();
  flappyCanvas.width = rect.width;
  flappyCanvas.height = rect.height;
}

function flappyReset() {
  flappySize();
  flappy.y = flappyCanvas.height / 2;
  flappy.vy = 0;
  flappy.pipes = [];
  flappy.score = 0;
  flappy.t = 0;
}

function flappyStart() {
  flappyReset();
  flappyState = "playing";
  flappyOverlay.hidden = true;
  cancelAnimationFrame(flappyRAF);
  flappyLoop();
}

function flappyFlap() {
  if (flappyState === "idle") return flappyStart();
  if (flappyState !== "playing") return;
  flappy.vy = -7.2;
  vibrate(8);
}

function flappyGameOver() {
  flappyState = "over";
  cancelAnimationFrame(flappyRAF);
  if (flappy.score > flappyBest) {
    flappyBest = flappy.score;
    localStorage.setItem("applehood_flappy_best", String(flappyBest));
  }
  flappyOverlay.querySelector("h3").textContent = "You crashed! 💥";
  flappyOverlay.querySelector("p").innerHTML = `Score: <strong>${flappy.score}</strong>`;
  flappyStartBtn.textContent = "Play again";
  flappyBestEl.hidden = false;
  flappyBestEl.textContent = "🏆 Best: " +flappyBest;
  flappyOverlay.hidden = false;
  vibrate(30);
  showToast("Game over — score " + flappy.score);
}

function flappyLoop() {
  const w = flappyCanvas.width, h = flappyCanvas.height;
  flappy.t++;
  flappy.vy += GRAVITY;
  flappy.y += flappy.vy;

  if (flappy.t % 95 === 0) {
    const gapY = 60 + Math.random() * Math.max(40, h - GAP - 120);
    flappy.pipes.push({ x: w + PIPE_W, gapY, passed: false });
  }
  flappy.pipes.forEach((p) => (p.x -= 2.6));
  flappy.pipes = flappy.pipes.filter((p) => p.x > -PIPE_W);

  const frogX = w * 0.28;
  for (const p of flappy.pipes) {
    if (!p.passed && p.x + PIPE_W < frogX) {
      p.passed = true;
      flappy.score++;
    }
    const hitX = frogX + FROG_R > p.x && frogX - FROG_R < p.x + PIPE_W;
    const hitY = flappy.y - FROG_R < p.gapY || flappy.y + FROG_R > p.gapY + GAP;
    if (hitX && hitY) return flappyGameOver();
  }
  if (flappy.y + FROG_R > h || flappy.y - FROG_R < 0) return flappyGameOver();

  flappyCtx.clearRect(0, 0, w, h);
  const sky = flappyCtx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#0c1f0a");
  sky.addColorStop(1, "#04140a");
  flappyCtx.fillStyle = sky;
  flappyCtx.fillRect(0, 0, w, h);

  flappyCtx.fillStyle = "#a6e22e";
  flappy.pipes.forEach((p) => {
    flappyCtx.fillRect(p.x, 0, PIPE_W, p.gapY);
    flappyCtx.fillRect(p.x, p.gapY + GAP, PIPE_W, h - (p.gapY + GAP));
  });

  flappyCtx.save();
  flappyCtx.translate(frogX, flappy.y);
  flappyCtx.rotate(clamp(flappy.vy / 14, -0.5, 0.9));
  flappyCtx.font = "30px serif";
  flappyCtx.textAlign = "center";
  flappyCtx.textBaseline = "middle";
  flappyCtx.fillText("🐸", 0, 0);
  flappyCtx.restore();

  flappyCtx.fillStyle = "#f2f5f2";
  flappyCtx.font = "700 22px sans-serif";
  flappyCtx.textAlign = "center";
  flappyCtx.fillText(String(flappy.score), w / 2, 40);

  flappyRAF = requestAnimationFrame(flappyLoop);
}

flappyCanvas.addEventListener("pointerdown", (e) => { e.stopPropagation(); flappyFlap(); });
flappyStartBtn.addEventListener("click", (e) => { e.stopPropagation(); flappyFlap(); });
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && currentScreen === "flappy") { e.preventDefault(); flappyFlap(); }
});

onScreenEnter("flappy", () => {
  flappyState = "idle";
  flappyReset();
  flappyOverlay.querySelector("h3").textContent = "Flappy Frog";
  flappyOverlay.querySelector("p").innerHTML = "Tap the screen or press space to fly.<br />Dodge the green pipes!";
  flappyStartBtn.textContent = "Play";
  flappyBestEl.hidden = flappyBest === 0;
  flappyBestEl.textContent = "🏆 Best: " +flappyBest;
  flappyOverlay.hidden = false;
});
onScreenLeave("flappy", () => {
  cancelAnimationFrame(flappyRAF);
  flappyState = "idle";
});

/* ===== Game: Cobrinha (Snake) ===== */
const snakeCanvas = document.getElementById("snakeCanvas");
const snakeCtx = snakeCanvas.getContext("2d");
const snakeOverlay = document.getElementById("snakeOverlay");
const snakeStartBtn = document.getElementById("snakeStartBtn");
const snakeBestEl = document.getElementById("snakeBest");
const snakeLiveScore = document.getElementById("snakeLiveScore");
const snakeDpad = document.getElementById("snakeDpad");

const SNAKE_COLS = 13;
let snakeState = "idle"; // idle | playing | over
let snakeBest = Number(localStorage.getItem("applehood_snake_best") || 0);
let snakeTimer = null;
let snakeCell = 20;
let snakeRows = 13;
const snake = { body: [], dir: { x: 1, y: 0 }, nextDir: { x: 1, y: 0 }, food: { x: 0, y: 0 }, score: 0, speed: 170 };

function snakeSize() {
  const rect = snakeCanvas.getBoundingClientRect();
  snakeCanvas.width = rect.width;
  snakeCanvas.height = rect.height;
  snakeCell = Math.floor(snakeCanvas.width / SNAKE_COLS);
  snakeRows = Math.floor(snakeCanvas.height / snakeCell);
}

function snakeSpawnFood() {
  let pos;
  do {
    pos = { x: Math.floor(Math.random() * SNAKE_COLS), y: Math.floor(Math.random() * snakeRows) };
  } while (snake.body.some((s) => s.x === pos.x && s.y === pos.y));
  snake.food = pos;
}

function snakeReset() {
  snakeSize();
  const midY = Math.floor(snakeRows / 2);
  snake.body = [{ x: 6, y: midY }, { x: 5, y: midY }, { x: 4, y: midY }];
  snake.dir = { x: 1, y: 0 };
  snake.nextDir = { x: 1, y: 0 };
  snake.score = 0;
  snake.speed = 170;
  snakeSpawnFood();
  snakeLiveScore.textContent = "";
}

function snakeDraw() {
  const w = snakeCanvas.width, h = snakeCanvas.height;
  snakeCtx.clearRect(0, 0, w, h);
  const bg = snakeCtx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#0c1f0a");
  bg.addColorStop(1, "#04140a");
  snakeCtx.fillStyle = bg;
  snakeCtx.fillRect(0, 0, w, h);

  snakeCtx.strokeStyle = "rgba(255,255,255,0.04)";
  for (let x = 0; x <= SNAKE_COLS; x++) {
    snakeCtx.beginPath();
    snakeCtx.moveTo(x * snakeCell, 0);
    snakeCtx.lineTo(x * snakeCell, snakeRows * snakeCell);
    snakeCtx.stroke();
  }
  for (let y = 0; y <= snakeRows; y++) {
    snakeCtx.beginPath();
    snakeCtx.moveTo(0, y * snakeCell);
    snakeCtx.lineTo(SNAKE_COLS * snakeCell, y * snakeCell);
    snakeCtx.stroke();
  }

  const pad = 2;
  snakeCtx.fillStyle = "#e2c94a";
  snakeCtx.beginPath();
  snakeCtx.arc(snake.food.x * snakeCell + snakeCell / 2, snake.food.y * snakeCell + snakeCell / 2, snakeCell / 2 - pad, 0, Math.PI * 2);
  snakeCtx.fill();

  snake.body.forEach((seg, i) => {
    const isHead = i === 0;
    snakeCtx.fillStyle = isHead ? "#d5f78c" : "#a6e22e";
    snakeCtx.beginPath();
    snakeCtx.roundRect(seg.x * snakeCell + pad, seg.y * snakeCell + pad, snakeCell - pad * 2, snakeCell - pad * 2, 5);
    snakeCtx.fill();
  });
}

function snakeGameOver() {
  snakeState = "over";
  clearTimeout(snakeTimer);
  if (snake.score > snakeBest) {
    snakeBest = snake.score;
    localStorage.setItem("applehood_snake_best", String(snakeBest));
  }
  snakeOverlay.querySelector("h3").textContent = "You crashed! 💥";
  snakeOverlay.querySelector("p").innerHTML = `Score: <strong>${snake.score}</strong>`;
  snakeStartBtn.textContent = "Play again";
  snakeBestEl.hidden = false;
  snakeBestEl.textContent = "🏆 Best: " +snakeBest;
  snakeOverlay.hidden = false;
  vibrate(30);
  showToast("Snake crashed — score " + snake.score);
}

function snakeStep() {
  snake.dir = snake.nextDir;
  const head = { x: snake.body[0].x + snake.dir.x, y: snake.body[0].y + snake.dir.y };
  if (head.x < 0 || head.x >= SNAKE_COLS || head.y < 0 || head.y >= snakeRows) return snakeGameOver();
  if (snake.body.some((s) => s.x === head.x && s.y === head.y)) return snakeGameOver();
  snake.body.unshift(head);
  if (head.x === snake.food.x && head.y === snake.food.y) {
    snake.score++;
    snakeLiveScore.textContent = String(snake.score);
    vibrate(8);
    snakeSpawnFood();
    snake.speed = Math.max(75, snake.speed - 3);
    const r = snakeCanvas.getBoundingClientRect();
    spawnCoins(r.left + head.x * snakeCell + snakeCell / 2, r.top + head.y * snakeCell + snakeCell / 2);
  } else {
    snake.body.pop();
  }
  snakeDraw();
  snakeTimer = setTimeout(snakeStep, snake.speed);
}

function snakeStart() {
  snakeReset();
  snakeState = "playing";
  snakeOverlay.hidden = true;
  clearTimeout(snakeTimer);
  snakeDraw();
  snakeTimer = setTimeout(snakeStep, snake.speed);
}

function snakeSetDir(x, y) {
  if (snakeState === "idle") return snakeStart();
  if (snakeState !== "playing") return;
  if (snake.dir.x === -x && snake.dir.y === -y) return;
  snake.nextDir = { x, y };
}

snakeStartBtn.addEventListener("click", (e) => { e.stopPropagation(); snakeStart(); });
snakeDpad.addEventListener("click", (e) => {
  e.stopPropagation();
  const btn = e.target.closest("[data-dir]");
  if (!btn) return;
  const map = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const [x, y] = map[btn.dataset.dir];
  snakeSetDir(x, y);
});

let snakeSwipe = null;
snakeCanvas.addEventListener("pointerdown", (e) => {
  e.stopPropagation();
  if (snakeState === "idle") return snakeStart();
  snakeSwipe = { x: e.clientX, y: e.clientY };
});
snakeCanvas.addEventListener("pointerup", (e) => {
  if (!snakeSwipe) return;
  const dx = e.clientX - snakeSwipe.x;
  const dy = e.clientY - snakeSwipe.y;
  snakeSwipe = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 16) return;
  if (Math.abs(dx) > Math.abs(dy)) snakeSetDir(dx > 0 ? 1 : -1, 0);
  else snakeSetDir(0, dy > 0 ? 1 : -1);
});

window.addEventListener("keydown", (e) => {
  if (currentScreen !== "snake") return;
  const map = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (map[e.key]) {
    e.preventDefault();
    snakeSetDir(...map[e.key]);
  }
});

onScreenEnter("snake", () => {
  snakeState = "idle";
  snakeReset();
  snakeDraw();
  snakeOverlay.querySelector("h3").textContent = "Snake";
  snakeOverlay.querySelector("p").innerHTML = "Swipe on the screen or use the arrows.<br />Eat the coins and don't hit the wall or yourself!";
  snakeStartBtn.textContent = "Play";
  snakeBestEl.hidden = snakeBest === 0;
  snakeBestEl.textContent = "🏆 Best: " +snakeBest;
  snakeOverlay.hidden = false;
});
onScreenLeave("snake", () => {
  clearTimeout(snakeTimer);
  snakeState = "idle";
});

/* ===== Game: Tetris ===== */
const tetrisCanvas = document.getElementById("tetrisCanvas");
const tetrisCtx = tetrisCanvas.getContext("2d");
const tetrisOverlay = document.getElementById("tetrisOverlay");
const tetrisStartBtn = document.getElementById("tetrisStartBtn");
const tetrisBestEl = document.getElementById("tetrisBest");
const tetrisLiveScore = document.getElementById("tetrisLiveScore");

const TET_COLS = 10, TET_ROWS = 20;
const TETROMINOES = {
  I: { color: "#4ad0e2", cells: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]] },
  O: { color: "#e2c94a", cells: [[1,1],[1,1]] },
  T: { color: "#b98cf5", cells: [[0,1,0],[1,1,1],[0,0,0]] },
  S: { color: "#a6e22e", cells: [[0,1,1],[1,1,0],[0,0,0]] },
  Z: { color: "#e2604a", cells: [[1,1,0],[0,1,1],[0,0,0]] },
  J: { color: "#6fbf1f", cells: [[1,0,0],[1,1,1],[0,0,0]] },
  L: { color: "#f08f5c", cells: [[0,0,1],[1,1,1],[0,0,0]] },
};
const TET_KEYS = Object.keys(TETROMINOES);

let tetrisState = "idle"; // idle | playing | over
let tetrisBest = Number(localStorage.getItem("applehood_tetris_best") || 0);
let tetrisTimer = null;
let tetrisCell = 16;
let tetrisOffsetX = 0;
let tetrisBoard = [];
let tetrisScore = 0;
let tetrisLines = 0;
let tetrisSpeed = 620;
let tetrisPiece = null;
let tetrisNextKey = null;

function tetRandomKey() {
  return TET_KEYS[Math.floor(Math.random() * TET_KEYS.length)];
}

function tetNewPiece(key) {
  const def = TETROMINOES[key];
  const size = def.cells.length;
  return { key, color: def.color, cells: def.cells.map((row) => row.slice()), x: Math.floor((TET_COLS - size) / 2), y: -1 };
}

function tetRotateMatrix(cells) {
  const n = cells.length;
  const rotated = cells.map((row) => row.slice());
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      rotated[x][n - 1 - y] = cells[y][x];
    }
  }
  return rotated;
}

function tetCollide(cells, offX, offY) {
  for (let y = 0; y < cells.length; y++) {
    for (let x = 0; x < cells[y].length; x++) {
      if (!cells[y][x]) continue;
      const bx = offX + x, by = offY + y;
      if (bx < 0 || bx >= TET_COLS || by >= TET_ROWS) return true;
      if (by >= 0 && tetrisBoard[by][bx]) return true;
    }
  }
  return false;
}

function tetSize() {
  const rect = tetrisCanvas.getBoundingClientRect();
  tetrisCanvas.width = rect.width;
  tetrisCanvas.height = rect.height;
  tetrisCell = Math.floor(Math.min(tetrisCanvas.width / TET_COLS, tetrisCanvas.height / TET_ROWS));
  tetrisOffsetX = (tetrisCanvas.width - tetrisCell * TET_COLS) / 2;
}

function tetResetBoard() {
  tetrisBoard = Array.from({ length: TET_ROWS }, () => Array(TET_COLS).fill(null));
  tetrisScore = 0;
  tetrisLines = 0;
  tetrisSpeed = 620;
  tetrisLiveScore.textContent = "";
}

function tetSpawn() {
  const key = tetrisNextKey || tetRandomKey();
  tetrisPiece = tetNewPiece(key);
  tetrisNextKey = tetRandomKey();
}

function tetDraw() {
  const w = tetrisCanvas.width, h = tetrisCanvas.height;
  tetrisCtx.clearRect(0, 0, w, h);
  const bg = tetrisCtx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#0c1f0a");
  bg.addColorStop(1, "#04140a");
  tetrisCtx.fillStyle = bg;
  tetrisCtx.fillRect(0, 0, w, h);

  const boardW = tetrisCell * TET_COLS, boardH = tetrisCell * TET_ROWS;
  tetrisCtx.strokeStyle = "rgba(255,255,255,0.06)";
  tetrisCtx.strokeRect(tetrisOffsetX, 0, boardW, boardH);
  for (let x = 1; x < TET_COLS; x++) {
    tetrisCtx.beginPath();
    tetrisCtx.moveTo(tetrisOffsetX + x * tetrisCell, 0);
    tetrisCtx.lineTo(tetrisOffsetX + x * tetrisCell, boardH);
    tetrisCtx.strokeStyle = "rgba(255,255,255,0.04)";
    tetrisCtx.stroke();
  }

  const drawCell = (bx, by, color) => {
    const px = tetrisOffsetX + bx * tetrisCell, py = by * tetrisCell;
    tetrisCtx.fillStyle = color;
    tetrisCtx.beginPath();
    tetrisCtx.roundRect(px + 1, py + 1, tetrisCell - 2, tetrisCell - 2, 3);
    tetrisCtx.fill();
  };

  for (let y = 0; y < TET_ROWS; y++) {
    for (let x = 0; x < TET_COLS; x++) {
      if (tetrisBoard[y][x]) drawCell(x, y, tetrisBoard[y][x]);
    }
  }

  if (tetrisPiece) {
    tetrisPiece.cells.forEach((row, y) => row.forEach((v, x) => {
      if (v && tetrisPiece.y + y >= 0) drawCell(tetrisPiece.x + x, tetrisPiece.y + y, tetrisPiece.color);
    }));
  }

  if (tetrisNextKey) {
    const def = TETROMINOES[tetrisNextKey];
    const nx = w - 58, ny = 14;
    tetrisCtx.fillStyle = "rgba(255,255,255,0.06)";
    tetrisCtx.beginPath();
    tetrisCtx.roundRect(nx - 6, ny - 6, 52, 44, 8);
    tetrisCtx.fill();
    def.cells.forEach((row, y) => row.forEach((v, x) => {
      if (v) {
        tetrisCtx.fillStyle = def.color;
        tetrisCtx.beginPath();
        tetrisCtx.roundRect(nx + x * 11, ny + y * 11, 9, 9, 2);
        tetrisCtx.fill();
      }
    }));
  }
}

function tetClearLines() {
  let cleared = 0;
  for (let y = TET_ROWS - 1; y >= 0; y--) {
    if (tetrisBoard[y].every((c) => c)) {
      tetrisBoard.splice(y, 1);
      tetrisBoard.unshift(Array(TET_COLS).fill(null));
      cleared++;
      y++;
    }
  }
  if (cleared) {
    tetrisScore += [0, 10, 30, 60, 100][cleared] * (1 + Math.floor(tetrisLines / 10) * 0.2);
    tetrisScore = Math.round(tetrisScore);
    tetrisLines += cleared;
    tetrisSpeed = Math.max(160, 620 - Math.floor(tetrisLines / 10) * 55);
    tetrisLiveScore.textContent = String(tetrisScore);
    vibrate(cleared > 1 ? [10, 40, 10] : 12);
  }
}

function tetGameOver() {
  tetrisState = "over";
  clearTimeout(tetrisTimer);
  if (tetrisScore > tetrisBest) {
    tetrisBest = tetrisScore;
    localStorage.setItem("applehood_tetris_best", String(tetrisBest));
  }
  tetrisOverlay.querySelector("h3").textContent = "Game over! 🧱";
  tetrisOverlay.querySelector("p").innerHTML = `Score: <strong>${tetrisScore}</strong> · Lines: <strong>${tetrisLines}</strong>`;
  tetrisStartBtn.textContent = "Play again";
  tetrisBestEl.hidden = false;
  tetrisBestEl.textContent = "🏆 Best: " +tetrisBest;
  tetrisOverlay.hidden = false;
  vibrate(30);
  showToast("Tetris — score " + tetrisScore);
}

function tetLockPiece() {
  tetrisPiece.cells.forEach((row, y) => row.forEach((v, x) => {
    if (v && tetrisPiece.y + y >= 0) tetrisBoard[tetrisPiece.y + y][tetrisPiece.x + x] = tetrisPiece.color;
  }));
  tetClearLines();
  tetSpawn();
  if (tetCollide(tetrisPiece.cells, tetrisPiece.x, tetrisPiece.y)) tetGameOver();
}

function tetTick() {
  if (!tetCollide(tetrisPiece.cells, tetrisPiece.x, tetrisPiece.y + 1)) {
    tetrisPiece.y++;
  } else {
    tetLockPiece();
  }
  tetDraw();
  if (tetrisState === "playing") tetrisTimer = setTimeout(tetTick, tetrisSpeed);
}

function tetMove(dx) {
  if (tetrisState !== "playing") return;
  if (!tetCollide(tetrisPiece.cells, tetrisPiece.x + dx, tetrisPiece.y)) {
    tetrisPiece.x += dx;
    tetDraw();
    vibrate(4);
  }
}

function tetRotate() {
  if (tetrisState !== "playing") return;
  const rotated = tetRotateMatrix(tetrisPiece.cells);
  for (const kick of [0, -1, 1, -2, 2]) {
    if (!tetCollide(rotated, tetrisPiece.x + kick, tetrisPiece.y)) {
      tetrisPiece.cells = rotated;
      tetrisPiece.x += kick;
      tetDraw();
      vibrate(6);
      return;
    }
  }
}

function tetSoftDrop() {
  if (tetrisState === "idle") return tetrisStart();
  if (tetrisState !== "playing") return;
  if (!tetCollide(tetrisPiece.cells, tetrisPiece.x, tetrisPiece.y + 1)) {
    tetrisPiece.y++;
    tetrisScore += 1;
    tetrisLiveScore.textContent = String(tetrisScore);
  } else {
    tetLockPiece();
  }
  tetDraw();
  clearTimeout(tetrisTimer);
  if (tetrisState === "playing") tetrisTimer = setTimeout(tetTick, tetrisSpeed);
}

function tetrisStart() {
  tetSize();
  tetResetBoard();
  tetrisNextKey = tetRandomKey();
  tetSpawn();
  tetrisState = "playing";
  tetrisOverlay.hidden = true;
  clearTimeout(tetrisTimer);
  tetDraw();
  tetrisTimer = setTimeout(tetTick, tetrisSpeed);
}

tetrisStartBtn.addEventListener("click", (e) => { e.stopPropagation(); tetrisStart(); });
document.getElementById("tetLeft").addEventListener("click", (e) => { e.stopPropagation(); tetMove(-1); });
document.getElementById("tetRight").addEventListener("click", (e) => { e.stopPropagation(); tetMove(1); });
document.getElementById("tetRotate").addEventListener("click", (e) => { e.stopPropagation(); tetRotate(); });
document.getElementById("tetDown").addEventListener("click", (e) => { e.stopPropagation(); tetSoftDrop(); });
tetrisCanvas.addEventListener("pointerdown", (e) => {
  e.stopPropagation();
  if (tetrisState === "idle") tetrisStart();
});

window.addEventListener("keydown", (e) => {
  if (currentScreen !== "tetris") return;
  if (e.key === "ArrowLeft") { e.preventDefault(); tetMove(-1); }
  else if (e.key === "ArrowRight") { e.preventDefault(); tetMove(1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); tetRotate(); }
  else if (e.key === "ArrowDown") { e.preventDefault(); tetSoftDrop(); }
});

onScreenEnter("tetris", () => {
  tetrisState = "idle";
  tetSize();
  tetResetBoard();
  tetrisPiece = null;
  tetDraw();
  tetrisOverlay.querySelector("h3").textContent = "Tetris";
  tetrisOverlay.querySelector("p").innerHTML = "Use the buttons or the keyboard arrows.<br />Clear lines to score!";
  tetrisStartBtn.textContent = "Play";
  tetrisBestEl.hidden = tetrisBest === 0;
  tetrisBestEl.textContent = "🏆 Best: " +tetrisBest;
  tetrisOverlay.hidden = false;
});
onScreenLeave("tetris", () => {
  clearTimeout(tetrisTimer);
  tetrisState = "idle";
});

/* ===== Game: Memecoin Clicker ===== */
const clickerBtn = document.getElementById("clickerBtn");
const clickerCoinsEl = document.getElementById("clickerCoins");
const clickerRateEl = document.getElementById("clickerRate");
const clickerUpgradeBtn = document.getElementById("clickerUpgradeBtn");

let clickerCoins = Number(localStorage.getItem("applehood_clicker_coins") || 0);
let clickerPerTap = Number(localStorage.getItem("applehood_clicker_rate") || 1);
let clickerUpgradeCost = Number(localStorage.getItem("applehood_clicker_cost") || 50);

function clickerSave() {
  localStorage.setItem("applehood_clicker_coins", String(clickerCoins));
  localStorage.setItem("applehood_clicker_rate", String(clickerPerTap));
  localStorage.setItem("applehood_clicker_cost", String(clickerUpgradeCost));
}

function clickerRender() {
  clickerCoinsEl.textContent = clickerCoins.toLocaleString("en-US");
  clickerRateEl.textContent = `+${clickerPerTap} MEME per tap`;
  clickerUpgradeBtn.textContent = `Buy (${clickerUpgradeCost})`;
  clickerUpgradeBtn.disabled = clickerCoins < clickerUpgradeCost;
}

clickerBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  clickerCoins += clickerPerTap;
  vibrate(6);
  clickerRender();
  clickerSave();
  const r = clickerBtn.getBoundingClientRect();
  spawnCoins(r.left + r.width / 2, r.top + r.height / 2);
});

clickerUpgradeBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (clickerCoins < clickerUpgradeCost) return;
  clickerCoins -= clickerUpgradeCost;
  clickerPerTap *= 2;
  clickerUpgradeCost = Math.round(clickerUpgradeCost * 2.4);
  vibrate(12);
  showToast("Upgrade purchased! Golden finger leveled up 🐸");
  clickerRender();
  clickerSave();
});

onScreenEnter("clicker", clickerRender);

/* ===== Shared chat helpers (used by Comunidade + Agente IA) ===== */
function addBubble(container, side, text, author) {
  const bubble = document.createElement("div");
  bubble.className = `chat-bubble ${side}`;
  bubble.innerHTML = author ? `<strong>${author}</strong><p></p>` : `<p></p>`;
  bubble.querySelector("p").textContent = text;
  container.appendChild(bubble);
  container.scrollTop = container.scrollHeight;
  return bubble;
}

function showTyping(container) {
  const typing = document.createElement("div");
  typing.className = "typing-bubble";
  typing.innerHTML = "<span></span><span></span><span></span>";
  container.appendChild(typing);
  container.scrollTop = container.scrollHeight;
  return typing;
}

/* ===== Community: send a message, get a friendly reply from the crew ===== */
const communityMessages = document.getElementById("communityMessages");
const communityInput = document.getElementById("communityInput");
const communitySend = document.getElementById("communitySend");

const communityReplies = [
  { author: "meme_max", text: "this chart only goes up, let's go to the moon 🚀" },
  { author: "rh_whale.eth", text: "just staked another 5k MEME 🌱" },
  { author: "frog_lover", text: "RobinPhone is the best-looking phone I've ever seen 🍏" },
  { author: "dev_anon", text: "the Chain is flying today, 50k+ TPS" },
  { author: "meme_max", text: "has anyone tried the phone's AI Agent? it's really good" },
];

function communitySendMessage() {
  const text = communityInput.value.trim();
  if (!text) return;
  addBubble(communityMessages, "right", text, "you");
  communityInput.value = "";
  vibrate(8);

  const typing = showTyping(communityMessages);
  setTimeout(() => {
    typing.remove();
    const reply = communityReplies[Math.floor(Math.random() * communityReplies.length)];
    addBubble(communityMessages, "left", reply.text, reply.author);
  }, 900 + Math.random() * 700);
}

if (communitySend) communitySend.addEventListener("click", (e) => { e.stopPropagation(); communitySendMessage(); });
if (communityInput) {
  communityInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") communitySendMessage();
  });
  communityInput.addEventListener("click", (e) => e.stopPropagation());
}

/* ===== AI Agent: a small keyword-matched assistant ===== */
const agentMessages = document.getElementById("agentMessages");
const agentInput = document.getElementById("agentInput");
const agentSend = document.getElementById("agentSend");
const agentChips = document.getElementById("agentChips");
const agentAvatar = document.querySelector(".agent-avatar");

const agentFallbacks = [
  "Interesting! Tell me more — or ask about price, staking, the Chain, or your wallet.",
  "Still learning that one, but I can help with Memecoin, the RH Chain, staking, or your wallet 🍏",
  "Good question! Meanwhile, why not check out the Chain app? It's flying today.",
];

function agentAnswer(question) {
  const q = question.toLowerCase();
  if (/(price|quote|meme|eth|ethereum|value|cost)/.test(q)) {
    return lastEthPrice
      ? `ETH is trading at $${lastEthPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} right now, straight from the real market 📡`
      : "Still loading the real-time ETH price, ask again in a few seconds!";
  }
  if (/stak/.test(q)) {
    return "RobinPhone staking pays 18.4% APY, with a 7-day unbonding period. You can activate it right in the Staking app 🌱";
  }
  if (/(chain|network|tps|block)/.test(q)) {
    return "The Robinhood Chain is running with a block every 0.4s, average fee of $0.001, and over 50k TPS. All green here ⛓️";
  }
  if (/(wallet|balance)/.test(q)) {
    return "Your wallet holds 128,450 MEME (~$53.95 USD), including +140 MEME in staking rewards received recently 👛";
  }
  if (/(hi|hey|hello|yo|sup)/.test(q)) {
    return "Hey there! I'm Robin AI, the Applehood assistant. Ask me about MEME, staking, the Chain, or your wallet 🍏";
  }
  return agentFallbacks[Math.floor(Math.random() * agentFallbacks.length)];
}

function agentSendMessage(text) {
  const value = (text ?? agentInput.value).trim();
  if (!value) return;
  addBubble(agentMessages, "right", value, "you");
  if (!text) agentInput.value = "";
  vibrate(8);
  agentChips?.classList.add("hidden-chips");

  agentAvatar?.classList.add("thinking");
  const typing = showTyping(agentMessages);
  setTimeout(() => {
    typing.remove();
    agentAvatar?.classList.remove("thinking");
    addBubble(agentMessages, "left", agentAnswer(value), "Robin AI");
  }, 700 + Math.random() * 700);
}

if (agentSend) agentSend.addEventListener("click", (e) => { e.stopPropagation(); agentSendMessage(); });
if (agentInput) {
  agentInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") agentSendMessage();
  });
  agentInput.addEventListener("click", (e) => e.stopPropagation());
}
if (agentChips) {
  agentChips.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      agentSendMessage(chip.dataset.q);
    });
  });
}

onScreenEnter("agent", () => {
  if (agentMessages && !agentMessages.hasChildNodes()) {
    addBubble(agentMessages, "left", "Hi! I'm Robin AI 🍏 Ask me about the ETH price, staking, the Chain, or your wallet.", "Robin AI");
  }
});
