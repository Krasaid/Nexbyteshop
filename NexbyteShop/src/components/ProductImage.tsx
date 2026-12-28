import { useState, type ImgHTMLAttributes } from 'react';
import { photo } from '../utils/shop';
import type { Product } from '../types/shop';

type Props = ImgHTMLAttributes<HTMLImageElement> & { product: Product };

export function ProductImage({ product, ...props }: Props) {
  const src = photo(product);
  const [failed, setFailed] = useState('');
  if (failed === src) return <span className="missingImage">Imagen no disponible</span>;
  return <img {...props} decoding="async" src={src} onError={() => setFailed(src)} />;
}
