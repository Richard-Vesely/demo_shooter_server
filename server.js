const http = require("http");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;

// IMPORTANT:
// Replace this with your GitHub Pages URL after you deploy the client.
// Example: "https://yourusername.github.io"
const FRONTEND_URL = process.env.FRONTEND_URL || "http://127.0.0.1:5500";

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("Shooter server is running");
});

const io = new Server(server, {
  cors: {
    origin: FRONTEND_URL,
    methods: ["GET", "POST"]
  }
});

const WORLD = {
  width: 1600,
  height: 900
};

const PLAYER_RADIUS = 18;
const BULLET_RADIUS = 5;
const PLAYER_SPEED = 260; // px/s
const BULLET_SPEED = 700; // px/s
const FIRE_COOLDOWN = 180; // ms
const MAX_HP = 100;
const BULLET_DAMAGE = 25;

const players = {};
const bullets = [];

function randomSpawn() {
  return {
    x: 100 + Math.random() * (WORLD.width - 200),
    y: 100 + Math.random() * (WORLD.height - 200)
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function distanceSquared(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function respawnPlayer(player) {
  const spawn = randomSpawn();
  player.x = spawn.x;
  player.y = spawn.y;
  player.hp = MAX_HP;
}

io.on("connection", (socket) => {
  const spawn = randomSpawn();

  players[socket.id] = {
    id: socket.id,
    x: spawn.x,
    y: spawn.y,
    angle: 0,
    hp: MAX_HP,
    lastShotAt: 0,
    input: {
      up: false,
      down: false,
      left: false,
      right: false
    }
  };

  socket.emit("init", {
    id: socket.id,
    world: WORLD
  });

  socket.on("input", (input) => {
    const p = players[socket.id];
    if (!p) return;

    p.input.up = !!input.up;
    p.input.down = !!input.down;
    p.input.left = !!input.left;
    p.input.right = !!input.right;
    if (typeof input.angle === "number") {
      p.angle = input.angle;
    }
  });

  socket.on("shoot", ({ angle }) => {
    const p = players[socket.id];
    if (!p) return;

    const now = Date.now();
    if (now - p.lastShotAt < FIRE_COOLDOWN) return;

    p.lastShotAt = now;
    p.angle = angle;

    bullets.push({
      ownerId: socket.id,
      x: p.x + Math.cos(angle) * 24,
      y: p.y + Math.sin(angle) * 24,
      vx: Math.cos(angle) * BULLET_SPEED,
      vy: Math.sin(angle) * BULLET_SPEED,
      bornAt: now
    });
  });

  socket.on("disconnect", () => {
    delete players[socket.id];
  });
});

let lastTime = Date.now();

function gameLoop() {
  const now = Date.now();
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  // Move players
  for (const id in players) {
    const p = players[id];
    let dx = 0;
    let dy = 0;

    if (p.input.up) dy -= 1;
    if (p.input.down) dy += 1;
    if (p.input.left) dx -= 1;
    if (p.input.right) dx += 1;

    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;

    p.x += dx * PLAYER_SPEED * dt;
    p.y += dy * PLAYER_SPEED * dt;

    p.x = clamp(p.x, PLAYER_RADIUS, WORLD.width - PLAYER_RADIUS);
    p.y = clamp(p.y, PLAYER_RADIUS, WORLD.height - PLAYER_RADIUS);
  }

  // Move bullets and handle collisions
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];

    b.x += b.vx * dt;
    b.y += b.vy * dt;

    const tooOld = now - b.bornAt > 1500;
    const outside =
      b.x < -50 ||
      b.y < -50 ||
      b.x > WORLD.width + 50 ||
      b.y > WORLD.height + 50;

    let removed = false;

    for (const id in players) {
      const p = players[id];
      if (id === b.ownerId) continue;

      const hitDist = PLAYER_RADIUS + BULLET_RADIUS;
      if (distanceSquared(b.x, b.y, p.x, p.y) <= hitDist * hitDist) {
        p.hp -= BULLET_DAMAGE;

        if (p.hp <= 0) {
          respawnPlayer(p);
        }

        bullets.splice(i, 1);
        removed = true;
        break;
      }
    }

    if (removed) continue;

    if (tooOld || outside) {
      bullets.splice(i, 1);
    }
  }

  io.emit("state", {
    players,
    bullets
  });
}

setInterval(gameLoop, 1000 / 60);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server listening on port ${PORT}`);
  console.log(`Allowed frontend origin: ${FRONTEND_URL}`);
});