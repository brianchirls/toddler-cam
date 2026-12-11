// --- DOM Elements ---
const video = document.getElementById("viewfinder");
const overlayCanvas = document.getElementById("overlay-canvas");
const overlayCtx = overlayCanvas.getContext("2d");
const captureCanvas = document.getElementById("capture-canvas");
const resBadge = document.getElementById("res-badge");
const zoomContainer = document.getElementById("zoom-container");
const zoomSlider = document.getElementById("zoom-slider");
const zoomValue = document.getElementById("zoom-value");

const settingsBtn = document.getElementById("settings-btn");
const settingsDrawer = document.getElementById("settings-drawer");
const slidersPanel = document.getElementById("hardware-controls");
const noControlsMsg = document.getElementById("no-controls-msg");

let currentStream = null;
let useFrontCamera = true; // Default to selfie cam for toddler mode
let overlayEnabled = true;
let db = null;

// ==========================================
// 1. CAMERA & HARDWARE CONTROLS
// ==========================================
function getOrientationConstraints() {
  const isPortrait = window.innerHeight > window.innerWidth;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  // Use 4K ideal on mobile, 1080p ideal on desktop so webcams don't glitch
  const longEdge = isMobile ? 3840 : 1920;
  const shortEdge = isMobile ? 2160 : 1080;

  return {
    facingMode: useFrontCamera ? "user" : "environment",
    width: { ideal: isPortrait ? shortEdge : longEdge },
    height: { ideal: isPortrait ? longEdge : shortEdge },
  };
}

async function startCamera() {
  if (currentStream) {
    currentStream.getTracks().forEach((track) => track.stop());
  }

  try {
    currentStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: getOrientationConstraints(),
    });
    video.srcObject = currentStream;
    video.classList.toggle("mirrored", useFrontCamera);

    video.onloadedmetadata = () => {
      updateViewfinderMetrics();
    };

    setupCameraControls(currentStream.getVideoTracks()[0]);
  } catch (err) {
    alert(`Camera access failed: ${err.message}`);
  }
}

function updateViewfinderMetrics() {
  if (!video.videoWidth) return;
  resBadge.textContent = `${video.videoWidth} × ${video.videoHeight}`;
  resizeOverlayCanvas();
}

function updateIconGravityRotation() {
  const orientation = screen.orientation?.type ||
    (window.innerHeight >= window.innerWidth ? 'portrait-primary' : 'landscape-primary');

  let deg = 0;
  if (orientation === 'landscape-primary') deg = -90;
  else if (orientation === 'landscape-secondary') deg = 90;
  else if (orientation === 'portrait-secondary') deg = 180;

  document.documentElement.style.setProperty('--icon-rot', `${deg}deg`);
}

// Respond dynamically when rotating device or resizing window
let orientationTimer = null;
function handleOrientationChange() {
  updateIconGravityRotation();

  clearTimeout(orientationTimer);
  orientationTimer = setTimeout(async () => {
    resizeOverlayCanvas();
    if (!currentStream) return;

    const track = currentStream.getVideoTracks()[0];
    const { width, height } = getOrientationConstraints();

    try {
      await track.applyConstraints({ width, height });
    } catch (err) {
      // Fallback: restart stream only if hardware rejects live constraint swap
      await startCamera();
    }
    updateViewfinderMetrics();
  }, 200);
}

window.addEventListener("resize", handleOrientationChange);
if (screen.orientation) {
  screen.orientation.addEventListener("change", handleOrientationChange);
}

window.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (currentStream) {
      currentStream.getTracks().forEach((track) => track.stop());
    }
  } else {
    startCamera();
  }
});

