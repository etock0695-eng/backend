require("dotenv").config();

const http = require("http");
const app = require("./app");
const { connectDB } = require("./db");
const { initSocket } = require("./utils/socket");

const PORT = process.env.PORT || 5000;

(async () => {
    await connectDB();

    const server = http.createServer(app);
    initSocket(server);

    server.listen(PORT, () => {
        console.log(`🚀  ExamSphere API running on http://localhost:${PORT}`);
    });

    // Graceful shutdown
    const shutdown = (signal) => {
        console.log(`\n⚡  Received ${signal}. Shutting down gracefully…`);
        server.close(() => {
            console.log("✅  HTTP server closed.");
            process.exit(0);
        });
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
})();
