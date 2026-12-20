import { io } from 'socket.io-client';
import { getServerBaseUrl } from './api.js';

export function createSocket() {
  const baseUrl = getServerBaseUrl();
  return io(baseUrl || undefined, {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 15000,
    autoConnect: true,
  });
}
