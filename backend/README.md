# Backend с JWT, server sessions и realtime presence на Socket.IO

Это backend на NestJS + Prisma + PostgreSQL с production-подходом к авторизации:

- access token для защищенных HTTP-запросов;
- refresh token в httpOnly cookie;
- серверные сессии в базе;
- отзыв одной или всех сессий;
- realtime online/offline статусы через Socket.IO;
- моментальное отключение сокетов при logout, logout-all и revoke сессии.

Главная идея этой версии простая:

- HTTP остается для auth, профилей, списка пользователей и списка сессий;
- Socket.IO используется только там, где realtime действительно нужен;
- статусы пользователя и обновления по сессиям больше не нужно поллить.

## Что backend умеет

- регистрация нового пользователя;
- логин по username или email;
- выдача access token;
- хранение refresh token в cookie;
- refresh access token без повторного логина;
- отдельные сессии на разные устройства и браузеры;
- список активных сессий;
- logout текущей сессии;
- logout всех сессий;
- профиль текущего пользователя;
- список пользователей;
- профиль пользователя по id;
- realtime online/offline через WebSocket;
- realtime-события по изменению auth sessions.

## Почему Socket.IO подключен именно так

Socket.IO здесь используется не вместо REST, а рядом с REST:

- login, register, refresh, logout и обычное получение данных остаются HTTP-операциями;
- статус пользователя переводится на realtime presence;
- изменения списка сессий отдаются realtime-событиями, чтобы фронт мог сразу обновить интерфейс;
- при отзыве сессии сервер отключает сокеты этой сессии сразу, а не ждет следующего запроса.

Это нормальный backend-подход. Не нужно тянуть Socket.IO в register/login только ради того, чтобы "все было через сокеты".

## Realtime модель

Сейчас online-статус считается по активному socket connection.

Это значит:

- пользователь считается online, когда у него есть подключенный авторизованный сокет;
- пользователь считается offline сразу после disconnect последнего сокета;
- поле lastSeenAt теперь полезно как время последнего реального присутствия или активности, а не как основа для online-статуса.

Важно: чтобы isOnline в REST был корректным, фронтенд должен открывать сокет сразу после логина или восстановления сессии.

## Стек

- NestJS
- Prisma
- PostgreSQL
- JWT
- Passport JWT
- cookie-parser
- bcrypt
- Socket.IO
- class-validator
- class-transformer

## Роли

- GUEST
- USER
- PROUSER
- MODER
- VIP
- ADMIN

## Основные сущности

### User

- id
- email
- password
- name
- role
- lastSeenAt
- createdAt

### AuthSession

- id
- userId
- refreshTokenHash
- ipAddress
- userAgent
- expiresAt
- lastActivityAt
- revokedAt
- createdAt
- updatedAt

## Переменные окружения

Пример .env:

```env
DATABASE_URL="postgresql://postgres:password@localhost:5432/app?schema=public"
PORT=3000
CORS_ORIGIN="http://localhost:5173"
JWT_ACCESS_SECRET="replace-with-a-long-random-secret"
JWT_REFRESH_SECRET="replace-with-a-second-long-random-secret"
JWT_ACCESS_EXPIRES_IN="15m"
JWT_REFRESH_EXPIRES_IN="30d"
BCRYPT_SALT_ROUNDS=10
AUTH_ACTIVITY_TOUCH_INTERVAL_MS=60000
```

Описание:

- DATABASE_URL: строка подключения к PostgreSQL;
- PORT: порт backend;
- CORS_ORIGIN: один origin или список origin через запятую;
- JWT_ACCESS_SECRET: секрет access token;
- JWT_REFRESH_SECRET: секрет refresh token;
- JWT_ACCESS_EXPIRES_IN: время жизни access token;
- JWT_REFRESH_EXPIRES_IN: время жизни refresh token и серверной сессии;
- BCRYPT_SALT_ROUNDS: сложность bcrypt;
- AUTH_ACTIVITY_TOUCH_INTERVAL_MS: как часто обновлять lastActivityAt и lastSeenAt при защищенных запросах.

Если у тебя в старом .env еще есть AUTH_ONLINE_WINDOW_MS, он больше не влияет на realtime presence и может быть удален при следующем cleanup.

## Запуск

Установка зависимостей:

```bash
npm install
```

Генерация Prisma client:

