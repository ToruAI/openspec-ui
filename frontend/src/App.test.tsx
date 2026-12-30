import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';

vi.mock('./hooks/useTheme', () => ({
  useTheme: () => ({ theme: 'light', toggle: vi.fn() }),
}));

afterEach(() => vi.unstubAllGlobals());

it('refreshes the board and open Settings on project discovery events', async () => {
  const events = new EventTarget();
  vi.stubGlobal('EventSource', class {
    addEventListener = events.addEventListener.bind(events);
    close() {}
  });

  const api = { id: 'api', name: 'api', path: '/code/api/openspec', valid: true };
  let sources: typeof api[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const data: Record<string, unknown> = {
      '/api/info': { roots: ['/code'] },
      '/api/config': { mode: 'discovered', sources, sourcesEditable: false },
      '/api/sources': { sources },
      '/api/changes': { changes: [] },
      '/api/specs': { specs: [] },
      '/api/ideas': { ideas: [] },
    };
    return Response.json(data[url]);
  });

  render(<App />);
  expect(await screen.findByText('No OpenSpec projects found')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Add a project folder'));
  const settings = within(await screen.findByRole('dialog'));
  expect(await settings.findByText('No sources configured')).toBeInTheDocument();

  sources = [api];
  act(() => { events.dispatchEvent(new Event('update')); });
  expect(await screen.findByText('No changes in api yet')).toBeInTheDocument();
  expect(await settings.findByText(api.path)).toBeInTheDocument();

  sources = [];
  act(() => { events.dispatchEvent(new Event('update')); });
  expect(await screen.findByText('No OpenSpec projects found')).toBeInTheDocument();
  expect(await settings.findByText('No sources configured')).toBeInTheDocument();
});
