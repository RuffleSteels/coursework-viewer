import { OoxmlPresentation } from "./ooxml-renderer.js";

export async function openDeck(data) {
  return new OoxmlPresentation(data);
}