```bash
npx prisma generate
```

Локальные миграции:

```bash
npx prisma migrate dev
```

Production миграции:

```bash
npx prisma migrate deploy
```

Запуск dev-сервера:

```bash
npm run start:dev
```

Сборка:

```bash
npm run build
```

E2E тесты:

```bash
npm run test:e2e
```

## HTTP API

### POST /auth/register

Создает пользователя.

Тело запроса:

```json
{
  "name": "alex",
  "email": "alex@example.com",
  "password": "password123"
}
```

Ответ:

```json
{
  "id": 1,
  "name": "alex",
  "email": "alex@example.com",
  "role": "USER",
  "createdAt": "2026-05-11T15:00:00.000Z",
  "lastSeenAt": null,
  "activeSessions": 0,
  "isOnline": false
}
```

### POST /auth/login

Логин по username или email.

Тело запроса:

```json
{
  "name": "alex",
  "password": "password123"
}
```

Ответ:

```json
{
  "access_token": "<jwt>",
  "user": {
    "id": 1,
    "name": "alex",
    "email": "alex@example.com",
    "role": "USER",
    "createdAt": "2026-05-11T15:00:00.000Z",
    "lastSeenAt": "2026-05-11T15:10:00.000Z",
    "activeSessions": 1,
    "isOnline": true
  }
}
```

После этого фронт должен:

- сохранить access token;
- открыть сокет с этим access token;
- работать дальше через HTTP + realtime события.

### POST /auth/refresh

Читает refresh token из cookie и возвращает новый access token.

Ответ:

```json
{
  "access_token": "<new-jwt>",
  "user": {
    "id": 1,
    "name": "alex",
    "email": "alex@example.com",
    "role": "USER",
    "createdAt": "2026-05-11T15:00:00.000Z",
    "lastSeenAt": "2026-05-11T15:20:00.000Z",
    "activeSessions": 1,
    "isOnline": true
  }
}
```

После refresh фронт должен обновить token в HTTP-клиенте и переавторизовать сокет.

### POST /auth/logout

Завершает текущую сессию и очищает refresh cookie.

Ответ:

```json
{
  "message": "Текущая сессия завершена."
}
```

### POST /auth/logout-all

Завершает все сессии пользователя.

Ответ:

```json
{
  "message": "Все активные сессии завершены.",
  "revokedSessions": 3
}
```

### GET /auth/sessions

Возвращает активные серверные сессии текущего пользователя.

Ответ:

```json
[
  {
    "id": "d85e94d5-3dd0-4b52-8bb7-639b4b417832",
    "ipAddress": "127.0.0.1",
    "userAgent": "Mozilla/5.0",
    "createdAt": "2026-05-11T15:00:00.000Z",
    "lastActivityAt": "2026-05-11T15:20:00.000Z",
    "expiresAt": "2026-06-10T15:20:00.000Z",
    "isCurrent": true,
    "isOnline": true
  }
]
```

### GET /users/me

Профиль текущего пользователя.

```json
{
  "id": 1,
  "name": "alex",
  "email": "alex@example.com",
  "role": "USER",
  "createdAt": "2026-05-11T15:00:00.000Z",
  "lastSeenAt": "2026-05-11T15:20:00.000Z",
  "isOnline": true,
  "activeSessions": 2
}
```

### GET /users/:id

Профиль пользователя по id.

```json
{
  "id": 5,
  "name": "maria",
  "email": "maria@example.com",
  "role": "USER",
  "createdAt": "2026-05-10T11:00:00.000Z",
  "lastSeenAt": "2026-05-11T15:19:10.000Z",
  "isOnline": true,
  "activeSessions": 1
}
```

### GET /users

Список пользователей.

```json
[
  {
    "id": 1,
    "name": "alex",
    "email": "alex@example.com",
    "role": "USER",
    "createdAt": "2026-05-11T15:00:00.000Z",
    "lastSeenAt": "2026-05-11T15:20:00.000Z",
    "isOnline": true
  },
  {
    "id": 2,
    "name": "maria",
    "email": "maria@example.com",
    "role": "VIP",
    "createdAt": "2026-05-10T11:00:00.000Z",
    "lastSeenAt": "2026-05-11T10:12:00.000Z",
    "isOnline": false
  }
]
```

## Socket.IO API

### Namespace

Сокет открывается в namespace:

