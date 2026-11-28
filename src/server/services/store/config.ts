import "server-only";
import { z } from "zod";

/**
 * Which store the supplier adapter talks to. Kept free of database and network
 * imports so settings.ts can use `storeHostSchema` without a cycle.
 */

export const DEFAULT_STORE_HOST = "store.bambulab.com";

const HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * A bare host name: lower case, at least three labels, no scheme, port, path,
 * user-info or IP literal. The store host decides where outbound requests may
 * go (the adapter allows the host and every `*.` sibling under it), so it is
 * validated as strictly as a URL's host. Three labels keep a public suffix
 * such as `co.uk` or `com.au`, and a bare registered domain's whole
 * namespace, out of the allow-list: a store host is a name under a registered
 * domain, such as `store.example.com`.
 */
export const storeHostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine((value) => HOSTNAME.test(value), {
    message: "storeHost must be a host name such as store.example.com",
  })
  .refine((value) => value.split(".").length >= 3, {
    message:
      "storeHost must have at least three parts, such as store.example.com (a bare domain or a public suffix like co.uk is too broad)",
  })
  .refine((value) => !/^[0-9.]+$/.test(value), {
    message: "storeHost must be a host name, not an IP address",
  });
