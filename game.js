/* ==========================
   Spixar Maze — Pixi & Chispas
   Laberinto cuadrado y aleatorio que llena el canvas
   ========================== */

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const ui = {
  time: document.getElementById("time"),
  score: document.getElementById("score"),
  restart: document.getElementById("restart"),
  modeSwitch: document.getElementById("modeSwitch"),
  joystickArea: document.getElementById("joystickArea"),
  joystick: document.getElementById("joystick"),
  knob: document.getElementById("knob"),
  overlay: document.getElementById("overlay"),
  overlayTitle: document.getElementById("overlayTitle"),
  finalScore: document.getElementById("finalScore"),
  playAgain: document.getElementById("playAgain"),
};

const ASSETS = {
  pixi: "pixi.png",
  coin: "chispa.png",
};

// ===============================
// ✅ AJUSTES IMPORTANTES (TAMAÑO / LLENADO)
// ===============================
const LAYOUT = {
  // Si quieres que el laberinto toque el borde del canvas, déjalo en 0
  boardPaddingPx: 0,

  // Mover manualmente el laberinto dentro del canvas (si algún día lo necesitas)
  offsetNudgeX: 0,
  offsetNudgeY: 0,

  // Escala del laberinto dentro del canvas (1.00 llena, 0.95 deja margen)
  tileScale: 0.90,

  // ======== ✅ LABERINTO ALEATORIO ========
  // Tamaño del laberinto en celdas (DEBE SER IMPAR)
  // Más grande => más complejo, tiles más pequeños
  mazeSize: 21, // prueba 21, 25, 31

  // Si quieres que siempre sea el mismo laberinto, pon una seed fija (ej: 12345)
  // Si lo dejas en null => aleatorio cada vez
  seed: null,
};

// ====== Ajustes del juego ======
const GAME = {
  timeLimit: 60,
  coinCount: 60,
  coinValue: 10,
  speed: 160,
  wallGlow: true,
};

let DPR = 1;

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  DPR = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  canvas.width = Math.floor(rect.width * DPR);
  canvas.height = Math.floor(rect.height * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}

const ro = new ResizeObserver(() => {
  // 1. ANTES de recalcular, averiguamos en qué celda de la cuadrícula (columna, fila) está cada uno
  let pc, ec, cc;
  if (gridCols && gridRows) {
    pc = cellFromPos(player.x, player.y);
    ec = enemies.map(e => cellFromPos(e.x, e.y));
    cc = coins.map(c => cellFromPos(c.x, c.y));
  }

  // 2. Ahora sí, actualizamos los tamaños del canvas y la cuadrícula
  resizeCanvas();
  computeLayout();

  // 3. DESPUÉS de recalcular, los ubicamos en el centro de esas mismas celdas
  if (gridCols && gridRows && pc) {
    // Re-anclar y actualizar el radio (hitbox) de Pixi
    const ppos = snapToCellCenter(pc.c, pc.r);
    player.x = ppos.x;
    player.y = ppos.y;
    player.r = Math.max(10, Math.floor(tile * 0.28)); // 🚨 CRUCIAL: Ajusta su colisión al nuevo tamaño

    // Re-anclar y actualizar el radio de los enemigos
    enemies.forEach((e, i) => {
      if(!ec[i]) return;
      const pos = snapToCellCenter(ec[i].c, ec[i].r);
      e.x = pos.x;
      e.y = pos.y;
      e.r = Math.max(10, Math.floor(tile * 0.28)) * ENEMY.sizeScale; // 🚨 CRUCIAL
    });

    // Re-anclar las chispas (monedas)
    coins.forEach((coin, i) => {
      if(!cc[i]) return;
      const pos = snapToCellCenter(cc[i].c, cc[i].r);
      coin.x = pos.x;
      coin.y = pos.y;
    });
  }
});

ro.observe(canvas);


// Observa el canvas (cuando cambia su tamaño en CSS)
ro.observe(canvas);

// (Opcional) también observa el contenedor por si LearnWorlds cambia tamaños
const boardInner = canvas.closest(".boardInner");
if (boardInner) ro.observe(boardInner);

// ====== Sprites ======
const pixiImg = new Image();
pixiImg.src = ASSETS.pixi;

const coinImg = new Image();
coinImg.src = ASSETS.coin;

