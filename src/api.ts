export interface User { id: string; username: string }
export interface Prediction { label: string; score: number }
export interface Classification {
  id: string;
  name: string;
  at: string;
  labels: Prediction[];
  nsfwScore: number;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: 'same-origin', ...init });
  } catch {
    throw new Error('Cannot reach the server. Check that it is running.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || body === null) throw new Error(body?.error ?? 'The server is not responding. Please try again.');
  return body;
}

const postJson = <T>(url: string, data: unknown) =>
  request<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

export const api = {
  me: () => request<{ user: User | null }>('/api/me'),
  login: (username: string, password: string) =>
    postJson<{ user: User }>('/api/login', { username, password }),
  signup: (username: string, password: string) =>
    postJson<{ user: User }>('/api/signup', { username, password }),
  logout: () => postJson('/api/logout', {}),
  classify: (file: File) =>
    request<Classification>('/api/classify', {
      method: 'POST',
      headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) },
      body: file,
    }),
  history: () => request<{ history: Classification[] }>('/api/history'),
  clearHistory: () => request('/api/history', { method: 'DELETE' }),
};
