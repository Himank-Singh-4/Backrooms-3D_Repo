const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;

const miniCanvas = document.getElementById('minimap');
const mctx = miniCanvas.getContext('2d');

const overlay = document.getElementById('overlay-screen');
const titleText = document.getElementById('title-text');
const descText = document.getElementById('desc-text');
const startBtn = document.getElementById('start-btn');
const staminaBar = document.getElementById('stamina-bar');
const timerEl = document.getElementById('timer');
const distEl = document.getElementById('dist-indicator');
const zoneLabel = document.getElementById('zone-label');
const coordsEl = document.getElementById('coords');
const zoneBanner = document.getElementById('zone-banner');

// --- WORLD SIZE: 160x160 = 25,600 tiles (100x the original 16x16 = 256 tiles) ---
const MAP_SIZE = 160;
const map = new Uint8Array(MAP_SIZE * MAP_SIZE);      // Wall IDs
const floorMap = new Uint8Array(MAP_SIZE * MAP_SIZE); // 0 = carpet, 1 = water pool, 2 = tile dry, 3 = infinite shaft void

// Wall IDs:
// 0 = empty
// 1 = Level 0 Yellow Wallpaper
// 2 = Stained Pillar / Moldy Wallpaper
// 3 = Green EXIT Door
// 4 = Poolroom White/Aqua Ceramic Tile
// 5 = Atrium Steel Door (opens to Square Infinite Corridors!)
// 6 = Atrium Concrete/Window Balustrade Wall

const idx = (x, y) => y * MAP_SIZE + x;
const getWall = (x, y) => (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) ? 1 : map[idx(x, y)];
const getFloor = (x, y) => (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) ? 0 : floorMap[idx(x, y)];

// Player & Zones
const SPAWN = { x: 12.5, y: 12.5 };
const EXIT_POS = { x: 151.5, y: 151.5 };
const ATRIUM_DOOR = { x: 80, y: 46 }; // Door into the Infinite Square Corridors
const ATRIUM_CENTER = { x: 112, y: 46 };

let player = {
  x: SPAWN.x, y: SPAWN.y,
  dirX: 1, dirY: 0,
  planeX: 0, planeY: 0.66,
  stamina: 100,
  bobPhase: 0,
  bobOffset: 0
};

// Multiple wandering entities across the huge map
let entities = [
  { x: 45.5, y: 18.5, speed: 1.05 },
  { x: 110.5, y: 120.5, speed: 1.1 },
  { x: 35.5, y: 115.5, speed: 0.95 }
];

