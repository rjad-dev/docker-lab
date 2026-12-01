import express, { Request, Response } from "express";
import { Pool } from "pg";
import { createClient } from "redis";
import amqp from "amqplib";

const app = express();
const port = Number(process.env.PORT ?? 5000);
const cacheTtlSeconds = Number(process.env.CACHE_TTL_SECONDS ?? 60);
const usersCacheKey = "users:all";
const usersQueue = process.env.RABBITMQ_QUEUE ?? "user-events";

const db = new Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://app:app@localhost:5432/app",
});
const redis = createClient({ url: process.env.REDIS_URL ?? "redis://localhost:6379" });
redis.on("error", (error) => console.error("Redis error:", error));

let rabbitChannel: Awaited<ReturnType<Awaited<ReturnType<typeof amqp.connect>>["createChannel"]>>;

async function connectWithRetry<T>(name: string, connect: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      return await connect();
    } catch (error) {
      lastError = error;
      console.log(`${name} not ready (attempt ${attempt}/30); retrying in 2 seconds`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw lastError;
}

async function initialize(): Promise<void> {
  await connectWithRetry("PostgreSQL", async () => {
    await db.query("SELECT 1");
  });
  await db.query(`CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);

  await connectWithRetry("Redis", async () => {
    if (!redis.isOpen) await redis.connect();
  });
  const rabbit = await connectWithRetry("RabbitMQ", () => amqp.connect(
    process.env.RABBITMQ_URL ?? "amqp://guest:guest@localhost:5672",
  ));
  rabbitChannel = await rabbit.createChannel();
  await rabbitChannel.assertQueue(usersQueue, { durable: true });
  rabbit.on("error", (error) => console.error("RabbitMQ connection error:", error));
  rabbit.on("close", () => console.error("RabbitMQ connection closed"));
}

app.use(express.json());

app.get("/", (_req: Request, res: Response) => {
  res.json({ message: "Server is running!", services: ["postgres", "redis", "rabbitmq"] });
});

app.get("/health", async (_req: Request, res: Response) => {
  try {
    await db.query("SELECT 1");
    await redis.ping();
    res.json({ status: "ok", postgres: "ok", redis: "ok", rabbitmq: rabbitChannel ? "ok" : "unavailable" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
});

app.get("/api/users", async (_req: Request, res: Response) => {
  try {
    const cachedUsers = await redis.get(usersCacheKey);
    if (cachedUsers) {
      res.setHeader("X-Cache", "HIT");
      res.json({ users: JSON.parse(cachedUsers) });
      return;
    }
    const result = await db.query("SELECT id, name FROM users ORDER BY id");
    await redis.set(usersCacheKey, JSON.stringify(result.rows), { EX: cacheTtlSeconds });
    res.setHeader("X-Cache", "MISS");
    res.json({ users: result.rows });
  } catch (error) {
    console.error("Could not get users:", error);
    res.status(500).json({ error: "Could not get users" });
  }
});

app.post("/api/users", async (req: Request, res: Response) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name) {
    res.status(400).json({ error: "name is required" });
    return;
  }
  try {
    const result = await db.query("INSERT INTO users (name) VALUES ($1) RETURNING id, name", [name]);
    const user = result.rows[0];
    await redis.del(usersCacheKey);
    rabbitChannel.sendToQueue(usersQueue, Buffer.from(JSON.stringify({ type: "user.created", user })), {
      persistent: true,
      contentType: "application/json",
    });
    res.status(201).json({ user });
  } catch (error) {
    console.error("Could not create user:", error);
    res.status(500).json({ error: "Could not create user" });
  }
});

async function start(): Promise<void> {
  await initialize();
  app.listen(port, "0.0.0.0", () => console.log(`Server listening on port ${port}`));
}

void start().catch((error) => {
  console.error("Application startup failed:", error);
  process.exit(1);
});