// ===============================
// ✅ Maze generado (grid 2D)
// 1 = pared, 0 = camino
// ===============================
let mazeGrid = [];
let gridRows = 0;
let gridCols = 0;

// ====== Estado ======
let tile = 32;   // ahora puede ser float (para llenar perfecto)
let offsetX = 0;
let offsetY = 0;

let timeLeft = GAME.timeLimit;
let score = 0;
let running = true;

const player = {
  x: 0, y: 0,
  r: 16,
  dir: "down",
  vx: 0, vy: 0,
};

let coins = []; // {x,y,alive,spin}

// ===============================
// ✅ ENEMIGOS (3 pixis B/N estilo Pacman)
// ===============================
const ENEMY = {
  count: 3,
  speed: 80,            // velocidad de persecución (ajusta)
  sizeScale: 1.05,       // tamaño vs Pixi
  decisionCooldown: 0.08 // segundos: evita “temblor” al decidir
};

let enemies = []; // {x,y,r,dir,cd}


// Input
const keys = { ArrowUp:false, ArrowDown:false, ArrowLeft:false, ArrowRight:false, w:false,a:false,s:false,d:false };
let mode = "keyboard";

// Joystick
let joy = { active:false, cx:0, cy:0, dx:0, dy:0, max:70 };

// Confetti
let confetti = [];
let confettiOn = false;

// ===============================
// ✅ RNG con seed opcional
// ===============================
function makeRng(seed) {
  if (seed == null) return Math.random;
  // Mulberry32
  let t = seed >>> 0;
  return function() {
    t += 0x6D2B79F5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// ===============================
// ✅ Generar laberinto perfecto (DFS backtracker)
// size IMPAR, ej 21, 25, 31...
// ===============================
function generateMaze(size, seed = null) {
  const rng = makeRng(seed);

  // Arranca lleno de paredes
  const g = Array.from({ length: size }, () => Array(size).fill(1));

  // Celdas “visitables” son las impares (1,3,5...)
  const dirs = [
    [ 2, 0], [-2, 0], [0, 2], [0,-2]
  ];

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function inBounds(r, c) {
    return r > 0 && r < size-1 && c > 0 && c < size-1;
  }

  // Start en (1,1)
  const stack = [[1,1]];
  g[1][1] = 0;

  while (stack.length) {
    const [r, c] = stack[stack.length - 1];

    const options = [];
    for (const [dr, dc] of dirs) {
      const nr = r + dr, nc = c + dc;
      if (inBounds(nr, nc) && g[nr][nc] === 1) {
        options.push([nr, nc, dr, dc]);
      }
    }

    if (!options.length) {
      stack.pop();
      continue;
    }

    shuffle(options);
    const [nr, nc, dr, dc] = options[0];

    // Romper pared intermedia
    g[r + dr/2][c + dc/2] = 0;
    g[nr][nc] = 0;
    stack.push([nr, nc]);
  }

  return g;
}

function addLoopsToMaze(grid, ratio = 0.10, seed = null, avoidBorder = true) {
  const rng = makeRng(seed);
  const rows = grid.length;
  const cols = grid[0].length;

  // candidatos: paredes que separan 2 celdas abiertas (camino)
  const candidates = [];

  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      if (grid[r][c] !== 1) continue;

      if (avoidBorder) {
        if (r === 0 || c === 0 || r === rows - 1 || c === cols - 1) continue;
      }

      // pared vertical: caminos a izquierda y derecha
      const lr = grid[r][c - 1] === 0 && grid[r][c + 1] === 0;
      // pared horizontal: caminos arriba y abajo
      const ud = grid[r - 1][c] === 0 && grid[r + 1][c] === 0;

      // Evita romper paredes “en cruz” que pueden abrir demasiado
      if (lr ^ ud) candidates.push([r, c]);
    }
  }

  // cuántas paredes romper
  const breaks = Math.floor(candidates.length * ratio);

  // shuffle candidatos con rng
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  for (let i = 0; i < breaks; i++) {
    const [r, c] = candidates[i];
    grid[r][c] = 0; // rompe pared => crea loop
  }

  return grid;
}

function isWallCell(c, r) {
  if (r < 0 || r >= gridRows || c < 0 || c >= gridCols) return true;
  return mazeGrid[r][c] === 1;
}

