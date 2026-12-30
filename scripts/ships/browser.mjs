// Headless Chrome on a real graphics chip, on Windows or Linux.
//
//   GPU=integrated     Linux: draw on the AMD or Intel chip in the processor
//   GPU=nvidia         Linux: draw on the NVIDIA card
//   ADAPTER=0,113297   Windows: the chip's LUID, as two decimal halves
//
// Without these the browser picks the fast chip. Always check the printed chip name:
// SwiftShader means software drawing, and its speed says nothing.
import { existsSync } from 'node:fs';
import process from 'node:process';
import { chromium } from '@playwright/test';

const ICD = '/usr/share/vulkan/icd.d';
const DRIVERS = {
  integrated: ['radeon_icd.json', 'intel_icd.json'],
  nvidia: ['nvidia_icd.json'],
};

export function launch() {
  const windows = process.platform === 'win32';
  const args = [
    `--use-angle=${windows ? 'd3d11' : 'vulkan'}`,
    '--enable-gpu',
    '--ignore-gpu-blocklist',
  ];
  const { ADAPTER, GPU } = process.env;
  if (ADAPTER) args.push(`--use-adapter-luid=${ADAPTER}`);
  const env = { ...process.env };
  if (GPU) {
    const files = DRIVERS[GPU]?.map((f) => `${ICD}/${f}`).filter(existsSync);
    if (!files?.length) throw new Error(`No Vulkan driver found for GPU=${GPU}`);
    env.VK_DRIVER_FILES = files.join(':');
  }
  return chromium.launch({ args, env, channel: windows ? undefined : 'chrome' });
}
