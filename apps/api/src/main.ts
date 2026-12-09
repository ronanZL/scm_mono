import { createApp } from "./app";
import { config } from "./config";
createApp()
  .then((app) => app.listen(config.port, "127.0.0.1"))
  .then(() => console.log("SCM API ready on loopback port " + config.port))
  .catch(() => {
    console.error(
      "API startup failed. Check local database and configuration.",
    );
    process.exit(1);
  });