```text
/realtime
```

### Авторизация сокета

Сокет авторизуется access token на этапе handshake.

Рекомендуемый вариант на фронте:

```ts
auth: {
  accessToken,
}
```

Дополнительно backend понимает Authorization header с Bearer token, но для браузерного клиента удобнее auth.accessToken.

### Client -> Server события

#### users:presence.watch

Подписка только на нужных пользователей.

```json
{
  "userIds": [1, 2, 5]
}
```

Ack:

```json
{
  "userIds": [1, 2, 5]
}
```

#### users:presence.unwatch

Отписка от ненужных пользователей.

```json
{
  "userIds": [2, 5]
}
```

### Server -> Client события

#### users:presence.changed

Приходит, когда пользователь стал online или offline.

```json
{
  "userId": 5,
  "isOnline": false,
  "lastSeenAt": "2026-05-11T15:31:44.000Z"
}
```

#### auth:sessions.changed

Приходит только самому пользователю, когда его session list изменился.

```json
{
  "userId": 1,
  "reason": "login",
  "sessionId": "d85e94d5-3dd0-4b52-8bb7-639b4b417832",
  "occurredAt": "2026-05-11T15:32:01.000Z"
}
```

Возможные reason:

- login
- refresh
- logout
- logout-all
- revoked

#### auth:session.revoked

Приходит в сокеты, которые сервер сейчас отключит.

```json
{
  "reason": "logout-all",
  "revokedSessionIds": [
    "d85e94d5-3dd0-4b52-8bb7-639b4b417832",
    "8171cd68-61a4-4df4-9a1b-8dcecc7f0e33"
  ],
  "occurredAt": "2026-05-11T15:34:00.000Z"
}
```

После этого клиент должен очистить локальную авторизацию и перевести пользователя на экран логина.

## Рекомендуемый frontend flow

Правильная схема такая:

1. register по HTTP, если нужен onboarding;
2. login по HTTP;
3. сохранить access token в памяти приложения;
4. открыть socket.io connection с access token;
5. загрузить HTTP-данные для текущего экрана;
6. подписаться только на тех пользователей, чьи статусы реально нужны на экране;
7. при refresh обновить access token и переподключить сокет;
8. при logout закрыть сокет локально и очистить auth state;
9. при auth:session.revoked немедленно удалить токены и перевести UI в logged-out состояние.

## Примеры для фронта

Ниже примеры на TypeScript. Они не завязаны на конкретный фреймворк и подходят как база для React, Vue, Next, Nuxt и обычного SPA.

### 1. Установка клиента Socket.IO на фронте

```bash
npm install socket.io-client
```

### 2. Базовый HTTP клиент

```ts
const API_URL = 'http://localhost:3000';

let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

async function parseJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);

  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && path !== '/auth/refresh') {
    const refreshed = await refreshSession();

    if (refreshed) {
      return apiRequest<T>(path, init);
    }
  }

  if (!response.ok) {
    const errorBody = await parseJson<{ message?: string }>(response);
    throw new Error(errorBody.message ?? `HTTP ${response.status}`);
  }

  return parseJson<T>(response);
}

type AuthResponse = {
  access_token: string;
  user: {
    id: number;
    name: string;
    email: string;
    role: string;
    createdAt: string;
    lastSeenAt: string | null;
    activeSessions: number;
    isOnline: boolean;
  };
};

export async function register(payload: {
  name: string;
  email: string;
  password: string;
}) {
  return apiRequest('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function login(payload: { name: string; password: string }) {
  const data = await apiRequest<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  setAccessToken(data.access_token);
  return data;
}

export async function refreshSession() {
  try {
    const data = await apiRequest<AuthResponse>('/auth/refresh', {
      method: 'POST',
    });

    setAccessToken(data.access_token);
    await reconnectRealtime();

    return data;
  } catch {
    setAccessToken(null);
    disconnectRealtime();
    return null;
  }
}

export async function logout() {
  try {
    await apiRequest('/auth/logout', {
      method: 'POST',
    });
  } finally {
    setAccessToken(null);
    disconnectRealtime();
  }
}

export async function logoutAll() {
  try {
    await apiRequest('/auth/logout-all', {
      method: 'POST',
    });
  } finally {
    setAccessToken(null);
    disconnectRealtime();
  }
}

export function getMe() {
  return apiRequest('/users/me');
}

export function getUsers() {
  return apiRequest('/users');
}

export function getUserById(id: number) {
  return apiRequest(`/users/${id}`);
}

export function getSessions() {
  return apiRequest('/auth/sessions');
}
```

