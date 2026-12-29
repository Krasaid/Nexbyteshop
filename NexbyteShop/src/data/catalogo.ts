import type { CatalogData, Category, Featured, Product } from '../types/shop.ts';

// Datos de contacto y catálogo de muestra. Los precios se expresan en centavos de USD.
export const storeInfo = {
  phone: '50379234059',
  social: { Instagram: '', Facebook: '', TikTok: '' }
};
export const categories: Category[] = [
  { id: 1, name: 'Audífonos', icon: 'headphones' },
  { id: 2, name: 'Cables USB', icon: 'cable' },
  { id: 3, name: 'Cargadores', icon: 'plug' },
  { id: 4, name: 'Bocinas', icon: 'speaker' },
  { id: 5, name: 'Accesorios', icon: 'box' }
];
export const products: Product[] = [
  {available:true, id:'air', name:'Audífonos Air Mini', category:1, price:1999, img:'product-0', badge:'Nuevo', desc:'Audífonos Bluetooth blancos con estuche de carga compacto. Para música y llamadas sin cables.'},
  {available:true, id:'braid', name:'Cable USB-C a USB-C', category:2, price:750, img:'product-1', desc:'Cable trenzado de 1 metro con conectores USB-C en ambos extremos. Para carga y transferencia de datos.'},
  {available:true, id:'dual', name:'Cargador rápido 35 W', category:3, price:1499, img:'product-2', desc:'Adaptador de pared con dos puertos USB-C para conectar dos dispositivos. Hasta 35 W de potencia total.'},
  {available:true, id:'beat', name:'Bocina Bluetooth Beat', category:4, price:2499, img:'product-3', badge:'Nuevo', desc:'Bocina portátil azul con conexión Bluetooth, botones superiores y correa de transporte.'},
  {available:true, id:'pulse', name:'Audífonos Pulse Pro', category:1, price:3999, img:'pulse', desc:'Audífonos inalámbricos de diadema con almohadillas acolchadas y controles integrados en el auricular.'},
  {available:true, id:'power', name:'Power bank 10,000 mAh', category:5, price:2250, img:'product-4', desc:'Batería portátil con indicador de carga y puertos USB-A y USB-C. Lleva una carga de respaldo para tu teléfono.'},
  {available:true, id:'stand', name:'Soporte para celular', category:5, price:950, img:'product-5', desc:'Soporte plegable de aluminio con ángulo ajustable y superficies de apoyo antideslizantes.'},
  {available:true, id:'typec', name:'Cable USB-A a USB-C', category:2, price:499, img:'product-6', desc:'Cable blanco de 1 metro para cargar dispositivos USB-C con un adaptador o una computadora con puerto USB-A.'},
  {available:true, id:'car', name:'Cargador dual para auto', category:3, price:895, img:'product-7', desc:'Cargador compacto con dos salidas USB-A para la toma de corriente de tu vehículo.'},
  {available:true, id:'buds', name:'Audífonos Neo Buds', category:1, price:2699, img:'product-8', desc:'Audífonos Bluetooth intraurales en negro mate con puntas de silicona y estuche de carga.'}
];
export const featured: Featured[] = [
  { id: 'pulse', tag: 'Audio inalámbrico', title: 'Sonido sin límites.', subtitle: 'Audífonos inalámbricos Pulse Pro' },
  { id: 'beat', tag: 'Audio portátil', title: 'Ponle ritmo.', subtitle: 'Bocina Bluetooth Beat' },
  { id: 'power', tag: 'Energía portátil', title: 'Carga donde sea.', subtitle: 'Power bank de 10,000 mAh' }
];

export const localCatalog: CatalogData = { version: 1, categories, products, featured, packages: [] };
