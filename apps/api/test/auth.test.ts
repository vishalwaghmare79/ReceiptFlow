import { afterAll, beforeEach, expect, test } from "vitest";
import { db } from "../src/db.js";
import { addUser, app, emptyDatabase, loginAs, PASSWORD } from "./helpers.js";

const NEW_PASSWORD = "a brand new password";

beforeEach(emptyDatabase);
afterAll(() => db.$disconnect());

test("logging in starts a protected session and never returns the password hash", async () => {
  await addUser("EMPLOYEE");
  const agent = app();
  const res = await agent
    .post("/api/auth/login")
    .send({ email: " Employee@Test.dev ", password: PASSWORD })
    .expect(200);
  const cookie = String(res.headers["set-cookie"]);
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/SameSite=Lax/);
  expect(res.text).not.toMatch(/argon2|hash/i);

  const me = await agent.get("/api/auth/me").expect(200);
  expect(me.body.user).toMatchObject({ email: "employee@test.dev", role: "EMPLOYEE" });
  expect(me.headers["cache-control"]).toBe("no-store");
});

test("only a hash of the session is stored", async () => {
  await addUser("EMPLOYEE");
  const res = await app().post("/api/auth/login").send({ email: "employee@test.dev", password: PASSWORD });
  const id = /session=([^;]+)(?!.*session=)/.exec(String(res.headers["set-cookie"]))?.[1];
  const [session] = await db.session.findMany();
  expect(id).toBeTruthy();
  expect(session?.idHash).toMatch(/^[0-9a-f]{64}$/);
  expect(session?.idHash).not.toBe(id);
});

test("a wrong password, an unknown email and a deactivated account look the same", async () => {
  await addUser("EMPLOYEE");
  await addUser("EMPLOYEE", "left@test.dev", { active: false });
  const attempts = [
    { email: "employee@test.dev", password: "wrong password" },
    { email: "nobody@test.dev", password: PASSWORD },
    { email: "left@test.dev", password: PASSWORD },
  ];
  for (const attempt of attempts) {
    const res = await app().post("/api/auth/login").send(attempt).expect(401);
    expect(res.body.error).toEqual({ code: "WRONG_LOGIN", message: "The email or password is wrong." });
  }
});

test("repeated wrong passwords are blocked, even with the right one afterwards", async () => {
  await addUser("EMPLOYEE");
  const agent = app();
  const login = (password: string) =>
    agent.post("/api/auth/login").send({ email: "employee@test.dev", password });
  for (let i = 0; i < 10; i++) await login("wrong password").expect(401);
  const res = await login(PASSWORD).expect(429);
  expect(res.body.error.code).toBe("TOO_MANY_ATTEMPTS");
});

test("logging out ends the session on the server, not only in the browser", async () => {
  await addUser("EMPLOYEE");
  const agent = await loginAs("employee@test.dev");
  await agent.post("/api/auth/logout").expect(204);
  expect(await db.session.count()).toBe(0);
  await agent.get("/api/auth/me").expect(401);
});

test("an expired session and a made-up session are refused", async () => {
  await addUser("EMPLOYEE");
  const agent = await loginAs("employee@test.dev");
  const { idHash } = await db.session.findFirstOrThrow();
  await db.session.deleteMany();
  const { id: userId } = await db.user.findFirstOrThrow();
  await db.session.create({ data: { idHash, userId, expiresAt: new Date(Date.now() - 1000) } });
  await agent.get("/api/auth/me").expect(401);
  await app().get("/api/auth/me").set("Cookie", "session=made-up").expect(401);
});

test("changing a password ends every other session and keeps this one", async () => {
  await addUser("EMPLOYEE");
  const here = await loginAs("employee@test.dev");
  const elsewhere = await loginAs("employee@test.dev");
  const change = (body: object) => here.post("/api/auth/password").send(body);

  const wrong = await change({ currentPassword: "nope", newPassword: NEW_PASSWORD }).expect(400);
  expect(wrong.body.error.fields).toHaveProperty("currentPassword");
  const short = await change({ currentPassword: PASSWORD, newPassword: "short" }).expect(400);
  expect(short.body.error.fields).toHaveProperty("newPassword");
  await change({ currentPassword: PASSWORD, newPassword: PASSWORD }).expect(400);

  await change({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD }).expect(204);
  await here.get("/api/auth/me").expect(200);
  await elsewhere.get("/api/auth/me").expect(401);
  await loginAs("employee@test.dev", NEW_PASSWORD);
});

test("changes sent by another website are refused", async () => {
  await addUser("ADMIN");
  const agent = await loginAs("admin@test.dev");
  const send = (origin: string) =>
    agent
      .post("/api/admin/teams")
      .set("Origin", origin)
      .send({ name: `Team ${origin}` });
  expect((await send("https://evil.example").expect(403)).body.error.code).toBe("CROSS_SITE");
  await send("null").expect(403);
  await send("http://localhost:5180").expect(201);
});

test("broken requests get a clear error without internal details", async () => {
  const broken = await app()
    .post("/api/auth/login")
    .set("Content-Type", "application/json")
    .send('{"email":')
    .expect(400);
  expect(broken.body.error.code).toBe("BAD_REQUEST");
  const missing = await app().post("/api/auth/login").send({}).expect(400);
  expect(Object.keys(missing.body.error.fields)).toEqual(["email", "password"]);
  await app().get("/api/nothing-here").expect(404);
  await app().get("/health").expect(200);
});