function randomOpenCell() {
  let tries = 0;
  while (tries++ < 8000) {
    const c = Math.floor(Math.random() * gridCols);
    const r = Math.floor(Math.random() * gridRows);
    if (!isWallCell(c, r)) return { c, r };
  }
  return { c: 1, r: 1 };
}

function snapToCellCenter(c, r) {
  return {
    x: offsetX + (c + 0.5) * tile,
    y: offsetY + (r + 0.5) * tile
  };
}

function cellCenterFromPos(x, y) {
  const { c, r } = cellFromPos(x, y);
  return snapToCellCenter(c, r);
}

function isOpen(c, r) {
  return !isWallCell(c, r);
}

function getOpenDirs(c, r) {
  const dirs = [];
  if (isOpen(c, r - 1)) dirs.push("up");
  if (isOpen(c, r + 1)) dirs.push("down");
  if (isOpen(c - 1, r)) dirs.push("left");
  if (isOpen(c + 1, r)) dirs.push("right");
  return dirs;
}

function oppositeDir(d) {
  if (d === "up") return "down";
  if (d === "down") return "up";
  if (d === "left") return "right";
  return "left";
}

function stepDir(dir, amount) {
  if (dir === "up") return { dx: 0, dy: -amount };
  if (dir === "down") return { dx: 0, dy: amount };
  if (dir === "left") return { dx: -amount, dy: 0 };
  return { dx: amount, dy: 0 };
}

// Decide dirección tipo pacman: en intersección elige el camino que acerca al jugador
function chooseChaseDir(enemy) {
  const { c, r } = cellFromPos(enemy.x, enemy.y);
  const options = getOpenDirs(c, r);

  if (options.length === 0) return enemy.dir || "left";

  // En pasillo (2 opciones) intenta no devolverse si puede
  const opp = oppositeDir(enemy.dir || "left");
  const filtered = options.length > 1 ? options.filter(d => d !== opp) : options;

  // score por distancia Manhattan al jugador (menor es mejor)
  const pc = cellFromPos(player.x, player.y);
  let best = filtered[0];
  let bestScore = Infinity;

  for (const d of filtered) {
    let nc = c, nr = r;
    if (d === "up") nr--;
    if (d === "down") nr++;
    if (d === "left") nc--;
    if (d === "right") nc++;

    const s = Math.abs(pc.c - nc) + Math.abs(pc.r - nr);

    // pequeño ruido para que no se vean idénticos
    const noisy = s + Math.random() * 0.15;

    if (noisy < bestScore) {
      bestScore = noisy;
      best = d;
    }
  }
  return best;
}


// ===============================
// ✅ Layout / posiciones (LLENA EL CANVAS)
// ===============================
function computeLayout() {
  const rect = canvas.getBoundingClientRect();
  const cw = rect.width;
  const ch = rect.height;

  const innerW = Math.max(1, cw - LAYOUT.boardPaddingPx * 2);
  const innerH = Math.max(1, ch - LAYOUT.boardPaddingPx * 2);

  // ✅ tile “float” para llenar perfecto
  tile = Math.min(innerW / gridCols, innerH / gridRows) * LAYOUT.tileScale;

  const mazeW = gridCols * tile;
  const mazeH = gridRows * tile;

  offsetX = ((cw - mazeW) / 2) + LAYOUT.offsetNudgeX;
  offsetY = ((ch - mazeH) / 2) + LAYOUT.offsetNudgeY;
}

function reanchorEntitiesAfterLayoutChange() {
  // Si no hay maze aún, no hace nada
  if (!gridCols || !gridRows) return;

  // Re-ubica jugador al centro de su celda actual
  const pc = cellFromPos(player.x, player.y);
  const ppos = snapToCellCenter(pc.c, pc.r);
  player.x = ppos.x;
  player.y = ppos.y;

  // Re-ubica enemigos a su celda
  for (const e of enemies) {
    const ec = cellFromPos(e.x, e.y);
    const epos = snapToCellCenter(ec.c, ec.r);
    e.x = epos.x;
    e.y = epos.y;
  }

  // Re-ubica monedas
  for (const coin of coins) {
    const cc = cellFromPos(coin.x, coin.y);
    const cpos = snapToCellCenter(cc.c, cc.r);
    coin.x = cpos.x;
    coin.y = cpos.y;
  }
}


