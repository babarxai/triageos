import test from "node:test";
import assert from "node:assert/strict";
import { loginSchema, signupSchema } from "../src/lib/validations/auth";
import { createTicketSchema } from "../src/lib/validations/ticket";
import {
  isProtectedRoute,
  resolveAuthRedirect,
} from "../src/lib/auth-routes";
import {
  formatUserRoleLabel,
  normalizeProfileContext,
} from "../src/lib/auth-profile";
import { processTicketIntake } from "../src/lib/ticket-intake";
import {
  describeAuthError,
  describeOAuthInitError,
  sanitizeRedirectPath,
} from "../src/lib/oauth";

test("loginSchema validates email and password", () => {
  const valid = loginSchema.safeParse({
    email: "agent@triageos.dev",
    password: "password123",
  });
  assert.equal(valid.success, true);

  const invalidEmail = loginSchema.safeParse({
    email: "not-an-email",
    password: "password123",
  });
  assert.equal(invalidEmail.success, false);

  const shortPassword = loginSchema.safeParse({
    email: "agent@triageos.dev",
    password: "123",
  });
  assert.equal(shortPassword.success, false);
});

test("protected route guards redirect unauthenticated and authenticated users properly", () => {
  assert.equal(isProtectedRoute("/"), true);
  assert.equal(isProtectedRoute("/queue"), true);
  assert.equal(isProtectedRoute("/eval"), true);
  assert.equal(isProtectedRoute("/dashboard"), true);
  assert.equal(isProtectedRoute("/knowledge-base"), true);
  assert.equal(isProtectedRoute("/login"), false);

  assert.equal(resolveAuthRedirect("/queue", false), "/login");
  assert.equal(resolveAuthRedirect("/eval", false), "/login");
  assert.equal(resolveAuthRedirect("/", false), "/login");
  assert.equal(resolveAuthRedirect("/login", false), null);

  assert.equal(resolveAuthRedirect("/login", true), "/queue");
  assert.equal(resolveAuthRedirect("/", true), "/queue");
  assert.equal(resolveAuthRedirect("/queue", true), null);
  assert.equal(resolveAuthRedirect("/api/tickets", false), null);
});

test("role retrieval normalizes agent and lead profiles", () => {
  const agent = normalizeProfileContext("u-1", "agent@triageos.dev", {
    id: "u-1",
    workspace_id: "ws-1",
    full_name: "Alex Rivera",
    role: "agent",
    workspaces: { name: "TriageOS Demo Workspace" },
  });

  assert.deepEqual(agent, {
    userId: "u-1",
    email: "agent@triageos.dev",
    fullName: "Alex Rivera",
    role: "agent",
    workspaceId: "ws-1",
    workspaceName: "TriageOS Demo Workspace",
  });
  assert.equal(formatUserRoleLabel("agent"), "Support Agent");

  const lead = normalizeProfileContext("u-2", "lead@triageos.dev", {
    id: "u-2",
    workspace_id: "ws-1",
    full_name: "Jordan Chen",
    role: "lead",
    workspaces: [{ name: "TriageOS Demo Workspace" }],
  });

  assert.equal(lead?.role, "lead");
  assert.equal(formatUserRoleLabel("lead"), "Support Lead");
  assert.equal(normalizeProfileContext("u-3", "x@y.com", null), null);
});

test("createTicketSchema validates ticket intake fields", () => {
  const valid = createTicketSchema.safeParse({
    subject: "Payment failed at checkout",
    body: "Customer reports card was charged twice.",
    sender: "customer@example.com",
    receivedAt: "2026-12-11T10:00",
  });
  assert.equal(valid.success, true);

  const invalid = createTicketSchema.safeParse({
    subject: "Hi",
    body: "No",
    sender: "invalid-email",
    receivedAt: "not-a-date",
  });
  assert.equal(invalid.success, false);
});

