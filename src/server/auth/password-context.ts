import "server-only";
import { headers } from "next/headers";
import { clientIp } from "./client-ip";
import { readDeviceCookie, setDeviceCookie } from "./cookies";
import type { PasswordContext } from "./owner-password";

/**
 * The password context of the request a server action is running for: the
 * client address, the known-device cookie, and the way to store a fresh one.
 * Actions call it; handlers receive the result as a parameter, so handler
 * tests need no request.
 */
export async function readPasswordContext(): Promise<PasswordContext> {
  return {
    ip: clientIp(await headers()),
    deviceToken: await readDeviceCookie(),
    remember: setDeviceCookie,
  };
}
