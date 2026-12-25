import { join, resolve } from "node:path";
import express, { Router } from "express";

// Serves the built web app from the same address as the API. During development, Vite does this instead.
export const website = (folder: string) => {
  const root = resolve(folder);
  const router = Router();
  // These files have a hash in their name, so a changed file always has a new address.
  router.use(
    "/assets",
    express.static(join(root, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }),
  );
  router.use(express.static(root, { index: false }));
  // Every other address is a page of the web app, which decides what to show.
  router.get("/{*page}", (req, res, next) => {
    if (!req.accepts("html")) return next();
    res.set("Cache-Control", "no-cache").sendFile(join(root, "index.html"));
  });
  return router;
};