// Deterministic procedural world generation
function generateWorld() {
  // Fill everything with Level 0 yellow walls first
  map.fill(1);
  floorMap.fill(0);

  // Outer border remains solid
  const carve = (x, y, wallVal = 0, floorVal = 0) => {
    if (x > 0 && y > 0 && x < MAP_SIZE - 1 && y < MAP_SIZE - 1) {
      map[idx(x, y)] = wallVal;
      floorMap[idx(x, y)] = floorVal;
    }
  };

  // 1. Carve very long grand corridors stretching across the 160x160 map
  const hCorridors = [12, 30, 46, 72, 96, 122, 148];
  const vCorridors = [12, 36, 62, 80, 108, 134, 151];

  for (const hy of hCorridors) {
    for (let x = 4; x < MAP_SIZE - 4; x++) {
      for (let w = -1; w <= 1; w++) carve(x, hy + w, 0, 0);
      // Periodic pillars along the massive corridors
      if (x % 14 === 0) carve(x, hy, 2, 0);
    }
  }
  for (const vx of vCorridors) {
    for (let y = 4; y < MAP_SIZE - 4; y++) {
      for (let w = -1; w <= 1; w++) carve(vx + w, y, 0, 0);
      if (y % 14 === 0) carve(vx, y, 2, 0);
    }
  }

  // 2. Carve random secondary backrooms halls & alcoves
  let seed = 1337;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  for (let i = 0; i < 420; i++) {
    const rx = Math.floor(rand() * (MAP_SIZE - 16)) + 8;
    const ry = Math.floor(rand() * (MAP_SIZE - 16)) + 8;
    const rw = Math.floor(rand() * 14) + 3;
    const rh = Math.floor(rand() * 14) + 3;
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        if (rand() > 0.08) carve(x, y, 0, 0);
      }
    }
  }

  // 3. ZONE: SWIMMING POOLS (Level 37 / Poolrooms)
  // Large tiled hall in the southwest quadrant (x: 16..68, y: 82..136)
  for (let y = 82; y <= 136; y++) {
    for (let x = 16; x <= 68; x++) {
      if (y === 82 || y === 136 || x === 16 || x === 68) {
        // Leave openings connecting to long corridors
        if ((y === 96 || y === 122) || (x === 36 || x === 62)) {
          carve(x, y, 0, 2);
        } else {
          carve(x, y, 4, 2);
        }
      } else {
        // Dry tiled walkways around deep cyan swimming pools
        const inPool1 = (x >= 22 && x <= 44 && y >= 88 && y <= 114);
        const inPool2 = (x >= 49 && x <= 64 && y >= 88 && y <= 130);
        const inPool3 = (x >= 22 && x <= 44 && y >= 119 && y <= 132);
        const isWater = inPool1 || inPool2 || inPool3;

        // Tiled columns emerging from the pool water
        const isPillar = ((x === 28 || x === 38) && (y === 94 || y === 108)) ||
                         ((x === 56) && (y === 98 || y === 112 || y === 124));
        if (isPillar) carve(x, y, 4, 1);
        else carve(x, y, 0, isWater ? 1 : 2);
      }
    }
  }

  // 4. ZONE: SQUARE CORRIDORS WITH INFINITE FLOORS ABOVE & BELOW
  // Located east of the main x=80 corridor (x: 80..144, y: 14..78)
  for (let y = 14; y <= 78; y++) {
    for (let x = 81; x <= 144; x++) {
      if (y === 14 || y === 78 || x === 81 || x === 144) {
        carve(x, y, 6, 2);
      } else {
        // Nested square walkways surrounding an infinite vertical shaft!
        const dx = Math.abs(x - ATRIUM_CENTER.x);
        const dy = Math.abs(y - ATRIUM_CENTER.y);
        const ringDist = Math.max(dx, dy);

        // Outer square corridor (ringDist 25..31), Middle balcony (15..19), Inner shaft (0..14)
        if (ringDist < 15) {
          // Open vertical void showing infinite floors above & below
          carve(x, y, 0, 3);
        } else if (ringDist === 15) {
          // Open railing edge (still walkable walkway with infinite drop view)
          carve(x, y, 0, 2);
        } else if (ringDist >= 16 && ringDist <= 19) {
          // Square corridor balcony
          carve(x, y, 0, 2);
        } else if (ringDist === 20) {
          // Columns separating outer square corridor from inner balcony
          if ((dx + dy) % 6 === 0 || (dx === 0 || dy === 0)) carve(x, y, 0, 2);
          else carve(x, y, 6, 2);
        } else {
          carve(x, y, 0, 2);
        }
      }
    }
  }

  // Place the special Steel Door at (80, 46) leading into the Infinite Square Corridors
  carve(81, 46, 0, 2);
  carve(81, 45, 0, 2);
  carve(81, 47, 0, 2);
  carve(ATRIUM_DOOR.x, ATRIUM_DOOR.y, 5, 2);
  carve(ATRIUM_DOOR.x - 1, ATRIUM_DOOR.y, 0, 0);

  // Place Exit Door at far southeast corner
  carve(Math.floor(EXIT_POS.x), Math.floor(EXIT_POS.y), 3, 2);
  carve(Math.floor(EXIT_POS.x) - 1, Math.floor(EXIT_POS.y), 0, 0);
}
generateWorld();

// --- PROCEDURAL 64x64 TEXTURES ---
const TEX_SIZE = 64;
const textures = {};

