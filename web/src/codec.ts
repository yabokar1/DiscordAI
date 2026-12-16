import { codecWeightB64 } from "./codec-weights"

export const FRAME_W = 96
export const FRAME_H = 72
export const PATCH = 8
export const LATENT = 32

const DIM = PATCH * PATCH * 3
const COLS = FRAME_W / PATCH
const ROWS = FRAME_H / PATCH
const PATCHES = COLS * ROWS

type Weights = { w1: Float32Array; b1: Float32Array; w2: Float32Array; b2: Float32Array }

let weights: Weights | null = null

function model(): Weights {
  if (weights) return weights
  const binary = atob(codecWeightB64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i) & 255
  const floats = new Float32Array(bytes.buffer)
  const w1n = LATENT * DIM
  const w2n = DIM * LATENT
  weights = {
    w1: floats.subarray(0, w1n),
    b1: floats.subarray(w1n, w1n + LATENT),
    w2: floats.subarray(w1n + LATENT, w1n + LATENT + w2n),
    b2: floats.subarray(w1n + LATENT + w2n),
  }
  return weights
}

export type EncodedFrame = {
  latent: Int8Array
  recon: Uint8ClampedArray
  rawBytes: number
  latentBytes: number
  psnr: number
}

export function encodeFrame(rgba: Uint8ClampedArray): EncodedFrame {
  const { w1, b1, w2, b2 } = model()
  const latent = new Int8Array(PATCHES * LATENT)
  const recon = new Uint8ClampedArray(FRAME_W * FRAME_H * 4)
  let error = 0
  let count = 0
  const x = new Float32Array(DIM)
  const z = new Float32Array(LATENT)

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      let n = 0
      for (let py = 0; py < PATCH; py++) {
        for (let px = 0; px < PATCH; px++) {
          const pixel = ((row * PATCH + py) * FRAME_W + col * PATCH + px) * 4
          x[n++] = (rgba[pixel] / 255) * 2 - 1
          x[n++] = (rgba[pixel + 1] / 255) * 2 - 1
          x[n++] = (rgba[pixel + 2] / 255) * 2 - 1
        }
      }
      for (let l = 0; l < LATENT; l++) {
        let sum = b1[l]
        const rowStart = l * DIM
        for (let d = 0; d < DIM; d++) sum += w1[rowStart + d] * x[d]
        z[l] = Math.tanh(sum)
      }
      const patchIndex = (row * COLS + col) * LATENT
      for (let l = 0; l < LATENT; l++) {
        const q = Math.round(z[l] * 127)
        latent[patchIndex + l] = Math.max(-127, Math.min(127, q))
        z[l] = latent[patchIndex + l] / 127
      }
      n = 0
      for (let py = 0; py < PATCH; py++) {
        for (let px = 0; px < PATCH; px++) {
          const pixel = ((row * PATCH + py) * FRAME_W + col * PATCH + px) * 4
          for (let c = 0; c < 3; c++) {
            let sum = b2[n]
            const rowStart = n * LATENT
            for (let l = 0; l < LATENT; l++) sum += w2[rowStart + l] * z[l]
            const value = Math.max(0, Math.min(255, ((Math.tanh(sum) + 1) / 2) * 255))
            const original = rgba[pixel + c]
            error += (value - original) * (value - original)
            count += 1
            recon[pixel + c] = value
            n += 1
          }
          recon[pixel + 3] = 255
        }
      }
    }
  }

  const mse = error / count
  const psnr = mse <= 1e-8 ? 99 : 10 * Math.log10((255 * 255) / mse)
  return { latent, recon, rawBytes: FRAME_W * FRAME_H * 3, latentBytes: latent.length, psnr }
}

export function decodeFrame(latent: Int8Array): Uint8ClampedArray {
  const { w2, b2 } = model()
  const recon = new Uint8ClampedArray(FRAME_W * FRAME_H * 4)
  const z = new Float32Array(LATENT)
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const patchIndex = (row * COLS + col) * LATENT
      for (let l = 0; l < LATENT; l++) z[l] = latent[patchIndex + l] / 127
      let n = 0
      for (let py = 0; py < PATCH; py++) {
        for (let px = 0; px < PATCH; px++) {
          const pixel = ((row * PATCH + py) * FRAME_W + col * PATCH + px) * 4
          for (let c = 0; c < 3; c++) {
            let sum = b2[n]
            const rowStart = n * LATENT
            for (let l = 0; l < LATENT; l++) sum += w2[rowStart + l] * z[l]
            recon[pixel + c] = Math.max(0, Math.min(255, ((Math.tanh(sum) + 1) / 2) * 255))
            n += 1
          }
          recon[pixel + 3] = 255
        }
      }
    }
  }
  return recon
}