test("processTicketIntake handles unconfigured env, validation errors, auth errors, db errors, and success", async () => {
  const unconfigured = await processTicketIntake(
    {},
    {
      isConfigured: () => false,
      getUserAndWorkspace: async () => null,
      insertTicket: async () => ({ data: null, error: null }),
    }
  );
  assert.equal(unconfigured.status, 503);

  const invalidPayload = await processTicketIntake(
    { subject: "", body: "", sender: "bad", receivedAt: "" },
    {
      isConfigured: () => true,
      getUserAndWorkspace: async () => ({ userId: "u-1", workspaceId: "ws-1" }),
      insertTicket: async () => ({ data: null, error: null }),
    }
  );
  assert.equal(invalidPayload.status, 400);

  const unauthenticated = await processTicketIntake(
    {
      subject: "Login issue",
      body: "Cannot log into workspace.",
      sender: "user@example.com",
      receivedAt: "2026-12-11T10:00:00Z",
    },
    {
      isConfigured: () => true,
      getUserAndWorkspace: async () => null,
      insertTicket: async () => ({ data: null, error: null }),
    }
  );
  assert.equal(unauthenticated.status, 401);

  const dbFailure = await processTicketIntake(
    {
      subject: "Login issue",
      body: "Cannot log into workspace.",
      sender: "user@example.com",
      receivedAt: "2026-12-11T10:00:00Z",
    },
    {
      isConfigured: () => true,
      getUserAndWorkspace: async () => ({ userId: "u-1", workspaceId: "ws-1" }),
      insertTicket: async () => ({ data: null, error: "RLS violation" }),
    }
  );
  assert.equal(dbFailure.status, 500);

  let insertedStatus = "";
  let insertedWorkspace = "";
  const success = await processTicketIntake(
    {
      subject: "Login issue",
      body: "Cannot log into workspace.",
      sender: "user@example.com",
      receivedAt: "2026-12-11T10:00:00Z",
    },
    {
      isConfigured: () => true,
      getUserAndWorkspace: async () => ({ userId: "u-1", workspaceId: "ws-1" }),
      insertTicket: async (payload) => {
        insertedStatus = payload.status;
        insertedWorkspace = payload.workspace_id;
        return {
          data: { id: "t-1", ...payload },
          error: null,
        };
      },
    }
  );
  assert.equal(success.status, 201);
  assert.equal(insertedStatus, "awaiting_triage");
  assert.equal(insertedWorkspace, "ws-1");
});

test("signupSchema validates full name, email, password, and password confirmation", () => {
  const valid = signupSchema.safeParse({
    fullName: "Alex Rivera",
    email: "alex@triageos.dev",
    password: "password123",
    confirmPassword: "password123",
  });
  assert.equal(valid.success, true);

  const mismatch = signupSchema.safeParse({
    fullName: "Alex Rivera",
    email: "alex@triageos.dev",
    password: "password123",
    confirmPassword: "different123",
  });
  assert.equal(mismatch.success, false);

  const shortName = signupSchema.safeParse({
    fullName: "A",
    email: "alex@triageos.dev",
    password: "password123",
    confirmPassword: "password123",
  });
  assert.equal(shortName.success, false);
});

test("/signup route guard allows unauthenticated users and redirects authenticated users", () => {
  assert.equal(resolveAuthRedirect("/signup", false), null);
  assert.equal(resolveAuthRedirect("/signup", true), "/queue");
});

test("OAuth callback path is never guarded, redirected, or used as a redirect target", () => {
  assert.equal(isProtectedRoute("/auth/callback"), false);
  assert.equal(resolveAuthRedirect("/auth/callback", false), null);
  assert.equal(resolveAuthRedirect("/auth/callback", true), null);
  assert.equal(sanitizeRedirectPath("/auth/callback"), null);
});

test("sanitizeRedirectPath only allows same-origin absolute paths", () => {
  assert.equal(sanitizeRedirectPath("/queue"), "/queue");
  assert.equal(sanitizeRedirectPath("/queue?status=open"), "/queue?status=open");

  assert.equal(sanitizeRedirectPath(null), null);
  assert.equal(sanitizeRedirectPath(""), null);
  assert.equal(sanitizeRedirectPath("queue"), null);
  assert.equal(sanitizeRedirectPath("//evil.example"), null);
  assert.equal(sanitizeRedirectPath("///evil.example"), null);
  assert.equal(sanitizeRedirectPath("https://evil.example"), null);
  assert.equal(sanitizeRedirectPath("/\\evil.example"), null);
  assert.equal(sanitizeRedirectPath("%2F%2Fevil.example"), null);
  assert.equal(sanitizeRedirectPath("/queue\u0000"), null);
  assert.equal(sanitizeRedirectPath("/login"), null);
  assert.equal(sanitizeRedirectPath("/signup"), null);
});

test("OAuth errors map to actionable messages", () => {
  assert.match(describeAuthError("cancelled") ?? "", /cancelled/i);
  assert.match(describeAuthError("exchange_failed") ?? "", /could not complete/i);
  assert.equal(describeAuthError(null), null);
  assert.match(describeAuthError("something_unexpected") ?? "", /could not be completed/i);

  assert.match(
    describeOAuthInitError("Unsupported provider: provider is not enabled"),
    /not configured for this Supabase project/i
  );
  assert.match(
    describeOAuthInitError("Unable to reach auth server"),
    /Unable to start Google sign-in/i
  );
});