### 3. Realtime клиент

```ts
import { io, Socket } from 'socket.io-client';

const API_URL = 'http://localhost:3000';

type PresenceChangedEvent = {
  userId: number;
  isOnline: boolean;
  lastSeenAt: string;
};

type SessionsChangedEvent = {
  userId: number;
  reason: 'login' | 'refresh' | 'logout' | 'logout-all' | 'revoked';
  sessionId?: string;
  revokedSessionIds?: string[];
  occurredAt: string;
};

type SessionRevokedEvent = {
  reason: 'logout' | 'logout-all' | 'revoked';
  sessionId?: string;
  revokedSessionIds?: string[];
  occurredAt: string;
};

let socket: Socket | null = null;

export function connectRealtime(accessToken: string) {
  if (socket) {
    socket.auth = { accessToken };
    if (!socket.connected) {
      socket.connect();
    }
    return socket;
  }

  socket = io(`${API_URL}/realtime`, {
    auth: {
      accessToken,
    },
    withCredentials: true,
  });

  socket.on('users:presence.changed', (event: PresenceChangedEvent) => {
    console.log('presence changed', event);
  });

  socket.on('auth:sessions.changed', async (_event: SessionsChangedEvent) => {
    console.log('sessions changed, refetch /auth/sessions and /users/me');
  });

  socket.on('auth:session.revoked', async (event: SessionRevokedEvent) => {
    console.log('session revoked', event);
    setAccessToken(null);
    disconnectRealtime();
    window.location.href = '/login';
  });

  return socket;
}

export function disconnectRealtime() {
  socket?.disconnect();
  socket = null;
}

export async function reconnectRealtime() {
  const token = getAccessToken();

  if (!token) {
    disconnectRealtime();
    return null;
  }

  if (!socket) {
    return connectRealtime(token);
  }

  socket.auth = { accessToken: token };
  socket.disconnect();
  socket.connect();

  return socket;
}

export function watchUsers(userIds: number[]) {
  socket?.emit('users:presence.watch', { userIds });
}

export function unwatchUsers(userIds: number[]) {
  socket?.emit('users:presence.unwatch', { userIds });
}

export function onPresenceChanged(
  handler: (event: PresenceChangedEvent) => void,
) {
  socket?.on('users:presence.changed', handler);

  return () => {
    socket?.off('users:presence.changed', handler);
  };
}

export function onSessionsChanged(
  handler: (event: SessionsChangedEvent) => void,
) {
  socket?.on('auth:sessions.changed', handler);

  return () => {
    socket?.off('auth:sessions.changed', handler);
  };
}
```

### 4. Инициализация приложения

На старте приложения правильный flow такой:

```ts
export async function bootstrapAuth() {
  const refreshed = await refreshSession();

  if (!refreshed) {
    return {
      user: null,
      authorized: false,
    };
  }

  connectRealtime(refreshed.access_token);

  return {
    user: refreshed.user,
    authorized: true,
  };
}
```

Если пользователь только что залогинился:

```ts
export async function loginFlow(name: string, password: string) {
  const result = await login({ name, password });
  connectRealtime(result.access_token);
  return result.user;
}
```

### 5. Список пользователей на фронте

Правильный подход:

- сначала получить список через GET /users;
- потом подписаться только на видимые id;
- при users:presence.changed обновлять локальный store.

Пример:

```ts
type UserListItem = {
  id: number;
  name: string;
  email: string;
  role: string;
  createdAt: string;
  lastSeenAt: string | null;
  isOnline: boolean;
};

export async function loadUsersPage() {
  const users = (await getUsers()) as UserListItem[];

  watchUsers(users.map((user) => user.id));

  const stopPresenceSync = onPresenceChanged((event) => {
    const user = users.find((item) => item.id === event.userId);

    if (!user) {
      return;
    }

    user.isOnline = event.isOnline;
    user.lastSeenAt = event.lastSeenAt;
  });

  return {
    users,
    dispose() {
      unwatchUsers(users.map((user) => user.id));
      stopPresenceSync();
    },
  };
}
```