function setupCameraControls(track) {
  slidersPanel.innerHTML = "";
  zoomContainer.classList.add("hidden");
  noControlsMsg.classList.remove("hidden");

  if (!track.getCapabilities) return;

  const caps = track.getCapabilities();
  const settings = track.getSettings();

  // 1. Zoom Slider (Placed directly above shutter button)
  if (caps.zoom) {
    zoomContainer.classList.remove("hidden");
    zoomSlider.min = caps.zoom.min;
    zoomSlider.max = caps.zoom.max;
    zoomSlider.step = caps.zoom.step || 0.1;
    const initialZoom = settings.zoom ?? caps.zoom.min;
    zoomSlider.value = initialZoom;
    zoomValue.textContent = `${Number(initialZoom).toFixed(1)}×`;

    zoomSlider.oninput = async (e) => {
      const val = parseFloat(e.target.value);
      zoomValue.textContent = `${val.toFixed(1)}×`;
      try {
        await track.applyConstraints({ advanced: [{ zoom: val }] });
      } catch (err) {
        console.warn("Zoom failed:", err);
      }
    };
  }

  // 2. Exposure & Focus Sliders (Tucked inside Settings Drawer)
  const drawerControls = [
    { key: "exposureCompensation", label: "Exposure" },
    {
      key: "focusDistance",
      label: "Manual Focus",
      modeKey: "focusMode",
      manualMode: "manual",
    },
  ];

  let hasDrawerControls = false;

  drawerControls.forEach(({ key, label, modeKey, manualMode }) => {
    if (!caps[key]) return;
    hasDrawerControls = true;

    const group = document.createElement("div");
    group.className = "slider-group";

    const title = document.createElement("label");
    title.textContent = label;

    const input = document.createElement("input");
    input.type = "range";
    input.min = caps[key].min;
    input.max = caps[key].max;
    input.step = caps[key].step || 0.1;
    input.value = settings[key] ?? caps[key].min;

    input.addEventListener("input", async (e) => {
      const val = parseFloat(e.target.value);
      const advancedConstraint = { [key]: val };
      if (modeKey && caps[modeKey]?.includes(manualMode)) {
        advancedConstraint[modeKey] = manualMode;
      }
      try {
        await track.applyConstraints({ advanced: [advancedConstraint] });
      } catch (err) {
        console.warn(`Could not apply ${key}:`, err);
      }
    });

    group.append(title, input);
    slidersPanel.appendChild(group);
  });

  if (hasDrawerControls) {
    noControlsMsg.classList.add("hidden");
  }
}

// ==========================================
// 3. ORIENTATION-AWARE FIREWORKS OVERLAY
// ==========================================
function resizeOverlayCanvas() {
  overlayCanvas.width = window.innerWidth;
  overlayCanvas.height = window.innerHeight;
}

function getCameraLensBase() {
  const orientation = screen.orientation?.type ||
    (window.innerHeight >= window.innerWidth ? 'portrait-primary' : 'landscape-primary');

  const edgeOffset = 125;

  switch (orientation) {
    case 'landscape-primary': // Top of phone is on the LEFT
      return { x: edgeOffset, y: overlayCanvas.height / 2 };
    case 'landscape-secondary': // Top of phone is on the RIGHT
      return { x: overlayCanvas.width - edgeOffset, y: overlayCanvas.height / 2 };
    case 'portrait-secondary': // Upside down (BOTTOM)
      return { x: overlayCanvas.width / 2, y: overlayCanvas.height - edgeOffset - 40 };
    case 'portrait-primary':
    default: // Normal upright phone or laptop webcam (TOP)
      return { x: overlayCanvas.width / 2, y: edgeOffset };
  }
}

let particles = [];
let lastBurstTime = 0;
let burstSide = 1; // Alternates between 1 and -1

function spawnFireworkBurst() {
  const orientation = screen.orientation?.type ||
    (window.innerHeight >= window.innerWidth ? 'portrait-primary' : 'landscape-primary');

  const isLandscape = orientation.startsWith('landscape');
  const edgeOffset = 125;

  // Alternate between opposite ends of the display along the camera's edge
  burstSide *= -1;

  let burstX, burstY;

  if (isLandscape) {
    // Alternate between top and bottom ends along the camera edge
    const xBase = orientation === 'landscape-primary'
      ? edgeOffset
      : overlayCanvas.width - edgeOffset;

    burstX = xBase + (Math.random() - 0.5) * 40;
    burstY = burstSide === 1
      ? overlayCanvas.height * 0.22 + (Math.random() - 0.5) * 40
      : overlayCanvas.height * 0.78 + (Math.random() - 0.5) * 40;
  } else {
    // Alternate between left and right ends along the top (or bottom) edge
    const yBase = orientation === 'portrait-secondary'
      ? overlayCanvas.height - edgeOffset - 40
      : edgeOffset;

    burstX = burstSide === 1
      ? overlayCanvas.width * 0.22 + (Math.random() - 0.5) * 40
      : overlayCanvas.width * 0.78 + (Math.random() - 0.5) * 40;
    burstY = yBase + (Math.random() - 0.5) * 40;
  }

  const baseHue = Math.random() * 360;
  const sparkCount = 28 + Math.floor(Math.random() * 14);

  for (let i = 0; i < sparkCount; i++) {
    const angle = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.2;
    const speed = 1.8 + Math.random() * 3.8;

    particles.push({
      x: burstX,
      y: burstY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      alpha: 1,
      decay: 0.015 + Math.random() * 0.015,
      size: 3 + Math.random() * 2.5,
      color: Math.random() > 0.25
        ? `hsl(${(baseHue + Math.random() * 40) % 360}, 100%, 62%)`
        : '#ffffff'
    });
  }
}