// ===============================
// ✅ Reset (genera laberinto nuevo)
// ===============================
function resetGame() {
  resizeCanvas();

  // ✅ Generar laberinto cuadrado aleatorio
  const size = Math.max(9, LAYOUT.mazeSize | 0);
  const oddSize = size % 2 === 0 ? size + 1 : size;

  const seed = LAYOUT.seed; // null => aleatorio
  mazeGrid = generateMaze(oddSize, seed);
  mazeGrid = addLoopsToMaze(
    mazeGrid, 
    LAYOUT.extraOpenings ?? 0.15,
    seed,
    LAYOUT.avoidBreakingBorder ?? true
  );

  gridRows = mazeGrid.length;
  gridCols = mazeGrid[0].length;

  computeLayout();

  timeLeft = GAME.timeLimit;
  score = 0;
  ui.score.textContent = String(score);
  ui.time.textContent = String(timeLeft);
  hideOverlay();

  running = true;

  const start = { c: 1, r: 1 };
  player.x = offsetX + (start.c + 0.5) * tile;
  player.y = offsetY + (start.r + 0.5) * tile;
  player.r = Math.max(10, Math.floor(tile * 0.28));
  player.dir = "down";

  coins = [];
  for (let i = 0; i < GAME.coinCount; i++) spawnCoin();
  // ✅ spawn enemigos
  enemies = [];
  for (let i = 0; i < ENEMY.count; i++) {
    // lejos del jugador
    let p = randomOpenCell();
    let tries = 0;
    while (tries++ < 200) {
      const cx = offsetX + (p.c + 0.5) * tile;
      const cy = offsetY + (p.r + 0.5) * tile;
      if (Math.hypot(cx - player.x, cy - player.y) > tile * 8) break;
      p = randomOpenCell();
    }

    const pos = snapToCellCenter(p.c, p.r);
    enemies.push({
      x: pos.x,
      y: pos.y,
      r: Math.max(10, Math.floor(tile * 0.28)) * ENEMY.sizeScale,
      dir: ["up","down","left","right"][i % 4],
      cd: 0
    });
  }


  confetti = [];
  confettiOn = false;

  timerAcc = 0;
  last = performance.now();
}

function spawnCoin() {
  const p = randomOpenCell();
  const x = offsetX + (p.c + 0.5) * tile;
  const y = offsetY + (p.r + 0.5) * tile;
  coins.push({ x, y, alive: true, spin: Math.random() * Math.PI * 2 });
}

// ====== Collision ======
function cellFromPos(x, y) {
  const c = Math.floor((x - offsetX) / tile);
  const r = Math.floor((y - offsetY) / tile);
  return { c, r };
}

function circleHitsWall(nx, ny, r) {
  const pts = [
    [nx + r, ny], [nx - r, ny], [nx, ny + r], [nx, ny - r],
    [nx + r*0.7, ny + r*0.7], [nx - r*0.7, ny + r*0.7],
    [nx + r*0.7, ny - r*0.7], [nx - r*0.7, ny - r*0.7],
  ];
  for (const [px, py] of pts) {
    const { c, r: rr } = cellFromPos(px, py);
    if (isWallCell(c, rr)) return true;
  }
  return false;
}

// ====== Drawing ======
function drawBackground() {
  ctx.save();
  ctx.globalAlpha = 0.22;
  const cw = canvas.width / DPR;
  const ch = canvas.height / DPR;
  for (let i = 0; i < 65; i++) {
    const x = (i * 97) % cw;
    const y = (i * 173) % ch;
    const s = (i % 3) + 1;
    ctx.fillStyle = (i % 2 === 0) ? "rgba(0,255,239,.25)" : "rgba(255,255,255,.18)";
    ctx.fillRect(x, y, s, s);
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w/2, h/2);
  ctx.moveTo(x+rr, y);
  ctx.arcTo(x+w, y, x+w, y+h, rr);
  ctx.arcTo(x+w, y+h, x, y+h, rr);
  ctx.arcTo(x, y+h, x, y, rr);
  ctx.arcTo(x, y, x+w, y, rr);
  ctx.closePath();
}

