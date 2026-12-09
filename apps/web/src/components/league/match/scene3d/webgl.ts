/** WebGL feature test without importing three.js (safe in the main bundle). */
export function isWebGLAvailable(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** Scene quality from the site-wide comfort preference (data-quality on <html>). */
export function qualityFromDocument(): "high" | "medium" | "low" {
  if (typeof document === "undefined") return "high";
  const q = document.documentElement.getAttribute("data-quality");
  return q === "performance" ? "low" : q === "balanced" ? "medium" : "high";
}