function renderToddlerOverlay(timestamp = 0) {
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  if (!overlayEnabled) {
    particles = [];
    requestAnimationFrame(renderToddlerOverlay);
    return;
  }

  // Launch a new firework every ~550ms
  if (timestamp - lastBurstTime > 550) {
    spawnFireworkBurst();
    lastBurstTime = timestamp;
  }

  // Update & draw firework sparks
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vx *= 0.96; // Air drag
    p.vy = p.vy * 0.96 + 0.04; // Gentle gravity
    p.alpha -= p.decay;

    if (p.alpha <= 0) {
      particles.splice(i, 1);
      continue;
    }

    overlayCtx.save();
    overlayCtx.globalAlpha = p.alpha;
    overlayCtx.fillStyle = p.color;
    overlayCtx.shadowColor = p.color;
    overlayCtx.shadowBlur = 8;

    overlayCtx.beginPath();
    overlayCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    overlayCtx.fill();
    overlayCtx.restore();
  }

  requestAnimationFrame(renderToddlerOverlay);
}


// ==========================================
// 3. HIGH-RES PHOTO CAPTURE
// ==========================================
document.getElementById("shutter-btn").addEventListener("click", async () => {
  if (!currentStream || !video.videoWidth) return;
  const track = currentStream.getVideoTracks()[0];
  const isStreamPortrait = video.videoHeight > video.videoWidth;

  // Brief shutter flash
  video.style.opacity = "0.3";
  setTimeout(() => (video.style.opacity = "1"), 120);

  // Path A: High-Res ImageCapture API (Chrome / Edge / Android)
  if ("ImageCapture" in window) {
    try {
      const imageCapture = new ImageCapture(track);
      const photoCaps = await imageCapture.getPhotoCapabilities();

      const maxW = photoCaps.imageWidth?.max || video.videoWidth;
      const maxH = photoCaps.imageHeight?.max || video.videoHeight;
      const sensorLong = Math.max(maxW, maxH);
      const sensorShort = Math.min(maxW, maxH);

      // Request photo dimensions matching current device orientation
      const rawBlob = await imageCapture.takePhoto({
        imageWidth: isStreamPortrait ? sensorShort : sensorLong,
        imageHeight: isStreamPortrait ? sensorLong : sensorShort,
      });

      const bitmap = await createImageBitmap(rawBlob);
      const bitmapIsPortrait = bitmap.height > bitmap.width;

      // If hardware still returned a landscape sensor image while held vertically, rotate 90°
      if (isStreamPortrait !== bitmapIsPortrait) {
        captureCanvas.width = bitmap.height;
        captureCanvas.height = bitmap.width;
        const ctx = captureCanvas.getContext("2d");
        ctx.save();
        ctx.translate(captureCanvas.width / 2, captureCanvas.height / 2);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
        ctx.restore();
        bitmap.close();

        captureCanvas.toBlob(
          (fixedBlob) => {
            if (fixedBlob) savePhotoToDB(fixedBlob);
          },
          "image/jpeg",
          0.95,
        );
        return;
      }

      bitmap.close();
      savePhotoToDB(rawBlob);
      return;
    } catch (err) {
      console.warn("ImageCapture failed, falling back to video frame:", err);
    }
  }

  // Path B: Video Stream Frame Fallback (iOS Safari & unsupported webcams)
  captureCanvas.width = video.videoWidth;
  captureCanvas.height = video.videoHeight;
  const ctx = captureCanvas.getContext("2d");

  if (useFrontCamera) {
    ctx.translate(captureCanvas.width, 0);
    ctx.scale(-1, 1);
  }

  ctx.drawImage(video, 0, 0, captureCanvas.width, captureCanvas.height);
  captureCanvas.toBlob(
    (blob) => {
      if (blob) savePhotoToDB(blob);
    },
    "image/jpeg",
    0.95,
  );
});

// ==========================================
// 4. INDEXEDDB LOCAL GALLERY
// ==========================================
function initDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("ToddlerCamDB", 1);
    req.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains("photos")) {
        database.createObjectStore("photos", {
          keyPath: "id",
          autoIncrement: true,
        });
      }
    };
    req.onsuccess = (e) => {
      db = e.target.result;
      updateGalleryUI();
      resolve();
    };
    req.onerror = (e) => reject(e.target.error);
  });
}

function savePhotoToDB(blob) {
  const tx = db.transaction("photos", "readwrite");
  tx.objectStore("photos").add({ blob, timestamp: Date.now() });
  tx.oncomplete = () => updateGalleryUI();
}

function deletePhotoFromDB(id) {
  const tx = db.transaction("photos", "readwrite");
  tx.objectStore("photos").delete(id);
  tx.oncomplete = () => updateGalleryUI();
}

