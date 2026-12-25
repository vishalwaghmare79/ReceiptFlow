import { beforeEach, expect, test } from "vitest";
import { firstAdmin } from "../src/firstAdmin.js";
import { Role } from "../src/generated/prisma/enums.js";
import { addUser, app, emptyDatabase, loginAs } from "./helpers.js";

const email = "first@test.dev";
const refused = (password: string) => app().post("/api/auth/login").send({ email, password }).expect(401);

beforeEach(emptyDatabase);

test("a forgotten first password can be replaced until the admin chooses their own", async () => {
  expect(await firstAdmin({ email, password: "temporary one" })).toBe("created");
  expect(await firstAdmin({ email, password: "temporary one" })).toBe("unchanged");
  const early = await loginAs(email, "temporary one");

  expect(await firstAdmin({ email, password: "temporary two" })).toBe("corrected");
  await refused("temporary one");
  await early.get("/api/auth/me").expect(401);

  const agent = await loginAs(email, "temporary two");
  await agent
    .post("/api/auth/password")
    .send({ currentPassword: "temporary two", newPassword: "chosen by the admin" })
    .expect((res) => expect(res.status).toBeLessThan(300));

  expect(await firstAdmin({ email, password: "temporary three" })).toBe("unchanged");
  await refused("temporary three");
  await loginAs(email, "chosen by the admin");
});

test("the settings change nobody once there are more people, or the only person is not an admin", async () => {
  await addUser(Role.EMPLOYEE, email, { mustChangePassword: true });
  expect(await firstAdmin({ email, password: "temporary one" })).toBe("unchanged");
  await addUser(Role.ADMIN, "second@test.dev", { mustChangePassword: true });
  expect(await firstAdmin({ email, password: "temporary one" })).toBe("unchanged");
  await refused("temporary one");
});

test("a short password is refused", async () => {
  await expect(firstAdmin({ email, password: "too short" })).rejects.toThrow(/12 characters/);
});
