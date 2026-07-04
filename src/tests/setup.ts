// Vitest global setup.
// jsdom provides DOM for component/render tests; Canvas 2D context is stubbed
// so render-layer tests can mount without a real GPU context.
// @vitest/globals is enabled in vite.config.ts → describe/it/expect are global.

import '@testing-library/jest-dom/vitest'

class CanvasRenderingContext2DStub {
  // Minimal no-op stub. Render-layer code should guard against missing APIs;
  // tests that assert drawing calls can extend this.
  fillRect() {}
  clearRect() {}
  getImageData(_: number, __: number, ___: number, ____: number) {
    return { data: new Uint8ClampedArray(4) }
  }
  putImageData() {}
  createImageData() {
    return { data: new Uint8ClampedArray(4) }
  }
  setTransform() {}
  drawImage() {}
  save() {}
  fillText() {}
  restore() {}
  beginPath() {}
  moveTo() {}
  lineTo() {}
  closePath() {}
  stroke() {}
  fill() {}
  arc() {}
  ellipse() {}
  measureText(text: string) {
    return { width: (text ?? '').length * 6 }
  }
  // all canvas state setters are writable; ignore assignments
  [key: string]: unknown
}

Object.defineProperty(globalThis, 'CanvasRenderingContext2DStub', {
  value: CanvasRenderingContext2DStub,
})

// Patch HTMLCanvasElement.getContext so Canvas-based renderers work under jsdom.
HTMLCanvasElement.prototype.getContext = function getContext(
  this: HTMLCanvasElement,
  _type: string,
): RenderingContext | null {
  return new CanvasRenderingContext2DStub() as unknown as CanvasRenderingContext2D
} as typeof HTMLCanvasElement.prototype.getContext

// matchMedia is used by prefers-reduced-motion handling; jsdom lacks it.
if (!globalThis.matchMedia) {
  globalThis.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })
}

// requestAnimationFrame fallback (jsdom lacks it).
if (!globalThis.requestAnimationFrame) {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 16) as unknown as number
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id)
}
