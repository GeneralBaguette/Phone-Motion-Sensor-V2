const GRAVITY = 9.80665;
const STORAGE_KEY = "motion-dashboard-preferences-v1";

const state = {
  decimals: { x: 2, y: 2, z: 2, all: 2 },
  units: { acceleration: "ms2", speed: "ms", rotation: "deg" },
  views: { acceleration: "both", speed: "both", rotation: "both" },
  theme: {
    background: "#eef2ff",
    surface: "#ffffff",
  },
  motion: {
    acceleration: { x: null, y: null, z: null, all: null },
    speed: { x: 0, y: 0, z: 0, all: 0 },
    rotation: { x: null, y: null, z: null, all: null },
  },
  timing: {
    motionTimestamp: null,
    visualInputTimestamp: performance.now(),
  },
  sensorsEnabled: false,
  visuals: {
    targetStrength: 0,
    strength: 0,
    targetShiftX: 0,
    targetShiftY: 0,
    shiftX: 0,
    shiftY: 0,
    targetRotate: 0,
    rotate: 0,
    targetAngle: 0,
    angle: 0,
    rotationImpulse: 0,
    lastOrientation: null,
  },
};

const valueTargets = {
  acceleration: {
    x: document.querySelector('[data-value="acceleration-x"]'),
    y: document.querySelector('[data-value="acceleration-y"]'),
    z: document.querySelector('[data-value="acceleration-z"]'),
    all: document.querySelector('[data-value="acceleration-all"]'),
  },
  speed: {
    x: document.querySelector('[data-value="speed-x"]'),
    y: document.querySelector('[data-value="speed-y"]'),
    z: document.querySelector('[data-value="speed-z"]'),
    all: document.querySelector('[data-value="speed-all"]'),
  },
  rotation: {
    x: document.querySelector('[data-value="rotation-x"]'),
    y: document.querySelector('[data-value="rotation-y"]'),
    z: document.querySelector('[data-value="rotation-z"]'),
    all: document.querySelector('[data-value="rotation-all"]'),
  },
};

const statusNode = document.getElementById("sensorStatus");
const settingsSheet = document.getElementById("settingsSheet");
const backgroundPalette = document.getElementById("backgroundPalette");
const surfacePalette = document.getElementById("surfacePalette");
const motionOverlay = document.getElementById("motionOverlay");
const hueStops = [
  { h: 0, s: 82 },
  { h: 28, s: 88 },
  { h: 50, s: 92 },
  { h: 135, s: 62 },
  { h: 185, s: 72 },
  { h: 215, s: 78 },
  { h: 268, s: 76 },
  { h: 322, s: 75 },
];

const brightnessStops = [12, 22, 34, 46, 58, 72, 86];
const greyStops = [6, 18, 30, 42, 54, 70, 88];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function lerp(start, end, amount) {
  return start + (end - start) * amount;
}

function magnitude({ x, y, z }) {
  if (![x, y, z].every((value) => Number.isFinite(value))) {
    return null;
  }

  return Math.sqrt(x ** 2 + y ** 2 + z ** 2);
}

function parseHex(hex) {
  const normalized = hex.replace("#", "");
  const chunk = normalized.length === 3
    ? normalized.split("").map((part) => part + part)
    : normalized.match(/.{1,2}/g);

  if (!chunk || chunk.length !== 3) {
    return { r: 255, g: 255, b: 255 };
  }

  return {
    r: Number.parseInt(chunk[0], 16),
    g: Number.parseInt(chunk[1], 16),
    b: Number.parseInt(chunk[2], 16),
  };
}

function relativeLuminance(hex) {
  const { r, g, b } = parseHex(hex);
  const transform = (channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };

  return 0.2126 * transform(r) + 0.7152 * transform(g) + 0.0722 * transform(b);
}

function pickReadableText(hex) {
  return relativeLuminance(hex) > 0.54 ? "#111827" : "#f8fafc";
}

