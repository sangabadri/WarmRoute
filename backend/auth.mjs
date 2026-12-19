import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { DomainError } from "./domain.mjs";

const scrypt = promisify(scryptCallback);
const TOKEN_TTL_SECONDS = 60 * 60 * 8;
const PUBLIC_ROLES = new Set(["supplier", "requester", "volunteer"]);
const DEVELOPMENT_SECRET = "warmroute-local-only-change-before-deploy";

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function sign(value, secret) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

async function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  const derived = await scrypt(password, salt, 64);
  return { salt, hash: derived.toString("hex") };
}

export function createAuthService(store, options = {}) {
  const secret = options.secret ?? process.env.JWT_SECRET ??
    (process.env.TABLE_NAME ? null : DEVELOPMENT_SECRET);
  if (!secret || String(secret).length < 32) {
    throw new Error("Set JWT_SECRET to a random secret of at least 32 characters");
  }
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));

  async function provisionAdmin() {
    const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    if (!email || !password || await store.readUser(email)) return;
    if (password.length < 10 || password.length > 200) {
      throw new Error("ADMIN_PASSWORD must be 10–200 characters");
    }
    const credentials = await hashPassword(password);
    try {
      await store.createUser({
        email,
        name: "WarmRoute Administrator",
        role: "admin",
        ...credentials,
        createdAt: now(),
      });
    } catch (error) {
      if (error.code !== "conflict" || !(await store.readUser(email))) throw error;
    }
  }

  function issueToken(user) {
    const header = encode({ alg: "HS256", typ: "JWT" });
    const payload = encode({
      sub: user.email,
      email: user.email,
      name: user.name,
      role: user.role,
      iat: now(),
      exp: now() + TOKEN_TTL_SECONDS,
    });
    const input = `${header}.${payload}`;
    return `${input}.${sign(input, secret)}`;
  }

  return {
    async initialize() {
      await provisionAdmin();
    },

    async signup(body = {}) {
      const email = String(body.email || "").trim().toLowerCase();
      const name = String(body.name || "").trim();
      const password = String(body.password || "");
      const role = String(body.role || "");
      if (!/^\S+@\S+\.\S+$/.test(email)) {
        throw new DomainError("invalid_input", "Enter a valid email address");
      }
      if (name.length < 2 || name.length > 100) {
        throw new DomainError("invalid_input", "Name must be 2–100 characters");
      }
      if (password.length < 10 || password.length > 200) {
        throw new DomainError("invalid_input", "Password must be at least 10 characters");
      }
      if (!PUBLIC_ROLES.has(role)) {
        throw new DomainError("invalid_input", "Choose supplier, requester, or volunteer");
      }
      const credentials = await hashPassword(password);
      const user = { email, name, role, ...credentials, createdAt: now() };
      await store.createUser(user);
      return { token: issueToken(user), user: { email, name, role } };
    },

    async signin(body = {}) {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (password.length > 200) {
        throw new DomainError("unauthorized", "Email or password is incorrect");
      }
      const user = await store.readUser(email);
      const credentials = user?.salt && user?.hash
        ? await hashPassword(password, user.salt)
        : await hashPassword(password, "warmroute-invalid-user-salt");
      const correct = user && timingSafeEqual(
        Buffer.from(credentials.hash, "hex"),
        Buffer.from(user.hash, "hex"),
      );
      if (!correct) throw new DomainError("unauthorized", "Email or password is incorrect");
      return { token: issueToken(user), user: { email, name: user.name, role: user.role } };
    },

    authenticate(token) {
      if (!token) throw new DomainError("unauthorized", "Sign in to continue");
      const parts = token.split(".");
      if (parts.length !== 3) throw new DomainError("unauthorized", "Invalid access token");
      const input = `${parts[0]}.${parts[1]}`;
      const expected = Buffer.from(sign(input, secret));
      const actual = Buffer.from(parts[2]);
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        throw new DomainError("unauthorized", "Invalid access token");
      }
      let payload;
      try {
        payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
      } catch {
        throw new DomainError("unauthorized", "Invalid access token");
      }
      if (!payload.sub || payload.exp <= now() || !["admin", ...PUBLIC_ROLES].includes(payload.role)) {
        throw new DomainError("unauthorized", "Access token expired or invalid");
      }
      return { email: payload.email, name: payload.name, role: payload.role };
    },
  };
}