function generateTextures() {
  for (let id = 1; id <= 6; id++) textures[id] = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const i = (y * TEX_SIZE + x) * 4;
      const noise = (Math.random() - 0.5) * 12;

      // 1: Classic damp yellow wallpaper
      let r = 204, g = 190, b = 105;
      if (x % 16 < 3) { r -= 18; g -= 16; b -= 12; }
      if (((x + y) % 16 === 0 || (x - y + 64) % 16 === 0) && x % 16 >= 3) { r -= 8; g -= 8; b -= 5; }
      if (y > 57) { r = 105; g = 92; b = 52; }
      else if (y > 46) { const d = (y - 46) * 2.3; r -= d; g -= d; b -= d * 0.7; }
      if (y < 4) { r -= 25; g -= 25; b -= 15; }
      setTex(1, i, r + noise, g + noise, b + noise);

      // 2: Stained pillar wallpaper
      let r2 = 168, g2 = 154, b2 = 82;
      if (x % 8 === 0) { r2 -= 14; g2 -= 14; b2 -= 10; }
      if (Math.sin(x * 0.2) * Math.cos(y * 0.15) > 0.45) { r2 -= 24; g2 -= 20; b2 -= 12; }
      if (y > 56) { r2 = 82; g2 = 72; b2 = 40; }
      setTex(2, i, r2 + noise, g2 + noise, b2 + noise);

      // 3: Green Exit Door
      let r3 = 35, g3 = 185, b3 = 75;
      if (x < 6 || x > 57 || y < 6) { r3 = 18; g3 = 50; b3 = 24; }
      if (x > 18 && x < 46 && y > 14 && y < 30) { r3 = 160; g3 = 255; b3 = 175; }
      setTex(3, i, r3 + noise * 0.3, g3 + noise * 0.3, b3 + noise * 0.3);

      // 4: Poolroom ceramic white/aqua tile
      let r4 = 212, g4 = 232, b4 = 235;
      if (x % 16 === 0 || y % 16 === 0) { r4 = 120; g4 = 158; b4 = 168; }
      if (y > 50) { r4 -= 16; g4 += 8; b4 += 18; } // wet lower rim
      setTex(4, i, r4 + noise * 0.4, g4 + noise * 0.4, b4 + noise * 0.4);

      // 5: Heavy Atrium Steel Door (glows slightly cool blue-white)
      let r5 = 70, g5 = 82, b5 = 98;
      if (x < 5 || x > 58 || y < 5) { r5 = 35; g5 = 42; b5 = 52; }
      if (x > 18 && x < 46 && y > 14 && y < 32) { r5 = 170; g5 = 215; b5 = 255; } // frosted window
      if (x > 48 && x < 54 && y > 34 && y < 40) { r5 = 230; g5 = 215; b5 = 140; } // handle
      setTex(5, i, r5 + noise * 0.5, g5 + noise * 0.5, b5 + noise * 0.5);

      // 6: Atrium Courtyard Wall (concrete + glowing yellow square windows)
      let r6 = 178, g6 = 178, b6 = 172;
      if (x % 32 === 0 || y % 32 === 0) { r6 -= 20; g6 -= 20; b6 -= 20; }
      const inWindow = (x > 12 && x < 52 && y > 12 && y < 50);
      if (inWindow) {
        r6 = 235; g6 = 230; b6 = 185;
        if (x > 30 && x < 34) { r6 = 110; g6 = 110; b6 = 108; }
        if (y > 29 && y < 33) { r6 = 110; g6 = 110; b6 = 108; }
      }
      setTex(6, i, r6 + noise * 0.3, g6 + noise * 0.3, b6 + noise * 0.3);
    }
  }
}

function setTex(id, i, r, g, b) {
  textures[id][i] = Math.max(0, Math.min(255, r));
  textures[id][i + 1] = Math.max(0, Math.min(255, g));
  textures[id][i + 2] = Math.max(0, Math.min(255, b));
  textures[id][i + 3] = 255;
}
generateTextures();

// --- AUDIO ---
let audioCtx = null, humGain = null;
function initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const osc1 = audioCtx.createOscillator();
  const osc2 = audioCtx.createOscillator();
  humGain = audioCtx.createGain();
  osc1.type = 'sawtooth'; osc1.frequency.value = 60;
  osc2.type = 'triangle'; osc2.frequency.value = 120;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 240;
  humGain.gain.value = 0.035;
  osc1.connect(filter); osc2.connect(filter);
  filter.connect(humGain); humGain.connect(audioCtx.destination);
  osc1.start(); osc2.start();
}

// --- STATE ---
let gameState = 'menu';
let keys = {};
let lastTime = 0, elapsed = 0, currentZone = '';
let zBuffer = new Float32Array(W);
let flicker = 1.0;

function showZoneBanner(text) {
  zoneBanner.textContent = text;
  zoneBanner.style.opacity = '1';
  clearTimeout(window._bannerTimer);
  window._bannerTimer = setTimeout(() => zoneBanner.style.opacity = '0', 2600);
}