function mix(hexA, hexB, ratio = 0.5) {
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  const blended = {
    r: Math.round(a.r + (b.r - a.r) * ratio),
    g: Math.round(a.g + (b.g - a.g) * ratio),
    b: Math.round(a.b + (b.b - a.b) * ratio),
  };

  return `#${[blended.r, blended.g, blended.b]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

function hslToHex(h, s, l) {
  const sat = s / 100;
  const light = l / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n) => {
    const color = light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return Math.round(255 * color).toString(16).padStart(2, "0");
  };

  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

function normalizeAngleDelta(next, previous) {
  if (!Number.isFinite(next) || !Number.isFinite(previous)) {
    return 0;
  }

  return ((next - previous + 540) % 360) - 180;
}

function updateStatus(message, tone = "neutral") {
  statusNode.textContent = message;
  const accentMap = {
    neutral: "#2563eb",
    success: "#16a34a",
    warning: "#d97706",
    danger: "#dc2626",
  };
  const accent = accentMap[tone] || accentMap.neutral;
  document.documentElement.style.setProperty("--accent-color", accent);
  document.documentElement.style.setProperty("--accent-soft", `${accent}1f`);
}

function savePreferences() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      decimals: state.decimals,
      units: state.units,
      views: state.views,
      theme: state.theme,
    }),
  );
}

function restorePreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");

    if (!saved) {
      return;
    }

    Object.assign(state.decimals, saved.decimals ?? {});
    Object.assign(state.units, saved.units ?? {});
    Object.assign(state.views, saved.views ?? {});
    Object.assign(state.theme, saved.theme ?? {});
  } catch {
    updateStatus("Preferences could not be restored, so defaults are being used.", "warning");
  }
}

function formatValue(value, decimals) {
  if (!Number.isFinite(value)) {
    return "--";
  }

  return value.toFixed(decimals);
}

function toAccelerationUnits(value) {
  if (!Number.isFinite(value)) {
    return null;
  }

  return state.units.acceleration === "g" ? value / GRAVITY : value;
}

function toSpeedUnits(value) {
  if (!Number.isFinite(value)) {
    return null;
  }

  return state.units.speed === "kmh" ? value * 3.6 : value;
}

function toRotationUnits(value) {
  if (!Number.isFinite(value)) {
    return null;
  }

  return state.units.rotation === "rad" ? (value * Math.PI) / 180 : value;
}

function renderTable() {
  Object.entries(valueTargets).forEach(([group, targets]) => {
    const view = state.views[group];
    const suppressedAxes = view === "xyz" ? ["all"] : view === "all" ? ["x", "y", "z"] : [];

    Object.entries(targets).forEach(([axis, cell]) => {
      const isSuppressed = suppressedAxes.includes(axis);
      const raw = state.motion[group][axis];
      const converted = (() => {
        if (group === "acceleration") {
          return toAccelerationUnits(raw);
        }

        if (group === "speed") {
          return toSpeedUnits(raw);
        }

        return toRotationUnits(raw);
      })();

      cell.textContent = isSuppressed ? "--" : formatValue(converted, state.decimals[axis]);
      cell.classList.toggle("is-suppressed", isSuppressed);
    });
  });
}

function buildMotionOverlay() {
  if (!motionOverlay) {
    return;
  }

  motionOverlay.innerHTML = "";

  const lines = [
    { lane: 0, track: 0, drift: 90, delay: "-0.2s", duration: "1.6s" },
    { lane: 1, track: 2, drift: 120, delay: "-1.1s", duration: "1.45s" },
    { lane: 2, track: 4, drift: 84, delay: "-0.4s", duration: "1.8s" },
    { lane: 3, track: 1, drift: 132, delay: "-1.6s", duration: "1.35s" },
    { lane: 4, track: 5, drift: 110, delay: "-0.7s", duration: "1.55s" },
    { lane: 5, track: 3, drift: 102, delay: "-1.3s", duration: "1.72s" },
    { lane: 6, track: 6, drift: 140, delay: "-0.9s", duration: "1.28s" },
    { lane: 7, track: 2, drift: 118, delay: "-0.15s", duration: "1.62s" },
    { lane: 0.5, track: 6.8, drift: 76, delay: "-1.7s", duration: "1.94s" },
    { lane: 1.8, track: 7.4, drift: 95, delay: "-0.55s", duration: "1.52s" },
    { lane: 3.4, track: 7.8, drift: 104, delay: "-1.25s", duration: "1.46s" },
    { lane: 5.1, track: 0.8, drift: 88, delay: "-0.85s", duration: "1.88s" },
    { lane: 6.7, track: 4.6, drift: 126, delay: "-1.45s", duration: "1.34s" },
    { lane: 7.6, track: 6.1, drift: 98, delay: "-0.32s", duration: "1.68s" },
  ];

  lines.forEach((line) => {
    const element = document.createElement("span");
    element.className = "speedline";
    element.style.setProperty("--line-left", `${6 + (line.lane * 11)}%`);
    element.style.setProperty("--line-top", `${8 + (line.track * 11)}%`);
    element.style.setProperty("--drift-from", `${line.drift * -1}px`);
    element.style.setProperty("--drift-mid", `${(line.drift * 0.35).toFixed(2)}px`);
    element.style.setProperty("--drift-to", `${(line.drift * 1.2).toFixed(2)}px`);
    element.style.setProperty("--delay", line.delay);
    element.style.setProperty("--duration", line.duration);
    motionOverlay.appendChild(element);
  });
}

function computeMotionTargets() {
  const acceleration = state.motion.acceleration;
  const speed = state.motion.speed;
  const visuals = state.visuals;
  const accelVectorX = Number.isFinite(acceleration.x) ? acceleration.x : 0;
  const accelVectorY = Number.isFinite(acceleration.y) ? acceleration.y : 0;
  const speedVectorX = Number.isFinite(speed.x) ? speed.x : 0;
  const speedVectorY = Number.isFinite(speed.y) ? speed.y : 0;
  const vectorX = accelVectorX * 1.1 + speedVectorX * 0.45;
  const vectorY = accelVectorY * 1.1 + speedVectorY * 0.45;
  const accelStrength = clamp((acceleration.all ?? 0) / 12, 0, 1);
  const speedStrength = clamp((speed.all ?? 0) / 9, 0, 1);
  const rotationStrength = clamp(visuals.rotationImpulse / 40, 0, 1);
  const movementStrength = clamp((accelStrength * 0.56) + (speedStrength * 0.28) + (rotationStrength * 0.4), 0, 1);
  const hasDirection = Math.abs(vectorX) + Math.abs(vectorY) > 0.01;
  const targetAngle = hasDirection ? Math.atan2(vectorY, vectorX) : visuals.targetAngle;

  visuals.targetStrength = movementStrength;
  visuals.targetShiftX = clamp(vectorX * -1.65, -18, 18);
  visuals.targetShiftY = clamp(vectorY * -1.65, -18, 18);
  visuals.targetRotate = clamp((visuals.rotationImpulse * 0.18) + (vectorX * -0.65), -8, 8);
  visuals.targetAngle = targetAngle;
  state.timing.visualInputTimestamp = performance.now();
}

function applyMotionVisualStyles() {
  const visuals = state.visuals;
  const blur = clamp(visuals.strength * 1.1, 0, 1.1);
  const speedlineOpacity = clamp((visuals.strength * 0.92) + 0.02, 0, 0.96);
  const haloOpacity = clamp(visuals.strength * 0.82, 0, 0.82);
  const angleDegrees = `${(visuals.angle * (180 / Math.PI)).toFixed(2)}deg`;

  document.documentElement.style.setProperty("--motion-strength", visuals.strength.toFixed(3));
  document.documentElement.style.setProperty("--content-shift-x", `${(visuals.shiftX * 0.36).toFixed(2)}px`);
  document.documentElement.style.setProperty("--content-shift-y", `${(visuals.shiftY * 0.36).toFixed(2)}px`);
  document.documentElement.style.setProperty("--content-rotate", `${(visuals.rotate * 0.18).toFixed(2)}deg`);
  document.documentElement.style.setProperty("--card-blur", `${blur.toFixed(2)}px`);
  document.documentElement.style.setProperty("--trail-shift-x", `${(visuals.shiftX * -0.74).toFixed(2)}px`);
  document.documentElement.style.setProperty("--trail-shift-y", `${(visuals.shiftY * -0.74).toFixed(2)}px`);
  document.documentElement.style.setProperty("--trail-rotate", `${(visuals.rotate * -0.34).toFixed(2)}deg`);
  document.documentElement.style.setProperty("--speedline-angle", angleDegrees);
  document.documentElement.style.setProperty("--speedline-opacity", speedlineOpacity.toFixed(3));
  document.documentElement.style.setProperty("--speedline-length", `${Math.round(90 + visuals.strength * 170)}px`);
  document.documentElement.style.setProperty("--speedline-thickness", `${(1 + visuals.strength * 2.3).toFixed(2)}px`);
  document.documentElement.style.setProperty("--speedline-shift-x", `${(visuals.shiftX * -1.1).toFixed(2)}px`);
  document.documentElement.style.setProperty("--speedline-shift-y", `${(visuals.shiftY * -1.1).toFixed(2)}px`);
  document.documentElement.style.setProperty("--speedline-trail-shift-x", `${(visuals.shiftX * 0.88).toFixed(2)}px`);
  document.documentElement.style.setProperty("--halo-opacity", haloOpacity.toFixed(3));
  document.documentElement.style.setProperty("--trail-opacity", (visuals.strength * 0.55).toFixed(3));
  document.documentElement.style.setProperty("--trail-blur", `${(blur * 8.5).toFixed(2)}px`);
  document.documentElement.style.setProperty("--speedline-line-opacity", clamp(0.18 + visuals.strength * 0.82, 0, 1).toFixed(3));
  document.documentElement.style.setProperty("--speedline-scale", `${(0.6 + visuals.strength * 0.85).toFixed(3)}`);
  document.documentElement.style.setProperty("--speedline-peak-scale", `${(0.95 + visuals.strength * 0.8).toFixed(3)}`);
  document.documentElement.style.setProperty("--overlay-halo-bright", (haloOpacity * 0.9).toFixed(3));
  document.documentElement.style.setProperty("--overlay-halo-soft", (haloOpacity * 0.5).toFixed(3));
  document.documentElement.style.setProperty("--overlay-streak-soft", (haloOpacity * 0.32).toFixed(3));
  document.documentElement.style.setProperty("--overlay-streak-bright", (haloOpacity * 0.58).toFixed(3));
}

function stepMotionEffects(timestamp) {
  const visuals = state.visuals;

  if (timestamp - state.timing.visualInputTimestamp > 120) {
    visuals.targetStrength *= 0.92;
    visuals.targetShiftX *= 0.88;
    visuals.targetShiftY *= 0.88;
    visuals.targetRotate *= 0.88;
    visuals.rotationImpulse *= 0.9;

    if (Math.abs(visuals.targetStrength) < 0.001) {
      visuals.targetStrength = 0;
    }
    if (Math.abs(visuals.targetShiftX) < 0.01) {
      visuals.targetShiftX = 0;
    }
    if (Math.abs(visuals.targetShiftY) < 0.01) {
      visuals.targetShiftY = 0;
    }
    if (Math.abs(visuals.targetRotate) < 0.01) {
      visuals.targetRotate = 0;
    }
  }

  visuals.strength = lerp(visuals.strength, visuals.targetStrength, 0.18);
  visuals.shiftX = lerp(visuals.shiftX, visuals.targetShiftX, 0.18);
  visuals.shiftY = lerp(visuals.shiftY, visuals.targetShiftY, 0.18);
  visuals.rotate = lerp(visuals.rotate, visuals.targetRotate, 0.16);
  visuals.angle = lerp(visuals.angle, visuals.targetAngle, 0.16);
  applyMotionVisualStyles();
  window.requestAnimationFrame(stepMotionEffects);
}

function updateTheme() {
  const root = document.documentElement;
  const backgroundText = pickReadableText(state.theme.background);
  const surfaceText = pickReadableText(state.theme.surface);
  const muted = mix(surfaceText, state.theme.surface, 0.4);
  const border = mix(surfaceText, state.theme.surface, 0.84);
  const borderStrong = mix(surfaceText, state.theme.surface, 0.74);

  root.style.setProperty("--background-color", state.theme.background);
  root.style.setProperty("--background-text", backgroundText);
  root.style.setProperty("--surface-color", state.theme.surface);
  root.style.setProperty("--surface-text", surfaceText);
  root.style.setProperty("--surface-muted", muted);
  root.style.setProperty("--line-color", border);
  root.style.setProperty("--line-strong", borderStrong);
}

function buildPalette(container, target) {
  container.innerHTML = "";
  const selected = state.theme[target];

  brightnessStops.forEach((lightness, rowIndex) => {
    hueStops.forEach(({ h, s }, columnIndex) => {
      const color = hslToHex(h, s, lightness);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.style.background = color;
      button.setAttribute("aria-label", `${target} colour row ${rowIndex + 1}, column ${columnIndex + 1}`);
      button.classList.toggle("selected", color.toLowerCase() === selected.toLowerCase());
      button.addEventListener("click", () => {
        state.theme[target] = color;
        updateTheme();
        buildPalettes();
        savePreferences();
      });
      container.appendChild(button);
    });

    const grey = hslToHex(0, 0, greyStops[rowIndex]);
    const greyButton = document.createElement("button");
    greyButton.type = "button";
    greyButton.className = "swatch";
    greyButton.style.background = grey;
    greyButton.setAttribute("aria-label", `${target} greyscale row ${rowIndex + 1}`);
    greyButton.classList.toggle("selected", grey.toLowerCase() === selected.toLowerCase());
    greyButton.addEventListener("click", () => {
      state.theme[target] = grey;
      updateTheme();
      buildPalettes();
      savePreferences();
    });
    container.appendChild(greyButton);
  });
}

function buildPalettes() {
  buildPalette(backgroundPalette, "background");
  buildPalette(surfacePalette, "surface");
}

function openSettings() {
  settingsSheet.classList.remove("hidden");
  settingsSheet.setAttribute("aria-hidden", "false");
}

function closeSettings() {
  settingsSheet.classList.add("hidden");
  settingsSheet.setAttribute("aria-hidden", "true");
}

function syncControls() {
  document.querySelectorAll("[data-decimals-target]").forEach((select) => {
    select.value = String(state.decimals[select.dataset.decimalsTarget]);
  });

  document.querySelectorAll("[data-group-unit]").forEach((select) => {
    select.value = state.units[select.dataset.groupUnit];
  });

  document.querySelectorAll("[data-group-view]").forEach((select) => {
    select.value = state.views[select.dataset.groupView];
  });
}

function resetSpeed() {
  state.motion.speed = { x: 0, y: 0, z: 0, all: 0 };
  state.timing.motionTimestamp = null;
  state.visuals.targetStrength = 0;
  state.visuals.targetShiftX = 0;
  state.visuals.targetShiftY = 0;
  state.visuals.targetRotate = 0;
  renderTable();
  updateStatus("Estimated speed was reset to zero.", "success");
}

function applyMotion(event) {
  const now = event.timeStamp || performance.now();
  const source = event.acceleration ?? event.accelerationIncludingGravity;
  const current = {
    x: source?.x ?? null,
    y: source?.y ?? null,
    z: source?.z ?? null,
  };

  state.motion.acceleration = {
    ...current,
    all: magnitude(current),
  };

  if (Number.isFinite(current.x) && Number.isFinite(current.y) && Number.isFinite(current.z)) {
    if (state.timing.motionTimestamp !== null) {
      const elapsedSeconds = clamp((now - state.timing.motionTimestamp) / 1000, 0, 0.25);
      const threshold = 0.08;
      const nextSpeed = { ...state.motion.speed };

      ["x", "y", "z"].forEach((axis) => {
        const acceleration = Math.abs(current[axis]) < threshold ? 0 : current[axis];
        nextSpeed[axis] += acceleration * elapsedSeconds;

        if (acceleration === 0) {
          nextSpeed[axis] *= 0.94;
        }

        if (Math.abs(nextSpeed[axis]) < 0.01) {
          nextSpeed[axis] = 0;
        }
      });

      nextSpeed.all = magnitude(nextSpeed) ?? 0;
      state.motion.speed = nextSpeed;
    }

    state.timing.motionTimestamp = now;
  }

  computeMotionTargets();
  renderTable();
}

function applyOrientation(event) {
  const angles = {
    x: event.beta ?? null,
    y: event.gamma ?? null,
    z: event.alpha ?? null,
  };

  state.motion.rotation = {
    ...angles,
    all: magnitude(angles),
  };

  const previous = state.visuals.lastOrientation;
  const alphaDelta = Math.abs(normalizeAngleDelta(angles.z, previous?.z));
  const betaDelta = Math.abs(normalizeAngleDelta(angles.x, previous?.x));
  const gammaDelta = Math.abs(normalizeAngleDelta(angles.y, previous?.y));

  state.visuals.rotationImpulse = clamp(Math.sqrt(alphaDelta ** 2 + betaDelta ** 2 + gammaDelta ** 2), 0, 80);
  state.visuals.lastOrientation = angles;
  computeMotionTargets();
  renderTable();
}

async function requestSensorPermissions() {
  if (state.sensorsEnabled) {
    updateStatus("Sensors are already active. Move your phone to see live values.", "success");
    return;
  }

  const motionPermission = typeof DeviceMotionEvent !== "undefined"
    && typeof DeviceMotionEvent.requestPermission === "function";
  const orientationPermission = typeof DeviceOrientationEvent !== "undefined"
    && typeof DeviceOrientationEvent.requestPermission === "function";

  try {
    const permissions = [];

    if (motionPermission) {
      permissions.push(DeviceMotionEvent.requestPermission());
    }

    if (orientationPermission) {
      permissions.push(DeviceOrientationEvent.requestPermission());
    }

    if (permissions.length > 0) {
      const results = await Promise.all(permissions);
      if (results.some((result) => result !== "granted")) {
        throw new Error("Motion permission was denied.");
      }
    }

    if (!("DeviceMotionEvent" in window) && !("DeviceOrientationEvent" in window)) {
      throw new Error("This browser does not expose the required motion sensor APIs.");
    }

    window.addEventListener("devicemotion", applyMotion);
    window.addEventListener("deviceorientation", applyOrientation);
    state.sensorsEnabled = true;
    updateStatus("Sensors are active. Move your phone to see live values.", "success");
  } catch (error) {
    updateStatus(error.message || "Sensor access could not be enabled.", "danger");
  }
}

function attachEvents() {
  document.getElementById("enableButton").addEventListener("click", requestSensorPermissions);
  document.getElementById("resetButton").addEventListener("click", resetSpeed);
  document.getElementById("settingsButton").addEventListener("click", openSettings);

  document.querySelectorAll("[data-close-settings]").forEach((element) => {
    element.addEventListener("click", closeSettings);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !settingsSheet.classList.contains("hidden")) {
      closeSettings();
    }
  });

  document.querySelectorAll("[data-decimals-target]").forEach((select) => {
    select.addEventListener("change", (event) => {
      state.decimals[event.target.dataset.decimalsTarget] = Number(event.target.value);
      savePreferences();
      renderTable();
    });
  });

  document.querySelectorAll("[data-group-unit]").forEach((select) => {
    select.addEventListener("change", (event) => {
      state.units[event.target.dataset.groupUnit] = event.target.value;
      savePreferences();
      renderTable();
    });
  });

  document.querySelectorAll("[data-group-view]").forEach((select) => {
    select.addEventListener("change", (event) => {
      state.views[event.target.dataset.groupView] = event.target.value;
      savePreferences();
      renderTable();
    });
  });
}

restorePreferences();
syncControls();
updateTheme();
buildPalettes();
buildMotionOverlay();
attachEvents();
renderTable();
window.requestAnimationFrame(stepMotionEffects);
