// --- DOM Elements ---
const video = document.getElementById("viewfinder");
const overlayCanvas = document.getElementById("overlay-canvas");
const overlayCtx = overlayCanvas.getContext("2d");
const captureCanvas = document.getElementById("capture-canvas");
const resBadge = document.getElementById("res-badge");
const slidersPanel = document.getElementById("hardware-controls");

let currentStream = null;
let useFrontCamera = true; // Default to selfie cam for toddler mode
let overlayEnabled = true;
let db = null;

// ==========================================
// 1. CAMERA & HARDWARE CONTROLS
// ==========================================
async function startCamera() {
  if (currentStream) {
    currentStream.getTracks().forEach((track) => track.stop());
  }

  const constraints = {
    audio: false,
    video: {
      facingMode: useFrontCamera ? "user" : "environment",
      width: { ideal: 4096 },
      height: { ideal: 2160 },
    },
  };

  try {
    currentStream = await navigator.mediaDevices.getUserMedia(constraints);
    video.srcObject = currentStream;
    video.classList.toggle("mirrored", useFrontCamera);

    video.onloadedmetadata = () => {
      resBadge.textContent = `${video.videoWidth} × ${video.videoHeight}`;
      resizeOverlayCanvas();
    };

    setupHardwareSliders(currentStream.getVideoTracks()[0]);
  } catch (err) {
    alert(`Camera access failed: ${err.message}`);
  }
}

function setupHardwareSliders(track) {
  slidersPanel.innerHTML = "";
  if (!track.getCapabilities) return;

  const caps = track.getCapabilities();
  const settings = track.getSettings();

  const controls = [
    { key: "exposureCompensation", label: "Exposure" },
    {
      key: "focusDistance",
      label: "Focus",
      modeKey: "focusMode",
      manualMode: "manual",
    },
    { key: "zoom", label: "Zoom" },
  ];

  controls.forEach(({ key, label, modeKey, manualMode }) => {
    if (!caps[key]) return;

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
}

// ==========================================
// 2. PLACEHOLDER TODDLER ANIMATION OVERLAY
// ==========================================
function resizeOverlayCanvas() {
  overlayCanvas.width = window.innerWidth;
  overlayCanvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeOverlayCanvas);

let animTime = 0;
function renderToddlerOverlay() {
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  if (overlayEnabled) {
    animTime += 0.06;

    // Position near top-center (closest to front camera lens)
    const centerX = overlayCanvas.width / 2 + Math.sin(animTime) * 70;
    const centerY = 120 + Math.abs(Math.cos(animTime * 1.5)) * 35;
    const radius = 32 + Math.sin(animTime * 3) * 6;
    const hue = (animTime * 40) % 360;

    // Draw pulsing rainbow star/character placeholder
    overlayCtx.save();
    overlayCtx.translate(centerX, centerY);
    overlayCtx.rotate(Math.sin(animTime) * 0.4);

    overlayCtx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? radius : radius * 0.45;
      const angle = (i * Math.PI) / 5;
      overlayCtx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    overlayCtx.closePath();
    overlayCtx.fillStyle = `hsl(${hue}, 95%, 60%)`;
    overlayCtx.fill();
    overlayCtx.lineWidth = 4;
    overlayCtx.strokeStyle = "#ffffff";
    overlayCtx.stroke();

    // Cute eyes on the star
    overlayCtx.fillStyle = "#000";
    overlayCtx.beginPath();
    overlayCtx.arc(-8, -3, 3.5, 0, Math.PI * 2);
    overlayCtx.arc(8, -3, 3.5, 0, Math.PI * 2);
    overlayCtx.fill();

    overlayCtx.restore();
  }

  requestAnimationFrame(renderToddlerOverlay);
}

// ==========================================
// 3. HIGH-RES PHOTO CAPTURE
// ==========================================
document.getElementById("shutter-btn").addEventListener("click", async () => {
  // if (!video.videoWidth) return;

  // captureCanvas.width = video.videoWidth;
  // captureCanvas.height = video.videoHeight;
  // const ctx = captureCanvas.getContext("2d");

  // // Un-mirror front selfie so saved text/faces look natural
  // if (useFrontCamera) {
  //   ctx.translate(captureCanvas.width, 0);
  //   ctx.scale(-1, 1);
  // }

  // // Draws ONLY the video feed (excludes toddler overlay)
  // ctx.drawImage(video, 0, 0, captureCanvas.width, captureCanvas.height);

  // // Brief shutter flash effect
  // video.style.opacity = "0.3";
  // setTimeout(() => (video.style.opacity = "1"), 120);

  // captureCanvas.toBlob(
  //   (blob) => {
  //     if (blob) savePhotoToDB(blob);
  //   },
  //   "image/jpeg",
  //   0.95,
  // );
  if (!currentStream) return;
  const track = currentStream.getVideoTracks()[0];

  // Brief shutter flash
  video.style.opacity = '0.3';
  setTimeout(() => (video.style.opacity = '1'), 120);

  // Path A: True Full-Sensor Still Photo (Chrome, Edge, Android)
  if ('ImageCapture' in window) {
    try {
      const imageCapture = new ImageCapture(track);
      const photoCaps = await imageCapture.getPhotoCapabilities();
      
      const blob = await imageCapture.takePhoto({
        imageWidth: photoCaps.imageWidth?.max,
        imageHeight: photoCaps.imageHeight?.max
      });
      
      savePhotoToDB(blob);
      return;
    } catch (err) {
      console.warn('ImageCapture failed, falling back to video frame:', err);
    }
  }

  // Path B: Fallback to Video Stream Frame (iOS Safari)
  captureCanvas.width = video.videoWidth;
  captureCanvas.height = video.videoHeight;
  const ctx = captureCanvas.getContext('2d');

  if (useFrontCamera) {
    ctx.translate(captureCanvas.width, 0);
    ctx.scale(-1, 1);
  }

  ctx.drawImage(video, 0, 0, captureCanvas.width, captureCanvas.height);
  captureCanvas.toBlob((blob) => {
    if (blob) savePhotoToDB(blob);
  }, 'image/jpeg', 0.95);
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

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(console.error);
}

(async function init() {
  await initDB();
  await startCamera();
  resizeOverlayCanvas();
  renderToddlerOverlay();
})();
