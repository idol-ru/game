
/* Little Explorer — HTML5 Canvas Game
   Author: Senior Fullstack (20y exp) — for Telegram Mini App / Web
   No external deps. Everything runs offline from index.html

   Controls:
   - Move: WASD or Arrow keys
   - E: Interact (поднять предмет / открыть замок)
   - B: Use Bomb (если есть)
   - I: Toggle Inventory
   - M: Toggle Minimap
   - ESC: Pause
*/

(() => {
  const CANVAS = document.getElementById('game');
  const CTX = CANVAS.getContext('2d');

  const W = CANVAS.width;
  const H = CANVAS.height;

  // --- Game state machine
  const STATE = {
    MENU: 'menu',
    CHAR: 'character',
    GAME: 'game',
    PAUSE: 'pause',
    GAME_OVER: 'gameover',
    VICTORY: 'victory',
  };

  let game = null; // will hold full state

  // Utils
  const rand = (min, max) => Math.random() * (max - min) + min;
  const irand = (min, max) => (Math.random() * (max - min + 1) + min) | 0;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function bfsFarthest(start, passableFn, width, height) {
    // Return farthest cell from 'start' in grid using passable adjacency
    const q = [start];
    const dist = new Map();
    const key = (x, y) => `${x},${y}`;
    dist.set(key(start.x, start.y), 0);
    let far = { pos: {x: start.x, y: start.y}, d: 0 };

    while (q.length) {
      const cur = q.shift();
      const hereKey = key(cur.x, cur.y);
      const d = dist.get(hereKey);
      if (d > far.d) far = { pos: {x: cur.x, y: cur.y}, d };

      const dirs = [
        {dx:0, dy:-1, dir:'N'},
        {dx:1, dy:0, dir:'E'},
        {dx:0, dy:1, dir:'S'},
        {dx:-1, dy:0, dir:'W'}
      ];
      for (const step of dirs) {
        const nx = cur.x + step.dx;
        const ny = cur.y + step.dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (!passableFn(cur.x, cur.y, step.dir)) continue;
        const nk = key(nx, ny);
        if (!dist.has(nk)) {
          dist.set(nk, d + 1);
          q.push({x:nx, y:ny});
        }
      }
    }
    return far;
  }

  // --- Input
  const KEYS = {};
  const KEYMAP = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    w: 'up', a: 'left', s: 'down', d: 'right',
    W: 'up', A: 'left', S: 'down', D: 'right',
    e: 'interact', E:'interact',
    b: 'bomb', B:'bomb',
    i: 'inventory', I:'inventory',
    m: 'minimap', M:'minimap',
    Escape: 'escape'
  };
  window.addEventListener('keydown', (e) => {
    const k = KEYMAP[e.key];
    if (!k) return;
    KEYS[k] = true;
    // Prevent arrow keys from scrolling
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    const k = KEYMAP[e.key];
    if (!k) return;
    KEYS[k] = false;
  });

  // --- Characters
  const CHARACTERS = [
    {
      id: 'runner',
      name: 'Быстрый',
      stats: { hp: 4, speed: 2.6, vision: 140 },
      startItems: { boots: 1, potion: 1 },
      desc: 'Выше скорость, стартовые: Ботинки + Зелье.',
    },
    {
      id: 'scout',
      name: 'Разведчик',
      stats: { hp: 3, speed: 2.2, vision: 220 },
      startItems: { compass: 1, key: 1 },
      desc: 'Большой обзор, стартовые: Компас + Ключ.',
    },
    {
      id: 'tank',
      name: 'Танк',
      stats: { hp: 6, speed: 1.9, vision: 140 },
      startItems: { bomb: 1, key: 1 },
      desc: 'Много здоровья, стартовые: Бомба + Ключ.',
    },
  ];

  // --- Level generation
  const GRID = 8;
  const DIRS = ['N','E','S','W'];
  const OPP = {N:'S', S:'N', E:'W', W:'E'};

  function makeEmptyLevel(floor) {
    // each cell: { x, y, edges: {N|E|S|W: 'door'|'locked'|'wall'|'bridge'}, items:[], visited:false, enemies:[], traps:[] }
    const cells = [];
    for (let y=0;y<GRID;y++) {
      cells[y] = [];
      for (let x=0;x<GRID;x++) {
        cells[y][x] = {
          x,y,
          edges: {N:'wall',E:'wall',S:'wall',W:'wall'},
          items: [], visited:false, seen:false,
          enemies: [], traps: []
        };
      }
    }
    return {
      floor,
      cells,
      start: {x:0,y:0},
      exit: {x: GRID-1, y: GRID-1},
      locks: 0,
    };
  }

  function generateLevel(floor) {
    // params by floor
    const lockCount = clamp(floor, 1, 3);
    const enemyPerRoom = 0.25 + 0.25*(floor-1);
    const trapChance = 0.10 + 0.10*(floor-1);

    const level = makeEmptyLevel(floor);

    // Random start
    level.start = { x: irand(0, GRID-1), y: irand(0, GRID-1) };

    // Create MST with randomized DFS
    const stack = [ level.start ];
    const visited = new Set([level.start.x + ',' + level.start.y]);

    function neighbors(x,y) {
      const ns = [];
      if (y>0) ns.push({x,y:y-1, dir:'N'});
      if (x<GRID-1) ns.push({x:x+1,y, dir:'E'});
      if (y<GRID-1) ns.push({x,y:y+1, dir:'S'});
      if (x>0) ns.push({x:x-1,y, dir:'W'});
      return shuffle(ns);
    }

    while (stack.length) {
      const cur = stack[stack.length-1];
      const ns = neighbors(cur.x, cur.y).filter(n => !visited.has(n.x+','+n.y));
      if (ns.length === 0) {
        stack.pop();
      } else {
        const n = ns[0];
        // connect as 'door'
        level.cells[cur.y][cur.x].edges[n.dir] = 'door';
        level.cells[n.y][n.x].edges[OPP[n.dir]] = 'door';
        stack.push({x:n.x,y:n.y});
        visited.add(n.x+','+n.y);
      }
    }

    // For all adjacent pairs not yet connected, assign 'wall' or 'bridge'
    for (let y=0;y<GRID;y++) {
      for (let x=0;x<GRID;x++) {
        const cell = level.cells[y][x];
        for (const dir of DIRS) {
          const nx = dir==='E'?x+1:dir==='W'?x-1:x;
          const ny = dir==='S'?y+1:dir==='N'?y-1:y;
          if (nx<0||ny<0||nx>=GRID||ny>=GRID) continue;
          const edge = cell.edges[dir];
          if (edge === 'wall' || edge === 'door') {
            // only set once (avoid double-processing)
            const back = level.cells[ny][nx].edges[OPP[dir]];
            if (edge==='wall' && back==='wall') {
              // 35% bridge, else keep wall
              const t = Math.random();
              if (t < 0.35) {
                cell.edges[dir] = 'bridge';
                level.cells[ny][nx].edges[OPP[dir]] = 'bridge';
              }
            }
          }
        }
      }
    }

    // Choose exit as farthest from start (consider all passables: door/bridge/locked treated as passable for distance)
    const far = bfsFarthest(level.start, (x,y,dir) => {
      const t = level.cells[y][x].edges[dir];
      return t==='door' || t==='bridge' || t==='locked';
    }, GRID, GRID);
    level.exit = far.pos;

    // Add some locked doors on existing doors along the spanning tree-ish layout:
    // We'll mark a few random 'door' edges as 'locked'
    // Then drop keys around (>= locks)
    let madeLocks = 0;
    const lockCandidates = [];
    for (let y=0;y<GRID;y++) for (let x=0;x<GRID;x++) {
      const c = level.cells[y][x];
      for (const dir of DIRS) {
        const nx = dir==='E'?x+1:dir==='W'?x-1:x;
        const ny = dir==='S'?y+1:dir==='N'?y-1:y;
        if (nx<0||ny<0||nx>=GRID||ny>=GRID) continue;
        if (c.edges[dir]==='door' && (x<nx || y<ny)) lockCandidates.push({x,y,dir});
      }
    }
    shuffle(lockCandidates);
    for (const cand of lockCandidates) {
      if (madeLocks >= lockCount) break;
      const c = level.cells[cand.y][cand.x];
      const nx = cand.dir==='E'?cand.x+1:cand.dir==='W'?cand.x-1:cand.x;
      const ny = cand.dir==='S'?cand.y+1:cand.dir==='N'?cand.y-1:cand.y;
      const dcell = level.cells[ny][nx];
      c.edges[cand.dir] = 'locked';
      dcell.edges[OPP[cand.dir]] = 'locked';
      madeLocks++;
    }
    level.locks = madeLocks;

    // Place items
    // target counts
    const keyCount = Math.max(1, madeLocks); // ensure solvable
    const potionCount = irand(2, 3);
    const bombCount = irand(1, 2);
    const compassCount = 1;
    const bootsCount = irand(0,1);

    function randomCellExcluding(...bads) {
      while (true) {
        const x = irand(0, GRID-1);
        const y = irand(0, GRID-1);
        const bad = bads.some(b => b.x===x && b.y===y);
        if (!bad) return level.cells[y][x];
      }
    }

    function dropItemMany(type, n) {
      for (let i=0;i<n;i++) {
        const c = randomCellExcluding(level.start, level.exit);
        c.items.push(type);
      }
    }
    dropItemMany('key', keyCount);
    dropItemMany('potion', potionCount);
    dropItemMany('bomb', bombCount);
    dropItemMany('compass', compassCount);
    if (bootsCount) dropItemMany('boots', bootsCount);

    // Populate hazards/enemies
    for (let y=0;y<GRID;y++) for (let x=0;x<GRID;x++) {
      const cell = level.cells[y][x];

      // Enemies (slimes)
      if (Math.random() < enemyPerRoom) {
        const n = 1 + ((Math.random()<0.4)?1:0); // 1..2
        for (let i=0;i<n;i++) {
          cell.enemies.push({
            x: rand(100, W-100),
            y: rand(120, H-120),
            r: 10,
            vx: rand(-0.9, 0.9)*(0.6+0.2*floor),
            vy: rand(-0.9, 0.9)*(0.6+0.2*floor),
            color: '#7ad06d',
            dmg: 1
          });
        }
      }

      // Traps (moving spike line)
      if (Math.random() < trapChance) {
        cell.traps.push({
          t: 0,
          len: irand(80, 160),
          y: rand(150, H-150),
          speed: 0.02 + 0.02*floor
        });
      }
    }

    return level;
  }

  // --- Drawing helpers
  function drawRect(x,y,w,h, color) {
    CTX.fillStyle = color;
    CTX.fillRect(x,y,w,h);
  }
  function drawText(text, x, y, size=18, color='#e6e6e6', align='left') {
    CTX.fillStyle = color;
    CTX.font = `bold ${size}px system-ui, sans-serif`;
    CTX.textAlign = align;
    CTX.fillText(text, x, y);
  }
  function drawPanel(x,y,w,h,title=null) {
    drawRect(x,y,w,h,'#0f1320');
    CTX.strokeStyle = '#2c3140';
    CTX.lineWidth = 2;
    CTX.strokeRect(x,y,w,h);
    if (title) {
      drawText(title, x+12, y+26, 18, '#9bb0ff', 'left');
      CTX.globalAlpha = 0.1; drawRect(x, y+34, w, 2, '#9bb0ff'); CTX.globalAlpha = 1.0;
    }
  }

  function iconForItem(type) {
    switch(type) {
      case 'key': return '🔑';
      case 'potion': return '🧪';
      case 'bomb': return '💣';
      case 'compass': return '🧭';
      case 'boots': return '🥾';
    }
    return '❓';
  }

  // --- World rendering (one room per screen)
  function drawRoom(level, rx, ry) {
    // Room bounds
    drawRect(0,0,W,H,'#111522');

    // Visual room frame
    drawRect(60, 70, W-120, H-140, '#171d2c');

    // Doors/Bridges/Walls indicators on edges
    const cell = level.cells[ry][rx];
    const edgeWidth = 120;
    const edgeHeight = 32;
    const doorColor = '#3aa1ff';
    const lockColor = '#ffcf33';
    const wallColor = '#394056';
    const bridgeColor = '#60d394';

    // North
    const nx = (W - edgeWidth) / 2;
    const ny = 70 - 6;
    drawEdgeType(cell.edges.N, nx, ny, edgeWidth, edgeHeight);
    // South
    const sx = (W - edgeWidth) / 2;
    const sy = H - 70 - edgeHeight + 6;
    drawEdgeType(cell.edges.S, sx, sy, edgeWidth, edgeHeight);
    // West
    const wx = 60 - 6;
    const wy = (H - edgeWidth) / 2;
    drawEdgeType(cell.edges.W, wx, wy, edgeHeight, edgeWidth);
    // East
    const ex = W - 60 - edgeHeight + 6;
    const ey = (H - edgeWidth) / 2;
    drawEdgeType(cell.edges.E, ex, ey, edgeHeight, edgeWidth);

    function drawEdgeType(type, x, y, w, h) {
      let c = wallColor, label = 'СТЕНА';
      if (type==='door') { c = doorColor; label = 'ДВЕРЬ'; }
      else if (type==='locked') { c = lockColor; label = 'ЗАМОК'; }
      else if (type==='bridge') { c = bridgeColor; label = 'МОСТ'; }
      drawRect(x,y,w,h,c);
      CTX.globalAlpha = 0.15;
      drawRect(x+2,y+2,w-4,h-4,'#000');
      CTX.globalAlpha = 1;
      drawText(label, x+w/2, y+h/2+5, 14, '#0b0f18','center');
    }

    // Exit indicator
    if (level.exit.x===rx && level.exit.y===ry) {
      drawText('ВЫХОД', W/2, 40, 18, '#8bec8b','center');
    }

    // Items in room
    cell.items.forEach((it, idx) => {
      const ix = W/2 + Math.cos(idx)*80;
      const iy = H/2 + Math.sin(idx)*40;
      drawRect(ix-14, iy-14, 28, 28, '#232a3d');
      drawText(iconForItem(it), ix, iy+8, 18, '#fff','center');
    });

    // Traps
    cell.traps.forEach(tr => {
      tr.t += tr.speed;
      const x0 = 100, x1 = W-100;
      const x = x0 + (Math.sin(tr.t) * 0.5 + 0.5)*(x1-x0-tr.len);
      drawRect(x, tr.y, tr.len, 6, '#ff5370');
    });

    // Enemies
    cell.enemies.forEach(en => {
      en.x += en.vx; en.y += en.vy;
      if (en.x < 90 || en.x > W-90) en.vx *= -1;
      if (en.y < 100 || en.y > H-100) en.vy *= -1;
      CTX.beginPath();
      CTX.fillStyle = en.color;
      CTX.arc(en.x, en.y, en.r, 0, Math.PI*2);
      CTX.fill();
    });
  }

  // --- Minimap
  function drawMinimap(level, px=10, py=10, scale=2) {
    const cellSize = 10*scale;
    const mapW = GRID*cellSize;
    const mapH = GRID*cellSize;
    drawPanel(px, py, mapW+16, mapH+30, `Этаж ${level.floor}`);
    for (let y=0;y<GRID;y++) {
      for (let x=0;x<GRID;x++) {
        const c = level.cells[y][x];
        const vx = px+8+x*cellSize;
        const vy = py+24+y*cellSize;
        const seen = c.visited || c.seen;
        drawRect(vx, vy, cellSize-2, cellSize-2, seen ? '#2b3348' : '#131827');
        if (x===level.exit.x && y===level.exit.y) {
          drawRect(vx+cellSize/4, vy+cellSize/4, cellSize/2-2, cellSize/2-2, '#8bec8b');
        }
      }
    }
    // draw player
    const p = game.player;
    const pvx = px+8+p.rx*cellSize;
    const pvy = py+24+p.ry*cellSize;
    drawRect(pvx+cellSize/4, pvy+cellSize/4, cellSize/2-2, cellSize/2-2, '#ffd166');
  }

  // --- Player & interactions
  function makePlayer(char) {
    const base = {
      rx: 0, ry: 0, // room coords
      x: W/2, y: H/2, r: 10,
      speed: char.stats.speed,
      hp: char.stats.hp,
      hpMax: char.stats.hp,
      vision: char.stats.vision,
      invuln: 0,
      compass: 0,
      boots: 0,
      bomb: 0,
      key: 0,
      potion: 0,
    };
    for (const [k,v] of Object.entries(char.startItems)) {
      base[k] = (base[k]||0) + v;
      if (k==='boots') base.speed += 0.3;
      if (k==='compass') base.compass = v;
    }
    return base;
  }

  function tryPickupItems() {
    const cell = game.level.cells[game.player.ry][game.player.rx];
    if (!cell.items.length) return;
    // Pick anything near center (simple rule)
    const kept = [];
    for (const it of cell.items) {
      const dx = Math.abs(game.player.x - W/2);
      const dy = Math.abs(game.player.y - H/2);
      if (dx < 80 && dy < 60) {
        // pickup
        game.player[it] = (game.player[it]||0) + 1;
        if (it==='boots') game.player.speed += 0.25;
      } else {
        kept.push(it);
      }
    }
    cell.items = kept;
  }

  function tryUseBombOnWall() {
    if (game.player.bomb <= 0) return;
    const cell = game.level.cells[game.player.ry][game.player.rx];
    // detect closest edge by position
    const topDist = Math.abs(game.player.y - 70);
    const bottomDist = Math.abs(game.player.y - (H-70));
    const leftDist = Math.abs(game.player.x - 60);
    const rightDist = Math.abs(game.player.x - (W-60));
    const pairs = [
      {dir:'N', d:topDist},
      {dir:'S', d:bottomDist},
      {dir:'W', d:leftDist},
      {dir:'E', d:rightDist},
    ].sort((a,b)=>a.d-b.d);
    const target = pairs[0];
    const type = cell.edges[target.dir];
    if (target.d < 60 && (type==='wall' || type==='locked')) {
      // convert into door both sides
      const nx = target.dir==='E'?game.player.rx+1:target.dir==='W'?game.player.rx-1:game.player.rx;
      const ny = target.dir==='S'?game.player.ry+1:target.dir==='N'?game.player.ry-1:game.player.ry;
      if (nx>=0 && ny>=0 && nx<GRID && ny<GRID) {
        cell.edges[target.dir] = 'door';
        game.level.cells[ny][nx].edges[OPP[target.dir]] = 'door';
        game.player.bomb--;
      }
    }
  }

  function tryOpenLock() {
    const cell = game.level.cells[game.player.ry][game.player.rx];
    if (game.player.key <= 0) return;
    // find closest locked edge near player
    const near = [];
    for (const dir of DIRS) {
      if (cell.edges[dir] !== 'locked') continue;
      const edgePos = edgeCenter(dir);
      const dx = Math.abs(game.player.x - edgePos.x);
      const dy = Math.abs(game.player.y - edgePos.y);
      const dist = Math.hypot(dx,dy);
      if (dist < 120) near.push({dir,dist});
    }
    near.sort((a,b)=>a.dist-b.dist);
    if (near.length) {
      const dir = near[0].dir;
      cell.edges[dir] = 'door';
      const nx = dir==='E'?game.player.rx+1:dir==='W'?game.player.rx-1:game.player.rx;
      const ny = dir==='S'?game.player.ry+1:dir==='N'?game.player.ry-1:game.player.ry;
      game.level.cells[ny][nx].edges[OPP[dir]] = 'door';
      game.player.key--;
    }

    function edgeCenter(dir) {
      if (dir==='N') return {x:W/2, y:70};
      if (dir==='S') return {x:W/2, y:H-70};
      if (dir==='W') return {x:60, y:H/2};
      if (dir==='E') return {x:W-60, y:H/2};
      return {x:W/2,y:H/2};
    }
  }

  function moveToAdjacent(dir) {
    const nx = dir==='E'?game.player.rx+1:dir==='W'?game.player.rx-1:game.player.rx;
    const ny = dir==='S'?game.player.ry+1:dir==='N'?game.player.ry-1:game.player.ry;
    if (nx<0||ny<0||nx>=GRID||ny>=GRID) return;
    game.player.rx = nx; game.player.ry = ny;
    game.player.x = W/2; game.player.y = H/2;
    const cell = game.level.cells[game.player.ry][game.player.rx];
    cell.visited = true;
  }

  function handleRoomTransitions() {
    const cell = game.level.cells[game.player.ry][game.player.rx];
    // Check if near edges and type allows transition
    if (game.player.y < 85) {
      const t = cell.edges.N;
      if (t==='door' || t==='bridge') moveToAdjacent('N');
    }
    if (game.player.y > H-85) {
      const t = cell.edges.S;
      if (t==='door' || t==='bridge') moveToAdjacent('S');
    }
    if (game.player.x < 85) {
      const t = cell.edges.W;
      if (t==='door' || t==='bridge') moveToAdjacent('W');
    }
    if (game.player.x > W-85) {
      const t = cell.edges.E;
      if (t==='door' || t==='bridge') moveToAdjacent('E');
    }
  }

  function updateEnemiesAndDamage() {
    const cell = game.level.cells[game.player.ry][game.player.rx];
    // damage on contact
    if (game.player.invuln > 0) game.player.invuln -= 1;
    for (const en of cell.enemies) {
      const dx = en.x - game.player.x;
      const dy = en.y - game.player.y;
      const dist = Math.hypot(dx,dy);
      if (dist < en.r + game.player.r) {
        if (game.player.invuln<=0) {
          game.player.hp -= en.dmg;
          game.player.invuln = 40;
          if (game.player.hp <= 0) {
            setState(STATE.GAME_OVER);
            return;
          }
        }
      }
    }
    // traps (lines): if player's y within 6px band and x overlapping
    for (const tr of cell.traps) {
      const x0 = 100 + (Math.sin(tr.t) * 0.5 + 0.5)*(W-100-100-tr.len);
      const x1 = x0 + tr.len;
      if (Math.abs(game.player.y - tr.y) < 8 && game.player.x > x0 && game.player.x < x1) {
        if (game.player.invuln<=0) {
          game.player.hp -= 1;
          game.player.invuln = 40;
          if (game.player.hp <= 0) {
            setState(STATE.GAME_OVER);
            return;
          }
        }
      }
    }
  }

  function drawHUD() {
    // Top bar
    drawPanel(16, 8, W-32, 48, null);
    // HP
    drawText('HP:', 30, 40, 18, '#ff7b7b','left');
    for (let i=0;i<game.player.hpMax;i++) {
      const c = i < game.player.hp ? '#ff7b7b' : '#2e1f25';
      drawRect(70 + i*20, 24, 16, 16, c);
    }
    // Floor / Keys / Bomb / Potion
    const txt = `Этаж ${game.level.floor}/3  🔑${game.player.key||0}  💣${game.player.bomb||0}  🧪${game.player.potion||0}  🥾${game.player.boots||0}`;
    drawText(txt, W-30, 40, 16, '#9bb0ff','right');
  }

  function drawPlayer() {
    // Vision circle (fog of war)
    const vis = game.player.vision;
    CTX.save();
    CTX.beginPath();
    CTX.rect(0,0,W,H);
    CTX.arc(game.player.x, game.player.y, vis, 0, 2*Math.PI, true);
    CTX.clip('evenodd');
    CTX.globalAlpha = 0.75;
    drawRect(0,0,W,H,'#0b0f18');
    CTX.restore();

    // Player
    CTX.beginPath();
    CTX.fillStyle = '#ffd166';
    CTX.arc(game.player.x, game.player.y, game.player.r, 0, Math.PI*2);
    CTX.fill();

    // Compass arrow
    if (game.player.compass>0) {
      const ex = (game.level.exit.x - game.player.rx);
      const ey = (game.level.exit.y - game.player.ry);
      const ang = Math.atan2(ey, ex);
      const ax = game.player.x + Math.cos(ang)* (game.player.r+18);
      const ay = game.player.y + Math.sin(ang)* (game.player.r+18);
      CTX.beginPath();
      CTX.fillStyle = '#8bec8b';
      CTX.moveTo(ax, ay);
      CTX.lineTo(ax - Math.cos(ang+0.4)*10, ay - Math.sin(ang+0.4)*10);
      CTX.lineTo(ax - Math.cos(ang-0.4)*10, ay - Math.sin(ang-0.4)*10);
      CTX.closePath();
      CTX.fill();
    }
  }

  function drawOverlayText(lines, buttonHint=null) {
    const w = Math.min(680, W-80);
    const h = Math.min(360, H-120);
    const x = (W-w)/2;
    const y = (H-h)/2;
    drawPanel(x,y,w,h,''); 
    let yy = y+40;
    for (const ln of lines) {
      drawText(ln, W/2, yy, 18, '#e6e6e6', 'center'); yy += 26;
    }
    if (buttonHint) drawText(buttonHint, W/2, y+h-22, 16, '#9bb0ff','center');
  }

  // --- Menus
  let menuSelection = 0;
  function renderMenu() {
    drawRect(0,0,W,H,'#0b0f18');
    drawText('LITTLE EXPLORER', W/2, 140, 44, '#9bb0ff','center');
    drawText('2D Roguelite: 3 этажа, найди выход', W/2, 180, 18, '#e6e6e6','center');
    drawOverlayText([
      'Управление: WASD/Стрелки — движение',
      'E — Взаимодействовать (поднять/открыть замок)',
      'B — Бомба (сломать стену/замок)',
      'I — Инвентарь, M — Миникарта, ESC — Пауза',
    ], 'Нажми E чтобы продолжить → выбор персонажа');
  }

  let charIndex = 0;
  function renderCharacterSelect() {
    drawRect(0,0,W,H,'#0b0f18');
    drawText('Выбор персонажа', W/2, 90, 32, '#9bb0ff','center');

    const cardW = 260, cardH = 220;
    const spacing = 40;
    const totalW = 3*cardW + 2*spacing;
    let x = (W-totalW)/2;
    for (let i=0;i<CHARACTERS.length;i++) {
      const c = CHARACTERS[i];
      const y = 140;
      drawPanel(x, y, cardW, cardH, null);
      drawText(c.name, x+cardW/2, y+36, 20, i===charIndex?'#ffd166':'#e6e6e6','center');
      drawText('HP: '+c.stats.hp, x+20, y+70, 16, '#ff7b7b','left');
      drawText('Скорость: '+c.stats.speed.toFixed(1), x+20, y+94, 16, '#8bec8b','left');
      drawText('Обзор: '+c.stats.vision, x+20, y+118, 16, '#9bb0ff','left');
      drawText('Старт: '+Object.entries(c.startItems).map(([k,v])=>iconForItem(k)+'x'+v).join('  '), x+20, y+152, 16, '#e6e6e6','left');
      drawText(c.desc, x+20, y+182, 14, '#9aa3b2','left');
      if (i===charIndex) {
        CTX.strokeStyle = '#ffd166'; CTX.lineWidth = 3;
        CTX.strokeRect(x+2, y+2, cardW-4, cardH-4);
      }
      x += cardW + spacing;
    }
    drawOverlayText([
      '←/→ для смены персонажа',
    ], 'Нажми E чтобы начать');
  }

  // Simple inventory overlay
  let showInventory = false;
  function renderInventory() {
    const lines = [
      'ИНВЕНТАРЬ',
      `🔑 Ключи: ${game.player.key||0}`,
      `💣 Бомбы: ${game.player.bomb||0}`,
      `🧪 Зелье: ${game.player.potion||0}`,
      `🥾 Ботинки: ${game.player.boots||0}`,
      `🧭 Компас: ${game.player.compass>0?'да':'нет'}`,
      '',
      'Подсказки:',
      '- Ключ открывает ближайший замок (E рядом с дверью)',
      '- Бомба пробивает стену/замок (B у стены/двери)',
      '- Зелье мгновенно лечит +2 HP (E в центре комнаты)',
    ];
    drawOverlayText(lines, 'Нажми I чтобы закрыть');
  }

  // Pause
  function renderPause() {
    drawOverlayText(['ПАУЗА'], 'ESC чтобы продолжить');
  }

  // Victory / Game Over
  function renderVictory() {
    drawRect(0,0,W,H,'#08120c');
    drawOverlayText(['ПОБЕДА!','Ты прошёл 3 этажа и нашёл выход.'],'Нажми E для меню');
  }
  function renderGameOver() {
    drawRect(0,0,W,H,'#12080b');
    drawOverlayText(['ПРОИГРЫШ','Попробуй снова!'],'Нажми E для меню');
  }

  // --- Game lifecycle
  function setState(next) {
    game.state = next;
  }

  function startNewRun(char) {
    game = {
      state: STATE.GAME,
      floor: 1,
      level: generateLevel(1),
      player: makePlayer(char),
    };
    // place player at start
    game.player.rx = game.level.start.x;
    game.player.ry = game.level.start.y;
    game.level.cells[game.player.ry][game.player.rx].visited = true;
    // difficulty tweak: on floor 3 reduce vision a bit for non-Scout (handled when floor increments)
  }

  function nextFloorOrWin() {
    if (game.floor >= 3) {
      setState(STATE.VICTORY);
      return;
    }
    game.floor += 1;
    game.level = generateLevel(game.floor);
    // Move player to start of new floor; keep stats/inventory
    game.player.rx = game.level.start.x;
    game.player.ry = game.level.start.y;
    game.player.x = W/2; game.player.y = H/2;
    game.level.cells[game.player.ry][game.player.rx].visited = true;
    // Increase challenge feel
    if (game.floor === 3 && game.player.vision > 120) game.player.vision -= 20;
  }

  // --- Main loop
  let lastTs = 0;
  function loop(ts) {
    const dt = Math.min(33, ts - lastTs); // ms
    lastTs = ts;

    // Update & render
    if (!game) {
      // show main menu
      renderMenu();
      requestAnimationFrame(loop);
      return;
    }

    switch (game.state) {
      case STATE.MENU:
        renderMenu();
        break;
      case STATE.CHAR:
        renderCharacterSelect();
        break;
      case STATE.GAME:
        tickGame(dt);
        break;
      case STATE.PAUSE:
        tickPaused();
        break;
      case STATE.GAME_OVER:
        renderGameOver();
        break;
      case STATE.VICTORY:
        renderVictory();
        break;
    }

    requestAnimationFrame(loop);
  }

  function tickPaused() {
    drawRect(0,0,W,H,'#0b0f18');
    drawOverlayText(['ПАУЗА'], 'ESC чтобы продолжить');
  }

  function tickGame(dt) {
    // Input: movement
    const speed = game.player.speed;
    if (KEYS.left) game.player.x -= speed;
    if (KEYS.right) game.player.x += speed;
    if (KEYS.up) game.player.y -= speed;
    if (KEYS.down) game.player.y += speed;
    // Keep inside room bounds
    game.player.x = clamp(game.player.x, 70, W-70);
    game.player.y = clamp(game.player.y, 80, H-80);

    // Update 'seen' for minimap (rooms around current)
    for (const dir of DIRS) {
      const nx = dir==='E'?game.player.rx+1:dir==='W'?game.player.rx-1:game.player.rx;
      const ny = dir==='S'?game.player.ry+1:dir==='N'?game.player.ry-1:game.player.ry;
      if (nx>=0&&ny>=0&&nx<GRID&&ny<GRID) game.level.cells[ny][nx].seen = true;
    }

    // Draw
    drawRoom(game.level, game.player.rx, game.player.ry);
    drawPlayer();
    drawHUD();

    // Minimap toggle
    if (game.showMinimap) drawMinimap(game.level, W-8-16-8-160, 64, 2);

    // Interactions
    if (KEYS.interact) {
      KEYS.interact = false;
      // heal with potion if HP <= hpMax-2
      if (game.player.potion>0 && game.player.hp <= game.player.hpMax-2) {
        game.player.hp += 2;
        game.player.potion--;
      } else {
        tryPickupItems();
        tryOpenLock();
      }
    }
    if (KEYS.bomb) {
      KEYS.bomb = false;
      tryUseBombOnWall();
    }
    if (KEYS.inventory) {
      KEYS.inventory = false;
      game.showInventory = !game.showInventory;
    }
    if (KEYS.minimap) {
      KEYS.minimap = false;
      game.showMinimap = !game.showMinimap;
    }
    if (KEYS.escape) {
      KEYS.escape = false;
      setState(STATE.PAUSE);
    }

    // Damage & transitions
    updateEnemiesAndDamage();
    handleRoomTransitions();

    // Exit?
    if (game.player.rx===game.level.exit.x && game.player.ry===game.level.exit.y) {
      // step to next floor
      nextFloorOrWin();
    }

    // UI overlays
    if (game.showInventory) renderInventory();
  }

  // --- Global key handling for non-game states
  window.addEventListener('keydown', (e) => {
    if (!game) return;
    if (game.state===STATE.MENU) {
      if (e.key==='e' || e.key==='E') {
        setState(STATE.CHAR);
      }
    } else if (game.state===STATE.CHAR) {
      if (e.key==='ArrowRight' || e.key==='d' || e.key==='D') {
        charIndex = (charIndex+1)%CHARACTERS.length;
      } else if (e.key==='ArrowLeft' || e.key==='a' || e.key==='A') {
        charIndex = (charIndex-1+CHARACTERS.length)%CHARACTERS.length;
      } else if (e.key==='e' || e.key==='E') {
        startNewRun(CHARACTERS[charIndex]);
      }
    } else if (game.state===STATE.PAUSE) {
      if (e.key==='Escape') setState(STATE.GAME);
    } else if (game.state===STATE.GAME_OVER || game.state===STATE.VICTORY) {
      if (e.key==='e' || e.key==='E') {
        // back to main menu
        game = { state: STATE.MENU };
      }
    }
  });

  // Initialize
  function boot() {
    game = { state: STATE.MENU };
    requestAnimationFrame(loop);
  }
  boot();
})();