function drawMaze() {
  const cw = canvas.width / DPR;
  const ch = canvas.height / DPR;

  ctx.save();
  const grad = ctx.createRadialGradient(cw/2, ch/2, 40, cw/2, ch/2, Math.max(cw, ch)/1.1);
  grad.addColorStop(0, "rgba(0,255,239,.08)");
  grad.addColorStop(0.55, "rgba(56,0,131,.14)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0,0,cw,ch);
  ctx.restore();

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const x = offsetX + c * tile;
      const y = offsetY + r * tile;

      if (mazeGrid[r][c] === 1) {
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255,.09)";
        ctx.strokeStyle = "rgba(0,255,239,.10)";
        ctx.lineWidth = 1;

        ctx.beginPath();
        const rad = Math.max(4, tile * 0.18);
        roundRect(ctx, x+1, y+1, tile-2, tile-2, rad);
        ctx.fill();
        ctx.stroke();

        if (GAME.wallGlow) {
          ctx.shadowColor = "rgba(0,255,239,.20)";
          ctx.shadowBlur = 10;
          ctx.strokeStyle = "rgba(0,255,239,.14)";
          ctx.stroke();
        }
        ctx.restore();
      } else {
        // Piso suave
        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,.10)";
        ctx.fillRect(x, y, tile, tile);
        ctx.restore();
      }
    }
  }
}

function drawCoins(dt) {
  for (const coin of coins) {
    if (!coin.alive) continue;
    coin.spin += dt * 4.2;

    const s = Math.max(16, tile * 0.55);
    const wobble = Math.sin(coin.spin) * 3;

    ctx.save();
    ctx.translate(coin.x, coin.y + wobble);
    ctx.shadowColor = "rgba(0,255,239,.35)";
    ctx.shadowBlur = 18;

    if (coinImg.complete) {
      ctx.drawImage(coinImg, -s/2, -s/2, s, s);
    } else {
      ctx.fillStyle = "rgba(0,255,239,.9)";
      ctx.beginPath(); ctx.arc(0,0,s/2,0,Math.PI*2); ctx.fill();
    }
    ctx.restore();
  }
}

function drawPlayer() {
  const s = Math.max(28, tile * 1.1);
  const angle = dirToAngle(player.dir);

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(angle);

  ctx.shadowColor = "rgba(1,241,93,.20)";
  ctx.shadowBlur = 18;

  if (pixiImg.complete) {
    ctx.drawImage(pixiImg, -s/2, -s/2, s, s);
  } else {
    ctx.fillStyle = "rgba(1,241,93,.9)";
    ctx.beginPath(); ctx.arc(0,0,s/2,0,Math.PI*2); ctx.fill();
  }

  ctx.restore();
}

function dirToAngle(dir) {
  switch (dir) {
    case "up": return 0;
    case "right": return Math.PI/2;
    case "down": return Math.PI;
    case "left": return -Math.PI/2;
    default: return 0;
  }
}

