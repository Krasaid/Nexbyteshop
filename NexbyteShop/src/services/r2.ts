import { getFirebaseAuth } from './adminFirebase';
import { uploadOrigin } from '../data/schema';

const UPLOAD_TIMEOUT_MS = 30_000;
const MAX_WEBP_BYTES = 2 * 1024 * 1024;
const MAX_SIDE_PX = 1600;
const WEBP_QUALITY = 0.82;

export async function uploadProductImage(
  file: Blob,
  slug: string,
  onProgress: (fraction: number) => void
): Promise<string> {
  if (!uploadOrigin) throw new Error('Falta PUBLIC_R2_UPLOAD_URL en .env (URL del Worker de subida).');
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error('Debes iniciar sesión para subir imágenes.');
  const token = await user.getIdToken();

  const form = new FormData();
  form.append('archivo', file, `${slug}.webp`);
  form.append('prefijo', 'products');
  form.append('slug', slug);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${uploadOrigin}/upload`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.responseType = 'json';
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.ontimeout = () => reject(new Error('La subida tardó demasiado. Inténtalo de nuevo.'));
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      const path = (xhr.response as { path?: unknown } | null)?.path;
      if (xhr.status === 201 && path === `products/${slug}.webp`) resolve(path);
      else if (xhr.status === 401) {
        reject(new Error('Tu sesión expiró (máximo 24 h). Cierra sesión y vuelve a entrar para subir imágenes.'));
      } else {
        const msg = (xhr.response as { error?: unknown } | null)?.error;
        reject(new Error(typeof msg === 'string' ? msg : `Error al subir (HTTP ${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error('No se pudo conectar con el servicio de subida.'));
    xhr.send(form);
  });
}

export async function toWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('No se pudo leer la imagen.'); });
  try {
    const scale = Math.min(1, MAX_SIDE_PX / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo procesar la imagen.');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY));
    if (blob?.type !== 'image/webp') throw new Error('No se pudo convertir la imagen a WebP.');
    if (blob.size > MAX_WEBP_BYTES) throw new Error('La imagen sigue pesando más de 2 MB después de convertirla. Usa una imagen más pequeña.');
    return blob;
  } finally {
    bitmap.close();
  }
}
