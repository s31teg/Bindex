/**
 * What the add screens say about a photo of the packaging. It depends on
 * whether photos are read at all (a vision model is set up: an Anthropic API
 * key, `isVisionEnabled()` on the server). With reading off, the words say
 * what really happens: the photo is kept with the item, the owner types the
 * details, and Find can look the product up in the store by its printed name.
 *
 * Plain strings with no server import, so the box page's sheet (a client
 * component) and the /add page (a server component) share them.
 */

/** The first paragraph of /add. */
export function addFromPhotoIntro(visionEnabled: boolean): string {
  return visionEnabled
    ? "Photograph the bag or box. Bindex reads the packaging, you check it, choose where it lives and the label prints."
    : "Photograph the bag or box. Photos are not read on this server: the photo is kept with the item and you type the details in. Find the product in the store by the name printed on it, choose where it lives and the label prints.";
}

/** The line under "Take photo" and "Add by hand" in "Put something here". */
export function putHerePhotoLine(visionEnabled: boolean): string {
  return visionEnabled
    ? "A photo of the packaging is read for you to check. By hand, you type the details."
    : "Photos are not read on this server. The photo is kept with the new item and you type the details in. You can find the product in the store by the name printed on it. By hand, you type the details too.";
}