// ====== Update ======
function update(dt) {
  if (!running) return;

  let ix = 0, iy = 0;

  if (mode === "keyboard") {
    const up = keys.ArrowUp || keys.w;
    const down = keys.ArrowDown || keys.s;
    const left = keys.ArrowLeft || keys.a;
    const right = keys.ArrowRight || keys.d;

    if (up) iy -= 1;
    if (down) iy += 1;
    if (left) ix -= 1;
    if (right) ix += 1;
  } else {
    ix = joy.dx;
    iy = joy.dy;
  }

  const mag = Math.hypot(ix, iy);
  if (mag > 0.001) { ix /= mag; iy /= mag; }

  const vx = ix * GAME.speed * dt;
  const vy = iy * GAME.speed * dt;

  if (Math.abs(ix) > Math.abs(iy)) {
    if (ix > 0.2) player.dir = "right";
    else if (ix < -0.2) player.dir = "left";
  } else {
    if (iy > 0.2) player.dir = "down";
    else if (iy < -0.2) player.dir = "up";
  }

  let nx = player.x + vx;
  let ny = player.y;
  if (!circleHitsWall(nx, ny, player.r)) player.x = nx;

  nx = player.x;
  ny = player.y + vy;
  if (!circleHitsWall(nx, ny, player.r)) player.y = ny;

  for (const coin of coins) {
    if (!coin.alive) continue;
    const d = Math.hypot(player.x - coin.x, player.y - coin.y);
    if (d < player.r + Math.max(10, tile * 0.25)) {
      coin.alive = false;
      score += GAME.coinValue;
      ui.score.textContent = String(score);
      popConfettiMini(coin.x, coin.y);

      setTimeout(() => {
        coins = coins.filter(c => c.alive);
        spawnCoin();
      }, 40);
    }
  }

  if (confettiOn) {
    for (const p of confetti) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 220 * dt;
      p.rot += p.vr * dt;
      p.life -= dt;
    }
    confetti = confetti.filter(p => p.life > 0);
    if (confetti.length === 0) confettiOn = false;
  }

    // ===============================
  // ✅ mover enemigos estilo pacman
  // ===============================
  for (const e of enemies) {
    e.cd -= dt;

    // Si está cerca del centro de la celda, decide dirección (intersección)
    const center = cellCenterFromPos(e.x, e.y);
    const nearCenter = Math.hypot(e.x - center.x, e.y - center.y) < tile * 0.12;

    if (nearCenter && e.cd <= 0) {
      e.dir = chooseChaseDir(e);
      e.cd = ENEMY.decisionCooldown;
      // “snap” suave al centro para que el giro se vea limpio
      e.x = center.x;
      e.y = center.y;
    }

    const step = ENEMY.speed * dt;
    const { dx, dy } = stepDir(e.dir, step);

    // intenta mover y respeta paredes
    let nx = e.x + dx, ny = e.y;
    if (!circleHitsWall(nx, ny, e.r)) e.x = nx;

    nx = e.x; ny = e.y + dy;
    if (!circleHitsWall(nx, ny, e.r)) e.y = ny;

    // Si se queda trabado, fuerza nueva dirección
    if (nearCenter && circleHitsWall(e.x + dx, e.y + dy, e.r)) {
      e.dir = chooseChaseDir(e);
    }

    // ✅ Colisión con jugador
    const d = Math.hypot(player.x - e.x, player.y - e.y);
    if (d < player.r + e.r * 0.75) {
      // opción 1: perder (tipo pacman)
      endGame();
      ui.overlayTitle.textContent = "¡Te atraparon!";
      break;
    }
  }

}

function drawEnemies() {
  for (const e of enemies) {
    const s = Math.max(28, tile * 1.1) * ENEMY.sizeScale;

    ctx.save();
    ctx.translate(e.x, e.y);

    // ✅ blanco y negro (canvas filter)
    ctx.filter = "grayscale(1) contrast(1.2) brightness(1.1)";

    // halo más “fantasma”
    ctx.shadowColor = "rgba(255,255,255,.18)";
    ctx.shadowBlur = 14;

    if (pixiImg.complete) {
      ctx.drawImage(pixiImg, -s/2, -s/2, s, s);
    } else {
      ctx.fillStyle = "rgba(255,255,255,.9)";
      ctx.beginPath(); ctx.arc(0,0,s/2,0,Math.PI*2); ctx.fill();
    }

    ctx.restore();
  }
}


// ====== Confetti ======
function popConfettiMini(x, y) {
  confettiOn = true;
  const colors = ["#00ffef", "#01f15d", "#380083", "#ffffff"];
  for (let i = 0; i < 20; i++) {
    confetti.push({
      x, y,
      vx: (Math.random() * 2 - 1) * 180,
      vy: - (120 + Math.random() * 180),
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() * 2 - 1) * 6,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 10,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 0.75 + Math.random() * 0.35,
      a: 0.95,
    });
  }
}

function bigConfetti() {
  confettiOn = true;
  const colors = ["#00ffef", "#01f15d", "#380083", "#ffffff"];
  const cw = canvas.width / DPR;
  for (let i = 0; i < 160; i++) {
    confetti.push({
      x: Math.random() * cw,
      y: -20,
      vx: (Math.random() * 2 - 1) * 70,
      vy: 80 + Math.random() * 180,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() * 2 - 1) * 3,
      w: 7 + Math.random() * 7,
      h: 10 + Math.random() * 14,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 1.8 + Math.random() * 0.6,
      a: 0.92,
    });
  }
}

