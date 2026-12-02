import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { env, pipeline, RawImage } from '@huggingface/transformers';
import { BadImageError } from './errors.mjs';

env.cacheDir = path.resolve(process.env.DATA_DIR || 'data', 'models');

const MODELS = {
  labels: 'Xenova/vit-base-patch16-224',
  safety: 'AdamCodd/vit-base-nsfw-detector',
};
const pending = {};

/** Loads a model once. A failed load is forgotten so the next request retries. */
function load(name) {
  pending[name] ??= pipeline('image-classification', MODELS[name], { dtype: 'q8' }).catch((err) => {
    delete pending[name];
    throw err;
  });
  return pending[name];
}

export const loadModels = () => Promise.all([load('labels'), load('safety')]);

export async function classify(buffer) {
  let image;
  try {
    const { data, info } = await sharp(buffer, { limitInputPixels: 50_000_000 })
      .rotate()
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
    image = new RawImage(new Uint8ClampedArray(data), info.width, info.height, info.channels).rgb();
  } catch {
    throw new BadImageError('That file could not be read as an image.');
  }
  const [labeler, checker] = await loadModels();
  const labels = await labeler(image, { top_k: 5 });
  const safety = await checker(image, { top_k: 2 });
  const nsfw = safety.find((s) => s.label.toLowerCase() === 'nsfw');
  if (!nsfw) throw new Error('Safety model returned no "nsfw" label.');
  return {
    labels: labels.map(({ label, score }) => ({ label: label.split(',')[0], score })),
    nsfwScore: nsfw.score,
  };
}

// `npm run models`: download everything up front.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Downloading models (about 180 MB)...');
  await loadModels();
  console.log('Models ready.');
}