function resetGame() {
  player = {
    x: SPAWN.x, y: SPAWN.y,
    dirX: 1, dirY: 0,
    planeX: 0, planeY: 0.66,
    stamina: 100, bobPhase: 0, bobOffset: 0
  };
  entities = [
    { x: 45.5, y: 18.5, speed: 1.05 },
    { x: 110.5, y: 120.5, speed: 1.1 },
    { x: 35.5, y: 115.5, speed: 0.95 }
  ];
  elapsed = 0;
  currentZone = '';
  gameState = 'playing';
  overlay.style.display = 'none';
  initAudio();
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

startBtn.addEventListener('click', () => { resetGame(); canvas.requestPointerLock?.(); });
canvas.addEventListener('click', () => { if (gameState === 'playing') canvas.requestPointerLock?.(); });

window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'KeyE' && gameState === 'playing') interactDoor();
});
window.addEventListener('keyup', e => keys[e.code] = false);
window.addEventListener('mousemove', e => {
  if (gameState !== 'playing' || document.pointerLockElement !== canvas) return;
  rotatePlayer(e.movementX * 0.0025);
});

function rotatePlayer(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const ox = player.dirX;
  player.dirX = player.dirX * c - player.dirY * s;
  player.dirY = ox * s + player.dirY * c;
  const opx = player.planeX;
  player.planeX = player.planeX * c - player.planeY * s;
  player.planeY = opx * s + player.planeY * c;
}

function isWalkable(x, y) {
  const mx = Math.floor(x), my = Math.floor(y);
  const w = getWall(mx, my);
  const f = getFloor(mx, my);
  // Prevent walking into walls or straight into the bottomless atrium void
  return w === 0 && f !== 3;
}

function interactDoor() {
  const checkX = Math.floor(player.x + player.dirX * 1.1);
  const checkY = Math.floor(player.y + player.dirY * 1.1);
  if (getWall(checkX, checkY) === 5 || Math.hypot(player.x - ATRIUM_DOOR.x, player.y - ATRIUM_DOOR.y) < 2.2) {
    // Open door & step inside the Infinite Square Corridors
    map[idx(ATRIUM_DOOR.x, ATRIUM_DOOR.y)] = 0;
    if (player.x < ATRIUM_DOOR.x) {
      player.x = ATRIUM_DOOR.x + 2.5;
      player.y = ATRIUM_DOOR.y + 0.5;
    } else {
      player.x = ATRIUM_DOOR.x - 1.5;
      player.y = ATRIUM_DOOR.y + 0.5;
    }
    showZoneBanner('INFINITE SQUARE CORRIDORS');
  }
}

