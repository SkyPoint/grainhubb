import { describe, expect, it } from "vitest";
import { withExplicitSslMode } from "@/server/db/connection-string";

describe("withExplicitSslMode", () => {
  it("spells out verify-full for the modes pg warns about", () => {
    for (const m of ["require", "prefer", "verify-ca"]) {
      expect(
        withExplicitSslMode(`postgresql://u:p@h/db?sslmode=${m}&channel_binding=require`),
      ).toBe("postgresql://u:p@h/db?sslmode=verify-full&channel_binding=require");
    }
    expect(withExplicitSslMode("postgresql://u:p@h/db?x=1&sslmode=require")).toContain(
      "sslmode=verify-full",
    );
  });
  it("leaves other URLs alone", () => {
    expect(withExplicitSslMode("postgres://u:p@localhost:5440/db")).toBe(
      "postgres://u:p@localhost:5440/db",
    );
    expect(withExplicitSslMode("postgres://h/db?sslmode=disable")).toBe(
      "postgres://h/db?sslmode=disable",
    );
    expect(withExplicitSslMode("postgres://h/db?uselibpqcompat=true&sslmode=require")).toBe(
      "postgres://h/db?uselibpqcompat=true&sslmode=require",
    );
    expect(withExplicitSslMode(undefined)).toBeUndefined();
  });
});
