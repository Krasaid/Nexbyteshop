import { useRef, useState } from 'react';
import { ImageIcon, Loader2, UploadCloud, X } from 'lucide-react';
import { R2_PUBLIC_URL, resolveImage, slugify } from '../../utils/shop';
import { uploadOrigin } from '../../data/schema';
import { toWebp, uploadProductImage } from '../../services/r2';

const MAX_SLUG_LENGTH = 100;
const PERCENT = 100;

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Nombre del producto o paquete, usado como sugerencia de nombre de archivo. */
  suggestedName?: string;
  required?: boolean;
  onBusy?: (busy: boolean) => void;
  onNotify: (message: string, isError?: boolean) => void;
}

export function ImageField({ value, onChange, suggestedName, required = true, onBusy, onNotify }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<'idle' | 'processing' | 'uploading'>('idle');
  const [progress, setProgress] = useState(0);
  const [drag, setDrag] = useState(false);

  const preview = value ? resolveImage(value) : '';

  async function handleFile(file: File | undefined) {
    if (!uploadOrigin || !file || phase !== 'idle') return;
    onBusy?.(true);
    setPhase('processing');
    setProgress(0);
    try {
      const blob = await toWebp(file);
      setPhase('uploading');
      const name = slugify(suggestedName || file.name) || 'producto';
      const suffix = crypto.randomUUID();
      const slug = name.slice(0, MAX_SLUG_LENGTH - suffix.length - 1) + '-' + suffix;
      const path = await uploadProductImage(blob, slug, setProgress);
      onChange('r2:' + path);
      onNotify('Imagen subida a R2. Guarda el producto para publicar el cambio.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo subir la imagen.';
      onNotify(msg, true);
    } finally {
      onBusy?.(false);
      setPhase('idle');
      setProgress(0);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  const busy = phase !== 'idle';
  const percentage = Math.round(progress * PERCENT);
  const label = phase === 'processing' ? 'Procesando imagen...' : phase === 'uploading' ? `Subiendo ${percentage}%` : 'Subir imagen';

  return (
    <div className="space-y-2">
      <span className="text-xs font-semibold text-[#131411]">Imagen del producto *</span>
      <div className="grid grid-cols-1 sm:grid-cols-[96px_1fr] gap-3.5 items-start">
        <div className="w-24 h-24 rounded-2xl bg-[#f5f5f5] border border-[#e5e6e3] grid place-items-center overflow-hidden">
          {preview ? (
            <img src={preview} alt="Vista previa" className="w-16 h-16 object-contain mix-blend-multiply" />
          ) : (
            <ImageIcon className="w-6 h-6 text-[#656863]" />
          )}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => void handleFile(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={busy || !uploadOrigin}
              onClick={() => inputRef.current?.click()}
              onDragOver={e => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={e => { e.preventDefault(); setDrag(false); void handleFile(e.dataTransfer.files?.[0]); }}
              className={`inline-flex items-center gap-2 h-9 px-4 rounded-full text-xs font-semibold cursor-pointer border transition ${
                drag ? 'bg-[#131411] text-white border-[#131411]' : 'bg-white text-[#131411] border-[#e5e6e3] hover:bg-[#f5f5f5]'
              } disabled:opacity-60`}
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
              {label}
            </button>
            {value && !busy && (
              <button
                type="button"
                onClick={() => onChange('')}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-semibold border border-[#e5e6e3] text-[#656863] cursor-pointer hover:bg-[#f5f5f5]"
              >
                <X className="w-3.5 h-3.5" />
                Quitar
              </button>
            )}
          </div>

          {phase === 'uploading' && (
            <div className="h-1.5 rounded-full bg-[#e5e6e3] overflow-hidden max-w-xs" aria-hidden="true">
              <div className="h-full bg-[#131411] transition-[width]" style={{ width: `${percentage}%` }} />
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-[11px] text-[#656863]">
              Ruta o URL (también puedes pegar una URL <code>https://</code> o <code>r2:products/archivo.webp</code>)
            </span>
            <input
              type="text"
              disabled={busy}
              required={required}
              value={value}
              onChange={e => onChange(e.target.value)}
              placeholder={`${R2_PUBLIC_URL}/products/ejemplo.webp`}
              className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
            />
          </label>
          <p className="text-[11px] text-[#656863]">
            {uploadOrigin ? 'Conversión a WebP de hasta 1600 px y 2 MB.' : 'Subida R2 sin configurar. Usa una imagen existente o una ruta local.'}
          </p>
        </div>
      </div>
    </div>
  );
}
