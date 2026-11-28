/** Why the live camera cannot be used. */
export type CameraProblem =
  | "insecure"
  | "unsupported"
  | "denied"
  | "none"
  | "busy"
  | "failed"
  | "decoder";

/** One sentence per problem, said plainly and ending with what still works. */
export const CAMERA_PROBLEM_TEXT: Record<CameraProblem, string> = {
  insecure:
    "The camera only works on a secure (https) address, and this one is not.",
  unsupported: "This browser cannot open the camera.",
  denied:
    "Camera access was refused; allow it for this site in the browser settings and try again.",
  none: "No camera was found on this device.",
  busy: "Another app is using the camera.",
  failed: "The camera did not start.",
  decoder:
    "The code reader could not be loaded, so type the code printed on the label, or try again.",
};

/** A problem the person can fix and retry (permission, another app) as opposed to a fixed limit. */
export function canRetryCamera(problem: CameraProblem): boolean {
  return (
    problem === "denied" ||
    problem === "busy" ||
    problem === "failed" ||
    problem === "decoder"
  );
}

export type CameraEnvironment = {
  isSecureContext: boolean;
  hasMediaDevices: boolean;
};

/** Null when getUserMedia can be tried; otherwise why it cannot. */
export function checkCameraSupport(
  env: CameraEnvironment,
): CameraProblem | null {
  if (!env.isSecureContext) return "insecure";
  if (!env.hasMediaDevices) return "unsupported";
  return null;
}

/** Reads the browser's getUserMedia error by name. */
export function cameraProblemFromError(error: unknown): CameraProblem {
  const name = (error as { name?: unknown } | null)?.name;
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "OverconstrainedError":
      return "none";
    case "NotReadableError":
    case "AbortError":
      return "busy";
    case "TypeError":
      return "unsupported";
    default:
      return "failed";
  }
}
