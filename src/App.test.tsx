import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';

// fabric needs a real canvas, which jsdom does not have.
jest.mock('./components/Whiteboard', () => () => <div>board</div>);

const user = { id: '1', username: 'sam' };
const entry = {
  id: 'r1', name: 'cat.png', at: '', nsfwScore: 0.02, labels: [{ label: 'tabby', score: 0.9 }],
};

function setup(path: string, routes: Record<string, { status?: number; body: unknown }>) {
  global.fetch = jest.fn(async (url: string) => {
    const { status = 200, body } = routes[url];
    return { ok: status < 400, status, json: async () => body };
  }) as any;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider><App /></AuthProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  URL.createObjectURL = jest.fn(() => 'blob:x');
  URL.revokeObjectURL = jest.fn();
});

test('visitors are sent to log in, then on to the page they wanted', async () => {
  setup('/whiteboard/team', { '/api/me': { body: { user: null } }, '/api/login': { body: { user } } });
  fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'sam' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByText('board')).toBeInTheDocument();
  expect(screen.getByText('Log out')).toBeInTheDocument();
});

test('login errors are shown', async () => {
  setup('/login', {
    '/api/me': { body: { user: null } },
    '/api/login': { status: 401, body: { error: 'Wrong username or password.' } },
  });
  fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'sam' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'nope' } });
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Wrong username or password.');
});

test('an image is classified, and other files are rejected', async () => {
  setup('/upload', {
    '/api/me': { body: { user } },
    '/api/history': { body: { history: [] } },
    '/api/classify': { body: entry },
  });
  const input = await screen.findByLabelText('Choose an image');
  fireEvent.drop(screen.getByRole('button', { name: /Drop an image/ }), {
    dataTransfer: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] },
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('JPEG, PNG or WebP');
  fireEvent.change(input, { target: { files: [new File(['x'], 'cat.png', { type: 'image/png' })] } });
  expect((await screen.findAllByText('tabby')).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/Looks safe/).length).toBeGreaterThan(0);
});