Важно: не подписывай все user ids системы "на всякий случай". Подписывай только тех пользователей, которые реально нужны на текущем экране.

### 6. Страница конкретного пользователя

```ts
type UserProfile = {
  id: number;
  name: string;
  email: string;
  role: string;
  createdAt: string;
  lastSeenAt: string | null;
  isOnline: boolean;
  activeSessions: number;
};

export async function loadUserProfilePage(userId: number) {
  const user = (await getUserById(userId)) as UserProfile;

  watchUsers([userId]);

  const stopPresenceSync = onPresenceChanged((event) => {
    if (event.userId !== userId) {
      return;
    }

    user.isOnline = event.isOnline;
    user.lastSeenAt = event.lastSeenAt;
  });

  return {
    user,
    dispose() {
      unwatchUsers([userId]);
      stopPresenceSync();
    },
  };
}
```

### 7. Экран текущего профиля

```ts
export async function loadMePage() {
  const me = await getMe();

  const stopPresenceSync = onPresenceChanged((event) => {
    if (event.userId !== me.id) {
      return;
    }

    me.isOnline = event.isOnline;
    me.lastSeenAt = event.lastSeenAt;
  });

  return {
    me,
    dispose() {
      stopPresenceSync();
    },
  };
}
```

### 8. Экран управления сессиями

Список сессий лучше получать по HTTP, а realtime использовать только как сигнал на refetch.

```ts
export async function loadSessionsPage() {
  let sessions = await getSessions();

  const stopSessionsSync = onSessionsChanged(async () => {
    sessions = await getSessions();
    console.log('updated sessions', sessions);
  });

  return {
    get sessions() {
      return sessions;
    },
    dispose() {
      stopSessionsSync();
    },
  };
}
```

Это правильнее, чем проталкивать весь список сессий через сокеты каждый раз.

### 9. Что делать при refresh token

Если backend вернул новый access token через /auth/refresh, нужно:

1. заменить токен в памяти;
2. переподключить socket.io с новым токеном;
3. продолжать обычные HTTP-запросы.

Ключевая часть уже есть в примере выше:

```ts
socket.auth = { accessToken: newAccessToken };
socket.disconnect();
socket.connect();
```

### 10. Что делать при logout и logout-all

При обычном logout текущий клиент и так знает, что вышел. Поэтому достаточно:

- вызвать POST /auth/logout;
- очистить access token;
- отключить сокет;
- очистить пользовательский state.

При logout-all или revoke с другой вкладки/устройства backend сам пришлет auth:session.revoked и затем разорвет соединение. На фронте в этот момент нужно:

- удалить локальную auth state;
- закрыть сокет;
- очистить кэш защищенных данных;
- перевести пользователя на login screen.

## Что показывать в UI

На фронте уже можно нормально строить:

- список пользователей с зеленой точкой online/offline;
- страницу пользователя с live-обновлением статуса;
- экран текущего профиля;
- экран активных устройств и сессий;
- принудительный logout со всех устройств;
- автоматический разлогин при revoke текущей сессии.

Примеры отображения:

- если isOnline = true, показывать Онлайн;
- если isOnline = false и lastSeenAt есть, показывать Был в сети ...;
- если lastSeenAt = null, показывать Еще не заходил.

## Безопасность

В проекте уже есть важные базовые практики:

- password хранится как bcrypt hash;
- refresh token хранится в базе только как hash;
- refresh token лежит в httpOnly cookie;
- access token короткоживущий;
- refresh token ротируется;
- access token проверяется вместе с server-side session;
- сервер умеет отзывать отдельные сессии;
- DTO валидируются;
- env валидируется при запуске;
- сокеты авторизуются access token и разрываются при revoke сессии.

## Что важно перед production

- обязательно поставить длинные JWT secrets;
- включить HTTPS;
- указать правильный CORS_ORIGIN;
- использовать secure cookie в production;
- не хранить access token в localStorage, если можешь держать его в memory state;
- при нескольких backend инстансах вынести presence adapter в Redis, иначе online-state будет локален для одного процесса.

## Короткий итог

Теперь backend разделен правильно:

- auth и данные живут в HTTP API;
- live presence и session invalidation живут в Socket.IO;
- фронт получает начальные данные по REST и обновления по сокету;
- статусы пользователей и реакция на logout/logout-all больше не требуют polling.