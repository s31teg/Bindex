import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";

/**
 * End-to-end suite: the real production build (started by e2e/global-setup.ts
 * the way the Docker image starts it), a real PostgreSQL and a fake Zebra
 * printer. Run it with
 *
 *   npm run build
 *   E2E_DATABASE_URL=postgres://bindex@127.0.0.1:5432/bindex_e2e npm run e2e
 *
 * The database is wiped on every run, so its name must end in _e2e.
 *
 * One worker, because the specs share one database and run in file order. The
 * app's address is only known once global setup has started it, so it reaches
 * the specs as the baseURL fixture in e2e/support/test.ts, not as `use.baseURL`.
 * The browser is the Google Chrome that is installed (or installed with
 * `npx playwright install --with-deps chrome` on a CI runner).
 */
/**
 * A live-scanner project: Chrome started with a clip as the camera and the
 * camera permission granted. Chrome takes one clip per browser launch, so every
 * scene is its own project, and each one runs at a phone size and at a desktop
 * size (the scenes that change over time, and the portrait one, at the phone's). `metadata.scene` tells the spec which scene of
 * e2e/fixtures/scan-scenes.json is playing.
 */
function cameraProject(options: {
  name: string;
  match: string;
  clip: string;
  scene?: string;
  size: "phone" | "desktop";
}) {
  const phone = options.size === "phone";
  return {
    name: options.name,
    testMatch: options.match,
    metadata: { scene: options.scene ?? null },
    use: {
      viewport: phone
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
      deviceScaleFactor: phone ? 2 : 1,
      isMobile: phone,
      hasTouch: phone,
      permissions: ["camera"],
      launchOptions: {
        args: [
          "--use-fake-device-for-media-stream",
          "--use-fake-ui-for-media-stream",
          `--use-file-for-fake-video-capture=${resolve(__dirname, "e2e/fixtures", options.clip)}`,
        ],
      },
    },
  };
}

/** The specs that need a camera: they run in the projects below, not in "phone". */
const CAMERA_SPECS = [
  "**/17-scan-camera.spec.ts",
  "**/27-scan-two-inside.spec.ts",
  "**/28-scan-inside-outside.spec.ts",
  "**/29-scan-only-outside.spec.ts",
  "**/40-scan-return.spec.ts",
  "**/41-scan-flicker.spec.ts",
  "**/42-scan-slide.spec.ts",
  "**/43-scan-portrait.spec.ts",
  "**/98-scan-barcode.spec.ts",
];

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  outputDir: "./test-results",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    channel: "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    actionTimeout: 10_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "phone",
      testIgnore: ["**/*desktop.spec.ts", ...CAMERA_SPECS],
      use: {
        // An iPhone-sized screen: 390 x 844, touch, mobile viewport.
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "desktop",
      testMatch: "**/*desktop.spec.ts",
      use: {
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      },
    },
    // The live scanner, with a file playing the camera. Their own projects so
    // the other specs keep running without a camera (flow 10 needs the "no
    // camera" screen). Scene (a), one label in the middle, is flow 17; scenes
    // (b) to (g) are flows 27 to 29 (see their headers); the barcode scene is flow 98.
    cameraProject({
      name: "scan-camera",
      match: "**/17-scan-camera.spec.ts",
      clip: "scan-label.mjpeg",
      size: "phone",
    }),
    // One product barcode (an EAN-13, not a label) in the square: Put away reads it (flow 98).
    cameraProject({
      name: "scan-barcode",
      match: "**/98-scan-barcode.spec.ts",
      clip: "scan-barcode.mjpeg",
      scene: "barcode",
      size: "phone",
    }),
    // Scenes that change over time (flows 40 to 42) and one taller than it is wide (flow 43): phone size only.
    ...(
      [
        ["return", "40-scan-return"],
        ["flicker", "41-scan-flicker"],
        ["slide", "42-scan-slide"],
        ["portrait", "43-scan-portrait"],
      ] as const
    ).map(([scene, spec]) =>
      cameraProject({
        name: `scan-${scene}-phone`,
        match: `**/${spec}.spec.ts`,
        clip: `scan-${scene}.mjpeg`,
        scene,
        size: "phone",
      }),
    ),
    ...(["phone", "desktop"] as const).flatMap((size) => [
      cameraProject({
        name: `scan-two-inside-${size}`,
        match: "**/27-scan-two-inside.spec.ts",
        clip: "scan-two-inside.mjpeg",
        scene: "two-inside",
        size,
      }),
      cameraProject({
        name: `scan-inside-outside-${size}`,
        match: "**/28-scan-inside-outside.spec.ts",
        clip: "scan-inside-outside.mjpeg",
        scene: "inside-outside",
        size,
      }),
      cameraProject({
        name: `scan-only-outside-${size}`,
        match: "**/29-scan-only-outside.spec.ts",
        clip: "scan-only-outside.mjpeg",
        scene: "only-outside",
        size,
      }),
    ]),
  ],
});