function update(dt) {
  if (gameState !== 'playing') return;
  elapsed += dt;

  const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const secs = String(Math.floor(elapsed % 60)).padStart(2, '0');
  timerEl.textContent = `${mins}:${secs}`;
  coordsEl.textContent = `POS: ${Math.floor(player.x)}, ${Math.floor(player.y)}`;

  // Detect Zone
  const px = Math.floor(player.x), py = Math.floor(player.y);
  const inAtrium = (px >= 81 && px <= 144 && py >= 14 && py <= 78);
  const inPool = (px >= 16 && px <= 68 && py >= 82 && py <= 136);
  const newZone = inAtrium ? 'ATRIUM // INFINITE FLOORS' : inPool ? 'LEVEL 37 // POOLROOMS' : 'LEVEL 0 // LONG CORRIDORS';
  if (newZone !== currentZone) {
    currentZone = newZone;
    zoneLabel.textContent = `ZONE: ${newZone}`;
    showZoneBanner(newZone);
  }

  // Flicker effect (calmer in Poolrooms & Atrium)
  if (inPool || inAtrium) flicker = 1.0;
  else if (Math.random() < 0.025) flicker = 0.72 + Math.random() * 0.28;
  else flicker += (1.0 - flicker) * 0.12;

  const rotSpeed = 2.4 * dt;
  if (keys['ArrowLeft'] || keys['KeyQ']) rotatePlayer(-rotSpeed);
  if (keys['ArrowRight']) rotatePlayer(rotSpeed);

  let moveX = 0, moveY = 0;
  if (keys['KeyW'] || keys['ArrowUp']) { moveX += player.dirX; moveY += player.dirY; }
  if (keys['KeyS'] || keys['ArrowDown']) { moveX -= player.dirX; moveY -= player.dirY; }
  if (keys['KeyA']) { moveX += player.dirY; moveY -= player.dirX; }
  if (keys['KeyD']) { moveX -= player.dirY; moveY += player.dirX; }

  const inWater = getFloor(px, py) === 1;
  const isMoving = moveX !== 0 || moveY !== 0;
  const isSprinting = (keys['ShiftLeft'] || keys['ShiftRight']) && isMoving && player.stamina > 0;
  const baseSpeed = inWater ? 1.6 : (isSprinting ? 4.4 : 2.6);
  const speed = baseSpeed * dt;

  if (isSprinting) player.stamina = Math.max(0, player.stamina - 24 * dt);
  else player.stamina = Math.min(100, player.stamina + 16 * dt);
  staminaBar.style.width = `${player.stamina}%`;

  if (isMoving) {
    const len = Math.hypot(moveX, moveY);
    const nx = player.x + (moveX / len) * speed;
    const ny = player.y + (moveY / len) * speed;
    const pad = 0.25;
    if (isWalkable(nx + (moveX > 0 ? pad : -pad), player.y)) player.x = nx;
    if (isWalkable(player.x, ny + (moveY > 0 ? pad : -pad))) player.y = ny;

    if (Math.hypot(player.x - EXIT_POS.x, player.y - EXIT_POS.y) < 1.3) {
      gameState = 'won';
      document.exitPointerLock?.();
      titleText.textContent = 'YOU ESCAPED';
      titleText.style.color = '#80ff95';
      descText.innerHTML = `You traversed the massive complex in <strong>${mins}:${secs}</strong>.`;
      startBtn.textContent = 'PLAY AGAIN';
      overlay.style.display = 'flex';
      return;
    }

    player.bobPhase += dt * (isSprinting ? 14 : 9);
    player.bobOffset = Math.sin(player.bobPhase) * (inWater ? 2 : (isSprinting ? 5.5 : 3));
  } else {
    player.bobOffset *= 0.85;
  }

  const exitDist = Math.round(Math.hypot(EXIT_POS.x - player.x, EXIT_POS.y - player.y));
  distEl.textContent = `EXIT: ~${exitDist}m`;

  // Entity AI
  let minEntDist = 999;
  for (const ent of entities) {
    const dx = player.x - ent.x;
    const dy = player.y - ent.y;
    const d = Math.hypot(dx, dy);
    if (d < minEntDist) minEntDist = d;

    if (d < 0.55) {
      gameState = 'lost';
      document.exitPointerLock?.();
      titleText.textContent = 'CAUGHT';
      titleText.style.color = '#ff4a4a';
      descText.innerHTML = `An entity caught you after <strong>${mins}:${secs}</strong>.`;
      startBtn.textContent = 'TRY AGAIN';
      overlay.style.display = 'flex';
      return;
    }
    if (d < 32) {
      const es = ent.speed * dt;
      const ex = ent.x + (dx / d) * es;
      const ey = ent.y + (dy / d) * es;
      if (isWalkable(ex, ent.y)) ent.x = ex;
      if (isWalkable(ent.x, ey)) ent.y = ey;
    }
  }
  if (humGain) humGain.gain.value = 0.03 + Math.max(0, 1 - minEntDist / 10) * 0.09;
}

