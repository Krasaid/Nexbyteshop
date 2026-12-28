import { loginAdmin, logoutAdmin, subscribeAdminAuth, type AdminSession } from '../../services/auth';
import {
  createOrder,
  deleteCategory,
  deactivateProduct,
  publishStorefrontCatalog,
  saveCategory,
  saveProduct,
  updateOrderStatus,
  updateProductStock,
  watchCategories,
  watchFeaturedSlides,
  watchPending,
  watchOrders,
  watchProducts
} from '../../services/cms';
import type { CmsCategory, CmsProduct, Featured, Order } from '../../types/shop';

export interface AdminBackend {
  subscribeAuth: (onChange: (session: AdminSession) => void) => () => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  watchCategories: (onData: (items: CmsCategory[]) => void, onError: (err: Error) => void) => () => void;
  watchProducts: (onData: (items: CmsProduct[]) => void, onError: (err: Error) => void) => () => void;
  watchOrders: (onData: (items: Order[]) => void, onError: (err: Error) => void) => () => void;
  watchFeaturedSlides: (onData: (items: Featured[]) => void, onError: (err: Error) => void) => () => void;
  watchPending: typeof watchPending;
  publishStorefront: typeof publishStorefrontCatalog;
  saveCategory: typeof saveCategory;
  deleteCategory: typeof deleteCategory;
  saveProduct: typeof saveProduct;
  deactivateProduct: typeof deactivateProduct;
  updateStock: typeof updateProductStock;
  createOrder: typeof createOrder;
  updateOrderStatus: typeof updateOrderStatus;
}

export const firebaseAdminBackend: AdminBackend = {
  subscribeAuth: subscribeAdminAuth,
  login: loginAdmin,
  logout: logoutAdmin,
  watchCategories,
  watchProducts,
  watchPending,
  watchOrders,
  watchFeaturedSlides,
  publishStorefront: publishStorefrontCatalog,
  saveCategory,
  deleteCategory,
  saveProduct,
  deactivateProduct,
  updateStock: updateProductStock,
  createOrder,
  updateOrderStatus
};

declare global {
  interface Window {
    __NEXBYTE_ADMIN_BACKEND__?: AdminBackend;
  }
}

export function resolveAdminBackend(): AdminBackend {
  if (typeof window !== 'undefined' && navigator.webdriver && window.__NEXBYTE_ADMIN_BACKEND__) {
    return window.__NEXBYTE_ADMIN_BACKEND__;
  }
  return firebaseAdminBackend;
}
