import { io, type Socket } from 'socket.io-client';
import { getStoredToken } from './api';

export function createScreenSenseSocket(): Socket {
  const token = getStoredToken();
  return io({
    autoConnect: true,
    withCredentials: true,
    auth: token ? { token } : undefined,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 6000,
    timeout: 15000,
  });
}
