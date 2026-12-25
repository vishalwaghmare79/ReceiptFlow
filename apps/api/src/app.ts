import express, { Router } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { failedJobRoutes } from "./admin/failedJobs.js";
import { limitRoutes } from "./admin/limits.js";
import { teamRoutes } from "./admin/teams.js";
import { userRoutes } from "./admin/users.js";
import { blockCrossSite, requireLogin, requireOwnPassword, requireRole } from "./auth/middleware.js";
import { authRoutes } from "./auth/routes.js";
import { config } from "./config.js";
import { demoRoutes } from "./demo/routes.js";
import { db } from "./db.js";
import { approvalRoutes } from "./expenses/approvals.js";
import { companyRoutes } from "./expenses/company.js";
import { expenseRoutes } from "./expenses/routes.js";
import { errorHandler, unknownRoute } from "./errors.js";
import { logger } from "./logger.js";
import { Role } from "./generated/prisma/client.js";
import { website } from "./website.js";

export const createApp = () => {
  const app = express();
  app.set("trust proxy", config.TRUST_PROXY);
  app.disable("x-powered-by");

  app.use(
    pinoHttp({
      logger,
      // No headers or bodies, so cookies and passwords never reach the logs.
      serializers: {
        req: ({ id, method, url }) => ({ id, method, path: String(url).split("?")[0] }),
        res: ({ statusCode }) => ({ statusCode }),
      },
    }),
  );
  app.use(
    helmet({
      // The upload form shows a preview of the chosen picture, which browsers give a "blob:" address.
      contentSecurityPolicy: { directives: { "img-src": ["'self'", "blob:", "data:"] } },
    }),
  );

  app.get("/health", async (_req, res) => {
    await db.$queryRaw`SELECT 1`;
    res.json({ status: "ok" });
  });

  const api = Router();
  api.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  api.use(blockCrossSite, express.json({ limit: "100kb" }));
  api.use("/auth", authRoutes());
  api.use("/demo", demoRoutes());

  const admin = Router();
  admin.use(requireLogin, requireOwnPassword, requireRole(Role.ADMIN));
  admin.use("/users", userRoutes);
  admin.use("/teams", teamRoutes);
  admin.use("/limits", limitRoutes);
  admin.use("/failed-jobs", failedJobRoutes);
  api.use("/admin", admin);

  api.use("/expenses", requireLogin, requireOwnPassword, expenseRoutes());
  api.use("/company-expenses", requireLogin, requireOwnPassword, companyRoutes);
  api.use("/approvals", requireLogin, requireOwnPassword, approvalRoutes);

  app.use("/api", api, unknownRoute);
  if (config.WEB_DIR) app.use(website(config.WEB_DIR));
  app.use(unknownRoute, errorHandler);
  return app;
};
