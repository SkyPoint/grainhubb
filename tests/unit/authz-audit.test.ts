import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static guard: every server action must go through runAction with an explicit role list and a rate
 * limit, unless it is on the short public allow-list. A new action that forgets either fails here.
 */
const ROOT = join(process.cwd(), "src");
const PUBLIC_ACTIONS = new Set([
  "loginAction",
  "registerAction",
  "verifyCodeAction",
  "resendCodeAction",
  "logoutAction",
  "forgotPasswordAction",
  "resetPasswordAction",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

const actionFiles = walk(ROOT).filter((f) => readFileSync(f, "utf8").startsWith('"use server"'));

interface Fn {
  file: string;
  name: string;
  body: string;
  fileText: string;
}

const fns: Fn[] = actionFiles.flatMap((file) => {
  const text = readFileSync(file, "utf8");
  const parts = text.split(/^export async function /m).slice(1);
  return parts.map((part) => ({
    file,
    name: part.slice(0, part.indexOf("(")).trim(),
    body: part,
    fileText: text,
  }));
});

/** `...base` spreads a shared options object defined in the same file. */
function declares(fn: Fn, key: "roles" | "rateLimit"): boolean {
  // Lab actions delegate to a local traceAction() helper, which itself spreads `...base`.
  if (
    fn.body.includes("traceAction(") &&
    /function traceAction[\s\S]*?\.\.\.base/.test(fn.fileText)
  ) {
    return declares({ ...fn, body: "...base" }, key);
  }
  if (new RegExp(`\\b${key}:`).test(fn.body)) return true;
  if (fn.body.includes("...base")) {
    const m = /const base = \{([^}]*)\}/.exec(fn.fileText);
    return !!m && new RegExp(`\\b${key}:`).test(m[1]);
  }
  return false;
}

describe("server action authorization audit", () => {
  it("finds the action files (sanity)", () => {
    expect(actionFiles.length).toBeGreaterThanOrEqual(8);
    expect(fns.length).toBeGreaterThan(25);
  });

  it("only the allow-listed public actions omit roles", () => {
    const open = fns.filter((f) => !declares(f, "roles")).map((f) => f.name);
    expect(open.filter((n) => !PUBLIC_ACTIONS.has(n))).toEqual([]);
  });

  it("every action that runs through runAction is rate limited", () => {
    const missing = fns
      .filter((f) => f.body.includes("runAction(") && !declares(f, "rateLimit"))
      .map((f) => f.name);
    expect(missing).toEqual([]);
  });

  it("admin actions require the ADMIN role only", () => {
    for (const f of fns.filter(
      (x) => x.file.includes("features\admin") || x.file.includes("features/admin"),
    )) {
      expect(declares(f, "roles")).toBe(true);
      expect(f.fileText).toMatch(/roles: \["ADMIN"\]/);
    }
  });
});
