import amqp from "amqplib";

const queue = process.env.RABBITMQ_QUEUE ?? "user-events";
const url = process.env.RABBITMQ_URL ?? "amqp://guest:guest@localhost:5672";

async function start(): Promise<void> {
  let connection: Awaited<ReturnType<typeof amqp.connect>> | undefined;
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      connection = await amqp.connect(url);
      break;
    } catch (error) {
      if (attempt === 30) throw error;
      console.log(`RabbitMQ not ready (attempt ${attempt}/30); retrying in 2 seconds`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  if (!connection) throw new Error("Could not connect to RabbitMQ");

  const channel = await connection.createChannel();
  await channel.assertQueue(queue, { durable: true });
  channel.prefetch(1);
  console.log(`Worker waiting for messages on ${queue}`);
  await channel.consume(queue, (message) => {
    if (!message) return;
    try {
      console.log("Received event:", message.content.toString());
      channel.ack(message);
    } catch (error) {
      console.error("Could not process event:", error);
      channel.nack(message, false, true);
    }
  });
}

void start().catch((error) => {
  console.error("Worker startup failed:", error);
  process.exit(1);
});
