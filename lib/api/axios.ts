/**
 * Axios Instance
 * Configured axios client for API requests
 */

import axios from 'axios';
import { ANILIST_API_URL } from '@/constants/api';
import { acquireAnilistSlot, noteAnilistLimited } from './anilist-throttle';

declare module 'axios' {
  export interface AxiosRequestConfig {
    skipAnilistThrottle?: boolean;
  }
}

export const axiosInstance = axios.create({
  timeout: 30000, // 30 seconds
  headers: {
    'Content-Type': 'application/json',
  },
});

// AniList rate throttle - prevents 429 when many users open different anime
axiosInstance.interceptors.request.use(
  async (config) => {
    if ((config as { skipAnilistThrottle?: boolean }).skipAnilistThrottle) {
      return config;
    }
    const url = config.url ?? config.baseURL ?? '';
    if (url.includes('anilist') || url === ANILIST_API_URL) {
      await acquireAnilistSlot();
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Request interceptor for logging (development only)
if (process.env.NODE_ENV === 'development') {
  axiosInstance.interceptors.request.use(
    (config) => {
      console.log(`[API Request] ${config.method?.toUpperCase()} ${config.url}`);
      return config;
    },
    (error) => {
      console.error('[API Request Error]', error);
      return Promise.reject(error);
    }
  );
}

// Response interceptor for error handling
axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response) {
      if (error.response.status === 429) {
        noteAnilistLimited();
        return Promise.reject(error);
      }
      console.error(
        `[API Error] ${error.response.status}: ${error.response.data?.message || error.message}`
      );
    } else if (error.request) {
      // Request made but no response
      console.error('[API Error] No response received:', error.message);
    } else {
      // Something else happened
      console.error('[API Error]', error.message);
    }
    return Promise.reject(error);
  }
);