function render() {
  const imageData = ctx.createImageData(W, H);
  const data = imageData.data;

  const px = Math.floor(player.x), py = Math.floor(player.y);
  const inAtrium = (px >= 81 && px <= 144 && py >= 14 && py <= 78);
  const inPool = (px >= 16 && px <= 68 && py >= 82 && py <= 136);
  const time = elapsed;

  // 1. Floor & Ceiling gradient + water shimmer in Poolrooms
  for (let y = 0; y < H; y++) {
    const horizon = H / 2 + player.bobOffset;
    const isCeiling = y < horizon;
    const p = Math.abs(y - horizon);
    const depth = Math.min(1, p / (H / 2));
    const shade = Math.pow(depth, 0.8) * flicker;

    let r, g, b;
    if (inAtrium) {
      // Misty infinite vertical shaft ambiance
      r = (isCeiling ? 195 : 145) * shade + 12;
      g = (isCeiling ? 202 : 150) * shade + 14;
      b = (isCeiling ? 210 : 158) * shade + 18;
    } else if (inPool) {
      if (isCeiling) { r = 205 * shade; g = 225 * shade; b = 230 * shade; }
      else {
        const wave = Math.sin(y * 0.35 + time * 3.5) * 14;
        r = (50 + wave) * shade; g = (182 + wave) * shade; b = (205 + wave) * shade;
      }
    } else {
      if (isCeiling) { r = 165 * shade; g = 158 * shade; b = 100 * shade; }
      else { r = 128 * shade; g = 116 * shade; b = 62 * shade; }
    }

    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      data[i] = Math.max(0, Math.min(255, r));
      data[i + 1] = Math.max(0, Math.min(255, g));
      data[i + 2] = Math.max(0, Math.min(255, b));
      data[i + 3] = 255;
    }
  }

  // 2. Raycast Walls (DDA)
  for (let x = 0; x < W; x++) {
    const cameraX = (2 * x) / W - 1;
    const rayDirX = player.dirX + player.planeX * cameraX;
    const rayDirY = player.dirY + player.planeY * cameraX;

    let mapX = Math.floor(player.x);
    let mapY = Math.floor(player.y);

    const deltaDistX = rayDirX === 0 ? 1e30 : Math.abs(1 / rayDirX);
    const deltaDistY = rayDirY === 0 ? 1e30 : Math.abs(1 / rayDirY);

    let stepX, sideDistX;
    if (rayDirX < 0) { stepX = -1; sideDistX = (player.x - mapX) * deltaDistX; }
    else { stepX = 1; sideDistX = (mapX + 1.0 - player.x) * deltaDistX; }

    let stepY, sideDistY;
    if (rayDirY < 0) { stepY = -1; sideDistY = (player.y - mapY) * deltaDistY; }
    else { stepY = 1; sideDistY = (mapY + 1.0 - player.y) * deltaDistY; }

    let hit = 0, side = 0, steps = 0;
    while (hit === 0 && steps < 64) {
      if (sideDistX < sideDistY) { sideDistX += deltaDistX; mapX += stepX; side = 0; }
      else { sideDistY += deltaDistY; mapY += stepY; side = 1; }
      hit = getWall(mapX, mapY);
      steps++;
    }

    const perpWallDist = Math.max(0.05, side === 0 ? (sideDistX - deltaDistX) : (sideDistY - deltaDistY));
    zBuffer[x] = perpWallDist;

    const lineHeight = Math.floor(H / perpWallDist);
    let wallX = side === 0 ? (player.y + perpWallDist * rayDirY) : (player.x + perpWallDist * rayDirX);
    wallX -= Math.floor(wallX);

    let texX = Math.floor(wallX * TEX_SIZE);
    if (side === 0 && rayDirX > 0) texX = TEX_SIZE - texX - 1;
    if (side === 1 && rayDirY < 0) texX = TEX_SIZE - texX - 1;

    const tex = textures[hit] || textures[1];
    const step = TEX_SIZE / lineHeight;

    // INFINITE FLOORS ABOVE & BELOW for Atrium Wall ID 6!
    const drawTower = (hit === 6 && inAtrium);
    const minFloor = drawTower ? -5 : 0;
    const maxFloor = drawTower ? 5 : 0;

    for (let fl = minFloor; fl <= maxFloor; fl++) {
      const floorOffset = fl * lineHeight;
      let drawStart = Math.floor(-lineHeight / 2 + H / 2 + player.bobOffset + floorOffset);
      let drawEnd = Math.floor(lineHeight / 2 + H / 2 + player.bobOffset + floorOffset);
      if (drawEnd < 0 || drawStart >= H) continue;
      if (drawStart < 0) drawStart = 0;
      if (drawEnd >= H) drawEnd = H - 1;

      const verticalFade = drawTower ? Math.max(0.18, 1 - Math.abs(fl) * 0.16) : 1.0;
      let fog = Math.max(0.08, 1 - perpWallDist / (drawTower ? 48 : 18)) * verticalFade;
      if (side === 1) fog *= 0.8;
      fog *= flicker;

      let texPos = (drawStart - (H / 2 + player.bobOffset + floorOffset) + lineHeight / 2) * step;
      for (let y = drawStart; y < drawEnd; y++) {
        const texY = Math.floor(texPos) & (TEX_SIZE - 1);
        texPos += step;
        const ti = (texY * TEX_SIZE + texX) * 4;
        const di = (y * W + x) * 4;
        data[di]     = tex[ti] * fog;
        data[di + 1] = tex[ti + 1] * fog;
        data[di + 2] = tex[ti + 2] * fog;
        data[di + 3] = 255;
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // 3. Render Entities
  for (const ent of entities) {
    const sx = ent.x - player.x, sy = ent.y - player.y;
    const invDet = 1.0 / (player.planeX * player.dirY - player.dirX * player.planeY);
    const tx = invDet * (player.dirY * sx - player.dirX * sy);
    const ty = invDet * (-player.planeY * sx + player.planeX * sy);

    if (ty > 0.25 && ty < 22) {
      const screenX = Math.floor((W / 2) * (1 + tx / ty));
      const sh = Math.abs(Math.floor(H / ty));
      const sw = Math.floor(sh * 0.45);
      const startX = Math.floor(-sw / 2 + screenX);
      const endX = Math.floor(sw / 2 + screenX);
      const startY = Math.floor(-sh / 2 + H / 2 + player.bobOffset);

      for (let stripe = Math.max(0, startX); stripe < Math.min(W, endX); stripe++) {
        if (ty < zBuffer[stripe]) {
          const rx = (stripe - startX) / sw;
          if ((rx > 0.15 && rx < 0.35) || (rx > 0.65 && rx < 0.85) || (rx > 0.38 && rx < 0.62)) {
            const top = startY + (rx > 0.38 && rx < 0.62 ? 0 : sh * 0.15);
            ctx.fillStyle = `rgba(10, 8, 5, ${Math.max(0.2, 1 - ty / 18)})`;
            ctx.fillRect(stripe, top, 1, sh - (top - startY));
          }
          if ((rx > 0.42 && rx < 0.46) || (rx > 0.54 && rx < 0.58)) {
            ctx.fillStyle = '#ff3b3b';
            ctx.fillRect(stripe, startY + sh * 0.16, 1, Math.max(2, sh * 0.04));
          }
        }
      }
    }
  }

  renderMinimap();
}

function renderMinimap() {
  // Local zoomed radar (48x48 window centered on player) so the 160x160 world stays readable
  const view = 48;
  const half = view / 2;
  const s = miniCanvas.width / view;
  const startX = Math.floor(player.x) - half;
  const startY = Math.floor(player.y) - half;

  mctx.clearRect(0, 0, miniCanvas.width, miniCanvas.height);

  for (let dy = 0; dy < view; dy++) {
    for (let dx = 0; dx < view; dx++) {
      const mx = startX + dx, my = startY + dy;
      const w = getWall(mx, my);
      const f = getFloor(mx, my);
      if (w === 1 || w === 2) { mctx.fillStyle = 'rgba(204, 190, 105, 0.48)'; mctx.fillRect(dx * s, dy * s, s, s); }
      else if (w === 3) { mctx.fillStyle = '#4eff6e'; mctx.fillRect(dx * s, dy * s, s, s); }
      else if (w === 4) { mctx.fillStyle = '#9be8f0'; mctx.fillRect(dx * s, dy * s, s, s); }
      else if (w === 5) { mctx.fillStyle = '#75b8ff'; mctx.fillRect(dx * s, dy * s, s, s); }
      else if (w === 6) { mctx.fillStyle = '#c8ccc8'; mctx.fillRect(dx * s, dy * s, s, s); }
      else if (f === 1) { mctx.fillStyle = 'rgba(40, 175, 210, 0.45)'; mctx.fillRect(dx * s, dy * s, s, s); }
      else if (f === 3) { mctx.fillStyle = 'rgba(0, 0, 0, 0.75)'; mctx.fillRect(dx * s, dy * s, s, s); }
    }
  }

  // Player marker
  mctx.fillStyle = '#fff';
  mctx.beginPath();
  mctx.arc(half * s, half * s, 3, 0, Math.PI * 2);
  mctx.fill();
  mctx.strokeStyle = '#fff';
  mctx.beginPath();
  mctx.moveTo(half * s, half * s);
  mctx.lineTo((half + player.dirX * 2) * s, (half + player.dirY * 2) * s);
  mctx.stroke();

  // Nearby entities
  for (const ent of entities) {
    if (Math.hypot(ent.x - player.x, ent.y - player.y) < half) {
      mctx.fillStyle = '#ff3b3b';
      mctx.beginPath();
      mctx.arc((ent.x - startX) * s, (ent.y - startY) * s, 2.5, 0, Math.PI * 2);
      mctx.fill();
    }
  }
}

function loop(timestamp) {
  const dt = Math.min(0.05, (timestamp - lastTime) / 1000);
  lastTime = timestamp;
  update(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);