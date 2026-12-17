import type { EpikodiApi } from '../shared/api';

declare global {
  interface Window {
    epikodi: EpikodiApi;
  }
}