function drawConfetti() {
  if (!confettiOn) return;
  ctx.save();
  for (const p of confetti) {
    ctx.globalAlpha = Math.max(0, p.a * (p.life / 2.2));
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.w/2, -p.h/2, p.w, p.h);
    ctx.setTransform(DPR,0,0,DPR,0,0);
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ====== Timer ======
let last = performance.now();
let timerAcc = 0;

function loop(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;

  timerAcc += dt;

  if (running) {
    update(dt);
    if (timerAcc >= 1) {
      timerAcc -= 1;
      timeLeft -= 1;
      ui.time.textContent = String(timeLeft);
      if (timeLeft <= 0) endGame();
    }
  }

  render(dt);
  requestAnimationFrame(loop);
}

function endGame() {
  running = false;
  ui.finalScore.textContent = String(score);
  ui.overlayTitle.textContent = "¡Tiempo terminado!";
  ui.overlay.classList.remove("hidden");
  bigConfetti();
}

// ====== Render ======
function render(dt) {
  const cw = canvas.width / DPR;
  const ch = canvas.height / DPR;

  ctx.clearRect(0,0,cw,ch);
  drawBackground();
  drawMaze();
  drawCoins(dt);
  drawEnemies();  // ✅ aquí
  drawPlayer();
  drawConfetti();
}

// ====== Keyboard ======
window.addEventListener("keydown", (e) => { if (e.key in keys) keys[e.key] = true; });
window.addEventListener("keyup", (e) => { if (e.key in keys) keys[e.key] = false; });

// ====== Mode switch ======
function applyMode() {
  mode = ui.modeSwitch.checked ? "touch" : "keyboard";
  ui.joystickArea.classList.toggle("hidden", mode !== "touch");
}
ui.modeSwitch.addEventListener("change", applyMode);
applyMode();

// ====== Joystick ======
function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }
let joyPointerId = null;

ui.joystick.addEventListener("pointerdown", (e) => {
  if (mode !== "touch") return;
  joyPointerId = e.pointerId;
  ui.joystick.setPointerCapture(joyPointerId);

  const rect = ui.joystick.getBoundingClientRect();
  joy.cx = rect.left + rect.width/2;
  joy.cy = rect.top + rect.height/2;
  joy.active = true;

  updateJoystick(e.clientX, e.clientY);
});

ui.joystick.addEventListener("pointermove", (e) => {
  if (!joy.active || e.pointerId !== joyPointerId) return;
  updateJoystick(e.clientX, e.clientY);
});

ui.joystick.addEventListener("pointerup", (e) => {
  if (e.pointerId !== joyPointerId) return;
  joy.active = false;
  joyPointerId = null;
  resetJoystick();
});

ui.joystick.addEventListener("pointercancel", () => {
  joy.active = false;
  joyPointerId = null;
  resetJoystick();
});

function updateJoystick(x, y) {
  const dx = x - joy.cx;
  const dy = y - joy.cy;
  const dist = Math.hypot(dx, dy);
  const max = joy.max;

  const nx = dist > 0 ? dx / dist : 0;
  const ny = dist > 0 ? dy / dist : 0;

  const amt = clamp(dist / max, 0, 1);
  const kx = nx * (max * amt);
  const ky = ny * (max * amt);

  ui.knob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
  joy.dx = nx * amt;
  joy.dy = ny * amt;
}

function resetJoystick() {
  ui.knob.style.transform = "translate(-50%,-50%)";
  joy.dx = 0; joy.dy = 0;
}

// ====== Buttons ======
ui.playAgain.addEventListener("click", resetGame);
ui.restart?.addEventListener("click", resetGame);

// ====== Start ======
Promise.all([
  new Promise(res => pixiImg.onload = res),
  new Promise(res => coinImg.onload = res)
]).catch(()=>{}).finally(()=> {
  resizeCanvas();
  // Inicializa con un laberinto (aunque no corra todavía)
  mazeGrid = generateMaze(LAYOUT.mazeSize % 2 === 0 ? LAYOUT.mazeSize + 1 : LAYOUT.mazeSize, LAYOUT.seed);
  gridRows = mazeGrid.length;
  gridCols = mazeGrid[0].length;
  computeLayout();

  running = false;
  showOverlay("¡Listo para jugar!", "0");

  requestAnimationFrame(loop);
});

function showOverlay(title, pointsText = "") {
  ui.overlayTitle.textContent = title;
  ui.finalScore.textContent = pointsText;
  ui.overlay.classList.remove("hidden");
}

function hideOverlay() {
  ui.overlay.classList.add("hidden");
}
