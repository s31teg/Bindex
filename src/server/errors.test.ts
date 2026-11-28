import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ConflictError,
  ForbiddenError,
  httpStatus,
  InsufficientStockError,
  isAppError,
  NotFoundError,
  pgErrorInfo,
  toErrorBody,
  translateDbError,
  UnauthorisedError,
  UnavailableError,
  ValidationError,
  validationFromZod,
} from "./errors";

describe("domain errors", () => {
  it.each([
    [new NotFoundError("x"), 404, "not_found"],
    [new ConflictError("x"), 409, "conflict"],
    [new InsufficientStockError("x"), 409, "insufficient_stock"],
    [new ValidationError("x"), 400, "validation_error"],
    [new UnauthorisedError("x"), 401, "unauthorised"],
    [new ForbiddenError("x"), 403, "forbidden"],
    [new UnavailableError("x"), 503, "unavailable"],
  ])("%s maps to a status and a stable code", (error, status, code) => {
    expect(isAppError(error)).toBe(true);
    expect(httpStatus(error)).toBe(status);
    expect(toErrorBody(error).error.code).toBe(code);
  });

  it("keeps the class name and message", () => {
    const error = new NotFoundError("No such item");
    expect(error.name).toBe("NotFoundError");
    expect(error.message).toBe("No such item");
    expect(error).toBeInstanceOf(Error);
  });

  it("insufficient stock is a kind of conflict", () => {
    expect(new InsufficientStockError("x")).toBeInstanceOf(ConflictError);
  });

  it("includes details only when given", () => {
    expect(toErrorBody(new ConflictError("x"))).toEqual({
      error: { code: "conflict", message: "x" },
    });
    expect(
      toErrorBody(new ConflictError("x", { details: { a: 1 } })).error.details,
    ).toEqual({
      a: 1,
    });
  });

  it("reports unknown errors as 500 without leaking the message", () => {
    const error = new Error("connection string postgres://secret");
    expect(isAppError(error)).toBe(false);
    expect(httpStatus(error)).toBe(500);
    expect(JSON.stringify(toErrorBody(error))).not.toContain("secret");
    expect(toErrorBody("boom").error.code).toBe("internal_error");
  });
});

describe("validationFromZod", () => {
  it("lists issues by path", () => {
    const result = z
      .object({ a: z.object({ b: z.string() }) })
      .safeParse({ a: { b: 1 } });
    if (result.success) throw new Error("expected failure");
    const error = validationFromZod(result.error);
    expect(error.status).toBe(400);
    expect(error.details?.issues).toEqual([
      { path: "a.b", message: expect.any(String) },
    ]);
  });
});

describe("database error translation", () => {
  const pgError = (code: string, constraint?: string) =>
    Object.assign(new Error("db"), { code, constraint });

  it("finds the SQLSTATE through a wrapping cause", () => {
    const wrapped = new Error("Failed query", {
      cause: pgError("23505", "x_key"),
    });
    expect(pgErrorInfo(wrapped)).toMatchObject({
      code: "23505",
      constraint: "x_key",
    });
    expect(pgErrorInfo(new Error("plain"))).toBeUndefined();
    expect(
      pgErrorInfo(Object.assign(new Error("e"), { code: "ECONNREFUSED" })),
    ).toBeUndefined();
  });

  it("maps an overdraw to insufficient stock", () => {
    const out = translateDbError(
      new Error("q", { cause: pgError("23514", "stock_qty_non_negative") }),
    );
    expect(out).toBeInstanceOf(InsufficientStockError);
  });

  it("maps unique, foreign key and other check violations", () => {
    expect(translateDbError(pgError("23505", "u"))).toBeInstanceOf(
      ConflictError,
    );
    expect(translateDbError(pgError("23503", "f"))).toBeInstanceOf(
      ConflictError,
    );
    expect(translateDbError(pgError("23514", "other"))).toBeInstanceOf(
      ValidationError,
    );
  });

  it("leaves unrelated errors and domain errors alone", () => {
    const plain = new Error("nope");
    expect(translateDbError(plain)).toBe(plain);
    const domain = new NotFoundError("x");
    expect(translateDbError(domain)).toBe(domain);
  });
});

describe("translateDbError: collisions and bad input", () => {
  const pg = (code: string) =>
    Object.assign(new Error("Failed query"), {
      cause: Object.assign(new Error("db"), { code }),
    });

  it("turns a deadlock or serialisation failure into a retryable conflict", () => {
    for (const code of ["40P01", "40001"]) {
      const error = translateDbError(pg(code));
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as ConflictError).details).toEqual({ retryable: true });
      expect(httpStatus(error)).toBe(409);
    }
  });

  it("turns an out-of-range number or a malformed id into a validation error", () => {
    for (const code of ["22003", "22P02"]) {
      const error = translateDbError(pg(code));
      expect(error).toBeInstanceOf(ValidationError);
      expect(httpStatus(error)).toBe(400);
    }
  });
});
