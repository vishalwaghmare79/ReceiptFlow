import "./env.js";

const { config } = await import("./config.js");
const { createApp } = await import("./app.js");
const { db } = await import("./db.js");
const { startBackgroundWork } = await import("./background.js");

const server = createApp().listen(config.API_PORT, (error) => {
  if (error) throw error;
  console.log(`API ready on port ${config.API_PORT}`);
});

const stopBackgroundWork = startBackgroundWork();

// Finishes requests already running before stopping.
const stop = () => {
  server.close(() => {
    void stopBackgroundWork()
      .then(() => db.$disconnect())
      .finally(() => process.exit(0));
  });
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