function updateGalleryUI() {
  const tx = db.transaction("photos", "readonly");
  const req = tx.objectStore("photos").getAll();

  req.onsuccess = () => {
    const photos = req.result.reverse();
    document.getElementById("gallery-count").textContent = photos.length;

    const thumb = document.getElementById("last-photo-thumb");
    if (photos.length > 0) {
      thumb.src = URL.createObjectURL(photos[0].blob);
      thumb.hidden = false;
    } else {
      thumb.hidden = true;
    }

    const grid = document.getElementById("gallery-grid");
    grid.innerHTML = "";

    photos.forEach((photo) => {
      const url = URL.createObjectURL(photo.blob);
      const card = document.createElement("div");
      card.className = "photo-card";

      const img = document.createElement("img");
      img.src = url;

      const actions = document.createElement("div");
      actions.className = "photo-actions";

      const dlBtn = document.createElement("button");
      dlBtn.className = "mini-btn";
      dlBtn.textContent = "Save";
      dlBtn.onclick = () => {
        const a = document.createElement("a");
        a.href = url;
        a.download = `photo-${photo.timestamp}.jpg`;
        a.click();
      };

      const delBtn = document.createElement("button");
      delBtn.className = "mini-btn";
      delBtn.textContent = "Del";
      delBtn.onclick = () => deletePhotoFromDB(photo.id);

      actions.append(dlBtn, delBtn);
      card.append(img, actions);
      grid.appendChild(card);
    });
  };
}

// ==========================================
// UI EVENT LISTENERS & INIT
// ==========================================
document.getElementById("switch-cam-btn").addEventListener("click", () => {
  useFrontCamera = !useFrontCamera;
  startCamera();
});

document.getElementById("toggle-overlay-btn").addEventListener("click", (e) => {
  overlayEnabled = !overlayEnabled;
  e.target.textContent = `Toy: ${overlayEnabled ? "ON" : "OFF"}`;
});

document.getElementById("open-gallery-btn").addEventListener("click", () => {
  document.getElementById("gallery-modal").classList.remove("hidden");
});

document.getElementById("close-gallery-btn").addEventListener("click", () => {
  document.getElementById("gallery-modal").classList.add("hidden");
});

settingsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  settingsDrawer.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
  if (!settingsDrawer.contains(e.target) && !settingsBtn.contains(e.target)) {
    settingsDrawer.classList.add('hidden');
  }
});

// Double-tap the resolution badge to wipe Service Worker cache and force reload
resBadge.addEventListener('dblclick', async () => {
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map(r => r.unregister()));
  }
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
  }
  window.location.reload(true);
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(console.error);
}

async function checkForAppUpdates() {
  if (!navigator.onLine || !('caches' in window)) return;

  const filesToCheck = ['./index.html', './styles.css', './app.js'];

  try {
    const cache = await caches.open('toddler-cam-cache');
    let hasChanges = false;
    const freshResponses = [];

    for (const url of filesToCheck) {
      // Cache-busting query string guarantees neither the browser nor SW serves a stale copy
      const networkRes = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store' });
      if (!networkRes.ok) continue;

      const cachedRes = await cache.match(url);
      if (!cachedRes) {
        hasChanges = true;
        freshResponses.push({ url, res: networkRes });
        continue;
      }

      const [networkText, cachedText] = await Promise.all([
        networkRes.clone().text(),
        cachedRes.text()
      ]);

      if (networkText !== cachedText) {
        hasChanges = true;
      }
      freshResponses.push({ url, res: networkRes });
    }

    if (hasChanges) {
      const updateToast = document.getElementById('update-toast');
      updateToast.classList.remove('hidden');

      updateToast.onclick = async () => {
        updateToast.textContent = 'Updating...';

        // 1. Delete any leftover old caches (like toddler-cam-v1)
        const allKeys = await caches.keys();
        await Promise.all(
          allKeys.filter((k) => k !== 'toddler-cam-cache').map((k) => caches.delete(k))
        );

        // 2. Write fresh files into the active cache (including both './' and './index.html')
        for (const { url, res } of freshResponses) {
          if (url === './index.html') {
            await cache.put('./', res.clone());
          }
          await cache.put(url, res);
        }

        window.location.reload();
      };
    }
  } catch (err) {
    // Offline or server unreachable — stay silent
  }
}

// Check on startup and whenever returning to the app
window.addEventListener('load', checkForAppUpdates);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    checkForAppUpdates();
  }
});

(async function init() {
  await initDB();
  await startCamera();
  updateIconGravityRotation();
  resizeOverlayCanvas();
  renderToddlerOverlay();
})();
